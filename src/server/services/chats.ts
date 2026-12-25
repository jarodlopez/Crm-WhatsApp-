import 'server-only';
import { FieldValue } from 'firebase-admin/firestore';
import { canReply, canSeeConversation } from '@/shared/permissions';
import { leadSearch } from '@/shared/queries';
import { onClose, startSla } from '@/shared/sla';
import { stat } from '@/shared/stats';
import { matchesWords, parseQuery } from '@/shared/text';
import type { Conversation, Lead, Member, Message, Tenant } from '@/shared/types';
import { adapterFor, contextFor } from '../channels';
import { defer } from '../defer';
import { conflict, forbidden, invalid, notFound } from '../errors';
import { db } from '../firebase';
import { runQuery } from '../query';
import { calendarOf, getChannel, getTeam, read, tenantRefs } from '../refs';
import { addTimeline, recordStats, type ActorInfo } from '../writers';
import { addEvent, eventMessage } from './assign';

/** Acciones sobre un chat que no envían mensajes al cliente. */

async function visible(
  tx: FirebaseFirestore.Transaction,
  tenantId: string,
  member: Member,
  id: string,
): Promise<Conversation> {
  const chat = read<Conversation>(await tx.get(tenantRefs(tenantId).conversations.doc(id)));
  if (!chat || !canSeeConversation(member, chat)) throw notFound('El chat');
  return chat;
}

export async function addNote(
  tenant: Tenant,
  member: Member,
  conversationId: string,
  input: { id: string; text: string },
  actor: ActorInfo,
): Promise<void> {
  const refs = tenantRefs(tenant.id);
  await db().runTransaction(async (tx) => {
    const chat = await visible(tx, tenant.id, member, conversationId);
    const now = Date.now();
    tx.set(refs.conversations.doc(chat.id).collection('messages').doc(input.id), {
      ...eventMessage(input.id, input.text, now, actor),
      direction: 'nota',
      auto: false,
    });
    tx.update(refs.conversations.doc(chat.id), { updatedAt: now });
  });
}

/** Marca leído para el equipo y, si el canal lo permite, para el cliente. */
export async function markRead(tenant: Tenant, member: Member, conversationId: string): Promise<void> {
  const chatRef = tenantRefs(tenant.id).conversations.doc(conversationId);
  const chat = read<Conversation>(await chatRef.get());
  if (!chat || !canSeeConversation(member, chat)) throw notFound('El chat');
  // Mirar un chat ajeno o en cola no lo da por leído.
  if (chat.unread === 0 || chat.assigneeId !== member.id) return;
  await chatRef.update({ unread: 0 });
  defer(async () => {
    const channel = await getChannel(tenant.id, chat.channelId);
    if (!channel?.active) return;
    const last = await chatRef
      .collection('messages')
      .orderBy('at', 'desc')
      .limit(10)
      .get();
    const inbound = last.docs.map((d) => read<Message>(d)!).find((m) => m.direction === 'entrante');
    if (inbound?.externalId) {
      await adapterFor(channel.kind).markRead(await contextFor(tenant.id, channel), inbound.externalId);
    }
  });
}

export async function closeChat(
  tenant: Tenant,
  member: Member,
  conversationId: string,
  reason: string,
  actor: ActorInfo,
): Promise<void> {
  const refs = tenantRefs(tenant.id);
  await db().runTransaction(async (tx) => {
    const chat = await visible(tx, tenant.id, member, conversationId);
    if (!canReply(member, chat)) throw forbidden('Tomá el chat antes de cerrarlo');
    if (chat.status !== 'abierta') throw conflict('cerrado', 'El chat ya está cerrado');
    const team = await getTeam(tenant.id, chat.teamId);
    const now = Date.now();
    const { state, metric } = onClose(chat.sla, now, team.sla, calendarOf(tenant));
    // Lo que se cierra sin responsable cuenta para quien lo cerró.
    const agent = chat.assigneeId ?? member.id;
    tx.update(refs.conversations.doc(chat.id), {
      status: 'cerrada',
      sla: state,
      unread: 0,
      assigneeId: agent,
      assigneeName: chat.assigneeName ?? member.name,
      closedAt: now,
      closedBy: member.id,
      closeReason: reason,
      updatedAt: now,
    });
    if (chat.assigneeId) {
      tx.update(refs.members.doc(chat.assigneeId), { openCount: FieldValue.increment(-1) });
    } else {
      tx.update(refs.leads.doc(chat.leadId), { ownerId: agent, ownerName: member.name });
    }
    const text = reason ? `Cerró el chat: ${reason}` : 'Cerró el chat';
    addEvent(tx, tenant.id, chat.id, `${actor.name} ${text.toLowerCase()}`, now, actor);
    addTimeline(tx, tenant.id, chat.leadId, 'conversacion', text, actor, now);
    recordStats(tx, tenant, chat.teamId, now, stat.closed(agent), stat.metric(metric, agent));
  });
}

