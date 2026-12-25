import 'server-only';
import { FieldValue } from 'firebase-admin/firestore';
import { toCsv } from '@/shared/csv';
import {
  MAX_ATTEMPTS,

  emptyCampaignStats,
  estimateCost,
  rateFor,
  resolveVariables,
  retryDelay,
} from '@/shared/campaigns';
import { RECIPIENT_LABEL } from '@/shared/labels';
import { formatPhone } from '@/shared/phone';
import { activeCampaigns, recipientsDue, recipientsStuck } from '@/shared/queries';
import { buildAudience, eligibilityOf, type Audience } from '@/shared/segments';
import { fillIndexes, templateIndexes } from '@/shared/text';
import { DAY, MINUTE, dateKey, monthKey } from '@/shared/time';
import type {
  Campaign,
  CampaignRecipient,
  Channel,
  Conversation,
  Lead,
  Message,
  MessageTemplate,
  Segment,
  SegmentFilters,
  TemplateCategory,
  TemplateVariable,
  Tenant,
} from '@/shared/types';
import { adapterFor, contextFor } from '../channels';
import { defer } from '../defer';
import { conflict, invalid, notFound } from '../errors';
import { db } from '../firebase';
import { runQuery } from '../query';
import { getChannel, getTeams, read, tenantRefs } from '../refs';
import { addTimeline, audit, notify, SYSTEM, type ActorInfo } from '../writers';
import { refreshCampaign, refreshCampaignSoon } from './campaign-stats';
import { lastOf } from './chat-doc';
import { deliver, ensureChat, templateMessage } from './outbound';

// ───────────────────────── Plantillas

export interface TemplateInput {
  name: string;
  language: string;
  category: TemplateCategory;
  header: string;
  body: string;
  footer: string;
  buttons: string[];
  variables: TemplateVariable[];
  channelId: string;
}

