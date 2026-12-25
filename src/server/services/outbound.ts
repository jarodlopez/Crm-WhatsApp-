import 'server-only';
import { FieldValue, type Transaction } from 'firebase-admin/firestore';
import { canReply, canSeeConversation } from '@/shared/permissions';
import { onAgentReply, startSla } from '@/shared/sla';
import { stat } from '@/shared/stats';
import { fillIndexes, templateIndexes, truncate } from '@/shared/text';
import { zoned } from '@/shared/time';
import type {
  Channel,
  Conversation,
  DeliveryStatus,
  Lead,
  MediaRef,
  Member,
  Message,
  MessageTemplate,
  MessageType,
  Tenant,
} from '@/shared/types';
import { adapterFor, contextFor } from '../channels';
import type { OutboundContent, SendOutcome } from '../channels/types';
import { conflict, forbidden, invalid, notFound } from '../errors';
import { db } from '../firebase';
import { calendarOf, getChannel, getTeam, read, tenantRefs } from '../refs';
import { recordStats, type ActorInfo } from '../writers';
import { addEvent } from './assign';
import { buildConversation, emptyMessage, lastOf } from './chat-doc';
import { findPerson, identityIds } from './lead-doc';
import { loadMedia, readMedia } from './media';

/**
 * Envío en tres pasos: se guarda "en cola", se manda por el canal y se registra
 * el resultado. El ID lo pone el navegador, así un doble clic no duplica.
 */

export const RANK: Record<DeliveryStatus, number> = {
  en_cola: 0,
  enviado: 1,
  entregado: 2,
  leido: 3,
  fallido: 4,
};

/** Un envío sin respuesta del canal después de este tiempo se puede reintentar. */
export const STUCK_MS = 120_000;

const MEDIA_KIND: Partial<Record<MessageType, 'imagen' | 'audio' | 'video' | 'documento'>> = {
  imagen: 'imagen',
  audio: 'audio',
  video: 'video',
  documento: 'documento',
};

async function contentOf(tenantId: string, m: Message): Promise<OutboundContent> {
  if (m.template) {
    const template = read<MessageTemplate>(
      await tenantRefs(tenantId).templates.doc(m.template.id).get(),
    );
    if (!template) throw invalid('La plantilla ya no existe');
    return { kind: 'plantilla', template, values: m.template.values };
  }
  const type = MEDIA_KIND[m.type];
  if (m.media && type) {
    const { media } = m;
    return {
      kind: 'archivo',
      type,
      mime: media.mime,
      name: media.name,
      caption: m.text,
      load: () => loadMedia(tenantId, media),
    };
  }
  return { kind: 'texto', text: m.text };
}

/** Pasos dos y tres. Nunca lanza por un rechazo del canal: queda en el mensaje. */
export async function deliver(
  tenant: Tenant,
  channel: Channel,
  chat: Pick<Conversation, 'id' | 'contact'>,
  message: Message,
): Promise<SendOutcome> {
  let outcome: SendOutcome;
  try {
    const replyTo = message.replyTo
      ? ((
          await tenantRefs(tenant.id)
            .conversations.doc(chat.id)
            .collection('messages')
            .doc(message.replyTo.id)
            .get()
        ).data()?.externalId as string | undefined)
      : undefined;
    outcome = await adapterFor(channel.kind).send(await contextFor(tenant.id, channel), {
      to: { phone: chat.contact.phone, userId: chat.contact.userId },
      content: await contentOf(tenant.id, message),
      replyToExternalId: replyTo ?? null,
      ref: [chat.id, message.id, message.campaignId].filter(Boolean).join(':'),
    });
  } catch (error) {
    // Falla nuestra o de red: no hay certeza de rechazo, así que se puede reintentar.
    console.error('Envío:', error instanceof Error ? error.message : error);
    outcome = {
      ok: false,
      error: {
        code: null,
        message: error instanceof Error && error.name === 'ApiError' ? error.message : 'No se pudo conectar con el canal',
        retryable: true,
      },
      pause: false,
      optOut: false,
    };
  }
  await settle(tenant, chat.id, message.id, outcome);
  return outcome;
}

