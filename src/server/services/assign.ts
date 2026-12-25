import 'server-only';
import { FieldValue, type Transaction } from 'firebase-admin/firestore';
import { chooseAssignee } from '@/shared/assignment';
import { canReply, canSeeConversation } from '@/shared/permissions';
import { openChatsOfLead } from '@/shared/queries';
import { rebase } from '@/shared/sla';
import { stat } from '@/shared/stats';
import { truncate } from '@/shared/text';
import type { Conversation, Member, Message, Team, Tenant } from '@/shared/types';
import { conflict, forbidden, invalid, notFound } from '../errors';
import { db } from '../firebase';
import { buildQuery } from '../query';
import { calendarOf, getTeam, getTeams, getTenant, read, tenantRefs } from '../refs';
import { addTimeline, audit, notify, recordStats, SYSTEM, type ActorInfo } from '../writers';

/** Quién atiende cada chat. Ficha y conversaciones abiertas cambian siempre juntas. */

export function eventMessage(id: string, text: string, at: number, actor: ActorInfo): Message {
  return {
    id,
    direction: 'evento',
    type: 'texto',
    text,
    media: null,
    location: null,
    template: null,
    replyTo: null,
    ad: null,
    authorId: actor.role === 'sistema' ? null : actor.id,
    authorName: actor.name,
    auto: true,
    status: null,
    statusAt: {},
    error: null,
    externalId: null,
    campaignId: null,
    reaction: null,
    at,
  };
}

export function addEvent(
  tx: Transaction,
  tenantId: string,
  conversationId: string,
  text: string,
  at: number,
  actor: ActorInfo,
): void {
  const ref = tenantRefs(tenantId).conversations.doc(conversationId).collection('messages').doc();
  tx.set(ref, eventMessage(ref.id, text, at, actor));
}

interface Move {
  tenant: Tenant;
  chat: Conversation;
  /** Otras conversaciones abiertas de la misma persona */
  siblings: Conversation[];
  to: { id: string; name: string } | null;
  team: Team;
  teams: Map<string, Team>;
  reason: string;
  note?: string;
  actor: ActorInfo;
  automatic: boolean;
  /** Motivo por el que cuenta como reasignación automática */
  countAsReassignment?: boolean;
}

/** Escribe el cambio completo. Las lecturas ya se hicieron en la transacción. */
export function writeMove(tx: Transaction, move: Move, at: number): void {
  const { tenant, chat, siblings, to, team, teams, reason, note = '', actor } = move;
  const refs = tenantRefs(tenant.id);
  const calendar = calendarOf(tenant);
  const chats = [chat, ...siblings.filter((s) => s.id !== chat.id)];
  const load = new Map<string, number>();
  const add = (id: string | null, n: number) => {
    if (id) load.set(id, (load.get(id) ?? 0) + n);
  };

  for (const c of chats) {
    const changesOwner = c.assigneeId !== (to?.id ?? null);
    if (changesOwner) {
      add(c.assigneeId, -1);
      add(to?.id ?? null, 1);
    }
    tx.update(refs.conversations.doc(c.id), {
      teamId: team.id,
      assigneeId: to?.id ?? null,
      assigneeName: to?.name ?? null,
      assignedAt: to ? at : null,
      updatedAt: at,
      ...(changesOwner && c.assigneeId
        ? to
          ? { lastAssigneeId: c.assigneeId }
          : { lastAssigneeId: null, releasedBy: FieldValue.arrayUnion(c.assigneeId) }
        : {}),
      ...(c.teamId !== team.id && teams.has(team.id) ? { sla: rebase(c.sla, team.sla, calendar) } : {}),
      ...(move.countAsReassignment ? { reassignments: FieldValue.increment(1) } : {}),
    });
  }
  tx.update(refs.leads.doc(chat.leadId), {
    ownerId: to?.id ?? null,
    ownerName: to?.name ?? null,
    teamId: team.id,
    updatedAt: at,
  });
  for (const [id, n] of load) {
    if (n === 0) continue;
    tx.update(refs.members.doc(id), {
      openCount: FieldValue.increment(n),
      ...(id === to?.id ? { lastAssignedAt: at } : {}),
    });
  }

  tx.set(refs.conversations.doc(chat.id).collection('assignments').doc(), {
    conversationId: chat.id,
    leadId: chat.leadId,
    fromId: chat.assigneeId,
    fromName: chat.assigneeName,
    toId: to?.id ?? null,
    toName: to?.name ?? null,
    teamId: team.id,
    reason,
    note,
    actorId: actor.role === 'sistema' ? null : actor.id,
    actorName: actor.name,
    at,
  });

  const target = to ? to.name : `la cola de ${team.name}`;
  const verb = chat.assigneeId ? 'Pasó a' : 'Asignado a';
  addEvent(tx, tenant.id, chat.id, `${verb} ${target} · ${reason}`, at, actor);
  if (note) {
    const ref = refs.conversations.doc(chat.id).collection('messages').doc();
    tx.set(ref, { ...eventMessage(ref.id, note, at + 1, actor), direction: 'nota', auto: false });
  }
  addTimeline(tx, tenant.id, chat.leadId, 'asignacion', `${verb} ${target}. ${reason}`, actor, at);
  if (to) {
    recordStats(tx, tenant, team.id, at, stat.assigned(to.id));
    if (to.id !== actor.id) {
      notify(
        tx,
        tenant.id,
        to.id,
        {
          type: 'asignacion',
          title: `Nuevo chat: ${chat.contact.name}`,
          body: note ? `${actor.name}: ${truncate(note, 80)}` : truncate(chat.last.text, 80) || reason,
          link: `/bandeja?c=${chat.id}`,
        },
        at,
      );
    }
  }
}

