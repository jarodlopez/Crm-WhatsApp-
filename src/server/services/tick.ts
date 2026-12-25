import 'server-only';
import { FieldValue } from 'firebase-admin/firestore';
import {
  queueToDistribute,
  slaToBreach,
  slaToWarn,
  tasksToRemind,
} from '@/shared/queries';
import { MINUTE } from '@/shared/time';
import type { Conversation, Member, Task, Tenant } from '@/shared/types';
import { defer } from '../defer';
import { db } from '../firebase';
import { takeLease } from '../lease';
import { runQuery } from '../query';
import { getTeams, read, tenantRefs } from '../refs';
import { notify, SYSTEM } from '../writers';
import { addEvent, autoAssign } from './assign';
import { advanceAll } from './campaigns';

/**
 * Trabajo periódico: SLA, cola, campañas y recordatorios. Lo disparan las
 * pantallas abiertas cada minuto y el cron. Un candado evita que se pise.
 */

const LOCK_MS = 45_000;
/** Un chat recién llegado ya se está repartiendo por su cuenta. */
const FRESH_MS = 10_000;
const BATCH = 60;

export interface TickResult {
  ran: boolean;
  warned: number;
  breached: number;
  reassigned: number;
  assigned: number;
  reminded: number;
  /** Pasos que fallaron. Se intentan otra vez en la próxima revisión. */
  failed: string[];
}

export async function tick(tenant: Tenant, options: { force?: boolean } = {}): Promise<TickResult> {
  const out: TickResult = {
    ran: false,
    warned: 0,
    breached: 0,
    reassigned: 0,
    assigned: 0,
    reminded: 0,
    failed: [],
  };
  if (!options.force && !(await takeLease(`tick_${tenant.id}`, LOCK_MS))) return out;
  out.ran = true;
  // Un paso con problemas no frena a los demás.
  const step = async (name: string, work: () => Promise<void>) => {
    try {
      await work();
    } catch (error) {
      console.error('Revisión:', tenant.id, name, error);
      out.failed.push(name);
    }
  };
  // Primero lo vencido: un chat puede saltar de "en tiempo" a "vencido" entre dos revisiones.
  await step('vencidos', async () => {
    const breached = await breachOverdue(tenant);
    out.breached = breached.length;
    for (const chat of breached) if (await reassignIfNeeded(tenant, chat)) out.reassigned++;
  });
  await step('avisos', async () => {
    out.warned = await warnSoon(tenant);
  });
  await step('cola', async () => {
    out.assigned = await distributeQueue(tenant, options.force ? 0 : FRESH_MS);
  });
  await step('tareas', async () => {
    out.reminded = await remindTasks(tenant);
  });
  defer(async () => {
    await advanceAll(tenant);
  });
  return out;
}

async function breachOverdue(tenant: Tenant): Promise<Conversation[]> {
  const refs = tenantRefs(tenant.id);
  const due = await runQuery<Conversation>(tenant.id, slaToBreach(Date.now(), BATCH));
  if (due.length === 0) return [];
  const members = (await refs.members.get()).docs.map((d) => read<Member>(d)!);
  const done: Conversation[] = [];
  for (const { id } of due) {
    const changed = await db().runTransaction(async (tx) => {
      const ref = refs.conversations.doc(id);
      const chat = read<Conversation>(await tx.get(ref));
      const now = Date.now();
      const pending = chat?.sla.alert === 'pendiente' || chat?.sla.alert === 'aviso';
      if (!chat || chat.status !== 'abierta' || !pending || (chat.sla.dueAt ?? Infinity) > now) {
        return null;
      }
      tx.update(ref, { 'sla.alert': 'vencida', 'sla.breaches': FieldValue.increment(1) });
      addEvent(tx, tenant.id, id, 'Se venció el tiempo de respuesta', now, SYSTEM);
      const bosses = members.filter(
        (m) => m.active && m.role === 'supervisor' && m.teamIds.includes(chat.teamId),
      );
      const targets = new Set([
        ...(chat.assigneeId ? [chat.assigneeId] : []),
        ...(bosses.length > 0
          ? bosses
          : members.filter((m) => m.active && m.role === 'admin')
        ).map((m) => m.id),
      ]);
      for (const uid of targets) {
        notify(tx, tenant.id, uid, {
          type: 'sla_vencido',
          title: `SLA vencido: ${chat.contact.name}`,
          body: chat.assigneeName ? `Lo atiende ${chat.assigneeName}` : 'Sigue sin asignar',
          link: `/bandeja?c=${id}`,
        });
      }
      return chat;
    });
    if (changed) done.push(changed);
  }
  return done;
}

