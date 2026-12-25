import 'server-only';
import { FieldValue, type DocumentReference } from 'firebase-admin/firestore';
import { toCsv, type Cell } from '@/shared/csv';
import { CONSENT_LABEL, SOURCE_LABEL } from '@/shared/labels';
import { canSeeLead } from '@/shared/permissions';
import { formatPhone, normalizePhone } from '@/shared/phone';
import { leadSearch, leadsWithKeys, possibleDuplicates } from '@/shared/queries';
import { newlyReached, stat } from '@/shared/stats';
import { matchesWords, normalize, parseQuery } from '@/shared/text';
import { DAY, dateKey } from '@/shared/time';
import type { Consent, Conversation, CustomValue, Lead, Member, Task, Tenant } from '@/shared/types';
import { conflict, forbidden, invalid, notFound } from '../errors';
import { db } from '../firebase';
import { runQuery } from '../query';
import { getTeams, read, tenantRefs } from '../refs';
import { addTimeline, audit, notify, recordStats, type ActorInfo } from '../writers';
import { openChatIds, readOpen, writeMove } from './assign';
import { refreshCampaignSoon } from './campaign-stats';
import { buildLead, derived, dupKeys, findPerson, identityIds } from './lead-doc';

async function visible(
  tx: FirebaseFirestore.Transaction,
  tenantId: string,
  member: Member,
  id: string,
): Promise<Lead> {
  const lead = read<Lead>(await tx.get(tenantRefs(tenantId).leads.doc(id)));
  if (!lead || !canSeeLead(member, lead)) throw notFound('El lead');
  return lead;
}

export async function getVisibleLead(tenantId: string, member: Member, id: string): Promise<Lead> {
  const lead = read<Lead>(await tenantRefs(tenantId).leads.doc(id).get());
  if (!lead || !canSeeLead(member, lead)) throw notFound('El lead');
  return lead;
}

/** Deja solo campos que existen y con el tipo correcto. */
function cleanCustom(
  tenant: Tenant,
  custom: Record<string, CustomValue>,
): Record<string, CustomValue> {
  const out: Record<string, CustomValue> = {};
  for (const field of tenant.customFields) {
    const value = custom[field.id];
    if (value === undefined) continue;
    if (value === null || value === '') {
      out[field.id] = null;
      continue;
    }
    const bad = () => invalid(`Revisá el campo "${field.label}"`);
    if (field.type === 'numero' && typeof value !== 'number') throw bad();
    if (field.type === 'si_no' && typeof value !== 'boolean') throw bad();
    if (field.type === 'lista' && !field.options.includes(String(value))) throw bad();
    if ((field.type === 'texto' || field.type === 'fecha') && typeof value !== 'string') throw bad();
    out[field.id] = value;
  }
  return out;
}

function checkTags(tenant: Tenant, tagIds: string[] | undefined): void {
  if (tagIds?.some((id) => !tenant.tags.some((t) => t.id === id))) {
    throw invalid('Una de las etiquetas ya no existe');
  }
}

function parsePhone(tenant: Tenant, raw: string): string | null {
  if (!raw) return null;
  const phone = normalizePhone(raw, tenant.country);
  if (!phone) throw invalid('El teléfono no es válido. Escribilo con código de país, como +505 8888 0000');
  return phone;
}

export interface DuplicateInfo {
  id: string;
  name: string;
  phone: string | null;
  email: string;
  visible: boolean;
}

async function duplicatesOf(
  tenantId: string,
  member: Member,
  keys: string[],
  exceptId?: string,
): Promise<{ leads: Lead[]; info: DuplicateInfo[] }> {
  if (keys.length === 0) return { leads: [], info: [] };
  const leads = (await runQuery<Lead>(tenantId, leadsWithKeys(keys, 10))).filter(
    (l) => l.id !== exceptId && !l.archived,
  );
  return {
    leads,
    // De una ficha ajena solo se dice que existe.
    info: leads.map((l) => {
      const mine = canSeeLead(member, l);
      return {
        id: mine ? l.id : '',
        name: mine ? l.name : 'Una ficha de otra persona',
        phone: mine ? l.phone : null,
        email: mine ? l.email : '',
        visible: mine,
      };
    }),
  };
}

async function assertRoomForLeads(tenant: Tenant, extra: number): Promise<void> {
  const { count } = (await tenantRefs(tenant.id).leads.count().get()).data();
  if (count + extra > tenant.limits.leads) {
    throw conflict('limite_plan', `Tu plan permite ${tenant.limits.leads} leads. Hablá con Kodialabs para ampliarlo`);
  }
}

