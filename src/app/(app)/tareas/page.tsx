'use client';

import clsx from 'clsx';
import { CircleCheckBig, Pencil, Plus, Trash2, UserRound } from 'lucide-react';
import Link from 'next/link';
import { useState } from 'react';
import { useAction } from '@/client/action';
import { useNow } from '@/client/clock';
import { useLive } from '@/client/live';
import { useWorkspace } from '@/client/session';
import { Page } from '@/components/shell/page';
import { TaskDialog } from '@/components/tasks/task-dialog';
import { Button, IconButton } from '@/components/ui/button';
import { Chip, Empty, ErrorState, SkeletonRows } from '@/components/ui/feedback';
import { Segmented } from '@/components/ui/form';
import { Confirm } from '@/components/ui/overlay';
import { PRIORITY_LABEL } from '@/shared/labels';
import { doneTasks, openTasks } from '@/shared/queries';
import { addDays, dateKey } from '@/shared/time';
import type { Task } from '@/shared/types';

export default function TasksPage() {
  const { tenant, me, format, api, allowed } = useWorkspace();
  const now = useNow(30_000);
  const team = allowed('chat.asignar');
  const [scope, setScope] = useState<'mias' | 'equipo'>('mias');
  const [state, setState] = useState<'pendientes' | 'hechas'>('pendientes');
  const [limit, setLimit] = useState(60);
  const [editing, setEditing] = useState<Task | 'nueva' | null>(null);
  const [deleting, setDeleting] = useState<Task | null>(null);
  const { run } = useAction();
  const mine = !team || scope === 'mias';
  const live = useLive<Task>(tenant.id, state === 'pendientes' ? openTasks(me, mine, limit) : doneTasks(me, mine, limit));

  const today = dateKey(now, tenant.timezone);
  const tomorrow = addDays(today, 1);
  const groups: { title: string; tone?: string; items: Task[] }[] =
    state === 'hechas'
      ? [{ title: 'Completadas', items: live.data }]
      : [
          { title: 'Atrasadas', tone: 'text-bad', items: live.data.filter((t) => t.dueAt < now) },
          { title: 'Hoy', items: live.data.filter((t) => t.dueAt >= now && dateKey(t.dueAt, tenant.timezone) === today) },
          { title: 'Mañana', items: live.data.filter((t) => t.dueAt >= now && dateKey(t.dueAt, tenant.timezone) === tomorrow) },
          { title: 'Después', items: live.data.filter((t) => t.dueAt >= now && dateKey(t.dueAt, tenant.timezone) > tomorrow) },
        ].filter((g) => g.items.length > 0);

  return (
    <Page
      title="Tareas"
      narrow
      actions={
        <Button size="sm" variant="primary" icon={Plus} onClick={() => setEditing('nueva')}>
          Nueva tarea
        </Button>
      }
      toolbar={
        <div className="flex flex-wrap gap-2">
          {team && (
            <Segmented label="De quién" value={scope} onChange={setScope} options={[{ value: 'mias', label: 'Mías' }, { value: 'equipo', label: me.role === 'admin' ? 'De todos' : 'De mi equipo' }]} />
          )}
          <Segmented label="Estado" value={state} onChange={setState} options={[{ value: 'pendientes', label: 'Pendientes' }, { value: 'hechas', label: 'Completadas' }]} />
        </div>
      }
    >
      {live.status === 'error' ? (
        <ErrorState message={live.error ?? ''} onRetry={live.retry} />
      ) : live.status === 'cargando' ? (
        <SkeletonRows rows={5} />
      ) : groups.every((g) => g.items.length === 0) ? (
        <Empty icon={CircleCheckBig} title={state === 'hechas' ? 'Nada completado todavía' : 'Todo al día'} action={state === 'pendientes' ? <Button size="sm" onClick={() => setEditing('nueva')}>Crear tarea</Button> : undefined}>
          {state === 'pendientes' && 'Creá recordatorios para no perder un seguimiento.'}
        </Empty>
      ) : (
        <div className="flex flex-col gap-6">
          {groups.map((g) => (
            <section key={g.title}>
              <h2 className={clsx('mb-2 text-[0.8125rem] font-semibold', g.tone)}>
                {g.title} <span className="num font-normal text-ink-3">{g.items.length}</span>
              </h2>
              <ul className="overflow-hidden rounded-2xl border border-line bg-panel">
                {g.items.map((t) => (
                  <li key={t.id} className="flex items-start gap-3 border-b border-line px-4 py-3 last:border-0">
                    <input
                      type="checkbox"
                      checked={t.done}
                      aria-label={t.done ? `Reabrir: ${t.title}` : `Completar: ${t.title}`}
                      onChange={() => void run(() => api.send('PATCH', `tareas/${t.id}`, { done: !t.done }), t.done ? 'Tarea reabierta' : 'Tarea completada')}
                      className="mt-0.5 size-5 shrink-0 cursor-pointer accent-lime"
                    />
                    <div className="min-w-0 flex-1">
                      <p className={clsx('text-sm font-medium', t.done && 'text-ink-3 line-through')}>
                        {t.title}
                        {t.priority !== 'normal' && (
                          <Chip color={t.priority === 'urgente' ? 'rojo' : 'naranja'} className="ml-2 align-middle">
                            {PRIORITY_LABEL[t.priority]}
                          </Chip>
                        )}
                      </p>
                      {t.notes && <p className="mt-0.5 text-[0.8125rem] whitespace-pre-wrap text-ink-2">{t.notes}</p>}
                      <p className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-ink-3">
                        <span className={clsx('num', !t.done && t.dueAt < now && 'text-bad')}>{format.dayTime(t.dueAt)}</span>
                        {t.leadId && (
                          <Link href={`/leads?id=${t.leadId}`} className="inline-flex items-center gap-1 text-lime-text hover:underline">
                            <UserRound aria-hidden className="size-3" />
                            {t.leadName}
                          </Link>
                        )}
                        {!mine && <span>{t.assigneeName}</span>}
                      </p>
                    </div>
                    <IconButton label={`Editar: ${t.title}`} icon={Pencil} size="sm" onClick={() => setEditing(t)} />
                    <IconButton label={`Borrar: ${t.title}`} icon={Trash2} size="sm" onClick={() => setDeleting(t)} />
                  </li>
                ))}
              </ul>
            </section>
          ))}
          {live.more && (
            <Button size="sm" className="self-center" onClick={() => setLimit((n) => n + 60)}>
              Ver más
            </Button>
          )}
        </div>
      )}
      {editing && (
        <TaskDialog
          task={editing === 'nueva' ? null : editing}
          lead={editing !== 'nueva' && editing.leadId ? { id: editing.leadId, name: editing.leadName ?? '' } : null}
          onClose={() => setEditing(null)}
        />
      )}
      <Confirm
        open={deleting !== null}
        onClose={() => setDeleting(null)}
        title="Borrar tarea"
        description={`Se borra "${deleting?.title}".`}
        action="Borrar"
        danger
        onConfirm={() => run(() => api.send('DELETE', `tareas/${deleting!.id}`), 'Tarea borrada')}
      />
    </Page>
  );
}
