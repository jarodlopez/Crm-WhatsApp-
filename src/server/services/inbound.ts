import 'server-only';
import { FieldValue } from 'firebase-admin/firestore';
import { FREE_ENTRY_MS, WINDOW_MS } from '@/shared/campaigns';
import { formatPhone } from '@/shared/phone';
import { isKeywordMessage, matchRule } from '@/shared/routing';
import { onCustomerMessage, startSla } from '@/shared/sla';
import { stat, type StatDelta } from '@/shared/stats';
import { truncate } from '@/shared/text';
import { DAY, MINUTE, zoned } from '@/shared/time';
import type {
  Campaign,
  Channel,
  Consent,
  Conversation,
  Lead,
  Message,
  Team,
  Tenant,
} from '@/shared/types';
import { adapterFor, contextFor } from '../channels';
import type { ChannelEvent, InboundMessage, Sender } from '../channels/types';
import { sha256 } from '../crypto';
import { defer } from '../defer';
import { db } from '../firebase';
import { calendarOf, getChannel, getTeams, getTenant, read, tenantRefs } from '../refs';
import { addTimeline, recordStats, SYSTEM } from '../writers';
import { autoAssign } from './assign';
import { refreshCampaignSoon } from './campaign-stats';
import { buildConversation, emptyMessage, lastOf } from './chat-doc';
import { buildLead, derived, findPerson, identityIds } from './lead-doc';
import { storeMedia } from './media';
import { sendAuto } from './outbound';

/** Entrada de un mensaje: ficha, conversación, SLA y métricas en una transacción. */

const messageId = (externalId: string) => `in_${sha256(externalId).slice(0, 32)}`;

function displayName(from: Sender): string {
  return from.name || (from.username ? `@${from.username}` : '') || formatPhone(from.phone) || 'Sin nombre';
}

interface Outcome {
  duplicated: boolean;
  conversationId: string;
  leadId: string;
  needsOwner: boolean;
  autoReply: string;
  campaignId: string | null;
  mediaId: string | null;
}

export async function ingestMessage(
  tenantId: string,
  channelId: string,
  incoming: InboundMessage,
): Promise<Outcome> {
  const [tenant, channel, teams] = await Promise.all([
    getTenant(tenantId),
    getChannel(tenantId, channelId),
    getTeams(tenantId),
  ]);
  if (!channel) throw new Error(`El canal ${channelId} no existe`);

  const result = await db().runTransaction((tx) => write(tx, tenant, channel, teams, incoming));
  if (result.duplicated) return result;

  if (result.needsOwner) await autoAssign(tenantId, result.conversationId);
  if (result.campaignId) refreshCampaignSoon(tenantId, result.campaignId);
  if (result.autoReply) await sendAuto(tenant, result.conversationId, result.autoReply);
  if (result.mediaId) defer(() => fetchMedia(tenant, channel, result, incoming));
  touchChannel(tenantId, channel);
  return result;
}

/** "Último mensaje" del número en Ajustes. Una escritura cada diez minutos como mucho. */
const touched = new Map<string, number>();
function touchChannel(tenantId: string, channel: Channel): void {
  const now = Date.now();
  const last = Math.max(channel.lastInboundAt ?? 0, touched.get(`${tenantId}/${channel.id}`) ?? 0);
  if (now - last < 10 * MINUTE) return;
  touched.set(`${tenantId}/${channel.id}`, now);
  defer(async () => {
    await tenantRefs(tenantId).channels.doc(channel.id).update({ lastInboundAt: now });
  });
}