/** Registra el resultado. El SLA se cumple solo si el mensaje salió de verdad. */
async function settle(
  tenant: Tenant,
  conversationId: string,
  messageId: string,
  outcome: SendOutcome,
): Promise<void> {
  const refs = tenantRefs(tenant.id);
  const chatRef = refs.conversations.doc(conversationId);
  const messageRef = chatRef.collection('messages').doc(messageId);
  await db().runTransaction(async (tx) => {
    const [chatSnap, messageSnap] = await tx.getAll(chatRef, messageRef);
    const chat = read<Conversation>(chatSnap!);
    const message = read<Message>(messageSnap!);
    if (!chat || !message) return;
    const now = Date.now();
    const isLast = chat.last.messageId === message.id;

    if (!outcome.ok) {
      tx.update(messageRef, {
        status: 'fallido',
        error: outcome.error,
        'statusAt.fallido': now,
      });
      if (isLast) tx.update(chatRef, { 'last.status': 'fallido' });
      return;
    }

    // El aviso de "entregado" puede llegar antes que esta escritura.
    const advanced = message.status !== null && RANK[message.status] >= 1 && message.status !== 'fallido';
    tx.update(messageRef, {
      externalId: outcome.externalId,
      error: null,
      'statusAt.enviado': message.statusAt.enviado ?? now,
      ...(advanced ? {} : { status: 'enviado' }),
    });
    const changes: Record<string, unknown> = {};
    if (isLast && !advanced) changes['last.status'] = 'enviado';

    if (message.authorId && !message.auto) {
      const team = await getTeam(tenant.id, chat.teamId);
      const { state, metric } = onAgentReply(chat.sla, now, team.sla, calendarOf(tenant));
      changes.sla = state;
      changes.unread = 0;
      recordStats(
        tx,
        tenant,
        chat.teamId,
        now,
        stat.outgoing(zoned(now, tenant.timezone).hour, message.authorId),
        metric && stat.metric(metric, message.authorId),
      );
      tx.update(refs.leads.doc(chat.leadId), { lastActivityAt: now });
    }
    if (Object.keys(changes).length > 0) tx.update(chatRef, { ...changes, updatedAt: now });
  });
}

function assertCanWrite(member: Member, chat: Conversation | null): asserts chat is Conversation {
  if (!chat || !canSeeConversation(member, chat)) throw notFound('El chat');
  if (!canReply(member, chat)) throw forbidden('Tomá el chat antes de responder');
}

async function usableChannel(tenantId: string, channelId: string): Promise<Channel> {
  const channel = await getChannel(tenantId, channelId);
  if (!channel || !channel.active) throw conflict('canal_inactivo', 'Este número está desactivado');
  return channel;
}

export function assertWindow(chat: Pick<Conversation, 'windowExpiresAt'>, now: number): void {
  if (!chat.windowExpiresAt || chat.windowExpiresAt <= now) {
    throw conflict(
      'ventana_cerrada',
      'Pasaron más de 24 horas desde el último mensaje del cliente. Enviá una plantilla aprobada',
    );
  }
}

/** Guarda el mensaje "en cola" si es nuevo. Devuelve false si ya existía. */
function queueMessage(
  tx: Transaction,
  tenantId: string,
  chat: Conversation,
  message: Message,
  existing: Message | null,
): boolean {
  if (existing) return false;
  const chatRef = tenantRefs(tenantId).conversations.doc(chat.id);
  tx.set(chatRef.collection('messages').doc(message.id), message);
  tx.update(chatRef, {
    last: lastOf(message),
    lastMessageAt: message.at,
    updatedAt: message.at,
  });
  return true;
}

export interface ReplyInput {
  id: string;
  text: string;
  mediaId: string | null;
  replyTo: string | null;
  quickReplyId: string | null;
}