export interface CreateLeadInput {
  name: string;
  phone: string;
  email: string;
  city: string;
  source: Lead['source'];
  interest: string;
  budget: number | null;
  value: number | null;
  tagIds: string[];
  custom: Record<string, CustomValue>;
  consent: boolean;
  force: boolean;
}

export async function createLead(
  tenant: Tenant,
  member: Member,
  input: CreateLeadInput,
  actor: ActorInfo,
): Promise<{ id: string }> {
  checkTags(tenant, input.tagIds);
  const custom = cleanCustom(tenant, input.custom);
  const phone = parsePhone(tenant, input.phone);
  await assertRoomForLeads(tenant, 1);
  const { leads: same, info } = await duplicatesOf(
    tenant.id,
    member,
    dupKeys({ phone, email: input.email }),
  );
  if (same.length > 0 && !input.force) {
    throw conflict('duplicado', 'Ya existe alguien con ese teléfono o correo', { duplicates: info });
  }

  const refs = tenantRefs(tenant.id);
  const ref = refs.leads.doc();
  const teams = await getTeams(tenant.id);
  const teamId = member.teamIds.find((id) => teams.has(id)) ?? tenant.defaultTeamId;
  const now = Date.now();
  const lead = buildLead(
    ref.id,
    tenant,
    {
      name: input.name,
      phone,
      email: input.email,
      city: input.city,
      source: input.source,
      interest: input.interest,
      budget: input.budget,
      value: input.value,
      custom,
      tagIds: input.tagIds,
      teamId,
      owner: member.role === 'admin' ? null : { id: member.id, name: member.name },
      consent: input.consent
        ? { status: 'otorgado', at: now, source: `Registrado por ${member.name}` }
        : undefined,
      duplicated: same.length > 0,
    },
    now,
  );
  await db().runTransaction(async (tx) => {
    const person = await findPerson(tx, refs, lead);
    tx.set(ref, lead);
    // El teléfono ya puede pertenecer a otra ficha: se conserva a quién le llegan los mensajes.
    if (!person.leadId) {
      for (const id of identityIds(lead)) {
        tx.set(refs.identities.doc(id), { leadId: lead.id, conversations: {} }, { merge: true });
      }
    }
    for (const other of same) tx.update(refs.leads.doc(other.id), { duplicated: true });
    addTimeline(tx, tenant.id, lead.id, 'creado', 'Creó la ficha', actor, now);
    recordStats(
      tx,
      tenant,
      teamId,
      now,
      stat.newLead(lead.source, null),
      stat.stage([lead.stageId]),
    );
  });
  return { id: lead.id };
}

const FIELD_LABEL: Record<string, string> = {
  name: 'nombre',
  phone: 'teléfono',
  email: 'correo',
  city: 'ciudad',
  source: 'origen',
  interest: 'interés',
  budget: 'presupuesto',
  value: 'valor',
  tagIds: 'etiquetas',
  custom: 'datos adicionales',
};