function checkTemplate(input: TemplateInput): void {
  const indexes = templateIndexes(input.body);
  if (indexes.some((n, i) => n !== i + 1)) {
    throw invalid('Numerá las variables en orden, desde {{1}} y sin saltos');
  }
  if (indexes.length !== input.variables.length) {
    throw invalid('Elegí qué dato llena cada variable');
  }
  const body = input.body.trim();
  if (/^\{\{\d+\}\}/.test(body) || /\{\{\d+\}\}$/.test(body)) {
    throw invalid('Meta rechaza plantillas que empiezan o terminan con una variable');
  }
  if (/\{\{/.test(input.header)) throw invalid('El encabezado no admite variables');
}

export async function saveTemplate(
  tenant: Tenant,
  id: string | null,
  input: TemplateInput,
  actor: ActorInfo,
): Promise<{ id: string }> {
  checkTemplate(input);
  const refs = tenantRefs(tenant.id);
  const channel = await getChannel(tenant.id, input.channelId);
  if (!channel) throw invalid('Elegí el número que usará la plantilla');
  const before = id ? read<MessageTemplate>(await refs.templates.doc(id).get()) : null;
  if (id && !before) throw notFound('La plantilla');
  if (before && before.status !== 'borrador' && before.status !== 'rechazada') {
    throw conflict('plantilla_en_uso', 'Una plantilla enviada a Meta no se edita. Creá una nueva');
  }
  const same = await refs.templates.where('name', '==', input.name).get();
  if (
    same.docs.some(
      (d) => d.id !== id && d.data().language === input.language && d.data().channelId === input.channelId,
    )
  ) {
    throw conflict('nombre_repetido', 'Ya existe una plantilla con ese nombre e idioma');
  }
  const now = Date.now();
  const ref = id ? refs.templates.doc(id) : refs.templates.doc();
  const template: Omit<MessageTemplate, 'id'> = {
    ...input,
    status: 'borrador',
    externalId: before?.externalId ?? '',
    rejectedReason: '',
    createdAt: before?.createdAt ?? now,
    updatedAt: now,
  };
  const batch = db().batch();
  batch.set(ref, template);
  audit(batch, tenant.id, actor, {
    action: id ? 'editar' : 'crear',
    entity: 'plantilla',
    entityId: ref.id,
    summary: input.name,
  });
  await batch.commit();
  return { id: ref.id };
}

export async function submitTemplate(
  tenant: Tenant,
  id: string,
  actor: ActorInfo,
): Promise<{ status: MessageTemplate['status'] }> {
  const refs = tenantRefs(tenant.id);
  const template = read<MessageTemplate>(await refs.templates.doc(id).get());
  if (!template) throw notFound('La plantilla');
  if (template.status !== 'borrador' && template.status !== 'rechazada') {
    throw conflict('ya_enviada', 'Esta plantilla ya se envió a revisión');
  }
  const channel = await getChannel(tenant.id, template.channelId);
  if (!channel) throw invalid('El número de la plantilla ya no existe');
  let result;
  try {
    result = await adapterFor(channel.kind).submitTemplate(await contextFor(tenant.id, channel), template);
  } catch (error) {
    throw conflict('meta_rechazo', `Meta no aceptó la plantilla: ${error instanceof Error ? error.message : 'error desconocido'}`);
  }
  const batch = db().batch();
  batch.update(refs.templates.doc(id), {
    status: result.status,
    externalId: result.externalId,
    rejectedReason: '',
    updatedAt: Date.now(),
  });
  audit(batch, tenant.id, actor, {
    action: 'enviar',
    entity: 'plantilla',
    entityId: id,
    summary: `${template.name} a revisión`,
  });
  await batch.commit();
  return { status: result.status };
}

/** Trae el estado real desde Meta. Conserva qué dato llena cada variable. */
export async function syncTemplates(tenant: Tenant, channelId: string): Promise<{ total: number }> {
  const refs = tenantRefs(tenant.id);
  const channel = await getChannel(tenant.id, channelId);
  if (!channel) throw notFound('El número');
  if (channel.kind === 'simulador') return { total: 0 };
  let remote;
  try {
    remote = await adapterFor(channel.kind).listTemplates(await contextFor(tenant.id, channel));
  } catch (error) {
    throw conflict('meta_error', `No pudimos leer las plantillas: ${error instanceof Error ? error.message : ''}`);
  }
  const local = (await refs.templates.where('channelId', '==', channelId).get()).docs.map(
    (d) => read<MessageTemplate>(d)!,
  );
  const now = Date.now();
  for (let i = 0; i < remote.length; i += 400) {
    const batch = db().batch();
    for (const t of remote.slice(i, i + 400)) {
      const match = local.find(
        (l) => l.externalId === t.externalId || (l.name === t.name && l.language === t.language),
      );
      const count = templateIndexes(t.body).length;
      const variables = Array.from(
        { length: count },
        (_, n): TemplateVariable => match?.variables[n] ?? { source: 'fijo', value: '' },
      );
      const ref = match ? refs.templates.doc(match.id) : refs.templates.doc();
      batch.set(ref, {
        ...t,
        variables,
        channelId,
        createdAt: match?.createdAt ?? now,
        updatedAt: now,
      } satisfies Omit<MessageTemplate, 'id'>);
    }
    await batch.commit();
  }
  return { total: remote.length };
}

export async function deleteTemplate(tenant: Tenant, id: string, actor: ActorInfo): Promise<void> {
  const refs = tenantRefs(tenant.id);
  const template = read<MessageTemplate>(await refs.templates.doc(id).get());
  if (!template) throw notFound('La plantilla');
  const using = (await runQuery<Campaign>(tenant.id, activeCampaigns())).find(
    (c) => c.templateId === id,
  );
  if (using) throw conflict('plantilla_en_uso', `La usa la campaña "${using.name}"`);
  const batch = db().batch();
  batch.delete(refs.templates.doc(id));
  audit(batch, tenant.id, actor, {
    action: 'eliminar',
    entity: 'plantilla',
    entityId: id,
    summary: `${template.name} (solo del CRM; en Meta se elimina desde WhatsApp Manager)`,
  });
  await batch.commit();
}

// ───────────────────────── Segmentos y audiencia

const PAGE = 500;
/** Tope de fichas que se evalúan al armar una audiencia */
const MAX_LEADS = 50_000;

/** Consulta con el filtro más selectivo y termina de filtrar en memoria. */
async function audienceOf(
  tenant: Tenant,
  filters: SegmentFilters,
): Promise<Audience<Lead>> {
  const refs = tenantRefs(tenant.id);
  let base = refs.leads.where('archived', '==', false);
  if (filters.stageIds.length > 0 && filters.stageIds.length <= 25) {
    base = base.where('stageId', 'in', filters.stageIds);
  }
  const total: Audience<Lead> = { eligible: [], matched: 0, sinConsentimiento: 0, sinTelefono: 0 };
  const now = Date.now();
  let cursor: FirebaseFirestore.QueryDocumentSnapshot | null = null;
  for (let read_ = 0; read_ < MAX_LEADS; read_ += PAGE) {
    let page: FirebaseFirestore.Query = base.limit(PAGE);
    if (cursor) page = page.startAfter(cursor);
    const snap: FirebaseFirestore.QuerySnapshot = await page.get();
    const part = buildAudience(
      snap.docs.map((d) => read<Lead>(d)!),
      filters,
      now,
    );
    total.eligible.push(...part.eligible);
    total.matched += part.matched;
    total.sinConsentimiento += part.sinConsentimiento;
    total.sinTelefono += part.sinTelefono;
    cursor = snap.docs.at(-1) ?? null;
    if (snap.size < PAGE) break;
  }
  return total;
}

export async function previewSegment(tenant: Tenant, filters: SegmentFilters) {
  const audience = await audienceOf(tenant, filters);
  return {
    matched: audience.matched,
    eligible: audience.eligible.length,
    sinConsentimiento: audience.sinConsentimiento,
    sinTelefono: audience.sinTelefono,
    sample: audience.eligible.slice(0, 5).map((l) => ({ id: l.id, name: l.name })),
    cost: {
      marketing: estimateCost(audience.eligible.length, 'marketing', tenant.rates),
      utilidad: estimateCost(audience.eligible.length, 'utilidad', tenant.rates),
    },
  };
}

export async function saveSegment(
  tenant: Tenant,
  id: string | null,
  input: { name: string; filters: SegmentFilters },
): Promise<{ id: string }> {
  const refs = tenantRefs(tenant.id);
  const before = id ? read<Segment>(await refs.segments.doc(id).get()) : null;
  if (id && !before) throw notFound('El segmento');
  const audience = await audienceOf(tenant, input.filters);
  const now = Date.now();
  const ref = id ? refs.segments.doc(id) : refs.segments.doc();
  await ref.set({
    ...input,
    lastCount: audience.eligible.length,
    createdAt: before?.createdAt ?? now,
    updatedAt: now,
  } satisfies Omit<Segment, 'id'>);
  return { id: ref.id };
}

export async function deleteSegment(tenant: Tenant, id: string): Promise<void> {
  await tenantRefs(tenant.id).segments.doc(id).delete();
}

// ───────────────────────── Campañas

export interface CampaignInput {
  name: string;
  channelId: string;
  templateId: string;
  segmentId: string | null;
  filters: SegmentFilters;
  variables: TemplateVariable[];
  scheduledAt: number | null;
  teamId: string;
}

async function getCampaign(tenantId: string, id: string): Promise<Campaign> {
  const campaign = read<Campaign>(await tenantRefs(tenantId).campaigns.doc(id).get());
  if (!campaign) throw notFound('La campaña');
  return campaign;
}

export async function saveCampaign(
  tenant: Tenant,
  id: string | null,
  input: CampaignInput,
  actor: ActorInfo,
): Promise<{ id: string }> {
  const refs = tenantRefs(tenant.id);
  const before = id ? await getCampaign(tenant.id, id) : null;
  if (before && before.status !== 'borrador') {
    throw conflict('campana_en_curso', 'Solo se editan campañas en borrador');
  }
  const [template, segment, teams] = await Promise.all([
    refs.templates.doc(input.templateId).get().then((s) => read<MessageTemplate>(s)),
    input.segmentId
      ? refs.segments.doc(input.segmentId).get().then((s) => read<Segment>(s))
      : Promise.resolve(null),
    getTeams(tenant.id),
  ]);
  if (!template) throw invalid('Elegí una plantilla');
  if (template.channelId !== input.channelId) throw invalid('La plantilla es de otro número');
  if (input.variables.length !== templateIndexes(template.body).length) {
    throw invalid('Completá los datos de la plantilla');
  }
  if (!teams.has(input.teamId)) throw invalid('Elegí el equipo que atenderá las respuestas');
  const now = Date.now();
  const ref = id ? refs.campaigns.doc(id) : refs.campaigns.doc();
  const campaign: Omit<Campaign, 'id'> = {
    name: input.name,
    channelId: input.channelId,
    templateId: template.id,
    templateName: template.name,
    category: template.category,
    segmentId: segment?.id ?? null,
    segmentName: segment?.name ?? 'Filtros propios',
    filters: input.filters,
    variables: input.variables,
    status: 'borrador',
    scheduledAt: input.scheduledAt,
    startedAt: null,
    finishedAt: null,
    teamId: input.teamId,
    stats: emptyCampaignStats(),
    unitCost: rateFor(template.category, tenant.rates),
    note: '',
    createdBy: before?.createdBy ?? actor.id,
    createdByName: before?.createdByName ?? actor.name,
    createdAt: before?.createdAt ?? now,
    updatedAt: now,
  };
  await ref.set(campaign);
  return { id: ref.id };
}

/** Mensajes de campaña ya comprometidos este mes, para el límite del plan. */
async function usedThisMonth(tenant: Tenant): Promise<number> {
  const month = monthKey(Date.now(), tenant.timezone);
  const recent = await tenantRefs(tenant.id)
    .campaigns.where('startedAt', '>', Date.now() - 32 * DAY)
    .get();
  return recent.docs
    .map((d) => read<Campaign>(d)!)
    .filter((c) => monthKey(c.startedAt!, tenant.timezone) === month)
    .reduce((sum, c) => sum + c.stats.audiencia, 0);
}

export async function runCampaignAction(
  tenant: Tenant,
  id: string,
  action: 'lanzar' | 'pausar' | 'reanudar' | 'cancelar',
  actor: ActorInfo,
): Promise<{ status: Campaign['status'] }> {
  const refs = tenantRefs(tenant.id);
  const ref = refs.campaigns.doc(id);
  const campaign = await getCampaign(tenant.id, id);
  const allowed: Record<typeof action, Campaign['status'][]> = {
    lanzar: ['borrador'],
    pausar: ['enviando', 'programada'],
    reanudar: ['pausada'],
    cancelar: ['programada', 'enviando', 'pausada'],
  };
  if (!allowed[action].includes(campaign.status)) {
    throw conflict('estado_campana', 'La campaña cambió de estado. Actualizá la pantalla');
  }

  let status: Campaign['status'];
  const now = Date.now();
  if (action === 'lanzar') {
    const template = read<MessageTemplate>(await refs.templates.doc(campaign.templateId).get());
    if (template?.status !== 'aprobada') {
      throw invalid('La plantilla todavía no está aprobada por Meta');
    }
    const channel = await getChannel(tenant.id, campaign.channelId);
    if (!channel?.active) throw invalid('El número de la campaña está desactivado');
    const audience = await audienceOf(tenant, campaign.filters);
    if (audience.eligible.length === 0) {
      throw invalid('Nadie del segmento aceptó recibir mensajes. Revisá los filtros');
    }
    const used = await usedThisMonth(tenant);
    if (used + audience.eligible.length > tenant.limits.campaignMessagesPerMonth) {
      throw conflict(
        'limite_plan',
        `Tu plan incluye ${tenant.limits.campaignMessagesPerMonth} mensajes de campaña al mes y ya usaste ${used}`,
      );
    }
    status = campaign.scheduledAt && campaign.scheduledAt > now ? 'programada' : 'enviando';
    await ref.update({
      status,
      'stats.audiencia': audience.eligible.length,
      'stats.sinConsentimiento': audience.sinConsentimiento,
      'stats.sinTelefono': audience.sinTelefono,
      ...(status === 'enviando' ? { startedAt: now } : {}),
      updatedAt: now,
    });
    if (status === 'enviando') await enqueue(tenant, id, audience.eligible, now);
  } else {
    status =
      action === 'pausar'
        ? 'pausada'
        : action === 'cancelar'
          ? 'cancelada'
          : campaign.startedAt
            ? 'enviando'
            : 'programada';
    await ref.update({
      status,
      note: action === 'pausar' ? `La pausó ${actor.name}` : '',
      ...(action === 'cancelar' ? { finishedAt: now } : {}),
      updatedAt: now,
    });
  }
  const batch = db().batch();
  audit(batch, tenant.id, actor, {
    action,
    entity: 'campana',
    entityId: id,
    summary: campaign.name,
  });
  await batch.commit();
  if (status === 'enviando') defer(() => advanceCampaign(tenant, id));
  return { status };
}

/** Un documento por persona: el ID es el del lead, así nadie recibe dos veces. */
async function enqueue(tenant: Tenant, campaignId: string, leads: Lead[], now: number): Promise<void> {
  const recipients = tenantRefs(tenant.id).campaigns.doc(campaignId).collection('recipients');
  for (let i = 0; i < leads.length; i += 400) {
    const batch = db().batch();
    for (const lead of leads.slice(i, i + 400)) {
      const recipient: Omit<CampaignRecipient, 'id'> = {
        leadId: lead.id,
        name: lead.name,
        phone: lead.phone,
        userId: lead.userId,
        status: 'pendiente',
        attempts: 0,
        nextAttemptAt: now,
        claimedAt: null,
        conversationId: null,
        messageId: null,
        error: null,
        sentAt: null,
        deliveredAt: null,
        readAt: null,
        repliedAt: null,
        convertedAt: null,
        optedOut: false,
        cost: 0,
        revenue: 0,
      };
      batch.set(recipients.doc(lead.id), recipient, { merge: true });
    }
    await batch.commit();
  }
}

/** Tiempo máximo de trabajo por llamada. La siguiente continúa donde quedó. */
const WORK_MS = 40_000;
const BATCH = 20;
/** Reclamado y sin resultado: quizá se envió. Se da por fallido, nunca se repite. */
const CLAIM_TIMEOUT = 5 * MINUTE;

const running = new Set<string>();

/** Avanza la cola respetando el límite por minuto y el diario del número. */
export async function advanceCampaign(tenant: Tenant, id: string): Promise<void> {
  const key = `${tenant.id}/${id}`;
  if (running.has(key)) return;
  running.add(key);
  try {
    const refs = tenantRefs(tenant.id);
    const ref = refs.campaigns.doc(id);
    let campaign = await getCampaign(tenant.id, id);
    if (campaign.status === 'programada' && (campaign.scheduledAt ?? 0) <= Date.now()) {
      await startScheduled(tenant, campaign);
      campaign = await getCampaign(tenant.id, id);
    }
    if (campaign.status !== 'enviando') return;
    const channel = await getChannel(tenant.id, campaign.channelId);
    const template = read<MessageTemplate>(await refs.templates.doc(campaign.templateId).get());
    if (!channel?.active || template?.status !== 'aprobada') {
      await pause(tenant, campaign, 'El número o la plantilla dejaron de estar disponibles');
      return;
    }
    await failStuck(tenant, id);

    const started = Date.now();
    while (Date.now() - started < WORK_MS) {
      const now = Date.now();
      const room = await takeQuota(tenant, channel, BATCH, now);
      if (room.granted === 0) {
        await ref.update({ note: room.reason });
        break;
      }
      const due = await runQuery<CampaignRecipient>(tenant.id, recipientsDue(id, now, room.granted));
      if (due.length === 0) {
        await finishIfDone(tenant, campaign);
        break;
      }
      const results = await Promise.all(
        due.map((r) => sendToRecipient(tenant, campaign, channel, template, r)),
      );
      const blocked = results.find((r) => r?.pause);
      if (blocked) {
        await pause(tenant, campaign, blocked.message);
        return;
      }
      const current = await getCampaign(tenant.id, id);
      if (current.status !== 'enviando') break;
      if (due.length < room.granted) {
        await finishIfDone(tenant, campaign);
        break;
      }
    }
    refreshCampaignSoon(tenant.id, id);
  } finally {
    running.delete(key);
  }
}

async function startScheduled(tenant: Tenant, campaign: Campaign): Promise<void> {
  const now = Date.now();
  // La audiencia se arma al enviar: respeta las bajas ocurridas desde que se programó.
  const audience = await audienceOf(tenant, campaign.filters);
  await enqueue(tenant, campaign.id, audience.eligible, now);
  await tenantRefs(tenant.id)
    .campaigns.doc(campaign.id)
    .update({
      status: 'enviando',
      startedAt: now,
      'stats.audiencia': audience.eligible.length,
      'stats.sinConsentimiento': audience.sinConsentimiento,
      'stats.sinTelefono': audience.sinTelefono,
      updatedAt: now,
    });
}

async function pause(tenant: Tenant, campaign: Campaign, note: string): Promise<void> {
  const refs = tenantRefs(tenant.id);
  const batch = db().batch();
  batch.update(refs.campaigns.doc(campaign.id), { status: 'pausada', note, updatedAt: Date.now() });
  notify(batch, tenant.id, campaign.createdBy, {
    type: 'campana',
    title: `Campaña en pausa: ${campaign.name}`,
    body: note,
    link: `/campanas?id=${campaign.id}`,
  });
  await batch.commit();
  await refreshCampaign(tenant.id, campaign.id);
}

async function finishIfDone(tenant: Tenant, campaign: Campaign): Promise<void> {
  const refs = tenantRefs(tenant.id);
  const ref = refs.campaigns.doc(campaign.id);
  const left = await ref
    .collection('recipients')
    .where('status', 'in', ['pendiente', 'enviando'])
    .count()
    .get();
  if (left.data().count > 0) return;
  await refreshCampaign(tenant.id, campaign.id);
  const batch = db().batch();
  const now = Date.now();
  batch.update(ref, { status: 'terminada', finishedAt: now, note: '', updatedAt: now });
  notify(batch, tenant.id, campaign.createdBy, {
    type: 'campana',
    title: `Campaña terminada: ${campaign.name}`,
    body: 'Ya podés ver entregas, lecturas y respuestas',
    link: `/campanas?id=${campaign.id}`,
  });
  await batch.commit();
}

async function failStuck(tenant: Tenant, campaignId: string): Promise<void> {
  const stuck = await runQuery<CampaignRecipient>(
    tenant.id,
    recipientsStuck(campaignId, Date.now() - CLAIM_TIMEOUT),
  );
  if (stuck.length === 0) return;
  const recipients = tenantRefs(tenant.id).campaigns.doc(campaignId).collection('recipients');
  const batch = db().batch();
  for (const r of stuck) {
    batch.update(recipients.doc(r.id), {
      status: 'fallido',
      error: {
        code: null,
        message: 'Se interrumpió el envío y no hay confirmación. No se repite para no duplicar',
        retryable: false,
      },
    });
  }
  await batch.commit();
}

/**
 * Reserva cupo en el número: por minuto (velocidad) y por día (personas distintas
 * a las que Meta permite escribir primero).
 */
async function takeQuota(
  tenant: Tenant,
  channel: Channel,
  wanted: number,
  now: number,
): Promise<{ granted: number; reason: string }> {
  const ref = db().collection('locks').doc(`cupo_${tenant.id}_${channel.id}`);
  return db().runTransaction(async (tx) => {
    const data = (await tx.get(ref)).data() as
      | { minute: number; inMinute: number; day: string; inDay: number }
      | undefined;
    const minute = Math.floor(now / MINUTE);
    const day = dateKey(now, tenant.timezone);
    const inMinute = data?.minute === minute ? data.inMinute : 0;
    const inDay = data?.day === day ? data.inDay : 0;
    const leftDay = channel.dailyLimit - inDay;
    const granted = Math.max(0, Math.min(wanted, channel.ratePerMinute - inMinute, leftDay));
    if (granted > 0) {
      tx.set(ref, { minute, inMinute: inMinute + granted, day, inDay: inDay + granted });
    }
    return {
      granted,
      reason:
        leftDay <= 0
          ? `Se alcanzó el límite diario del número (${channel.dailyLimit}). Sigue mañana`
          : 'Enviando al ritmo permitido por minuto',
    };
  });
}

async function sendToRecipient(
  tenant: Tenant,
  campaign: Campaign,
  channel: Channel,
  template: MessageTemplate,
  recipient: CampaignRecipient,
): Promise<{ pause: boolean; message: string } | null> {
  const refs = tenantRefs(tenant.id);
  const ref = refs.campaigns.doc(campaign.id).collection('recipients').doc(recipient.id);

  const claimed = await db().runTransaction(async (tx) => {
    const [mine, leadSnap] = await tx.getAll(ref, refs.leads.doc(recipient.leadId));
    const current = read<CampaignRecipient>(mine!);
    const lead = read<Lead>(leadSnap!);
    if (!current || current.status !== 'pendiente') return null;
    const now = Date.now();
    // Última comprobación: pudo darse de baja mientras esperaba en la cola.
    if (!lead || lead.archived || eligibilityOf(lead) !== 'elegible') {
      tx.update(ref, {
        status: 'omitido',
        error: { code: null, message: 'Ya no acepta mensajes o no tiene teléfono', retryable: false },
      });
      return null;
    }
    const { chat, create } = await ensureChat(tx, tenant, channel, lead);
    const values = resolveVariables(campaign.variables, lead, tenant.name);
    const text = [template.header, fillIndexes(template.body, values), template.footer]
      .filter(Boolean)
      .join('\n\n');
    const messageId = current.messageId ?? `camp_${campaign.id}`;
    const message: Message = {
      ...templateMessage(messageId, now, template, values, text),
      auto: true,
      authorName: campaign.name,
      campaignId: campaign.id,
    };
    create?.();
    const chatRef = refs.conversations.doc(chat.id);
    tx.set(chatRef.collection('messages').doc(messageId), message);
    // Una campaña no revive chats cerrados ni los sube en la lista.
    tx.update(chatRef, {
      last: lastOf(message),
      ...(chat.status === 'abierta' ? { lastMessageAt: now } : {}),
    });
    tx.update(ref, {
      status: 'enviando',
      claimedAt: now,
      attempts: current.attempts + 1,
      conversationId: chat.id,
      messageId,
    });
    return { lead, chat, message, attempts: current.attempts + 1 };
  });
  if (!claimed) return null;

  const outcome = await deliver(tenant, channel, claimed.chat as Conversation, claimed.message);
  const now = Date.now();
  if (outcome.ok) {
    const batch = db().batch();
    batch.update(ref, { sentAt: now, error: null });
    batch.update(refs.leads.doc(claimed.lead.id), {
      lastCampaign: { id: campaign.id, at: now, replied: false, converted: false },
    });
    addTimeline(batch, tenant.id, claimed.lead.id, 'campana', `Recibió la campaña "${campaign.name}"`, SYSTEM, now);
    await batch.commit();
    // El estado puede haber avanzado por webhook: solo se corrige si sigue reclamado.
    await db().runTransaction(async (tx) => {
      const current = read<CampaignRecipient>(await tx.get(ref));
      if (current?.status === 'enviando') tx.update(ref, { status: 'enviado' });
    });
    return null;
  }

  const again = outcome.error.retryable && claimed.attempts < MAX_ATTEMPTS && !outcome.pause;
  await ref.update({
    status: again || outcome.pause ? 'pendiente' : 'fallido',
    error: outcome.error,
    nextAttemptAt: again ? now + retryDelay(claimed.attempts) : now,
    ...(outcome.pause ? { attempts: FieldValue.increment(-1) } : {}),
    ...(outcome.optOut ? { optedOut: true } : {}),
  });
  if (outcome.optOut) {
    const { setConsentFromChannel } = await import('./inbound');
    await setConsentFromChannel(tenant.id, claimed.lead.id, true, now, 'Dejó de aceptar promociones en WhatsApp');
  }
  return outcome.pause ? { pause: true, message: outcome.error.message } : null;
}

export async function deleteCampaign(tenant: Tenant, id: string, actor: ActorInfo): Promise<void> {
  const campaign = await getCampaign(tenant.id, id);
  if (campaign.status !== 'borrador' && campaign.status !== 'cancelada') {
    throw conflict('campana_en_curso', 'Solo se eliminan borradores o campañas canceladas');
  }
  await db().recursiveDelete(tenantRefs(tenant.id).campaigns.doc(id));
  const batch = db().batch();
  audit(batch, tenant.id, actor, {
    action: 'eliminar',
    entity: 'campana',
    entityId: id,
    summary: campaign.name,
  });
  await batch.commit();
}

export async function exportRecipients(tenant: Tenant, id: string): Promise<Response> {
  const campaign = await getCampaign(tenant.id, id);
  const snap = await tenantRefs(tenant.id).campaigns.doc(id).collection('recipients').limit(20_000).get();
  const rows = snap.docs.map((d) => {
    const r = read<CampaignRecipient>(d)!;
    return [
      r.name,
      r.phone ? formatPhone(r.phone) : '',
      RECIPIENT_LABEL[r.status],
      r.error?.message,
      Boolean(r.deliveredAt),
      Boolean(r.readAt),
      Boolean(r.repliedAt),
      Boolean(r.convertedAt),
      r.revenue,
      r.cost,
    ];
  });
  const csv = toCsv(
    ['Nombre', 'Teléfono', 'Estado', 'Error', 'Entregado', 'Leído', 'Respondió', 'Compró', 'Venta', 'Costo USD'],
    rows,
  );
  return new Response(csv, {
    headers: {
      'Content-Type': 'text/csv; charset=utf-8',
      'Content-Disposition': `attachment; filename="campana-${campaign.id}.csv"`,
    },
  });
}

/** Campañas que toca mover en este minuto */
export async function advanceAll(tenant: Tenant): Promise<number> {
  const active = await runQuery<Campaign>(tenant.id, activeCampaigns());
  const now = Date.now();
  const due = active.filter((c) => c.status === 'enviando' || (c.scheduledAt ?? 0) <= now);
  for (const c of due) await advanceCampaign(tenant, c.id);
  return due.length;
}