export async function reopenChat(
  tenant: Tenant,
  member: Member,
  conversationId: string,
  actor: ActorInfo,
): Promise<void> {
  const refs = tenantRefs(tenant.id);
  await db().runTransaction(async (tx) => {
    const chat = await visible(tx, tenant.id, member, conversationId);
    if (chat.status === 'abierta') return;
    if (chat.status === 'latente') throw invalid('El cliente todavía no respondió');
    const team = await getTeam(tenant.id, chat.teamId);
    const now = Date.now();
    tx.update(refs.conversations.doc(chat.id), {
      status: 'abierta',
      assigneeId: member.id,
      assigneeName: member.name,
      assignedAt: now,
      lastAssigneeId: chat.assigneeId,
      releasedBy: [],
      openedAt: now,
      closedAt: null,
      closedBy: null,
      closeReason: null,
      cycle: FieldValue.increment(1),
      reassignments: 0,
      sla: startSla(now, team.sla, calendarOf(tenant)),
      lastMessageAt: now,
      updatedAt: now,
    });
    tx.update(refs.members.doc(member.id), {
      openCount: FieldValue.increment(1),
      lastAssignedAt: now,
    });
    tx.update(refs.leads.doc(chat.leadId), { ownerId: member.id, ownerName: member.name });
    addEvent(tx, tenant.id, chat.id, `${actor.name} reabrió el chat`, now, actor);
    recordStats(tx, tenant, chat.teamId, now, stat.opened(true), stat.assigned(member.id));
  });
}

export async function updateChat(
  tenant: Tenant,
  member: Member,
  conversationId: string,
  changes: { tagIds?: string[]; priority?: Conversation['priority'] },
): Promise<void> {
  const refs = tenantRefs(tenant.id);
  if (changes.tagIds?.some((id) => !tenant.tags.some((t) => t.id === id))) {
    throw invalid('Una de las etiquetas ya no existe');
  }
  await db().runTransaction(async (tx) => {
    const chat = await visible(tx, tenant.id, member, conversationId);
    tx.update(refs.conversations.doc(chat.id), { ...changes, updatedAt: Date.now() });
  });
}

/** Busca por nombre, teléfono o correo, siempre dentro de lo que la persona puede ver. */
export async function searchChats(
  tenant: Tenant,
  member: Member,
  q: string,
): Promise<{ chats: Conversation[] }> {
  const { token, words } = parseQuery(q);
  if (!token) return { chats: [] };
  const leads = (await runQuery<Lead>(tenant.id, leadSearch(token, 60))).filter((l) =>
    matchesWords(`${l.name} ${l.username ?? ''} ${l.phone ?? ''} ${l.email}`, words),
  );
  if (leads.length === 0) return { chats: [] };
  const refs = tenantRefs(tenant.id);
  const groups: string[][] = [];
  for (let i = 0; i < leads.length; i += 30) groups.push(leads.slice(i, i + 30).map((l) => l.id));
  const snaps = await Promise.all(
    groups.map((ids) => refs.conversations.where('leadId', 'in', ids).limit(60).get()),
  );
  const chats = snaps
    .flatMap((s) => s.docs.map((d) => read<Conversation>(d)!))
    .filter((c) => c.status !== 'latente' && canSeeConversation(member, c))
    .sort((a, b) => b.lastMessageAt - a.lastMessageAt)
    .slice(0, 40);
  return { chats };
}