export async function sendReply(
  tenant: Tenant,
  member: Member,
  conversationId: string,
  input: ReplyInput,
): Promise<{ id: string; status: DeliveryStatus | null }> {
  const refs = tenantRefs(tenant.id);
  const chatRef = refs.conversations.doc(conversationId);
  let media: MediaRef | null = null;
  if (input.mediaId) media = (await readMedia(tenant.id, input.mediaId, member)).ref;

  const prepared = await db().runTransaction(async (tx) => {
    const [chatSnap, messageSnap] = await tx.getAll(
      chatRef,
      chatRef.collection('messages').doc(input.id),
    );
    const chat = read<Conversation>(chatSnap!);
    assertCanWrite(member, chat);
    if (chat.status !== 'abierta') throw conflict('cerrado', 'El chat está cerrado. Reabrilo primero');
    const now = Date.now();
    assertWindow(chat, now);
    // Antes de guardar: si no, el mensaje quedaría "en cola" para siempre.
    const channel = await usableChannel(tenant.id, chat.channelId);
    const quoted = input.replyTo
      ? read<Message>(await tx.get(chatRef.collection('messages').doc(input.replyTo)))
      : null;

    const message: Message = {
      ...emptyMessage(input.id, now),
      type: media ? mediaType(media.mime) : 'texto',
      text: input.text,
      media,
      replyTo: quoted ? { id: quoted.id, text: truncate(quoted.text || quoted.type, 120) } : null,
      authorId: member.id,
      authorName: member.name,
      status: 'en_cola',
    };
    const created = queueMessage(tx, tenant.id, chat, message, read<Message>(messageSnap!));
    if (created && input.quickReplyId) {
      tx.set(
        refs.quickReplies.doc(input.quickReplyId),
        { uses: FieldValue.increment(1) },
        { merge: true },
      );
    }
    if (created && input.mediaId) {
      tx.update(refs.media.doc(input.mediaId), { conversationId });
    }
    return { chat, message, created, channel };
  });
  if (!prepared.created) return { id: input.id, status: 'en_cola' };
  const outcome = await deliver(tenant, prepared.channel, prepared.chat, prepared.message);
  return { id: input.id, status: outcome.ok ? 'enviado' : 'fallido' };
}

export function mediaType(mime: string): 'imagen' | 'audio' | 'video' | 'documento' {
  if (mime === 'image/jpeg' || mime === 'image/png') return 'imagen';
  if (mime.startsWith('audio/')) return 'audio';
  if (mime.startsWith('video/')) return 'video';
  return 'documento';
}

/** Comprueba plantilla y variables, y devuelve el texto ya armado. */
export function renderTemplate(template: MessageTemplate | null, values: string[]): {
  template: MessageTemplate;
  text: string;
} {
  if (!template) throw notFound('La plantilla');
  if (template.status !== 'aprobada') throw invalid('Solo se pueden enviar plantillas aprobadas');
  const needed = templateIndexes(template.body).length;
  const given = values.slice(0, needed);
  if (given.length < needed || given.some((v) => !v.trim())) {
    throw invalid('Completá todos los datos de la plantilla');
  }
  const text = [template.header, fillIndexes(template.body, given), template.footer]
    .filter(Boolean)
    .join('\n\n');
  return { template, text };
}

export function templateMessage(
  id: string,
  at: number,
  template: MessageTemplate,
  values: string[],
  text: string,
): Message {
  return {
    ...emptyMessage(id, at),
    type: 'plantilla',
    text,
    template: { id: template.id, name: template.name, values, buttons: template.buttons },
    status: 'en_cola',
  };
}

