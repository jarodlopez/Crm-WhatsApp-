'use client';

import clsx from 'clsx';
import { LayoutTemplate } from 'lucide-react';
import { useState } from 'react';
import { useAction } from '@/client/action';
import { newId } from '@/client/api';
import { useLive } from '@/client/live';
import { useWorkspace } from '@/client/session';
import { Avatar } from '@/components/ui/avatar';
import { Button } from '@/components/ui/button';
import { Empty, Spinner } from '@/components/ui/feedback';
import { Field, Input, Segmented, Textarea } from '@/components/ui/form';
import { Dialog } from '@/components/ui/overlay';
import { resolveVariables } from '@/shared/campaigns';
import { AVAILABILITY_LABEL, ROLE_LABEL, TEMPLATE_CATEGORY_LABEL } from '@/shared/labels';
import { templates } from '@/shared/queries';
import { fillIndexes, templateIndexes } from '@/shared/text';
import type { Conversation, Lead, MessageTemplate } from '@/shared/types';

/** Transferir o reasignar, siempre con una nota para quien recibe. */
export function AssignDialog({ chat, open, onClose }: { chat: Conversation; open: boolean; onClose: () => void }) {
  const { members, teams, me, api } = useWorkspace();
  const { run, pending } = useAction();
  const [mode, setMode] = useState<'persona' | 'equipo'>('persona');
  const [target, setTarget] = useState<string | null>(null);
  const [note, setNote] = useState('');

  const people = members
    .filter((m) => m.active && m.role !== 'lectura' && m.id !== chat.assigneeId)
    .sort((a, b) => Number(b.teamIds.includes(chat.teamId)) - Number(a.teamIds.includes(chat.teamId)) || a.openCount - b.openCount);
  const others = teams.filter((t) => t.id !== chat.teamId || chat.assigneeId !== null);
  // Un asesor que suelta un chat siempre explica por qué.
  const mustExplain = me.role === 'asesor';

  const save = async () => {
    const done = await run(
      () =>
        api.send('POST', `chats/${chat.id}/asignar`, {
          memberId: mode === 'persona' ? target : null,
          teamId: mode === 'equipo' ? target : null,
          note,
        }),
      'Chat transferido',
    );
    if (done) onClose();
  };

  return (
    <Dialog
      open={open}
      onClose={onClose}
      title={chat.assigneeId ? 'Transferir chat' : 'Asignar chat'}
      description={`${chat.contact.name} conserva todo su historial.`}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Cancelar
          </Button>
          <Button variant="primary" disabled={!target || (mustExplain && !note.trim())} loading={pending} onClick={() => void save()}>
            {mode === 'equipo' ? 'Enviar al equipo' : 'Asignar'}
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-4">
        <Segmented
          label="Destino"
          value={mode}
          onChange={(v) => {
            setMode(v);
            setTarget(null);
          }}
          options={[
            { value: 'persona', label: 'A una persona' },
            { value: 'equipo', label: 'A la cola de un equipo' },
          ]}
          className="self-start"
        />
        <ul role="radiogroup" aria-label="Destino" className="scroll-thin max-h-64 overflow-y-auto rounded-xl border border-line">
          {(mode === 'persona' ? people : others).map((item) => {
            const person = 'role' in item ? item : null;
            return (
              <li key={item.id} role="none" className="border-b border-line last:border-0">
                <button
                  type="button"
                  role="radio"
                  aria-checked={target === item.id}
                  onClick={() => setTarget(item.id)}
                  className={clsx('flex w-full items-center gap-3 px-3 py-2.5 text-left', target === item.id ? 'bg-lime-soft' : 'hover:bg-hover')}
                >
                  <Avatar name={item.name} seed={item.id} size={32} status={person?.availability} />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-medium">
                      {item.name}
                      {item.id === me.id && <span className="text-ink-3"> (vos)</span>}
                    </span>
                    <span className="block truncate text-xs text-ink-3">
                      {person
                        ? `${ROLE_LABEL[person.role]} · ${AVAILABILITY_LABEL[person.availability]} · ${person.openCount} abiertos`
                        : 'Se reparte según las reglas del equipo'}
                    </span>
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
        <Field label="Nota para quien recibe" optional={!mustExplain} hint="Queda en el chat como nota interna">
          {(p) => (
            <Textarea {...p} value={note} maxLength={500} onChange={(e) => setNote(e.target.value)} placeholder="Qué necesita el cliente y qué falta" />
          )}
        </Field>
      </div>
    </Dialog>
  );
}

/** Elegir plantilla aprobada y completar sus datos. Sirve para responder o para iniciar un chat. */
export function TemplateDialog({
  open,
  onClose,
  channelId,
  lead,
  send,
}: {
  open: boolean;
  onClose: () => void;
  channelId: string;
  lead: Lead | null;
  send: (input: { id: string; templateId: string; variables: string[] }) => Promise<unknown>;
}) {
  const { tenant } = useWorkspace();
  const live = useLive<MessageTemplate>(tenant.id, open ? templates() : null);
  const { run, pending } = useAction();
  const [selected, setSelected] = useState<MessageTemplate | null>(null);
  const [values, setValues] = useState<string[]>([]);

  const usable = live.data.filter((t) => t.status === 'aprobada' && t.channelId === channelId);
  const choose = (t: MessageTemplate) => {
    setSelected(t);
    const known = lead ? resolveVariables(t.variables, lead, tenant.name) : t.variables.map((v) => v.value);
    setValues(templateIndexes(t.body).map((_, i) => known[i] ?? ''));
  };
  const close = () => {
    setSelected(null);
    onClose();
  };
  const ready = selected !== null && values.every((v) => v.trim());

  return (
    <Dialog
      open={open}
      onClose={close}
      title="Enviar plantilla"
      description="Mensajes aprobados por WhatsApp. Se pueden enviar aunque la ventana de 24 horas esté cerrada."
      size="lg"
      footer={
        <>
          <Button variant="ghost" onClick={close}>
            Cancelar
          </Button>
          <Button
            variant="primary"
            disabled={!ready}
            loading={pending}
            onClick={async () => {
              const done = await run(() => send({ id: newId(), templateId: selected!.id, variables: values.map((v) => v.trim()) }), 'Plantilla enviada');
              if (done) close();
            }}
          >
            Enviar
          </Button>
        </>
      }
    >
      {live.status === 'cargando' ? (
        <Spinner />
      ) : usable.length === 0 ? (
        <Empty icon={LayoutTemplate} title="No hay plantillas aprobadas">
          Un admin puede crearlas en Campañas, sección Plantillas.
        </Empty>
      ) : (
        <div className="grid gap-4 md:grid-cols-2">
          <ul role="radiogroup" aria-label="Plantillas" className="flex flex-col gap-1.5">
            {usable.map((t) => (
              <li key={t.id} role="none">
                <button
                  type="button"
                  role="radio"
                  aria-checked={selected?.id === t.id}
                  onClick={() => choose(t)}
                  className={clsx(
                    'w-full rounded-xl border p-3 text-left',
                    selected?.id === t.id ? 'border-lime-text bg-lime-soft' : 'border-line hover:bg-hover',
                  )}
                >
                  <span className="flex items-center justify-between gap-2">
                    <span className="truncate text-[0.8125rem] font-medium">{t.name.replaceAll('_', ' ')}</span>
                    <span className="text-2xs text-ink-3">{TEMPLATE_CATEGORY_LABEL[t.category]}</span>
                  </span>
                  <span className="mt-1 line-clamp-2 text-xs text-ink-2">{t.body}</span>
                </button>
              </li>
            ))}
          </ul>
          {selected ? (
            <div className="flex flex-col gap-3">
              <TemplatePreview template={selected} values={values} />
              {values.map((v, i) => (
                <Field key={i} label={`Dato {{${i + 1}}}`}>
                  {(p) => <Input {...p} value={v} onChange={(e) => setValues(values.map((x, n) => (n === i ? e.target.value : x)))} />}
                </Field>
              ))}
            </div>
          ) : (
            <p className="self-center text-center text-sm text-ink-3">Elegí una plantilla para ver cómo le llega al cliente.</p>
          )}
        </div>
      )}
    </Dialog>
  );
}

export function TemplatePreview({
  template,
  values,
}: {
  template: Pick<MessageTemplate, 'header' | 'body' | 'footer' | 'buttons'>;
  values: string[];
}) {
  return (
    <div className="rounded-2xl rounded-br-md border border-bubble-line bg-bubble p-3 text-sm">
      {template.header && <p className="mb-1 font-semibold">{template.header}</p>}
      <p className="break-words whitespace-pre-wrap">{fillIndexes(template.body, values.map((v, i) => v || `{{${i + 1}}}`)) || 'Texto del mensaje'}</p>
      {template.footer && <p className="mt-1.5 text-xs text-ink-3">{template.footer}</p>}
      {template.buttons.filter(Boolean).length > 0 && (
        <div className="mt-2 flex flex-col gap-1 border-t border-bubble-line pt-2">
          {template.buttons.filter(Boolean).map((b, i) => (
            <span key={i} className="text-center text-[0.8125rem] font-medium text-info">
              {b}
            </span>
          ))}
        </div>
      )}
    </div>
  );
}