export async function updateLead(
  tenant: Tenant,
  member: Member,
  id: string,
  input: Partial<Omit<CreateLeadInput, 'consent' | 'force'>>,
  actor: ActorInfo,
): Promise<{ duplicates: DuplicateInfo[] }> {
  checkTags(tenant, input.tagIds);
  const refs = tenantRefs(tenant.id);
  const before = await getVisibleLead(tenant.id, member, id);
  const phone = input.phone === undefined ? before.phone : parsePhone(tenant, input.phone);
  const email = input.email ?? before.email;
  const keys = dupKeys({ phone, email });
  const changedKeys = JSON.stringify(keys) !== JSON.stringify(before.dupKeys);
  const { leads: same, info } = changedKeys
    ? await duplicatesOf(tenant.id, member, keys, id)
    : { leads: [], info: [] };

  const chatRefs = (await refs.conversations.where('leadId', '==', id).limit(10).get()).docs.map((d) => d.ref);

  await db().runTransaction(async (tx) => {
    const lead = await visible(tx, tenant.id, member, id);
    const person = changedKeys ? await findPerson(tx, refs, { phone, userId: null }) : null;
    const chats = (chatRefs.length > 0 ? await tx.getAll(...chatRefs) : []).filter((d) => d.exists);
    const now = Date.now();
    const next = {
      ...lead,
      ...input,
      phone,
      email,
      custom: input.custom ? { ...lead.custom, ...cleanCustom(tenant, input.custom) } : lead.custom,
    };
    const changed = Object.keys(FIELD_LABEL).filter(
      (k) =>
        JSON.stringify(next[k as keyof Lead]) !== JSON.stringify(lead[k as keyof Lead]),
    );
    if (changed.length === 0) return;
    tx.update(refs.leads.doc(id), {
      ...Object.fromEntries(changed.map((k) => [k, next[k as keyof Lead]])),
      ...derived(next),
      ...(changedKeys ? { duplicated: same.length > 0 } : {}),
      updatedAt: now,
    });
    for (const other of same) tx.update(refs.leads.doc(other.id), { duplicated: true });
    if (person && !person.leadId && phone) {
      const conversations = Object.fromEntries(
        chats.map((d) => [(d.data() as Conversation).channelId, d.id]),
      );
      tx.set(refs.identities.doc(`tel_${phone}`), { leadId: id, conversations }, { merge: true });
    }
    if (changed.includes('name') || changed.includes('phone')) {
      for (const d of chats) {
        // Quien ya escribió conserva el número desde el que escribe: ahí llega la respuesta.
        const wrote = (d.data() as Conversation).lastInboundAt !== null;
        tx.update(d.ref, { 'contact.name': next.name, ...(wrote ? {} : { 'contact.phone': phone }) });
      }
    }
    addTimeline(
      tx,
      tenant.id,
      id,
      'edicion',
      `Cambió ${changed.map((k) => FIELD_LABEL[k]).join(', ')}`,
      actor,
      now,
    );
  });
  return { duplicates: info };
}

export async function moveLead(
  tenant: Tenant,
  member: Member,
  id: string,
  input: { stageId: string; lostReason: string; value?: number | null },
  actor: ActorInfo,
): Promise<void> {
  const target = tenant.stages.find((s) => s.id === input.stageId);
  if (!target) throw invalid('Esa etapa ya no existe');
  if (target.kind === 'perdida' && !input.lostReason) throw invalid('Elegí el motivo de la pérdida');
  const refs = tenantRefs(tenant.id);
  const campaignId = await db().runTransaction(async (tx) => {
    const lead = await visible(tx, tenant.id, member, id);
    const value = input.value === undefined ? lead.value : input.value;
    if (lead.stageId === target.id && value === lead.value) return null;
    const now = Date.now();
    const agent = lead.ownerId ?? member.id;
    const reached = newlyReached(tenant.stages, lead.reached, target.id);

    // Salir de "ganada" o "perdida" revierte lo que se había sumado.
    const undo =
      lead.stageKind === 'ganada'
        ? stat.won(lead.value ?? 0, lead.source, lead.ad, agent, -1)
        : lead.stageKind === 'perdida'
          ? stat.lost(lead.lostReason ?? '', -1)
          : null;
    const add =
      target.kind === 'ganada'
        ? stat.won(value ?? 0, lead.source, lead.ad, agent)
        : target.kind === 'perdida'
          ? stat.lost(input.lostReason)
          : null;
    recordStats(tx, tenant, lead.teamId, now, undo, add, reached.length > 0 ? stat.stage(reached) : null);

    const campaign =
      target.kind === 'ganada' &&
      lead.lastCampaign &&
      !lead.lastCampaign.converted &&
      now - lead.lastCampaign.at < tenant.attributionDays * DAY
        ? lead.lastCampaign
        : null;
    if (campaign) {
      tx.set(
        refs.campaigns.doc(campaign.id).collection('recipients').doc(id),
        { convertedAt: now, revenue: value ?? 0 },
        { merge: true },
      );
    }
    tx.update(refs.leads.doc(id), {
      stageId: target.id,
      stageKind: target.kind,
      stageChangedAt: lead.stageId === target.id ? lead.stageChangedAt : now,
      value,
      lostReason: target.kind === 'perdida' ? input.lostReason : null,
      updatedAt: now,
      lastActivityAt: now,
      ...Object.fromEntries(reached.map((s) => [`reached.${s}`, now])),
      ...(campaign ? { 'lastCampaign.converted': true } : {}),
    });
    const from = tenant.stages.find((s) => s.id === lead.stageId)?.name ?? 'una etapa eliminada';
    addTimeline(
      tx,
      tenant.id,
      id,
      'etapa',
      lead.stageId === target.id
        ? `Actualizó el valor de la venta`
        : `Pasó de ${from} a ${target.name}${input.lostReason && target.kind === 'perdida' ? `: ${input.lostReason}` : ''}`,
      actor,
      now,
    );
    if (target.kind !== 'abierta') {
      audit(tx, tenant.id, actor, {
        action: target.kind === 'ganada' ? 'venta_ganada' : 'venta_perdida',
        entity: 'lead',
        entityId: id,
        summary: `${lead.name}${value ? ` por ${value} ${tenant.currency}` : ''}`,
      });
    }
    return campaign?.id ?? null;
  });
  if (campaignId) refreshCampaignSoon(tenant.id, campaignId);
}