export async function sendTemplateReply(
  tenant: Tenant,
  member: Member,
  conversationId: string,
  input: { id: string; templateId: string; variables: string[] },
): Promise<{ id: string; status: DeliveryStatus | null }> {
  const refs = tenantRefs(tenant.id);
  const chatRef = refs.conversations.doc(conversationId);
  const { template, text } = renderTemplate(
    read<MessageTemplate>(await refs.templates.doc(input.templateId).get()),
    input.variables,
  );
  const prepared = await db().runTransaction(async (tx) => {
    const [chatSnap, messageSnap] = await tx.getAll(
      chatRef,
      chatRef.collection('messages').doc(input.id),
    );
    const chat = read<Conversation>(chatSnap!);
    assertCanWrite(member, chat);
    if (chat.status !== 'abierta') throw conflict('cerrado', 'El chat está cerrado. Reabrilo primero');
    const channel = await usableChannel(tenant.id, chat.channelId);
    if (template.channelId !== channel.id) throw invalid('Esa plantilla es de otro número');
    const message: Message = {
      ...templateMessage(input.id, Date.now(), template, input.variables, text),
      authorId: member.id,
      authorName: member.name,
    };
    const created = queueMessage(tx, tenant.id, chat, message, read<Message>(messageSnap!));
    return { chat, message, created, channel };
  });
  if (!prepared.created) return { id: input.id, status: 'en_cola' };
  const outcome = await deliver(tenant, prepared.channel, prepared.chat, prepared.message);
  return { id: input.id, status: outcome.ok ? 'enviado' : 'fallido' };
}

export async function retryMessage(
  tenant: Tenant,
  member: Member,
  conversationId: string,
  messageId: string,
): Promise<{ id: string; status: DeliveryStatus | null }> {
  const chatRef = tenantRefs(tenant.id).conversations.doc(conversationId);
  const messageRef = chatRef.collection('messages').doc(messageId);
  const { chat, message, channel } = await db().runTransaction(async (tx) => {
    const [chatSnap, messageSnap] = await tx.getAll(chatRef, messageRef);
    const found = read<Conversation>(chatSnap!);
    assertCanWrite(member, found);
    const usable = await usableChannel(tenant.id, found.channelId);
    const m = read<Message>(messageSnap!);
    if (!m || m.direction !== 'saliente') throw notFound('El mensaje');
    const now = Date.now();
    const stuck = m.status === 'en_cola' && now - (m.statusAt.en_cola ?? m.at) > STUCK_MS;
    if (m.status !== 'fallido' && !stuck) throw conflict('ya_enviado', 'Ese mensaje ya se envió');
    if (!m.template) assertWindow(found, now);
    tx.update(messageRef, { status: 'en_cola', error: null, 'statusAt.en_cola': now });
    if (found.last.messageId === m.id) tx.update(chatRef, { 'last.status': 'en_cola' });
    return { chat: found, message: m, channel: usable };
  });
  const outcome = await deliver(tenant, channel, chat, message);
  return { id: messageId, status: outcome.ok ? 'enviado' : 'fallido' };
}

/** Mensaje automático (baja, alta). No cuenta como atención ni detiene el SLA. */
export async function sendAuto(tenant: Tenant, conversationId: string, text: string): Promise<void> {
  if (!text) return;
  const refs = tenantRefs(tenant.id);
  const chatRef = refs.conversations.doc(conversationId);
  const chat = read<Conversation>(await chatRef.get());
  if (!chat) return;
  const channel = await getChannel(tenant.id, chat.channelId);
  if (!channel) return;
  const ref = chatRef.collection('messages').doc();
  const message: Message = {
    ...emptyMessage(ref.id, Date.now()),
    text,
    auto: true,
    authorName: tenant.name,
    status: 'en_cola',
  };
  const batch = db().batch();
  batch.set(ref, message);
  batch.update(chatRef, { last: lastOf(message), lastMessageAt: message.at });
  await batch.commit();
  await deliver(tenant, channel, chat, message);
}

/**
 * Busca la conversación de una ficha en un canal o la crea. Las creadas para
 * campañas nacen "latentes": no aparecen en la bandeja hasta que el cliente responde.
 */
