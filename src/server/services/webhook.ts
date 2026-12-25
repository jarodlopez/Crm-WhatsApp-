import 'server-only';
import { FieldValue } from 'firebase-admin/firestore';
import { errorPolicy, rateFor } from '@/shared/campaigns';
import { monthKey } from '@/shared/time';
import type { Conversation, Message, MessageTemplate } from '@/shared/types';
import type { ChannelEvent, StatusUpdate } from '../channels/types';
import { parseWebhook } from '../channels/webhook';
import { validSignature } from '../crypto';
import { env } from '../env';
import { ApiError } from '../errors';
import { db } from '../firebase';
import { channelIndexRef, getTenant, read, tenantRefs } from '../refs';
import { refreshCampaignSoon } from './campaign-stats';
import {
  applyIdentityChange,
  applyPreference,
  applyReaction,
  ingestMessage,
  setConsentFromChannel,
} from './inbound';
import { findPerson } from './lead-doc';
import { RANK } from './outbound';

export type WebhookSource = 'meta' | 'simulador';

interface ChannelIndex {
  tenantId: string;
  channelId: string;
  kind: WebhookSource;
}

/**
 * Única puerta de entrada. La firma decide la fuente: una petición firmada con la
 * clave del simulador nunca puede tocar un número real, ni al revés.
 */
export async function handleWebhook(
  raw: string,
  signature: string | null,
  source: WebhookSource,
): Promise<{ events: number }> {
  const secret = source === 'meta' ? env.meta.appSecret : env.simulatorSecret;
  if (!validSignature(raw, signature, secret)) {
    throw new ApiError(401, 'firma_invalida', 'Firma no válida');
  }
  let payload: unknown;
  try {
    payload = JSON.parse(raw);
  } catch {
    throw new ApiError(400, 'json_invalido', 'El cuerpo no es JSON');
  }

  const events = parseWebhook(payload);
  const index = new Map<string, ChannelIndex | null>();
  const failures: unknown[] = [];
  // En orden: dos mensajes seguidos de la misma persona no deben cruzarse.
  for (const event of events) {
    try {
      const key = event.type === 'plantilla' ? `waba_${event.wabaId}` : event.key;
      if (!index.has(key)) {
        const snap = await channelIndexRef(key).get();
        index.set(key, (snap.data() as ChannelIndex | undefined) ?? null);
      }
      const target = index.get(key);
      if (!target || target.kind !== source) {
        console.warn('Webhook para un número que no está registrado');
        continue;
      }
      await dispatch(target, event);
    } catch (error) {
      console.error('Webhook:', event.type, error instanceof Error ? error.stack : error);
      failures.push(error);
    }
  }
  // Con un 500 Meta reintenta. Lo ya procesado se reconoce y no se repite.
  if (failures.length > 0) throw new ApiError(500, 'webhook_incompleto', 'Reintentar');
  return { events: events.length };
}

async function dispatch({ tenantId, channelId }: ChannelIndex, e: ChannelEvent): Promise<void> {
  switch (e.type) {
    case 'mensaje':
      await ingestMessage(tenantId, channelId, e.message);
      return;
    case 'estado':
      await applyStatus(tenantId, channelId, e.status);
      return;
    case 'reaccion':
      await applyReaction(tenantId, channelId, e);
      return;
    case 'preferencia':
      await applyPreference(tenantId, channelId, e);
      return;
    case 'identidad':
      await applyIdentityChange(tenantId, channelId, e);
      return;
    case 'plantilla': {
      const refs = tenantRefs(tenantId);
      const found = await refs.templates.where('name', '==', e.name).get();
      const batch = db().batch();
      for (const d of found.docs) {
        const t = read<MessageTemplate>(d)!;
        if (e.language && t.language !== e.language) continue;
        batch.update(d.ref, { status: e.status, rejectedReason: e.reason, updatedAt: Date.now() });
      }
      await batch.commit();
      return;
    }
  }
}