export async function readSiblings(
  tx: Transaction,
  tenantId: string,
  leadId: string,
): Promise<Conversation[]> {
  const snap = await tx.get(buildQuery(tenantId, openChatsOfLead(leadId)));
  return snap.docs.map((d) => ({ ...d.data(), id: d.id }) as Conversation);
}

export interface AutoAssignOptions {
  /** Quita el chat a su responsable actual (SLA vencido) */
  replace?: boolean;
  excludeIds?: string[];
  reasonPrefix?: string;
}

/** Reparte según la estrategia del equipo. Devuelve a quién le tocó, o null si sigue en cola. */
export async function autoAssign(
  tenantId: string,
  conversationId: string,
  options: AutoAssignOptions = {},
): Promise<{ id: string | null; reason: string }> {
  const [tenant, teams] = await Promise.all([getTenant(tenantId), getTeams(tenantId)]);
  const refs = tenantRefs(tenantId);
  return db().runTransaction(async (tx) => {
    const chat = read<Conversation>(await tx.get(refs.conversations.doc(conversationId)));
    if (!chat || chat.status !== 'abierta') return { id: null, reason: 'El chat ya no está abierto' };
    if (chat.assigneeId && !options.replace) return { id: chat.assigneeId, reason: 'Ya tiene responsable' };

    const [teamSnap, memberSnap, siblings] = await Promise.all([
      tx.get(refs.teams.doc(chat.teamId)),
      tx.get(refs.members.where('teamIds', 'array-contains', chat.teamId)),
      readSiblings(tx, tenantId, chat.leadId),
    ]);
    const team = read<Team>(teamSnap);
    if (!team) return { id: null, reason: 'El equipo ya no existe' };
    const members = memberSnap.docs.map((d) => read<Member>(d)!);

    const choice = chooseAssignee({
      teamId: team.id,
      policy: team.assignment,
      members,
      calendar: calendarOf(tenant),
      now: Date.now(),
      cursor: team.cursor,
      skill: chat.skill,
      onlyIds: chat.memberIds,
      previousId: options.replace ? null : chat.lastAssigneeId,
      excludeIds: [...(options.excludeIds ?? []), ...chat.releasedBy],
    });
    if (!choice.id) return { id: null, reason: choice.reason };

    writeMove(
      tx,
      {
        tenant,
        chat,
        siblings,
        to: { id: choice.id, name: choice.name! },
        team,
        teams,
        reason: options.reasonPrefix ? `${options.reasonPrefix}. ${choice.reason}` : choice.reason,
        actor: SYSTEM,
        automatic: true,
        countAsReassignment: options.replace,
      },
      Date.now(),
    );
    if (choice.cursor !== team.cursor) tx.update(refs.teams.doc(team.id), { cursor: choice.cursor });
    return { id: choice.id, reason: choice.reason };
  });
}