export async function ensureChat(
  tx: Transaction,
  tenant: Tenant,
  channel: Channel,
  lead: Lead,
): Promise<{ chat: Conversation; create: (() => void) | null }> {
  const refs = tenantRefs(tenant.id);
  const person = await findPerson(tx, refs, lead);
  const knownId = person.conversations[channel.id];
  if (knownId) {
    const chat = read<Conversation>(await tx.get(refs.conversations.doc(knownId)));
    if (chat) return { chat, create: null };
  }
  const team = await getTeam(tenant.id, lead.teamId);
  const ref = refs.conversations.doc();
  const chat = buildConversation({
    id: ref.id,
    tenant,
    channel,
    lead,
    team,
    status: 'latente',
    owner: lead.ownerId ? { id: lead.ownerId, name: lead.ownerName ?? '' } : null,
    at: Date.now(),
  });
  return {
    chat,
    create: () => {
      tx.set(ref, chat);
      for (const id of identityIds(lead)) {
        tx.set(
          refs.identities.doc(id),
          { leadId: lead.id, conversations: { [channel.id]: ref.id } },
          { merge: true },
        );
      }
    },
  };
}

/** Una persona del equipo inicia la conversación con una plantilla. */
export async function startChat(
  tenant: Tenant,
  member: Member,
  lead: Lead,
  input: { channelId: string; messageId: string; templateId: string; variables: string[] },
  actor: ActorInfo,
): Promise<{ conversationId: string }> {
  const refs = tenantRefs(tenant.id);
  const channel = await usableChannel(tenant.id, input.channelId);
  if (!lead.phone && !lead.userId) throw invalid('Esta ficha no tiene teléfono');
  const { template, text } = renderTemplate(
    read<MessageTemplate>(await refs.templates.doc(input.templateId).get()),
    input.variables,
  );
  if (template.channelId !== channel.id) throw invalid('Esa plantilla es de otro número');
  if (template.category === 'marketing' && lead.consent.status !== 'otorgado') {
    throw invalid('Esta persona no aceptó recibir promociones. Usá una plantilla de utilidad');
  }
  if (lead.consent.status === 'revocado') {
    throw invalid('Esta persona pidió no recibir mensajes');
  }

  const { chat, message } = await db().runTransaction(async (tx) => {
    const found = await ensureChat(tx, tenant, channel, lead);
    const now = Date.now();
    const team = await getTeam(tenant.id, found.chat.teamId);
    const opening = found.chat.status !== 'abierta';
    const m: Message = {
      ...templateMessage(input.messageId, now, template, input.variables, text),
      authorId: member.id,
      authorName: member.name,
    };
    found.create?.();
    const chatRef = refs.conversations.doc(found.chat.id);
    tx.set(chatRef.collection('messages').doc(m.id), m);
    tx.update(chatRef, {
      last: lastOf(m),
      lastMessageAt: now,
      updatedAt: now,
      ...(opening
        ? {
            status: 'abierta',
            assigneeId: member.id,
            assigneeName: member.name,
            assignedAt: now,
            openedAt: now,
            closedAt: null,
            closedBy: null,
            closeReason: null,
            reassignments: 0,
            cycle: found.create ? 1 : FieldValue.increment(1),
            sla: startSla(now, team.sla, calendarOf(tenant)),
          }
        : {}),
    });
    if (opening) {
      tx.update(refs.members.doc(member.id), {
        openCount: FieldValue.increment(1),
        lastAssignedAt: now,
      });
      tx.update(refs.leads.doc(lead.id), {
        ownerId: member.id,
        ownerName: member.name,
        teamId: found.chat.teamId,
        updatedAt: now,
      });
      addEvent(tx, tenant.id, found.chat.id, `${member.name} inició la conversación`, now - 1, actor);
      recordStats(tx, tenant, found.chat.teamId, now, stat.opened(!found.create), stat.assigned(member.id));
    }
    return { chat: found.chat, message: m };
  });
  await deliver(tenant, channel, chat, message);
  return { conversationId: chat.id };
}

