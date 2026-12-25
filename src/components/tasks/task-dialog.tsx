'use client';

import { useState } from 'react';
import { useAction } from '@/client/action';
import { now } from '@/client/clock';
import { fromLocalInput, toLocalInput } from '@/client/format';
import { useWorkspace } from '@/client/session';
import { Button } from '@/components/ui/button';
import { Notice } from '@/components/ui/feedback';
import { Field, Input, Select, Textarea } from '@/components/ui/form';
import { Dialog } from '@/components/ui/overlay';
import { PRIORITY_LABEL } from '@/shared/labels';
import { HOUR, MINUTE } from '@/shared/time';
import { PRIORITIES, type Priority, type Task } from '@/shared/types';

const REMINDERS = [
  { value: '', label: 'Sin recordatorio' },
  { value: '0', label: 'A la hora exacta' },
  { value: '15', label: '15 minutos antes' },
  { value: '60', label: '1 hora antes' },
  { value: '1440', label: '1 día antes' },
];

export function TaskDialog({
  task,
  lead,
  onClose,
}: {
  task: Task | null;
  lead?: { id: string; name: string } | null;
  onClose: () => void;
}) {
  const { tenant, me, members, allowed, api } = useWorkspace();
  const { run, pending, error, field } = useAction({ quiet: true });
  const [form, setForm] = useState(() => ({
    title: task?.title ?? '',
    notes: task?.notes ?? '',
    due: toLocalInput(task?.dueAt ?? Math.ceil((now() + HOUR) / (15 * MINUTE)) * 15 * MINUTE, tenant.timezone),
    remind: task ? (task.remindAt === null ? '' : String(Math.round((task.dueAt - task.remindAt) / MINUTE))) : '15',
    priority: (task?.priority ?? 'normal') as Priority,
    assigneeId: task?.assigneeId ?? me.id,
  }));
  const set = (change: Partial<typeof form>) => setForm((f) => ({ ...f, ...change }));
  const people = members.filter((m) => m.active && m.role !== 'lectura');
  const reminders = REMINDERS.some((r) => r.value === form.remind)
    ? REMINDERS
    : [...REMINDERS, { value: form.remind, label: `${form.remind} minutos antes` }];

  const save = () =>
    run(async () => {
      const dueAt = fromLocalInput(form.due, tenant.timezone);
      if (dueAt === null) throw new Error('Elegí fecha y hora');
      const body = {
        title: form.title,
        notes: form.notes,
        dueAt,
        remindBeforeMin: form.remind === '' ? null : Number(form.remind),
        priority: form.priority,
        assigneeId: form.assigneeId,
      };
      if (task) await api.send('PATCH', `tareas/${task.id}`, body);
      else await api.send('POST', 'tareas', { ...body, leadId: lead?.id ?? null });
      onClose();
    }, task ? 'Tarea actualizada' : 'Tarea creada');

  return (
    <Dialog
      open
      onClose={onClose}
      title={task ? 'Editar tarea' : 'Nueva tarea'}
      description={lead ? `Para ${lead.name}` : undefined}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Cancelar
          </Button>
          <Button variant="primary" type="submit" form="tarea" loading={pending}>
            Guardar
          </Button>
        </>
      }
    >
      <form
        id="tarea"
        onSubmit={(e) => {
          e.preventDefault();
          void save();
        }}
        className="grid gap-4 sm:grid-cols-2"
      >
        {error && (
          <Notice tone="error" className="sm:col-span-2">
            {error.message}
          </Notice>
        )}
        <Field label="Qué hay que hacer" error={field('title')} className="sm:col-span-2">
          {(p) => <Input {...p} required autoFocus maxLength={160} value={form.title} onChange={(e) => set({ title: e.target.value })} placeholder="Llamar para confirmar" />}
        </Field>
        <Field label="Fecha y hora" error={field('dueAt')}>
          {(p) => <Input {...p} type="datetime-local" required value={form.due} onChange={(e) => set({ due: e.target.value })} />}
        </Field>
        <Field label="Recordatorio">
          {(p) => <Select {...p} value={form.remind} onChange={(e) => set({ remind: e.target.value })} options={reminders} />}
        </Field>
        <Field label="Prioridad">
          {(p) => <Select {...p} value={form.priority} onChange={(e) => set({ priority: e.target.value as Priority })} options={PRIORITIES.map((x) => ({ value: x, label: PRIORITY_LABEL[x] }))} />}
        </Field>
        {allowed('chat.asignar') && (
          <Field label="Responsable" error={field('assigneeId')}>
            {(p) => <Select {...p} value={form.assigneeId} onChange={(e) => set({ assigneeId: e.target.value })} options={people.map((m) => ({ value: m.id, label: m.name }))} />}
          </Field>
        )}
        <Field label="Notas" optional className="sm:col-span-2">
          {(p) => <Textarea {...p} maxLength={1000} value={form.notes} onChange={(e) => set({ notes: e.target.value })} />}
        </Field>
      </form>
    </Dialog>
  );
}
