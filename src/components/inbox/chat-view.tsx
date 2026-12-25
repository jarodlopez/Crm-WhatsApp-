'use client';

import {
  ArrowLeft,
  ArrowRightLeft,
  CircleCheckBig,
  EllipsisVertical,
  Flag,
  Hand,
  History,
  LockKeyhole,
  PanelRight,
  RotateCcw,
  Tag,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { useAction } from '@/client/action';
import { ApiFailure, errorText } from '@/client/api';
import { now as clock, useNow } from '@/client/clock';
import { useLive, useLiveDoc } from '@/client/live';
import { usePresence } from '@/client/presence';
import { useWorkspace } from '@/client/session';
import { toast } from '@/client/toast';
import { ringOf, SlaTag } from '@/components/sla';
import { Avatar } from '@/components/ui/avatar';
import { Button, IconButton } from '@/components/ui/button';
import { Chip, Empty, ErrorState, PageLoading, Spinner } from '@/components/ui/feedback';
import { Checkbox, Field, Input } from '@/components/ui/form';
import { Dialog, Menu } from '@/components/ui/overlay';
import { PRIORITY_LABEL } from '@/shared/labels';
import { canReply } from '@/shared/permissions';
import { formatPhone } from '@/shared/phone';
import { assignments, messages } from '@/shared/queries';
import { PRIORITIES, type AssignmentRecord, type Conversation, type Lead, type Message } from '@/shared/types';
import { Composer, type Outgoing } from './composer';
import { AssignDialog, TemplateDialog } from './dialogs';
import { MessageItem } from './message';

const PAGE = 50;

function pendingMessage(o: Outgoing, me: { id: string; name: string }, at: number, error: string | null): Message {
  return {
    id: o.id,
    direction: o.note ? 'nota' : 'saliente',
    type: o.media ? (o.media.mime.startsWith('image/') ? 'imagen' : o.media.mime.startsWith('audio/') ? 'audio' : o.media.mime.startsWith('video/') ? 'video' : 'documento') : 'texto',
    text: o.text,
    media: o.media,
    location: null,
    template: null,
    replyTo: o.replyTo ? { id: o.replyTo.id, text: o.replyTo.text } : null,
    ad: null,
    authorId: me.id,
    authorName: me.name,
    auto: false,
    status: o.note ? null : error ? 'fallido' : 'en_cola',
    statusAt: {},
    error: error ? { code: null, message: error, retryable: true } : null,
    externalId: null,
    campaignId: null,
    reaction: null,
    at,
  };
}

function AssignmentHistory({ chat, open, onClose }: { chat: Conversation; open: boolean; onClose: () => void }) {
  const { tenant, format, teamOf } = useWorkspace();
  const live = useLive<AssignmentRecord>(tenant.id, open ? assignments(chat.id) : null);
  return (
    <Dialog open={open} onClose={onClose} title="Historial de asignación">
      {live.status === 'cargando' ? (
        <Spinner />
      ) : live.data.length === 0 ? (
        <Empty icon={History} title="Nadie lo ha tomado todavía" />
      ) : (
        <ol className="flex flex-col gap-4 border-l border-line pl-4">
          {live.data.map((a) => (
            <li key={a.id} className="relative">
              <span aria-hidden className="absolute top-1.5 -left-[1.28rem] size-2 rounded-full bg-lime" />
              <p className="text-sm">
                <span className="text-ink-3">{a.fromName ?? 'Sin asignar'} → </span>
                <span className="font-medium">{a.toName ?? `Cola de ${teamOf(a.teamId)?.name ?? 'equipo'}`}</span>
              </p>
              <p className="text-xs text-ink-3">
                {a.reason} · {a.actorName} · {format.dayTime(a.at)}
              </p>
              {a.note && <p className="mt-1 rounded-lg border border-note-line bg-note px-2.5 py-1.5 text-[0.8125rem]">{a.note}</p>}
            </li>
          ))}
        </ol>
      )}
    </Dialog>
  );
}

export function ChatView({
  chatId,
  onBack,
  onToggleLead,
  leadOpen,
}: {
  chatId: string;
  onBack: () => void;
  onToggleLead: () => void;
  leadOpen: boolean;
}) {
  const workspace = useWorkspace();
  const { tenant, me, format, api, allowed, channelOf, teamOf, channels } = workspace;
  const base = `tenants/${tenant.id}`;
  const doc = useLiveDoc<Conversation>(`${base}/conversations/${chatId}`);
  const chat = doc.data;
  const [limit, setLimit] = useState(PAGE);
  const live = useLive<Message>(tenant.id, messages(chatId, limit));
  const lead = useLiveDoc<Lead>(chat ? `${base}/leads/${chat.leadId}` : null).data;
  const { others, typing } = usePresence(chatId);
  const now = useNow(5000);
  const { run, pending } = useAction();
  const [outbox, setOutbox] = useState<{ item: Outgoing; at: number; error: string | null }[]>([]);
  const [replyTo, setReplyTo] = useState<Message | null>(null);
  const [dialog, setDialog] = useState<'asignar' | 'plantilla' | 'cerrar' | 'historial' | 'etiquetas' | null>(null);
  const [reason, setReason] = useState('');

  // Marca leído cuando la persona responsable tiene el chat a la vista.
  const unread = chat?.unread ?? 0;
  const mine = chat?.assigneeId === me.id;
  useEffect(() => {
    if (unread === 0 || !mine) return;
    const mark = () => {
      if (!document.hidden) void api.send('POST', `chats/${chatId}/leido`).catch(() => undefined);
    };
    mark();
    document.addEventListener('visibilitychange', mark);
    return () => document.removeEventListener('visibilitychange', mark);
  }, [unread, mine, chatId, api]);

  const items = useMemo(() => {
    const saved = new Set(live.data.map((m) => m.id));
    const waiting = outbox.filter((o) => !saved.has(o.item.id)).map((o) => pendingMessage(o.item, me, o.at, o.error));
    return [...[...live.data].reverse(), ...waiting];
  }, [live.data, outbox, me]);

  const deliver = useCallback(
    async (item: Outgoing) => {
      setOutbox((list) => [...list.filter((o) => o.item.id !== item.id), { item, at: clock(), error: null }]);
      try {
        await api.send('POST', `chats/${chatId}/${item.note ? 'notas' : 'mensajes'}`, {
          id: item.id,
          text: item.text,
          ...(item.note
            ? {}
            : { mediaId: item.media?.id ?? null, replyTo: item.replyTo?.id ?? null, quickReplyId: item.quickReplyId }),
        });
      } catch (error) {
        const text = errorText(error);
        setOutbox((list) => list.map((o) => (o.item.id === item.id ? { ...o, error: text } : o)));
        if (error instanceof ApiFailure && error.status !== 0) toast.error(text);
      }
    },
    [api, chatId],
  );

  if (doc.status === 'cargando') return <PageLoading />;
  if (!chat) {
    return (
      <div className="grid h-full place-items-center">
        <Empty icon={LockKeyhole} title="Este chat ya no está a tu cargo" action={<Button onClick={onBack}>Volver a la bandeja</Button>}>
          Lo tomó otra persona o pasó a otro equipo.
        </Empty>
      </div>
    );
  }

  const replying = others.filter((o) => o.typing);
  const viewing = others.filter((o) => !o.typing);
  const writable = canReply(me, chat) && allowed('chat.responder');
  const channel = channelOf(chat.channelId);
  const ring = chat.status === 'abierta' ? ringOf(chat.sla, now) : undefined;
  const queued = chat.assigneeId === null;
  const tags = tenant.tags.filter((t) => chat.tagIds.includes(t.id));
  const act = (path: string, body: unknown, ok: string) => run(() => api.send('POST', `chats/${chatId}/${path}`, body), ok);

  return (
    <section aria-label={`Chat con ${chat.contact.name}`} className="flex h-full min-h-0 flex-col bg-bg">
      <header className="flex min-h-14 shrink-0 items-center gap-2.5 border-b border-line bg-panel px-2.5 py-2 md:px-4">
        <IconButton label="Volver a la lista" icon={ArrowLeft} onClick={onBack} className="lg:hidden" />
        <button type="button" onClick={onToggleLead} className="flex min-w-0 flex-1 items-center gap-2.5 text-left" aria-label={`Ver ficha de ${chat.contact.name}`}>
          <Avatar name={chat.contact.name} seed={chat.leadId} size={38} ring={ring} />
          <span className="min-w-0">
            <span className="flex items-center gap-2">
              <span className="truncate font-semibold">{chat.contact.name}</span>
              {chat.priority !== 'normal' && (
                <Chip color={chat.priority === 'urgente' ? 'rojo' : 'naranja'}>{PRIORITY_LABEL[chat.priority]}</Chip>
              )}
            </span>
            <span className="flex items-center gap-2 text-xs text-ink-3">
              {chat.status === 'abierta' ? <SlaTag sla={chat.sla} now={now} /> : <span>Cerrado</span>}
              <span className="hidden truncate sm:inline">
                {chat.contact.phone ? formatPhone(chat.contact.phone) : chat.contact.username ? `@${chat.contact.username}` : 'Teléfono oculto'}
                {channels.length > 1 && channel ? ` · ${channel.name}` : ''} · {chat.assigneeName ?? `Cola de ${teamOf(chat.teamId)?.name ?? 'equipo'}`}
              </span>
            </span>
          </span>
        </button>
        {allowed('chat.transferir') && chat.status === 'abierta' && (
          <Button size="sm" icon={ArrowRightLeft} onClick={() => setDialog('asignar')} className="hidden sm:inline-flex">
            {queued ? 'Asignar' : 'Transferir'}
          </Button>
        )}
        {writable && chat.status === 'abierta' && (
          <Button size="sm" icon={CircleCheckBig} onClick={() => setDialog('cerrar')} className="hidden sm:inline-flex">
            Cerrar
          </Button>
        )}
        <Menu
          trigger={<IconButton label="Más acciones" icon={EllipsisVertical} />}
          items={[
            chat.status === 'abierta' && allowed('chat.transferir') && { label: queued ? 'Asignar' : 'Transferir', icon: ArrowRightLeft, onSelect: () => setDialog('asignar') },
            chat.status === 'abierta' && writable && { label: 'Cerrar chat', icon: CircleCheckBig, onSelect: () => setDialog('cerrar') },
            { label: 'Etiquetas', icon: Tag, onSelect: () => setDialog('etiquetas'), disabled: !writable },
            { label: 'Historial de asignación', icon: History, onSelect: () => setDialog('historial') },
            'separador',
            { heading: 'Prioridad' },
            ...PRIORITIES.map((p) => ({
              label: PRIORITY_LABEL[p],
              icon: Flag,
              checked: chat.priority === p,
              disabled: !writable,
              onSelect: () => void run(() => api.send('PATCH', `chats/${chatId}`, { priority: p })),
            })),
          ]}
        />
        <IconButton label={leadOpen ? 'Ocultar ficha' : 'Ver ficha'} icon={PanelRight} active={leadOpen} onClick={onToggleLead} className="hidden xl:inline-flex" />
      </header>

      {tags.length > 0 && (
        <div className="flex shrink-0 flex-wrap gap-1.5 border-b border-line bg-panel px-4 py-1.5">
          {tags.map((t) => (
            <Chip key={t.id} color={t.color}>
              {t.name}
            </Chip>
          ))}
        </div>
      )}
      {(replying.length > 0 || viewing.length > 0) && (
        <p role="status" className="flex shrink-0 items-center gap-2 border-b border-line bg-lime-soft px-4 py-1.5 text-xs">
          {replying.length > 0 ? (
            <>
              <span aria-hidden className="flex gap-0.5">
                {[0, 1, 2].map((i) => (
                  <span key={i} className="size-1.5 animate-typing rounded-full bg-lime-text" style={{ animationDelay: `${i * 140}ms` }} />
                ))}
              </span>
              <span className="font-medium">{replying.map((o) => o.name).join(', ')} está respondiendo este chat</span>
            </>
          ) : (
            <span className="text-ink-2">{viewing.map((o) => o.name).join(', ')} también está viendo este chat</span>
          )}
        </p>
      )}

      <div className="scroll-thin flex min-h-0 flex-1 flex-col-reverse overflow-y-auto">
        <div className="pb-4">
          {live.status === 'error' ? (
            <ErrorState message={live.error ?? ''} onRetry={live.retry} />
          ) : live.status === 'cargando' ? (
            <PageLoading />
          ) : (
            <>
              {live.more && (
                <div className="flex justify-center pt-4">
                  <Button size="sm" onClick={() => setLimit((n) => n + PAGE)}>
                    Ver mensajes anteriores
                  </Button>
                </div>
              )}
              <ol aria-label="Mensajes">
                {items.map((m, i) => {
                  const before = items[i - 1];
                  const label = format.dayLabel(m.at, now);
                  const newDay = !before || format.dayLabel(before.at, now) !== label;
                  const grouped = !newDay && before.direction === m.direction && before.authorId === m.authorId && m.at - before.at < 300_000;
                  const failedHere = outbox.find((o) => o.item.id === m.id && o.error);
                  return [
                    newDay && (
                      <li key={`d${m.id}`} className="sticky top-2 z-10 mt-4 flex justify-center">
                        <span className="rounded-full border border-line bg-panel px-3 py-0.5 text-2xs font-medium text-ink-2 first-letter:uppercase">
                          {label}
                        </span>
                      </li>
                    ),
                    <MessageItem
                      key={m.id}
                      message={m}
                      grouped={grouped}
                      onReply={writable && m.externalId ? () => setReplyTo(m) : undefined}
                      onRetry={
                        !writable
                          ? undefined
                          : failedHere
                            ? () => void deliver(failedHere.item)
                            : () => void run(() => api.send('POST', `chats/${chatId}/mensajes/${m.id}/reintentar`))
                      }
                    />,
                  ];
                })}
              </ol>
            </>
          )}
        </div>
      </div>

      {chat.status !== 'abierta' ? (
        <div className="flex shrink-0 items-center gap-3 border-t border-line bg-panel px-4 py-3.5">
          <p className="min-w-0 flex-1 text-sm text-ink-2">
            Chat cerrado{chat.closedAt ? ` ${format.dayTime(chat.closedAt)}` : ''}
            {chat.closeReason ? `. ${chat.closeReason}` : ''}
          </p>
          {writable && (
            <Button variant="primary" size="sm" icon={RotateCcw} loading={pending} onClick={() => void act('reabrir', {}, 'Chat reabierto')}>
              Reabrir
            </Button>
          )}
        </div>
      ) : !writable ? (
        <div className="flex shrink-0 items-center gap-3 border-t border-line bg-panel px-4 py-3.5">
          <p className="min-w-0 flex-1 text-sm text-ink-2">
            {queued ? 'Este cliente espera a alguien. Tomá el chat para responder.' : 'Podés ver este chat, pero no responder.'}
          </p>
          {queued && allowed('chat.tomar') && (
            <Button variant="primary" icon={Hand} loading={pending} onClick={() => void act('tomar', {}, 'El chat es tuyo')}>
              Tomar chat
            </Button>
          )}
        </div>
      ) : (
        <>
          {queued && (
            <div className="flex shrink-0 items-center gap-3 border-t border-line bg-panel px-4 py-2.5">
              <p className="min-w-0 flex-1 text-[0.8125rem] text-ink-2">Sin asignar. Si respondés, sigue en la cola.</p>
              <Button size="sm" icon={Hand} loading={pending} onClick={() => void act('tomar', {}, 'El chat es tuyo')}>
                Tomar chat
              </Button>
            </div>
          )}
          <Composer
            key={chat.id}
            chat={chat}
            lead={lead}
            replyTo={replyTo}
            onClearReply={() => setReplyTo(null)}
            onSend={(o) => void deliver(o)}
            onTyping={typing}
            onTemplate={() => setDialog('plantilla')}
          />
        </>
      )}

      {dialog === 'asignar' && <AssignDialog chat={chat} open onClose={() => setDialog(null)} />}
      <TemplateDialog
        open={dialog === 'plantilla'}
        onClose={() => setDialog(null)}
        channelId={chat.channelId}
        lead={lead}
        send={(input) => api.send('POST', `chats/${chatId}/plantilla`, input)}
      />
      <AssignmentHistory chat={chat} open={dialog === 'historial'} onClose={() => setDialog(null)} />
      <Dialog
        open={dialog === 'cerrar'}
        onClose={() => setDialog(null)}
        title="Cerrar chat"
        description="Si el cliente vuelve a escribir, se abre de nuevo solo."
        size="sm"
        footer={
          <>
            <Button variant="ghost" onClick={() => setDialog(null)}>
              Cancelar
            </Button>
            <Button
              variant="primary"
              loading={pending}
              onClick={async () => {
                if (await act('cerrar', { reason }, 'Chat cerrado')) {
                  setDialog(null);
                  setReason('');
                }
              }}
            >
              Cerrar chat
            </Button>
          </>
        }
      >
        <Field label="Resultado" optional>
          {(p) => <Input {...p} value={reason} maxLength={200} onChange={(e) => setReason(e.target.value)} placeholder="Por ejemplo: cita agendada" />}
        </Field>
      </Dialog>
      <Dialog open={dialog === 'etiquetas'} onClose={() => setDialog(null)} title="Etiquetas del chat" size="sm">
        <div className="flex flex-col">
          {tenant.tags.length === 0 && <p className="text-sm text-ink-3">Un admin puede crear etiquetas en Ajustes.</p>}
          {tenant.tags.map((t) => (
            <Checkbox
              key={t.id}
              checked={chat.tagIds.includes(t.id)}
              onChange={(e) => {
                const tagIds = e.target.checked ? [...chat.tagIds, t.id] : chat.tagIds.filter((x) => x !== t.id);
                void run(() => api.send('PATCH', `chats/${chatId}`, { tagIds }));
              }}
              label={<Chip color={t.color}>{t.name}</Chip>}
            />
          ))}
        </div>
      </Dialog>
    </section>
  );
}