export async function changeConsent(
  tenant: Tenant,
  member: Member,
  id: string,
  input: { granted: boolean; source: string },
  actor: ActorInfo,
): Promise<void> {
  const refs = tenantRefs(tenant.id);
  await db().runTransaction(async (tx) => {
    const lead = await visible(tx, tenant.id, member, id);
    const now = Date.now();
    const consent: Consent = {
      status: input.granted ? 'otorgado' : 'revocado',
      at: now,
      source: `${input.source} (registró ${actor.name})`,
    };
    tx.update(refs.leads.doc(id), { consent, updatedAt: now });
    const text = `${CONSENT_LABEL[consent.status]}: ${input.source}`;
    addTimeline(tx, tenant.id, id, 'consentimiento', text, actor, now);
    audit(tx, tenant.id, actor, {
      action: 'consentimiento',
      entity: 'lead',
      entityId: id,
      summary: `${lead.name}. ${text}`,
    });
  });
}

/** La próxima acción es también una tarea: así aparece en la agenda y avisa. */
export async function setNextAction(
  tenant: Tenant,
  member: Member,
  id: string,
  input: { text: string; at: number | null },
  actor: ActorInfo,
): Promise<void> {
  const refs = tenantRefs(tenant.id);
  await db().runTransaction(async (tx) => {
    const lead = await visible(tx, tenant.id, member, id);
    const now = Date.now();
    const current = lead.nextAction;
    if (!input.text || input.at === null) {
      if (!current) return;
      tx.update(refs.leads.doc(id), { nextAction: null, updatedAt: now });
      tx.set(refs.tasks.doc(current.taskId), { done: true, doneAt: now }, { merge: true });
      addTimeline(tx, tenant.id, id, 'tarea', `Completó: ${current.text}`, actor, now);
      return;
    }
    const taskRef = current ? refs.tasks.doc(current.taskId) : refs.tasks.doc();
    const assignee = lead.ownerId
      ? { id: lead.ownerId, name: lead.ownerName ?? '' }
      : { id: member.id, name: member.name };
    const task: Omit<Task, 'id'> = {
      title: input.text,
      notes: '',
      dueAt: input.at,
      remindAt: input.at - 15 * 60_000,
      reminded: input.at - 15 * 60_000 <= now,
      done: false,
      doneAt: null,
      priority: 'normal',
      assigneeId: assignee.id,
      assigneeName: assignee.name,
      teamId: lead.teamId,
      leadId: id,
      leadName: lead.name,
      createdBy: member.id,
      createdAt: now,
    };
    tx.set(taskRef, task);
    tx.update(refs.leads.doc(id), {
      nextAction: { text: input.text, at: input.at, taskId: taskRef.id },
      updatedAt: now,
    });
    addTimeline(tx, tenant.id, id, 'tarea', `Próxima acción: ${input.text}`, actor, now);
  });
}

export async function addLeadNote(
  tenant: Tenant,
  member: Member,
  id: string,
  text: string,
  actor: ActorInfo,
): Promise<void> {
  await db().runTransaction(async (tx) => {
    await visible(tx, tenant.id, member, id);
    const now = Date.now();
    addTimeline(tx, tenant.id, id, 'nota', text, actor, now);
    tx.update(tenantRefs(tenant.id).leads.doc(id), { updatedAt: now });
  });
}