async function write(
  tx: FirebaseFirestore.Transaction,
  tenant: Tenant,
  channel: Channel,
  teams: Map<string, Team>,
  m: InboundMessage,
): Promise<Outcome> {
  const refs = tenantRefs(tenant.id);
  const calendar = calendarOf(tenant);
  const now = Date.now();

  // ── Lecturas
  const person = await findPerson(tx, refs, m.from);
  const chatIds = Object.values(person.conversations);
  const [leadSnap, ...chatSnaps] = person.leadId
    ? await tx.getAll(
        refs.leads.doc(person.leadId),
        ...chatIds.map((id) => refs.conversations.doc(id)),
      )
    : [];
  const known = leadSnap ? read<Lead>(leadSnap) : null;
  const chats = chatSnaps.map((s) => read<Conversation>(s)).filter((c) => c !== null);
  const current = known ? (chats.find((c) => c.channelId === channel.id) ?? null) : null;
  // Un aviso atrasado conserva su hora, pero nunca queda en el futuro. Meta la manda en
  // segundos: lo que llega en el mismo segundo se ordena por llegada.
  const sent = Math.min(m.at, now);
  const previous = current?.lastMessageAt ?? 0;
  const sameSecond = Math.floor(previous / 1000) === Math.floor(sent / 1000);
  const at = sameSecond ? Math.max(sent, previous + 1) : sent;

  const chatRef = refs.conversations.doc(current?.id ?? refs.conversations.doc().id);
  const messageRef = chatRef.collection('messages').doc(messageId(m.externalId));
  if (current && (await tx.get(messageRef)).exists) {
    return {
      duplicated: true,
      conversationId: chatRef.id,
      leadId: current.leadId,
      needsOwner: false,
      autoReply: '',
      campaignId: null,
      mediaId: null,
    };
  }
  let quoted: Message | null = null;
  if (current && m.replyToExternalId) {
    const found = await tx.get(
      chatRef.collection('messages').where('externalId', '==', m.replyToExternalId).limit(1),
    );
    quoted = found.docs[0] ? read<Message>(found.docs[0]) : null;
  }
  const pendingCampaign =
    known?.lastCampaign &&
    !known.lastCampaign.replied &&
    at - known.lastCampaign.at < tenant.attributionDays * DAY
      ? known.lastCampaign
      : null;
  const campaign = pendingCampaign
    ? read<Campaign>(await tx.get(refs.campaigns.doc(pendingCampaign.id)))
    : null;

  // ── Decisiones
  const opening = !current || current.status !== 'abierta';
  const openSibling = chats.find(
    (c) => c.channelId !== channel.id && c.status === 'abierta' && c.assigneeId,
  );
  const rule = opening
    ? matchRule(tenant.routingRules, {
        channelId: channel.id,
        text: m.text,
        ad: m.ad,
        campaignName: campaign?.name ?? '',
      })
    : null;
  const teamId = [
    current && !opening ? current.teamId : null,
    openSibling?.teamId,
    rule?.then.teamId,
    campaign?.teamId,
    channel.teamId,
    tenant.defaultTeamId,
  ].find((id) => id && teams.has(id));
  const team = teams.get(teamId ?? '') ?? [...teams.values()][0];
  if (!team) throw new Error('El negocio no tiene equipos');

  const optOut = isKeywordMessage(m.text, tenant.optOut.keywords);
  const optIn = !optOut && isKeywordMessage(m.text, tenant.optIn.keywords);
  const consent: Consent | null = optOut
    ? { status: 'revocado', at, source: `Escribió "${truncate(m.text, 40)}" por WhatsApp` }
    : optIn
      ? { status: 'otorgado', at, source: `Escribió "${truncate(m.text, 40)}" por WhatsApp` }
      : null;
  // Una baja se atiende sola: no abre un caso ni ocupa a un asesor.
  const silent = optOut && opening;

  // ── Ficha
  const deltas: (StatDelta | null)[] = [stat.incoming(zoned(at, tenant.timezone).hour)];
  const owner =
    openSibling?.assigneeId ? { id: openSibling.assigneeId, name: openSibling.assigneeName ?? '' } : null;
  let lead: Lead;
  if (known) {
    lead = {
      ...known,
      phone: known.phone ?? m.from.phone,
      userId: m.from.userId ?? known.userId,
      username: m.from.username ?? known.username,
    };
    const learned =
      lead.phone !== known.phone || lead.userId !== known.userId || lead.username !== known.username;
    tx.update(refs.leads.doc(known.id), {
      lastActivityAt: at,
      updatedAt: now,
      ...(learned
        ? { phone: lead.phone, userId: lead.userId, username: lead.username, ...derived(lead) }
        : {}),
      ...(person.otherLeadId ? { duplicated: true } : {}),
      ...(consent ? { consent } : {}),
      ...(m.ad && !known.ad ? { ad: m.ad } : {}),
      ...(opening && !silent
        ? { teamId: team.id, ownerId: owner?.id ?? null, ownerName: owner?.name ?? null }
        : {}),
      ...(campaign ? { 'lastCampaign.replied': true } : {}),
    });
    if (person.otherLeadId) {
      tx.set(refs.leads.doc(person.otherLeadId), { duplicated: true }, { merge: true });
    }
  } else {
    const ref = refs.leads.doc();
    lead = buildLead(
      ref.id,
      tenant,
      {
        name: displayName(m.from),
        phone: m.from.phone,
        userId: m.from.userId,
        username: m.from.username,
        source: m.ad ? 'anuncio' : 'whatsapp',
        ad: m.ad,
        teamId: team.id,
        tagIds: rule?.then.tagIds ?? [],
        ...(consent ? { consent } : {}),
      },
      at,
    );
    tx.set(ref, lead);
    deltas.push(stat.newLead(lead.source, m.ad), stat.stage([lead.stageId]));
    addTimeline(
      tx,
      tenant.id,
      lead.id,
      'creado',
      m.ad ? 'Escribió por primera vez desde un anuncio' : 'Escribió por primera vez',
      SYSTEM,
      at,
    );
  }
  if (m.ad) {
    addTimeline(
      tx,
      tenant.id,
      lead.id,
      'anuncio',
      [`Llegó del anuncio "${m.ad.title}"`, m.ad.campaign && `campaña ${m.ad.campaign}`]
        .filter(Boolean)
        .join(', '),
      SYSTEM,
      at + 1,
    );
  }
  if (consent) {
    addTimeline(tx, tenant.id, lead.id, 'consentimiento', consent.source, SYSTEM, at + 2);
  }

  // ── Identidad
  const ids = identityIds(m.from);
  if (!known || !current || person.missing.length > 0) {
    for (const id of ids) {
      tx.set(
        refs.identities.doc(id),
        { leadId: lead.id, conversations: { ...person.conversations, [channel.id]: chatRef.id } },
        { merge: true },
      );
    }
  }

  // ── Mensaje
  const publicUrl = m.media ? adapterFor(channel.kind).publicMedia(m.media.externalId) : null;
  const mediaId = m.media && !publicUrl ? refs.media.doc().id : null;
  const message: Message = {
    ...emptyMessage(messageRef.id, at),
    direction: 'entrante',
    type: m.type,
    text: m.text,
    media: m.media
      ? {
          id: null,
          url: publicUrl,
          mime: m.media.mime,
          name: m.media.name,
          size: 0,
          state: publicUrl ? 'lista' : 'descargando',
        }
      : null,
    location: m.location,
    replyTo: quoted ? { id: quoted.id, text: truncate(quoted.text || quoted.type, 120) } : null,
    ad: m.ad,
    authorName: lead.name,
    externalId: m.externalId,
  };
  tx.set(messageRef, message);

  // ── Conversación
  const received = {
    last: lastOf(message),
    lastMessageAt: Math.max(at, current?.status === 'abierta' ? current.lastMessageAt : 0),
    lastInboundAt: at,
    windowExpiresAt: at + WINDOW_MS,
    // Se responde al número desde el que escribe, aunque su ficha guarde otro (fichas unidas).
    contact: {
      name: lead.name,
      phone: m.from.phone ?? current?.contact.phone ?? null,
      userId: m.from.userId ?? current?.contact.userId ?? null,
      username: m.from.username ?? current?.contact.username ?? null,
    },
    ...(m.ad ? { ad: m.ad, freeEntryUntil: at + FREE_ENTRY_MS } : {}),
    updatedAt: now,
  };
  if (opening) {
    const base =
      current ??
      buildConversation({
        id: chatRef.id,
        tenant,
        channel,
        lead,
        team,
        status: 'abierta',
        owner: null,
        at,
      });
    const fresh = startSla(at, team.sla, calendar);
    const reopened = current?.status === 'cerrada';
    const next: Conversation = {
      ...base,
      ...received,
      status: silent ? (current?.status ?? 'cerrada') : 'abierta',
      teamId: silent && current ? current.teamId : team.id,
      assigneeId: silent ? base.assigneeId : (owner?.id ?? null),
      assigneeName: silent ? base.assigneeName : (owner?.name ?? null),
      assignedAt: silent ? base.assignedAt : owner ? now : null,
      lastAssigneeId: base.assigneeId ?? base.lastAssigneeId,
      releasedBy: [],
      unread: silent ? 0 : 1,
      skill: rule?.then.skill ?? null,
      memberIds: rule?.then.memberIds ?? [],
      tagIds: [...new Set([...base.tagIds, ...(rule?.then.tagIds ?? [])])],
      sla: silent ? fresh : onCustomerMessage(fresh, at, team.sla, calendar),
      cycle: reopened ? base.cycle + 1 : base.cycle,
      reassignments: 0,
      ...(silent
        ? { closedAt: at, closeReason: 'Baja automática' }
        : { openedAt: at, closedAt: null, closedBy: null, closeReason: null }),
    };
    tx.set(chatRef, next);
    if (!silent) {
      deltas.push(stat.opened(reopened));
      if (owner) {
        tx.update(refs.members.doc(owner.id), { openCount: FieldValue.increment(1) });
        deltas.push(stat.assigned(owner.id));
      }
    }
  } else {
    tx.update(chatRef, {
      ...received,
      unread: FieldValue.increment(1),
      ...(optOut ? {} : { sla: onCustomerMessage(current.sla, at, team.sla, calendar) }),
    });
  }

  if (campaign) {
    tx.set(
      refs.campaigns.doc(campaign.id).collection('recipients').doc(lead.id),
      { repliedAt: at, ...(optOut ? { optedOut: true } : {}) },
      { merge: true },
    );
  }
  recordStats(tx, tenant, team.id, at, ...deltas);

  return {
    duplicated: false,
    conversationId: chatRef.id,
    leadId: lead.id,
    needsOwner: opening && !silent && !owner,
    autoReply: optOut ? tenant.optOut.reply : optIn ? tenant.optIn.reply : '',
    campaignId: campaign?.id ?? null,
    mediaId,
  };
}

