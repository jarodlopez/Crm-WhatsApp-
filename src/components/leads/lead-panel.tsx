'use client';

import {
  ArrowRightLeft,
  Copy,
  GitMerge,
  LayoutTemplate,
  Megaphone,
  MessageCircle,
  Pencil,
  Plus,
  Send,
  ShieldCheck,
  ShieldOff,
  StickyNote,
  Trash2,
  UserPlus,
  Workflow,
  type LucideIcon,
} from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useState, type ReactNode } from 'react';
import { useAction } from '@/client/action';
import { now as clock, useNow } from '@/client/clock';
import { fromLocalInput, toLocalInput } from '@/client/format';
import { useLive, useLiveDoc } from '@/client/live';
import { useWorkspace } from '@/client/session';
import { toast } from '@/client/toast';
import { TemplateDialog } from '@/components/inbox/dialogs';
import { AdCard } from '@/components/inbox/message';
import { TaskDialog } from '@/components/tasks/task-dialog';
import { Avatar } from '@/components/ui/avatar';
import { Button, IconButton } from '@/components/ui/button';
import { Chip, Empty, Notice, PageLoading, Spinner } from '@/components/ui/feedback';
import { Field, Input, Select, Textarea } from '@/components/ui/form';
import { Confirm, Dialog } from '@/components/ui/overlay';
import { CONSENT_LABEL, SOURCE_LABEL } from '@/shared/labels';
import { formatPhone } from '@/shared/phone';
import { leadTasks, timeline } from '@/shared/queries';
import { DAY, HOUR } from '@/shared/time';
import type { Lead, Task, TimelineEvent } from '@/shared/types';
import { LeadForm } from './lead-form';
import { useMoveLead } from './stage';

const EVENT_ICON: Record<TimelineEvent['type'], LucideIcon> = {
  creado: UserPlus,
  etapa: Workflow,
  asignacion: ArrowRightLeft,
  nota: StickyNote,
  tarea: Plus,
  anuncio: Megaphone,
  campana: Send,
  consentimiento: ShieldCheck,
  edicion: Pencil,
  fusion: GitMerge,
  conversacion: MessageCircle,
};

function Block({ title, action, children }: { title: string; action?: ReactNode; children: ReactNode }) {
  return (
    <section className="border-t border-line px-4 py-4">
      <div className="mb-2 flex min-h-7 items-center justify-between gap-2">
        <h3 className="text-[0.8125rem] font-semibold">{title}</h3>
        {action}
      </div>
      {children}
    </section>
  );
}

function Datum({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex items-baseline justify-between gap-4 py-1 text-[0.8125rem]">
      <dt className="shrink-0 text-ink-3">{label}</dt>
      <dd className="min-w-0 truncate text-right">{children}</dd>
    </div>
  );
}