/** Ubica el mensaje por la referencia que mandamos o, si falta, por el destinatario. */
async function findMessage(
  tenantId: string,
  channelId: string,
  s: StatusUpdate,
): Promise<{ conversationId: string; messageId: string; campaignId: string | null } | null> {
  const [conversationId, messageId, campaignId] = (s.ref ?? '').split(':');
  if (conversationId && messageId) {
    return { conversationId, messageId, campaignId: campaignId ?? null };
  }
  const refs = tenantRefs(tenantId);
  const person = await db().runTransaction((tx) => findPerson(tx, refs, s.recipient), {
    readOnly: true,
  });
  const chatId = person.conversations[channelId];
  if (!chatId) return null;
  const found = await refs.conversations
    .doc(chatId)
    .collection('messages')
    .where('externalId', '==', s.externalId)
    .limit(1)
    .get();
  const doc = found.docs[0];
  return doc
    ? { conversationId: chatId, messageId: doc.id, campaignId: (doc.data().campaignId as string) ?? null }
    : null;
}

const USAGE_SHARDS = 5;

/**
 * Estados de entrega. Nunca retroceden, aunque lleguen desordenados. WhatsApp
 * omite "entregado" si el mensaje se leyó al instante: "leído" cuenta como ambos.
 */
export async function applyStatus(
  tenantId: string,
  channelId: string,
  s: StatusUpdate,
): Promise<void> {
  const target = await findMessage(tenantId, channelId, s);
  if (!target) return;
  const tenant = await getTenant(tenantId);
  const refs = tenantRefs(tenantId);
  const chatRef = refs.conversations.doc(target.conversationId);
  const messageRef = chatRef.collection('messages').doc(target.messageId);

  const optedOut = await db().runTransaction(async (tx) => {
    const [chatSnap, messageSnap] = await tx.getAll(chatRef, messageRef);
    const chat = read<Conversation>(chatSnap!);
    const m = read<Message>(messageSnap!);
    if (!chat || !m) return null;

    const before = m.status ? RANK[m.status] : 0;
    const failed = s.status === 'fallido';
    // Un fallo tardío no borra una entrega confirmada.
    const applies = failed ? before < 2 || m.status === 'fallido' : RANK[s.status] > before;
    const changes: Record<string, unknown> = { externalId: m.externalId ?? s.externalId };
    if (!m.statusAt[s.status]) changes[`statusAt.${s.status}`] = s.at;
    const policy = failed ? errorPolicy(s.error?.code ?? null, s.error?.detail) : null;
    if (applies) {
      changes.status = s.status;
      if (policy) {
        changes.error = {
          code: s.error?.code ?? null,
          message: policy.message,
          retryable: policy.retryable,
        };
      }
      if (chat.last.messageId === m.id) tx.update(chatRef, { 'last.status': s.status });
    }

    // Consumo: una sola vez por mensaje, con la categoría que informa Meta.
    let cost = 0;
    if (s.pricing && !m.billed) {
      changes.billed = true;
      const free = s.pricing.free || (chat.freeEntryUntil !== null && chat.freeEntryUntil > s.at && s.pricing.category !== 'marketing');
      const month = monthKey(s.at, tenant.timezone);
      const shard = Math.floor(Math.random() * USAGE_SHARDS);
      tx.set(
        refs.usage.doc(`${channelId}_${month}_${shard}`),
        { channelId, month, [free ? 'gratis' : s.pricing.category]: FieldValue.increment(1) },
        { merge: true },
      );
      if (!free && s.pricing.category !== 'servicio') cost = rateFor(s.pricing.category, tenant.rates);
    }
    tx.update(messageRef, changes);

    if (target.campaignId) {
      const recipient = refs.campaigns
        .doc(target.campaignId)
        .collection('recipients')
        .doc(chat.leadId);
      tx.set(
        recipient,
        {
          ...(applies ? { status: s.status } : {}),
          ...(applies && failed ? { error: changes.error } : {}),
          ...(!failed && RANK[s.status] >= 2 && before < 2 ? { deliveredAt: s.at } : {}),
          ...(s.status === 'leido' && before < 3 ? { readAt: s.at } : {}),
          ...(cost > 0 ? { cost: FieldValue.increment(cost) } : {}),
          ...(policy?.optOut ? { optedOut: true } : {}),
        },
        { merge: true },
      );
    }
    return policy?.optOut ? chat.leadId : null;
  });

  if (optedOut) {
    await setConsentFromChannel(tenantId, optedOut, true, s.at, 'Dejó de aceptar promociones en WhatsApp');
  }
  if (target.campaignId) refreshCampaignSoon(tenantId, target.campaignId);
}