/** Descarga el archivo del cliente después de responderle a Meta. */
async function fetchMedia(
  tenant: Tenant,
  channel: Channel,
  result: Outcome,
  m: InboundMessage,
): Promise<void> {
  const messageRef = tenantRefs(tenant.id)
    .conversations.doc(result.conversationId)
    .collection('messages')
    .doc(messageId(m.externalId));
  try {
    const file = await adapterFor(channel.kind).downloadMedia(
      await contextFor(tenant.id, channel),
      m.media!.externalId,
    );
    const media = await storeMedia(tenant.id, result.mediaId!, {
      name: m.media!.name,
      mime: file.mime || m.media!.mime,
      data: file.data,
      conversationId: result.conversationId,
    });
    await messageRef.update({ media });
  } catch (error) {
    console.error('Archivo entrante:', error instanceof Error ? error.message : error);
    await messageRef.update({ 'media.state': 'error' });
  }
}

// ───────────────────────── Otros avisos

async function locate(tenantId: string, channelId: string, from: Pick<Sender, 'phone' | 'userId'>) {
  const refs = tenantRefs(tenantId);
  const person = await db().runTransaction((tx) => findPerson(tx, refs, from), { readOnly: true });
  return { leadId: person.leadId, conversationId: person.conversations[channelId] ?? null };
}