function NextAction({ lead }: { lead: Lead }) {
  const { tenant, format, api } = useWorkspace();
  const { run, pending } = useAction();
  const now = useNow(30_000);
  const [editing, setEditing] = useState(false);
  const [text, setText] = useState('');
  const [at, setAt] = useState('');

  if (!editing) {
    const next = lead.nextAction;
    return (
      <Block
        title="Próxima acción"
        action={
          <Button
            size="sm"
            variant="ghost"
            onClick={() => {
              setText(next?.text ?? '');
              setAt(toLocalInput(next?.at ?? Math.ceil((clock() + DAY) / HOUR) * HOUR, tenant.timezone));
              setEditing(true);
            }}
          >
            {next ? 'Cambiar' : 'Definir'}
          </Button>
        }
      >
        {next ? (
          <p className="text-sm">
            {next.text}
            <span className={`num mt-0.5 block text-xs ${next.at < now ? 'text-bad' : 'text-ink-3'}`}>
              {next.at < now ? 'Atrasada · ' : ''}
              {format.dayTime(next.at)}
            </span>
          </p>
        ) : (
          <p className="text-[0.8125rem] text-ink-3">Sin próxima acción. Definila para no perder el seguimiento.</p>
        )}
      </Block>
    );
  }
  return (
    <Block title="Próxima acción">
      <form
        className="flex flex-col gap-2.5"
        onSubmit={async (e) => {
          e.preventDefault();
          if (await run(() => api.send('POST', `leads/${lead.id}/proxima`, { text, at: fromLocalInput(at, tenant.timezone) }), 'Próxima acción guardada')) setEditing(false);
        }}
      >
        <Field label="Qué sigue" hideLabel>
          {(p) => <Input {...p} required autoFocus maxLength={160} value={text} onChange={(e) => setText(e.target.value)} placeholder="Llamar para confirmar" />}
        </Field>
        <Field label="Cuándo" hideLabel>
          {(p) => <Input {...p} type="datetime-local" required value={at} onChange={(e) => setAt(e.target.value)} />}
        </Field>
        <div className="flex justify-end gap-2">
          {lead.nextAction && (
            <Button
              size="sm"
              variant="ghost"
              className="mr-auto"
              onClick={async () => {
                if (await run(() => api.send('POST', `leads/${lead.id}/proxima`, { text: '', at: null }), 'Próxima acción quitada')) setEditing(false);
              }}
            >
              Quitar
            </Button>
          )}
          <Button size="sm" variant="ghost" onClick={() => setEditing(false)}>
            Cancelar
          </Button>
          <Button size="sm" variant="primary" type="submit" loading={pending}>
            Guardar
          </Button>
        </div>
      </form>
    </Block>
  );
}