export async function assignLead(
  tenant: Tenant,
  member: Member,
  id: string,
  input: { memberId: string | null; teamId: string | null },
  actor: ActorInfo,
): Promise<void> {
  const refs = tenantRefs(tenant.id);
  const [teams, openIds] = await Promise.all([getTeams(tenant.id), openChatIds(tenant.id, id)]);
  await db().runTransaction(async (tx) => {
    const lead = await visible(tx, tenant.id, member, id);
    const target = input.memberId
      ? read<Member>(await tx.get(refs.members.doc(input.memberId)))
      : null;
    if (input.memberId && (!target || !target.active || target.role === 'lectura')) {
      throw invalid('Esa persona no puede llevar leads');
    }
    const teamId =
      input.teamId ??
      (target && !target.teamIds.includes(lead.teamId) ? target.teamIds[0] : undefined) ??
      lead.teamId;
    const team = teams.get(teamId);
    if (!team) throw invalid('Ese equipo ya no existe');
    const open = await readOpen(tx, tenant.id, id, openIds);
    const now = Date.now();
    const [chat, ...siblings] = open;
    if (chat) {
      writeMove(
        tx,
        {
          tenant,
          chat,
          siblings,
          to: target ? { id: target.id, name: target.name } : null,
          team,
          teams,
          reason: `Reasignado por ${actor.name}`,
          actor,
        },
        now,
      );
    } else {
      tx.update(refs.leads.doc(id), {
        ownerId: target?.id ?? null,
        ownerName: target?.name ?? null,
        teamId: team.id,
        updatedAt: now,
      });
      addTimeline(tx, tenant.id, id, 'asignacion', `Asignado a ${target?.name ?? team.name}`, actor, now);
      if (target && target.id !== actor.id) {
        notify(tx, tenant.id, target.id, {
          type: 'asignacion',
          title: `Nuevo lead: ${lead.name}`,
          body: `Te lo asignó ${actor.name}`,
          link: `/leads?id=${id}`,
        });
      }
    }
    audit(tx, tenant.id, actor, {
      action: 'asignar',
      entity: 'lead',
      entityId: id,
      summary: `${lead.name}: de ${lead.ownerName ?? 'nadie'} a ${target?.name ?? team.name}`,
    });
  });
}

export async function searchLeads(
  tenant: Tenant,
  member: Member,
  q: string,
): Promise<{ leads: Lead[] }> {
  const { token, words } = parseQuery(q);
  if (!token) return { leads: [] };
  const found = await runQuery<Lead>(tenant.id, leadSearch(token, 200));
  return {
    leads: found
      .filter(
        (l) =>
          !l.archived &&
          canSeeLead(member, l) &&
          matchesWords(`${l.name} ${l.username ?? ''} ${l.phone ?? ''} ${l.email}`, words),
      )
      .sort((a, b) => b.lastActivityAt - a.lastActivityAt)
      .slice(0, 50),
  };
}

// ───────────────────────── Duplicados

export async function listDuplicates(
  tenant: Tenant,
  member: Member,
): Promise<{ groups: { key: string; leads: Lead[] }[] }> {
  const flagged = (await runQuery<Lead>(tenant.id, possibleDuplicates(300))).filter((l) =>
    canSeeLead(member, l),
  );
  const byKey = new Map<string, Lead[]>();
  for (const lead of flagged) {
    for (const key of lead.dupKeys) byKey.set(key, [...(byKey.get(key) ?? []), lead]);
  }
  const seen = new Set<string>();
  const groups: { key: string; leads: Lead[] }[] = [];
  for (const [key, leads] of byKey) {
    const id = leads
      .map((l) => l.id)
      .sort()
      .join();
    if (leads.length < 2 || seen.has(id)) continue;
    seen.add(id);
    groups.push({ key, leads: leads.sort((a, b) => a.createdAt - b.createdAt) });
  }
  return { groups };
}