export async function applyReaction(
  tenantId: string,
  channelId: string,
  e: Extract<ChannelEvent, { type: 'reaccion' }>,
): Promise<void> {
  const { conversationId } = await locate(tenantId, channelId, e.from);
  if (!conversationId) return;
  const chatRef = tenantRefs(tenantId).conversations.doc(conversationId);
  const found = await chatRef
    .collection('messages')
    .where('externalId', '==', e.targetExternalId)
    .limit(1)
    .get();
  await found.docs[0]?.ref.update({ reaction: e.emoji || null });
}

/** Baja o alta que la persona hizo desde los ajustes de WhatsApp. */
export async function applyPreference(
  tenantId: string,
  channelId: string,
  e: Extract<ChannelEvent, { type: 'preferencia' }>,
): Promise<void> {
  const { leadId } = await locate(tenantId, channelId, e.from);
  if (!leadId) return;
  await setConsentFromChannel(tenantId, leadId, e.optOut, e.at, 'Lo cambió en los ajustes de WhatsApp');
}

export async function setConsentFromChannel(
  tenantId: string,
  leadId: string,
  optOut: boolean,
  at: number,
  source: string,
): Promise<void> {
  const refs = tenantRefs(tenantId);
  await db().runTransaction(async (tx) => {
    const lead = read<Lead>(await tx.get(refs.leads.doc(leadId)));
    const status = optOut ? 'revocado' : 'otorgado';
    if (!lead || lead.consent.status === status) return;
    tx.update(refs.leads.doc(leadId), { consent: { status, at, source }, updatedAt: Date.now() });
    addTimeline(tx, tenantId, leadId, 'consentimiento', source, SYSTEM, at);
  });
}

/** La persona cambió de número o WhatsApp renovó su identificador: se enlaza a la misma ficha. */
export async function applyIdentityChange(
  tenantId: string,
  channelId: string,
  e: Extract<ChannelEvent, { type: 'identidad' }>,
): Promise<void> {
  const refs = tenantRefs(tenantId);
  await db().runTransaction(async (tx) => {
    const person = await findPerson(tx, refs, { phone: e.previousPhone, userId: e.previousUserId });
    if (!person.leadId) return;
    const lead = read<Lead>(await tx.get(refs.leads.doc(person.leadId)));
    if (!lead) return;
    const next = {
      ...lead,
      phone: e.from.phone ?? lead.phone,
      userId: e.from.userId ?? lead.userId,
      username: e.from.username ?? lead.username,
    };
    for (const id of identityIds(next)) {
      tx.set(
        refs.identities.doc(id),
        { leadId: lead.id, conversations: person.conversations },
        { merge: true },
      );
    }
    tx.update(refs.leads.doc(lead.id), {
      phone: next.phone,
      userId: next.userId,
      username: next.username,
      ...derived(next),
      updatedAt: Date.now(),
    });
    const chatId = person.conversations[channelId];
    if (chatId) {
      tx.update(refs.conversations.doc(chatId), {
        'contact.phone': next.phone,
        'contact.userId': next.userId,
      });
    }
    addTimeline(
      tx,
      tenantId,
      lead.id,
      'edicion',
      e.previousPhone ? 'Cambió su número de WhatsApp' : 'WhatsApp renovó su identificador',
      SYSTEM,
      e.at,
    );
  });
}