/** El asesor toma un chat de la cola. Si dos lo intentan a la vez, gana el primero. */
export async function takeChat(tenant: Tenant, member: Member, conversationId: string, actor: ActorInfo) {
  const teams = await getTeams(tenant.id);
  const refs = tenantRefs(tenant.id);
  await db().runTransaction(async (tx) => {
    const chat = read<Conversation>(await tx.get(refs.conversations.doc(conversationId)));
    // Primero el conflicto: quien llegó tarde ya no tiene acceso, pero merece saber por qué.
    if (chat && chat.assigneeId && chat.assigneeId !== member.id && member.teamIds.includes(chat.teamId)) {
      throw conflict('ya_tomado', `${chat.assigneeName ?? 'Otra persona'} ya tomó este chat`);
    }
    if (!chat || !canSeeConversation(member, chat)) throw notFound('El chat');
    if (chat.assigneeId === member.id) return;
    const siblings = await readSiblings(tx, tenant.id, chat.leadId);
    writeMove(
      tx,
      {
        tenant,
        chat,
        siblings,
        to: { id: member.id, name: member.name },
        team: teams.get(chat.teamId) ?? (await getTeam(tenant.id, chat.teamId)),
        teams,
        reason: 'Lo tomó de la cola',
        actor,
        automatic: false,
      },
      Date.now(),
    );
  });
}

export interface AssignRequest {
  memberId: string | null;
  teamId: string | null;
  note: string;
}

/** Asignar, reasignar o transferir a mano. Sin persona, va a la cola del equipo. */
export async function assignChat(
  tenant: Tenant,
  member: Member,
  conversationId: string,
  request: AssignRequest,
  actor: ActorInfo,
): Promise<{ id: string | null; name: string | null }> {
  const teams = await getTeams(tenant.id);
  const refs = tenantRefs(tenant.id);

  const toQueue = await db().runTransaction(async (tx) => {
    const chat = read<Conversation>(await tx.get(refs.conversations.doc(conversationId)));
    if (!chat || !canSeeConversation(member, chat)) throw notFound('El chat');
    if (chat.status !== 'abierta') throw conflict('cerrado', 'El chat está cerrado. Reabrilo primero');
    if (member.role === 'asesor') {
      if (!canReply(member, chat)) throw forbidden('Solo podés transferir los chats que atendés');
      if (!request.note) throw invalid('Escribí una nota para quien recibe el chat');
    }

    let target: Member | null = null;
    if (request.memberId) {
      target = read<Member>(await tx.get(refs.members.doc(request.memberId)));
      if (!target || !target.active || target.role === 'lectura') {
        throw invalid('Esa persona no puede atender chats');
      }
      if (target.id === chat.assigneeId) throw invalid(`${target.name} ya atiende este chat`);
    }
    const teamId =
      request.teamId ??
      (target && !target.teamIds.includes(chat.teamId) ? target.teamIds[0] : undefined) ??
      chat.teamId;
    const team = teams.get(teamId);
    if (!team) throw invalid('Ese equipo ya no existe');

    const siblings = await readSiblings(tx, tenant.id, chat.leadId);
    const now = Date.now();
    writeMove(
      tx,
      {
        tenant,
        chat,
        siblings,
        to: target ? { id: target.id, name: target.name } : null,
        team,
        teams,
        reason: `${chat.assigneeId ? 'Transferido' : 'Asignado'} por ${actor.name}`,
        note: request.note,
        actor,
        automatic: false,
      },
      now,
    );
    audit(tx, tenant.id, actor, {
      action: 'asignar',
      entity: 'conversacion',
      entityId: chat.id,
      summary: `${chat.contact.name}: de ${chat.assigneeName ?? 'la cola'} a ${target?.name ?? `la cola de ${team.name}`}`,
    });
    return target === null;
  });

  if (!toQueue) return { id: request.memberId, name: null };
  // A la cola de un equipo: se reparte de inmediato, a alguien distinto de quien lo soltó.
  const result = await autoAssign(tenant.id, conversationId);
  return { id: result.id, name: null };
}