/** Une dos fichas: se conserva `keep`, que hereda lo que le falte y todo el historial. */
export async function mergeLeads(
  tenant: Tenant,
  member: Member,
  keepId: string,
  mergeId: string,
  actor: ActorInfo,
): Promise<void> {
  if (keepId === mergeId) throw invalid('Elegí dos fichas distintas');
  const refs = tenantRefs(tenant.id);
  await db().runTransaction(async (tx) => {
    const keep = await visible(tx, tenant.id, member, keepId);
    const gone = await visible(tx, tenant.id, member, mergeId);
    const [chats, tasks, identities] = await Promise.all([
      tx.get(refs.conversations.where('leadId', '==', mergeId)),
      tx.get(refs.tasks.where('leadId', '==', mergeId)),
      tx.get(refs.identities.where('leadId', 'in', [keepId, mergeId])),
    ]);
    const now = Date.now();
    const pick = <K extends keyof Lead>(k: K) => (keep[k] ? keep[k] : gone[k]);
    const merged = {
      name: keep.name,
      phone: pick('phone'),
      userId: pick('userId'),
      username: pick('username'),
      email: pick('email'),
      city: pick('city'),
      interest: pick('interest'),
      budget: pick('budget'),
      value: pick('value'),
      ad: pick('ad'),
      custom: { ...gone.custom, ...Object.fromEntries(Object.entries(keep.custom).filter(([, v]) => v !== null)) },
      tagIds: [...new Set([...keep.tagIds, ...gone.tagIds])],
      reached: { ...gone.reached, ...keep.reached },
      // Una baja en cualquiera de las dos fichas manda.
      consent:
        [keep.consent, gone.consent].find((c) => c.status === 'revocado') ??
        [keep.consent, gone.consent].find((c) => c.status === 'otorgado') ??
        keep.consent,
      createdAt: Math.min(keep.createdAt, gone.createdAt),
      lastActivityAt: Math.max(keep.lastActivityAt, gone.lastActivityAt),
    };
    tx.update(refs.leads.doc(keepId), {
      ...merged,
      ...derived(merged),
      duplicated: false,
      updatedAt: now,
    });
    tx.update(refs.leads.doc(mergeId), {
      archived: true,
      duplicated: false,
      search: [],
      dupKeys: [],
      updatedAt: now,
    });
    for (const d of chats.docs) tx.update(d.ref, { leadId: keepId, 'contact.name': keep.name });
    for (const d of tasks.docs) tx.update(d.ref, { leadId: keepId, leadName: keep.name });
    const conversations: Record<string, string> = {};
    for (const d of identities.docs) Object.assign(conversations, d.data().conversations as object);
    for (const d of identities.docs) {
      const own = d.data() as { conversations: Record<string, string> };
      tx.set(d.ref, { leadId: keepId, conversations: { ...conversations, ...own.conversations } });
    }
    addTimeline(tx, tenant.id, keepId, 'fusion', `Unió la ficha de ${gone.name}`, actor, now);
    audit(tx, tenant.id, actor, {
      action: 'fusionar',
      entity: 'lead',
      entityId: keepId,
      summary: `${gone.name} se unió a ${keep.name}`,
    });
  });

  // El historial de la ficha absorbida se copia aparte: puede ser largo.
  const old = await refs.leads.doc(mergeId).collection('timeline').limit(400).get();
  if (!old.empty) {
    const batch = db().batch();
    for (const d of old.docs) {
      batch.set(refs.leads.doc(keepId).collection('timeline').doc(d.id), d.data());
    }
    await batch.commit();
  }
}

/** Borra a una persona y todo su rastro (derecho a la eliminación de datos). */
export async function deleteLead(
  tenant: Tenant,
  id: string,
  actor: ActorInfo,
): Promise<void> {
  const refs = tenantRefs(tenant.id);
  const lead = read<Lead>(await refs.leads.doc(id).get());
  if (!lead) throw notFound('El lead');
  const [chats, tasks, identities] = await Promise.all([
    refs.conversations.where('leadId', '==', id).get(),
    refs.tasks.where('leadId', '==', id).get(),
    refs.identities.where('leadId', '==', id).get(),
  ]);
  for (const d of chats.docs) {
    const chat = read<Conversation>(d)!;
    if (chat.status === 'abierta' && chat.assigneeId) {
      await refs.members.doc(chat.assigneeId).update({ openCount: FieldValue.increment(-1) });
    }
    const files = await refs.media.where('conversationId', '==', d.id).get();
    for (const f of files.docs) await db().recursiveDelete(f.ref);
    await db().recursiveDelete(d.ref);
  }
  await db().recursiveDelete(refs.leads.doc(id));
  const batch = db().batch();
  for (const d of [...tasks.docs, ...identities.docs]) batch.delete(d.ref);
  audit(batch, tenant.id, actor, {
    action: 'eliminar',
    entity: 'lead',
    entityId: id,
    // Sin nombre ni teléfono: el rastro no debe conservar los datos que se pidió borrar.
    summary: `Eliminó un lead y ${chats.size} conversaciones`,
  });
  await batch.commit();
}

// ───────────────────────── Importar y exportar

export interface ImportRow {
  name: string;
  phone: string;
  email: string;
  city: string;
  interest: string;
  budget: string;
  value: string;
  tags: string;
  consent: string;
}

export interface ImportResult {
  created: number;
  updated: number;
  skipped: number;
  errors: { row: number; message: string }[];
}

/** "US$ 1,250.50", "1.250,50" y "1250.5" son el mismo número. */
export function parseAmount(raw: string): number | null {
  const text = raw.replace(/[^\d.,-]/g, '');
  if (!/\d/.test(text)) return null;
  const last = Math.max(text.lastIndexOf('.'), text.lastIndexOf(','));
  const decimals = last >= 0 ? text.length - last - 1 : 0;
  const separators = (text.match(/[.,]/g) ?? []).length;
  // Un solo separador con tres cifras detrás marca miles, no decimales.
  const isDecimal = last >= 0 && decimals !== 3 && (separators === 1 || decimals <= 2);
  const integer = (isDecimal ? text.slice(0, last) : text).replace(/[.,]/g, '');
  const value = Number(isDecimal ? `${integer}.${text.slice(last + 1)}` : integer);
  return Number.isFinite(value) && value >= 0 ? value : null;
}

