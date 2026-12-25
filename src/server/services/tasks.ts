import 'server-only';
import { canSeeLead, canSeeTask } from '@/shared/permissions';
import { MINUTE } from '@/shared/time';
import type { Lead, Member, Priority, Task, Tenant } from '@/shared/types';
import { forbidden, invalid, notFound } from '../errors';
import { db } from '../firebase';
import { read, tenantRefs } from '../refs';
import { addTimeline, notify, type ActorInfo } from '../writers';

async function assigneeFor(tenantId: string, member: Member, id: string | null): Promise<Member> {
  if (!id || id === member.id) return member;
  if (member.role === 'asesor') throw forbidden('Solo podés crear tareas para vos');
  const target = read<Member>(await tenantRefs(tenantId).members.doc(id).get());
  if (!target || !target.active || target.role === 'lectura') {
    throw invalid('Esa persona no puede recibir tareas');
  }
  if (member.role === 'supervisor' && !target.teamIds.some((t) => member.teamIds.includes(t))) {
    throw forbidden('Esa persona no es de tus equipos');
  }
  return target;
}

function reminder(dueAt: number, beforeMin: number | null, now: number) {
  const remindAt = beforeMin === null ? null : dueAt - beforeMin * MINUTE;
  return { remindAt, reminded: remindAt === null || remindAt <= now };
}

export async function createTask(
  tenant: Tenant,
  member: Member,
  input: {
    title: string;
    notes: string;
    dueAt: number;
    remindBeforeMin: number | null;
    priority: Priority;
    assigneeId: string | null;
    leadId: string | null;
  },
  actor: ActorInfo,
): Promise<{ id: string }> {
  const refs = tenantRefs(tenant.id);
  const assignee = await assigneeFor(tenant.id, member, input.assigneeId);
  let lead: Lead | null = null;
  if (input.leadId) {
    lead = read<Lead>(await refs.leads.doc(input.leadId).get());
    if (!lead || !canSeeLead(member, lead)) throw notFound('El lead');
  }
  const now = Date.now();
  const ref = refs.tasks.doc();
  const task: Omit<Task, 'id'> = {
    title: input.title,
    notes: input.notes,
    dueAt: input.dueAt,
    ...reminder(input.dueAt, input.remindBeforeMin, now),
    done: false,
    doneAt: null,
    priority: input.priority,
    assigneeId: assignee.id,
    assigneeName: assignee.name,
    teamId: lead?.teamId ?? assignee.teamIds[0] ?? tenant.defaultTeamId,
    leadId: lead?.id ?? null,
    leadName: lead?.name ?? null,
    createdBy: member.id,
    createdAt: now,
  };
  const batch = db().batch();
  batch.set(ref, task);
  if (lead) addTimeline(batch, tenant.id, lead.id, 'tarea', `Tarea: ${input.title}`, actor, now);
  if (assignee.id !== member.id) {
    notify(batch, tenant.id, assignee.id, {
      type: 'tarea',
      title: `Nueva tarea: ${input.title}`,
      body: `Te la asignó ${actor.name}`,
      link: '/tareas',
    });
  }
  await batch.commit();
  return { id: ref.id };
}

export async function updateTask(
  tenant: Tenant,
  member: Member,
  id: string,
  input: {
    title?: string;
    notes?: string;
    dueAt?: number;
    remindBeforeMin?: number | null;
    priority?: Priority;
    assigneeId?: string;
    done?: boolean;
  },
  actor: ActorInfo,
): Promise<void> {
  const refs = tenantRefs(tenant.id);
  const task = read<Task>(await refs.tasks.doc(id).get());
  if (!task || !canSeeTask(member, task)) throw notFound('La tarea');
  const assignee =
    input.assigneeId && input.assigneeId !== task.assigneeId
      ? await assigneeFor(tenant.id, member, input.assigneeId)
      : null;
  const now = Date.now();
  const dueAt = input.dueAt ?? task.dueAt;
  const before =
    input.remindBeforeMin !== undefined
      ? input.remindBeforeMin
      : task.remindAt === null
        ? null
        : (task.dueAt - task.remindAt) / MINUTE;
  const finishing = input.done === true && !task.done;
  const batch = db().batch();
  batch.update(refs.tasks.doc(id), {
    ...(input.title !== undefined ? { title: input.title } : {}),
    ...(input.notes !== undefined ? { notes: input.notes } : {}),
    ...(input.priority !== undefined ? { priority: input.priority } : {}),
    ...(input.dueAt !== undefined || input.remindBeforeMin !== undefined
      ? { dueAt, ...reminder(dueAt, before, now) }
      : {}),
    ...(assignee ? { assigneeId: assignee.id, assigneeName: assignee.name } : {}),
    ...(input.done !== undefined
      ? { done: input.done, doneAt: input.done ? now : null, ...(input.done ? { reminded: true } : {}) }
      : {}),
  });
  if (task.leadId) {
    const lead = read<Lead>(await refs.leads.doc(task.leadId).get());
    if (lead?.nextAction?.taskId === id) {
      batch.update(refs.leads.doc(lead.id), {
        nextAction: input.done
          ? null
          : { taskId: id, text: input.title ?? task.title, at: dueAt },
      });
    }
    if (lead && finishing) {
      addTimeline(batch, tenant.id, lead.id, 'tarea', `Completó: ${task.title}`, actor, now);
    }
  }
  if (assignee && assignee.id !== member.id) {
    notify(batch, tenant.id, assignee.id, {
      type: 'tarea',
      title: `Tarea reasignada: ${input.title ?? task.title}`,
      body: `Te la pasó ${actor.name}`,
      link: '/tareas',
    });
  }
  await batch.commit();
}

export async function deleteTask(tenant: Tenant, member: Member, id: string): Promise<void> {
  const refs = tenantRefs(tenant.id);
  const task = read<Task>(await refs.tasks.doc(id).get());
  if (!task || !canSeeTask(member, task)) throw notFound('La tarea');
  if (member.role === 'asesor' && task.createdBy !== member.id) {
    throw forbidden('Solo quien creó la tarea o su supervisor puede eliminarla');
  }
  const batch = db().batch();
  batch.delete(refs.tasks.doc(id));
  if (task.leadId) {
    const lead = read<Lead>(await refs.leads.doc(task.leadId).get());
    if (lead?.nextAction?.taskId === id) batch.update(refs.leads.doc(lead.id), { nextAction: null });
  }
  await batch.commit();
}