function Tasks({ lead }: { lead: Lead }) {
  const { tenant, me, format, api } = useWorkspace();
  const live = useLive<Task>(tenant.id, leadTasks(me, lead.id));
  const { run } = useAction();
  const now = useNow(30_000);
  const [open, setOpen] = useState<Task | 'nueva' | null>(null);
  const pending = live.data.filter((t) => !t.done);
  return (
    <Block
      title="Tareas"
      action={
        <Button size="sm" variant="ghost" icon={Plus} onClick={() => setOpen('nueva')}>
          Agregar
        </Button>
      }
    >
      {live.status === 'cargando' ? (
        <Spinner />
      ) : pending.length === 0 ? (
        <p className="text-[0.8125rem] text-ink-3">Sin tareas pendientes.</p>
      ) : (
        <ul className="flex flex-col gap-1">
          {pending.map((t) => (
            <li key={t.id} className="flex items-start gap-2.5">
              <input
                type="checkbox"
                aria-label={`Completar: ${t.title}`}
                className="mt-1 size-4 shrink-0 cursor-pointer accent-lime"
                checked={false}
                onChange={() => void run(() => api.send('PATCH', `tareas/${t.id}`, { done: true }), 'Tarea completada')}
              />
              <button type="button" onClick={() => setOpen(t)} className="min-w-0 flex-1 rounded px-1 text-left hover:bg-hover">
                <span className="block truncate text-[0.8125rem]">{t.title}</span>
                <span className={`num block text-2xs ${t.dueAt < now ? 'text-bad' : 'text-ink-3'}`}>
                  {format.dayTime(t.dueAt)} · {t.assigneeName}
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
      {open && <TaskDialog task={open === 'nueva' ? null : open} lead={{ id: lead.id, name: lead.name }} onClose={() => setOpen(null)} />}
    </Block>
  );
}

function Timeline({ lead }: { lead: Lead }) {
  const { tenant, format, api, allowed } = useWorkspace();
  const [limit, setLimit] = useState(12);
  const live = useLive<TimelineEvent>(tenant.id, timeline(lead.id, limit));
  const { run, pending } = useAction();
  const [note, setNote] = useState('');
  return (
    <Block title="Línea de tiempo">
      {allowed('lead.editar') && (
        <form
          className="mb-4 flex items-end gap-2"
          onSubmit={async (e) => {
            e.preventDefault();
            if (await run(() => api.send('POST', `leads/${lead.id}/notas`, { text: note }), 'Nota guardada')) setNote('');
          }}
        >
          <Field label="Nota" hideLabel className="flex-1">
            {(p) => <Textarea {...p} rows={1} className="!min-h-10" value={note} maxLength={2000} onChange={(e) => setNote(e.target.value)} placeholder="Agregar una nota al historial" />}
          </Field>
          <Button type="submit" disabled={!note.trim()} loading={pending}>
            Guardar
          </Button>
        </form>
      )}
      {live.status === 'cargando' ? (
        <Spinner />
      ) : (
        <ol className="flex flex-col gap-3">
          {live.data.map((e) => {
            const Icon = EVENT_ICON[e.type];
            return (
              <li key={e.id} className="flex gap-2.5">
                <span className="grid size-6 shrink-0 place-items-center rounded-full bg-hover text-ink-2">
                  <Icon aria-hidden className="size-3" />
                </span>
                <div className="min-w-0 flex-1">
                  <p className="text-[0.8125rem] break-words whitespace-pre-wrap">{e.text}</p>
                  <p className="text-2xs text-ink-3">
                    {format.dayTime(e.at)} · {e.actorName}
                  </p>
                </div>
              </li>
            );
          })}
        </ol>
      )}
      {live.more && (
        <Button size="sm" variant="ghost" className="mt-3" onClick={() => setLimit((n) => n + 30)}>
          Ver más historial
        </Button>
      )}
    </Block>
  );
}

function ConsentBlock({ lead }: { lead: Lead }) {
  const { format, api, allowed } = useWorkspace();
  const { run, pending, field } = useAction();
  const [open, setOpen] = useState(false);
  const [source, setSource] = useState('');
  const granted = lead.consent.status === 'otorgado';
  const Icon = granted ? ShieldCheck : ShieldOff;
  return (
    <Block
      title="Consentimiento"
      action={
        allowed('lead.editar') && (
          <Button size="sm" variant="ghost" onClick={() => setOpen(true)}>
            {granted ? 'Retirar' : 'Registrar'}
          </Button>
        )
      }
    >
      <p className="flex items-start gap-2 text-[0.8125rem]">
        <Icon aria-hidden className={`mt-0.5 size-4 shrink-0 ${granted ? 'text-ok' : lead.consent.status === 'revocado' ? 'text-bad' : 'text-warn'}`} />
        <span>
          {CONSENT_LABEL[lead.consent.status]}
          {lead.consent.at && (
            <span className="block text-xs text-ink-3">
              {lead.consent.source} · {format.day(lead.consent.at)}
            </span>
          )}
        </span>
      </p>
      <Dialog
        open={open}
        onClose={() => setOpen(false)}
        size="sm"
        title={granted ? 'Retirar consentimiento' : 'Registrar consentimiento'}
        description={granted ? 'Dejará de recibir campañas de inmediato.' : 'Registralo solo si la persona lo aceptó de forma clara.'}
        footer={
          <>
            <Button variant="ghost" onClick={() => setOpen(false)}>
              Cancelar
            </Button>
            <Button
              variant="primary"
              disabled={!source.trim()}
              loading={pending}
              onClick={async () => {
                if (await run(() => api.send('POST', `leads/${lead.id}/consentimiento`, { granted: !granted, source }), 'Consentimiento actualizado')) {
                  setOpen(false);
                  setSource('');
                }
              }}
            >
              Guardar
            </Button>
          </>
        }
      >
        <Field label={granted ? 'Cómo lo pidió' : 'Cómo lo aceptó'} error={field('source')}>
          {(p) => <Input {...p} value={source} maxLength={120} onChange={(e) => setSource(e.target.value)} placeholder={granted ? 'Lo pidió por teléfono' : 'Firmó el formulario en recepción'} />}
        </Field>
      </Dialog>
    </Block>
  );
}

/** Abre el chat del lead, o inicia uno nuevo con una plantilla. */
function WriteButton({ lead }: { lead: Lead }) {
  const { api, channels } = useWorkspace();
  const router = useRouter();
  const [chats, setChats] = useState<{ id: string; status: string; channelId: string }[] | null>(null);
  const [channelId, setChannelId] = useState<string | null>(null);
  const active = channels.filter((c) => c.active);

  useEffect(() => {
    let live = true;
    api
      .send<{ chats: { id: string; status: string; channelId: string }[] }>('GET', `leads/${lead.id}/chats`)
      .then((r) => live && setChats(r.chats))
      .catch(() => live && setChats([]));
    return () => {
      live = false;
    };
  }, [api, lead.id]);

  const open = chats?.find((c) => c.status === 'abierta') ?? chats?.[0];
  if (open) {
    return (
      <Button size="sm" variant="primary" icon={MessageCircle} onClick={() => router.push(`/bandeja?c=${open.id}`)}>
        Abrir chat
      </Button>
    );
  }
  if (!lead.phone && !lead.userId) return null;
  return (
    <>
      <Button size="sm" variant="primary" icon={LayoutTemplate} disabled={chats === null || active.length === 0} onClick={() => setChannelId(active[0]!.id)}>
        Iniciar chat
      </Button>
      <TemplateDialog
        open={channelId !== null}
        onClose={() => setChannelId(null)}
        channelId={channelId ?? ''}
        lead={lead}
        send={async ({ id, ...rest }) => {
          const r = await api.send<{ conversationId: string }>('POST', 'chats', { ...rest, messageId: id, leadId: lead.id, channelId });
          router.push(`/bandeja?c=${r.conversationId}`);
        }}
      />
    </>
  );
}

export function LeadPanel({ leadId, inChat = false, onDeleted }: { leadId: string; inChat?: boolean; onDeleted?: () => void }) {
  const { tenant, me, members, teamOf, format, api, allowed } = useWorkspace();
  const doc = useLiveDoc<Lead>(`tenants/${tenant.id}/leads/${leadId}`);
  const { run } = useAction();
  const mover = useMoveLead();
  const [editing, setEditing] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const lead = doc.data;

  const copy = useCallback(async (text: string) => {
    await navigator.clipboard.writeText(text);
    toast.ok('Teléfono copiado');
  }, []);

  if (doc.status === 'cargando') return <PageLoading />;
  if (!lead) {
    return (
      <Empty icon={ShieldOff} title="No podés ver esta ficha">
        La lleva otra persona o ya no existe.
      </Empty>
    );
  }
  const edit = allowed('lead.editar');
  const tags = tenant.tags.filter((t) => lead.tagIds.includes(t.id));
  const custom = tenant.customFields.filter((f) => lead.custom[f.id] !== null && lead.custom[f.id] !== undefined && lead.custom[f.id] !== '');
  const people = members.filter((m) => m.active && m.role !== 'lectura');

  return (
    <div className="pb-8">
      <div className="px-4 py-4">
        <div className="flex items-start gap-3">
          <Avatar name={lead.name} seed={lead.id} size={46} />
          <div className="min-w-0 flex-1">
            <h2 className="truncate text-base font-semibold">{lead.name}</h2>
            <p className="flex items-center gap-1 text-[0.8125rem] text-ink-2">
              {lead.phone ? (
                <>
                  <span className="num">{formatPhone(lead.phone)}</span>
                  <IconButton label="Copiar teléfono" icon={Copy} size="sm" className="!size-6" onClick={() => void copy(`+${lead.phone}`)} />
                </>
              ) : lead.username ? (
                `@${lead.username} · teléfono oculto`
              ) : (
                'Sin teléfono'
              )}
            </p>
          </div>
          {edit && <IconButton label="Editar ficha" icon={Pencil} onClick={() => setEditing(true)} />}
        </div>
        {(tags.length > 0 || lead.archived) && (
          <div className="mt-3 flex flex-wrap gap-1.5">
            {lead.archived && <Chip>Archivado</Chip>}
            {tags.map((t) => (
              <Chip key={t.id} color={t.color}>
                {t.name}
              </Chip>
            ))}
          </div>
        )}
        {lead.duplicated && (
          <Notice
            tone="aviso"
            className="mt-3"
            action={
              allowed('lead.fusionar') && (
                <Link href="/leads?vista=duplicados" className="text-[0.8125rem] font-medium text-lime-text hover:underline">
                  Revisar
                </Link>
              )
            }
          >
            Otra ficha tiene el mismo teléfono o correo.
          </Notice>
        )}
        {!inChat && allowed('chat.responder') && (
          <div className="mt-3">
            <WriteButton lead={lead} />
          </div>
        )}
      </div>

      <Block title="Etapa">
        <Field label="Etapa" hideLabel>
          {(p) => (
            <Select {...p} disabled={!edit || mover.pending} value={lead.stageId} onChange={(e) => mover.move(lead, e.target.value)} options={tenant.stages.map((s) => ({ value: s.id, label: s.name }))} />
          )}
        </Field>
        <dl className="mt-2.5">
          <Datum label="Valor">
            <span className="num font-medium">{format.money(lead.value)}</span>
          </Datum>
          {lead.lostReason && <Datum label="Motivo de pérdida">{lead.lostReason}</Datum>}
          <Datum label="Desde">{format.dayTime(lead.stageChangedAt)}</Datum>
        </dl>
      </Block>

      <NextAction lead={lead} />

      <Block title="Datos">
        <dl>
          <Datum label="Responsable">
            {allowed('chat.asignar') ? (
              <select
                aria-label="Responsable"
                value={lead.ownerId ?? ''}
                onChange={(e) => void run(() => api.send('POST', `leads/${lead.id}/asignar`, { memberId: e.target.value || null }), 'Responsable actualizado')}
                className="max-w-full cursor-pointer truncate rounded bg-transparent text-right hover:text-lime-text"
              >
                <option value="" className="bg-raised">
                  Sin asignar
                </option>
                {people.map((m) => (
                  <option key={m.id} value={m.id} className="bg-raised">
                    {m.name}
                  </option>
                ))}
              </select>
            ) : (
              (lead.ownerId === me.id ? 'Vos' : lead.ownerName) ?? 'Sin asignar'
            )}
          </Datum>
          <Datum label="Equipo">{teamOf(lead.teamId)?.name ?? '—'}</Datum>
          <Datum label="Interés">{lead.interest || '—'}</Datum>
          <Datum label="Presupuesto">{format.money(lead.budget)}</Datum>
          <Datum label="Ciudad">{lead.city || '—'}</Datum>
          <Datum label="Correo">{lead.email || '—'}</Datum>
          <Datum label="Origen">{SOURCE_LABEL[lead.source]}</Datum>
          <Datum label="Creado">{format.day(lead.createdAt)}</Datum>
          {custom.map((f) => {
            const v = lead.custom[f.id]!;
            return (
              <Datum key={f.id} label={f.label}>
                {typeof v === 'boolean' ? (v ? 'Sí' : 'No') : f.type === 'fecha' ? format.keyLabel(String(v)) : typeof v === 'number' ? format.number(v, 2) : v}
              </Datum>
            );
          })}
        </dl>
        {lead.ad && (
          <div className="mt-3">
            <AdCard ad={lead.ad} />
          </div>
        )}
      </Block>

      <ConsentBlock lead={lead} />
      {allowed('tarea.usar') && <Tasks lead={lead} />}
      <Timeline lead={lead} />

      {allowed('ajustes.gestionar') && !inChat && (
        <div className="border-t border-line px-4 pt-4">
          <Button size="sm" variant="danger" icon={Trash2} onClick={() => setDeleting(true)}>
            Borrar datos del cliente
          </Button>
        </div>
      )}
      <Confirm
        open={deleting}
        onClose={() => setDeleting(false)}
        danger
        title="Borrar datos del cliente"
        description={`Se borran la ficha, los chats, los archivos y las tareas de ${lead.name}. No se puede deshacer.`}
        action="Borrar para siempre"
        onConfirm={async () => {
          const done = await run(() => api.send('DELETE', `leads/${lead.id}`), 'Datos borrados');
          if (done) onDeleted?.();
          return done;
        }}
      />
      {editing && <LeadForm lead={lead} onClose={() => setEditing(false)} />}
      {mover.dialog}
    </div>
  );
}