const YES = new Set(['si', 's', 'yes', 'y', '1', 'true', 'x', 'verdadero', 'acepta']);

export async function importLeads(
  tenant: Tenant,
  member: Member,
  input: { rows: ImportRow[]; onDuplicate: 'omitir' | 'actualizar'; consentConfirmed: boolean },
  actor: ActorInfo,
): Promise<ImportResult> {
  await assertRoomForLeads(tenant, input.rows.length);
  const refs = tenantRefs(tenant.id);
  const teams = await getTeams(tenant.id);
  const teamId = member.teamIds.find((id) => teams.has(id)) ?? tenant.defaultTeamId;
  const result: ImportResult = { created: 0, updated: 0, skipped: 0, errors: [] };
  const now = Date.now();

  const rows = input.rows.map((row, i) => {
    const phone = row.phone ? normalizePhone(row.phone, tenant.country) : null;
    const email = normalize(row.email);
    let error = '';
    if (row.phone && !phone) error = `Teléfono no válido: ${row.phone}`;
    // Sin uno de los dos no hay cómo reconocer a la persona si se importa otra vez.
    else if (!phone && !email) error = row.name ? 'Falta el teléfono o el correo' : 'La fila está vacía';
    else if (email && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) error = `Correo no válido: ${row.email}`;
    return { row, index: i + 1, phone, email, keys: dupKeys({ phone, email }), error };
  });

  // Duplicados que ya existen, consultados en grupos.
  const keys = [...new Set(rows.filter((r) => !r.error).flatMap((r) => r.keys))];
  const existing = new Map<string, Lead>();
  for (let i = 0; i < keys.length; i += 25) {
    const found = await runQuery<Lead>(tenant.id, leadsWithKeys(keys.slice(i, i + 25), 200));
    for (const lead of found) {
      if (!lead.archived) for (const k of lead.dupKeys) if (!existing.has(k)) existing.set(k, lead);
    }
  }

  const tagByName = new Map(tenant.tags.map((t) => [normalize(t.name), t.id]));
  const writer = db().batch();
  const seen = new Set<string>();
  for (const { row, index, phone, email, keys: own, error } of rows) {
    if (error) {
      result.errors.push({ row: index, message: error });
      continue;
    }
    if (own.some((k) => seen.has(k))) {
      result.skipped++;
      continue;
    }
    for (const k of own) seen.add(k);
    const tagIds = row.tags
      .split(/[;,|]/)
      .map((t) => tagByName.get(normalize(t)))
      .filter((t) => t !== undefined);
    const consented = input.consentConfirmed && YES.has(normalize(row.consent));
    const match = own.map((k) => existing.get(k)).find(Boolean);

    if (match) {
      if (input.onDuplicate === 'omitir' || !canSeeLead(member, match)) {
        result.skipped++;
        continue;
      }
      // Solo completa lo que falta: un archivo viejo no debe pisar datos recientes.
      const patch: Partial<Lead> = {
        ...(!match.email && email ? { email } : {}),
        ...(!match.city && row.city ? { city: row.city } : {}),
        ...(!match.interest && row.interest ? { interest: row.interest } : {}),
        ...(match.budget === null && row.budget ? { budget: parseAmount(row.budget) } : {}),
        ...(match.value === null && row.value ? { value: parseAmount(row.value) } : {}),
        ...(tagIds.length > 0 ? { tagIds: [...new Set([...match.tagIds, ...tagIds])] } : {}),
        ...(consented && match.consent.status === 'pendiente'
          ? { consent: { status: 'otorgado' as const, at: now, source: `Importado por ${member.name}` } }
          : {}),
      };
      if (Object.keys(patch).length === 0) {
        result.skipped++;
        continue;
      }
      writer.update(refs.leads.doc(match.id), {
        ...patch,
        ...derived({ ...match, ...patch }),
        updatedAt: now,
      });
      addTimeline(writer, tenant.id, match.id, 'edicion', 'Completó datos desde un archivo', actor, now);
      result.updated++;
      continue;
    }

    const ref = refs.leads.doc();
    const lead = buildLead(
      ref.id,
      tenant,
      {
        name: row.name || formatPhone(phone) || email,
        phone,
        email,
        city: row.city,
        source: 'importado',
        interest: row.interest,
        budget: row.budget ? parseAmount(row.budget) : null,
        value: row.value ? parseAmount(row.value) : null,
        tagIds,
        teamId,
        consent: consented
          ? { status: 'otorgado', at: now, source: `Importado por ${member.name}` }
          : undefined,
      },
      now,
    );
    writer.set(ref, lead);
    for (const id of identityIds(lead)) {
      writer.set(refs.identities.doc(id), { leadId: lead.id, conversations: {} }, { merge: true });
    }
    result.created++;
  }
  if (result.created > 0) {
    recordStats(
      writer,
      tenant,
      teamId,
      now,
      ...Array.from({ length: result.created }, () => stat.newLead('importado', null)),
      ...Array.from({ length: result.created }, () => stat.stage([tenant.stages[0]!.id])),
    );
  }
  audit(writer, tenant.id, actor, {
    action: 'importar',
    entity: 'lead',
    entityId: '',
    summary: `${result.created} nuevos, ${result.updated} actualizados, ${result.skipped} omitidos, ${result.errors.length} con error`,
  });
  await writer.commit();
  return result;
}