async function reassignIfNeeded(tenant: Tenant, chat: Conversation): Promise<boolean> {
  const policy = (await getTeams(tenant.id)).get(chat.teamId)?.assignment;
  if (!policy?.reassignOnBreach || !chat.assigneeId) return false;
  if (chat.reassignments >= policy.maxReassignments) return false;
  const result = await autoAssign(tenant.id, chat.id, {
    replace: true,
    excludeIds: [chat.assigneeId],
    reasonPrefix: 'Se venció el SLA',
  });
  return result.id !== null && result.id !== chat.assigneeId;
}

async function warnSoon(tenant: Tenant): Promise<number> {
  const refs = tenantRefs(tenant.id);
  const soon = await runQuery<Conversation>(tenant.id, slaToWarn(Date.now(), BATCH));
  let count = 0;
  for (const { id } of soon) {
    const ok = await db().runTransaction(async (tx) => {
      const ref = refs.conversations.doc(id);
      const chat = read<Conversation>(await tx.get(ref));
      if (!chat || chat.status !== 'abierta' || chat.sla.alert !== 'pendiente') return false;
      tx.update(ref, { 'sla.alert': 'aviso' });
      if (chat.assigneeId) {
        notify(tx, tenant.id, chat.assigneeId, {
          type: 'sla_aviso',
          title: `Por vencer: ${chat.contact.name}`,
          body: chat.last.text,
          link: `/bandeja?c=${id}`,
        });
      }
      return true;
    });
    if (ok) count++;
  }
  return count;
}

async function distributeQueue(tenant: Tenant, fresh: number): Promise<number> {
  const teams = await getTeams(tenant.id);
  const queue = await runQuery<Conversation>(tenant.id, queueToDistribute(BATCH));
  let count = 0;
  // Si un equipo ya no tiene a nadie disponible, no se insiste con el resto de su cola.
  const full = new Set<string>();
  const now = Date.now();
  for (const chat of queue) {
    if (chat.updatedAt > now - fresh) continue;
    const strategy = teams.get(chat.teamId)?.assignment.strategy;
    if (!strategy || strategy === 'manual') continue;
    const key = [chat.teamId, chat.skill, chat.memberIds.join(), chat.releasedBy.join()].join('/');
    if (full.has(key)) continue;
    if ((await autoAssign(tenant.id, chat.id)).id) count++;
    else full.add(key);
  }
  return count;
}

async function remindTasks(tenant: Tenant): Promise<number> {
  const due = await runQuery<Task>(tenant.id, tasksToRemind(Date.now(), 200));
  if (due.length === 0) return 0;
  const refs = tenantRefs(tenant.id);
  const batch = db().batch();
  for (const task of due) {
    batch.update(refs.tasks.doc(task.id), { reminded: true });
    if (task.done) continue;
    notify(batch, tenant.id, task.assigneeId, {
      type: 'tarea',
      title: task.title,
      body: task.leadName ? `Con ${task.leadName}` : 'Recordatorio de tarea',
      link: '/tareas',
    });
  }
  await batch.commit();
  return due.length;
}

/** Marca actividad. Solo escribe con la frecuencia que la asignación necesita. */
export async function touchPresence(tenant: Tenant, member: Member): Promise<void> {
  const teams = await getTeams(tenant.id);
  const needed = member.teamIds.some((id) => teams.get(id)?.assignment.requireOnline);
  const every = (needed ? 4 : 30) * MINUTE;
  const now = Date.now();
  if (member.lastSeenAt && now - member.lastSeenAt < every) return;
  await tenantRefs(tenant.id).members.doc(member.id).update({ lastSeenAt: now });
}

/** Chats abiertos de cada persona, contados de nuevo: de esto depende el reparto por carga. */
export async function recountOpenChats(tenantId: string): Promise<void> {
  const refs = tenantRefs(tenantId);
  const members = (await refs.members.get()).docs.map((d) => read<Member>(d)!);
  await Promise.all(
    members.map(async (m) => {
      const mine = refs.conversations.where('status', '==', 'abierta').where('assigneeId', '==', m.id);
      const { count } = (await mine.count().get()).data();
      if (count !== m.openCount) await refs.members.doc(m.id).update({ openCount: count });
    }),
  );
}

/** Una vez al día: corrige contadores que se hayan desviado y limpia avisos viejos. */
export async function dailyMaintenance(tenant: Tenant): Promise<void> {
  const refs = tenantRefs(tenant.id);
  await recountOpenChats(tenant.id);
  const old = await refs.notifications
    .where('at', '<', Date.now() - 45 * 24 * 60 * MINUTE)
    .limit(400)
    .get();
  if (!old.empty) {
    const batch = db().batch();
    for (const d of old.docs) batch.delete(d.ref);
    await batch.commit();
  }
}