const EXPORT_PAGE = 500;

/** Exporta por partes para no cargar toda la base en memoria. */
export async function exportLeads(
  tenant: Tenant,
  member: Member,
  actor: ActorInfo,
): Promise<Response> {
  if (member.role === 'supervisor' && member.teamIds.length === 0) {
    throw forbidden('No tenés equipos asignados');
  }
  const refs = tenantRefs(tenant.id);
  const stages = new Map(tenant.stages.map((s) => [s.id, s.name]));
  const tags = new Map(tenant.tags.map((t) => [t.id, t.name]));
  const teams = await getTeams(tenant.id);
  const day = (ts: number | null) => (ts ? dateKey(ts, tenant.timezone) : '');
  const headers = [
    'Nombre', 'Teléfono', 'Correo', 'Ciudad', 'Origen', 'Anuncio', 'Campaña del anuncio', 'Interés',
    'Presupuesto', 'Etapa', 'Valor', 'Responsable', 'Equipo', 'Próxima acción', 'Fecha próxima acción',
    'Consentimiento', 'Motivo de pérdida', 'Etiquetas', 'Creado', 'Última actividad',
    ...tenant.customFields.map((f) => f.label),
  ];
  const line = (l: Lead): Cell[] => [
    l.name, l.phone ? formatPhone(l.phone) : '', l.email, l.city, SOURCE_LABEL[l.source],
    l.ad?.title, l.ad?.campaign, l.interest, l.budget, stages.get(l.stageId), l.value, l.ownerName,
    teams.get(l.teamId)?.name, l.nextAction?.text, day(l.nextAction?.at ?? null),
    CONSENT_LABEL[l.consent.status], l.lostReason,
    l.tagIds.map((t) => tags.get(t)).filter(Boolean).join('; '),
    day(l.createdAt), day(l.lastActivityAt),
    ...tenant.customFields.map((f) => l.custom[f.id]),
  ];

  const batch = db().batch();
  audit(batch, tenant.id, actor, {
    action: 'exportar',
    entity: 'lead',
    entityId: '',
    summary: 'Exportó leads a CSV',
  });
  await batch.commit();

  const encoder = new TextEncoder();
  let cursor: DocumentReference | null = null;
  let started = false;
  const stream = new ReadableStream<Uint8Array>({
    async pull(controller) {
      let query = refs.leads.orderBy('__name__').limit(EXPORT_PAGE);
      if (cursor) query = query.startAfter(cursor);
      const snap = await query.get();
      const rows = snap.docs
        .map((d) => read<Lead>(d)!)
        .filter((l) => !l.archived && canSeeLead(member, l))
        .map(line);
      const csv = toCsv(headers, rows);
      // El encabezado va una sola vez.
      controller.enqueue(encoder.encode(started ? csv.slice(csv.indexOf('\r\n') + 2) : csv));
      started = true;
      cursor = snap.docs.at(-1)?.ref ?? null;
      if (snap.size < EXPORT_PAGE) controller.close();
    },
  });
  return new Response(stream, {
    headers: {
      'Content-Type': 'text/csv; charset=utf-8',
      'Content-Disposition': `attachment; filename="leads-${dateKey(Date.now(), tenant.timezone)}.csv"`,
    },
  });
}

