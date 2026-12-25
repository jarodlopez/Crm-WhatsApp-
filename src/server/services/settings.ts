import 'server-only';
import type { z } from 'zod';
import { INDUSTRY_TEMPLATES } from '@/shared/industries';
import type * as schemas from '@/shared/schemas';
import type { Industry, MessageTemplate, QuickReply, Team, Tenant } from '@/shared/types';
import { conflict, invalid, notFound } from '../errors';
import { db } from '../firebase';
import { forget, getTeams, read, tenantRefs } from '../refs';
import { audit, type ActorInfo } from '../writers';

type SettingsInput = z.infer<typeof schemas.updateSettings>;
type TeamInput = z.infer<typeof schemas.saveTeam>;

async function leadsInStage(tenantId: string, stageId: string): Promise<number> {
  const snap = await tenantRefs(tenantId)
    .leads.where('archived', '==', false)
    .where('stageId', '==', stageId)
    .count()
    .get();
  return snap.data().count;
}

const LABEL: Partial<Record<keyof SettingsInput, string>> = {
  schedule: 'horario',
  holidays: 'feriados',
  catalog: 'catálogo',
  stages: 'etapas',
  customFields: 'campos',
  tags: 'etiquetas',
  skills: 'habilidades',
  routingRules: 'reglas de asignación',
  optOut: 'bajas',
  optIn: 'altas',
  rates: 'tarifas',
  branches: 'sucursales',
  lostReasons: 'motivos de pérdida',
  replyCategories: 'categorías',
};

export async function updateSettings(
  tenant: Tenant,
  input: SettingsInput,
  actor: ActorInfo,
): Promise<void> {
  const teams = await getTeams(tenant.id);
  if (input.defaultTeamId && !teams.has(input.defaultTeamId)) throw invalid('Ese equipo ya no existe');
  if (input.routingRules?.some((r) => !teams.has(r.then.teamId))) {
    throw invalid('Una regla apunta a un equipo que ya no existe');
  }
  if (input.stages) {
    // Quitar una etapa con fichas dentro las haría desaparecer del pipeline.
    for (const before of tenant.stages) {
      const after = input.stages.find((s) => s.id === before.id);
      if (after && after.kind === before.kind) continue;
      const count = await leadsInStage(tenant.id, before.id);
      if (count > 0) {
        throw conflict(
          'etapa_en_uso',
          after
            ? `"${before.name}" tiene ${count} leads. Movelos antes de cambiar su tipo`
            : `"${before.name}" tiene ${count} leads. Movelos antes de quitarla`,
        );
      }
    }
  }
  const batch = db().batch();
  const refs = tenantRefs(tenant.id);
  batch.update(refs.root, { ...input, updatedAt: Date.now() });
  const keys = (Object.keys(input) as (keyof SettingsInput)[]).map((k) => LABEL[k] ?? 'datos del negocio');
  audit(batch, tenant.id, actor, {
    action: 'editar',
    entity: 'ajustes',
    entityId: tenant.id,
    summary: `Cambió ${[...new Set(keys)].join(', ')}`,
  });
  if (input.name && input.name !== tenant.name) {
    const users = await db().collection('users').where(`tenants.${tenant.id}`, '>', '').get();
    for (const u of users.docs) batch.update(u.ref, { [`tenantNames.${tenant.id}`]: input.name });
  }
  await batch.commit();
  forget(tenant.id);
}

/** Suma lo de la plantilla de rubro sin borrar lo que ya existe. */
export async function applyIndustry(
  tenant: Tenant,
  industry: Industry,
  actor: ActorInfo,
): Promise<void> {
  const t = INDUSTRY_TEMPLATES[industry];
  const leads = (await tenantRefs(tenant.id).leads.where('archived', '==', false).count().get()).data().count;
  const add = <T extends { id: string }>(current: T[], extra: T[]) => [
    ...current,
    ...extra.filter((x) => !current.some((c) => c.id === x.id)),
  ];
  const addText = (current: string[], extra: string[]) => [...new Set([...current, ...extra])];
  const refs = tenantRefs(tenant.id);
  const batch = db().batch();
  batch.update(refs.root, {
    industry,
    // Con fichas cargadas, las etapas se conservan: cambiarlas las dejaría sin lugar.
    ...(leads === 0 ? { stages: t.stages } : {}),
    customFields: add(tenant.customFields, t.customFields).slice(0, 40),
    tags: add(tenant.tags, t.tags).slice(0, 100),
    skills: addText(tenant.skills, t.skills).slice(0, 50),
    lostReasons: addText(tenant.lostReasons, t.lostReasons).slice(0, 30),
    replyCategories: addText(tenant.replyCategories, t.replyCategories).slice(0, 30),
    catalog: add(
      tenant.catalog,
      t.catalog.map((c) => ({ ...c, active: true })),
    ),
    updatedAt: Date.now(),
  });
  const [replies, templates, channels] = await Promise.all([
    refs.quickReplies.get(),
    refs.templates.get(),
    refs.channels.get(),
  ]);
  const channelId = channels.docs[0]?.id;
  addIndustryContent(batch, tenant.id, industry, {
    ownerId: actor.id,
    channelId: channelId ?? null,
    shortcuts: new Set(replies.docs.map((d) => d.data().shortcut as string)),
    names: new Set(templates.docs.map((d) => d.data().name as string)),
    approved: false,
  });
  audit(batch, tenant.id, actor, {
    action: 'plantilla_rubro',
    entity: 'ajustes',
    entityId: tenant.id,
    summary: `Aplicó la plantilla ${t.label}`,
  });
  await batch.commit();
  forget(tenant.id);
}

/** Respuestas rápidas y plantillas de mensaje del rubro */
export function addIndustryContent(
  batch: FirebaseFirestore.WriteBatch,
  tenantId: string,
  industry: Industry,
  options: {
    ownerId: string;
    channelId: string | null;
    shortcuts: Set<string>;
    names: Set<string>;
    approved: boolean;
  },
): void {
  const refs = tenantRefs(tenantId);
  const t = INDUSTRY_TEMPLATES[industry];
  const now = Date.now();
  for (const r of t.quickReplies) {
    if (options.shortcuts.has(r.shortcut)) continue;
    batch.set(refs.quickReplies.doc(), {
      ...r,
      scope: 'negocio',
      teamId: null,
      ownerId: options.ownerId,
      media: null,
      uses: 0,
      createdAt: now,
      updatedAt: now,
    } satisfies Omit<QuickReply, 'id'>);
  }
  if (!options.channelId) return;
  for (const m of t.templates) {
    if (options.names.has(m.name)) continue;
    batch.set(refs.templates.doc(), {
      ...m,
      language: 'es',
      status: options.approved ? 'aprobada' : 'borrador',
      channelId: options.channelId,
      externalId: '',
      rejectedReason: '',
      createdAt: now,
      updatedAt: now,
    } satisfies Omit<MessageTemplate, 'id'>);
  }
}

// ───────────────────────── Equipos

export async function saveTeam(
  tenant: Tenant,
  id: string | null,
  input: TeamInput,
  actor: ActorInfo,
): Promise<{ id: string }> {
  const refs = tenantRefs(tenant.id);
  const before = id ? read<Team>(await refs.teams.doc(id).get()) : null;
  if (id && !before) throw notFound('El equipo');
  const ref = id ? refs.teams.doc(id) : refs.teams.doc();
  const batch = db().batch();
  batch.set(ref, {
    ...input,
    cursor: before?.cursor ?? null,
    createdAt: before?.createdAt ?? Date.now(),
  } satisfies Omit<Team, 'id'>);
  audit(batch, tenant.id, actor, {
    action: id ? 'editar' : 'crear',
    entity: 'equipo',
    entityId: ref.id,
    summary: input.name,
  });
  await batch.commit();
  forget(tenant.id);
  return { id: ref.id };
}

export async function deleteTeam(tenant: Tenant, id: string, actor: ActorInfo): Promise<void> {
  const refs = tenantRefs(tenant.id);
  const team = read<Team>(await refs.teams.doc(id).get());
  if (!team) throw notFound('El equipo');
  if (tenant.defaultTeamId === id) {
    throw conflict('equipo_principal', 'Es el equipo principal. Elegí otro antes de eliminarlo');
  }
  if (tenant.routingRules.some((r) => r.then.teamId === id)) {
    throw conflict('equipo_en_uso', 'Una regla de asignación usa este equipo');
  }
  const [chats, leads, members, channels] = await Promise.all([
    refs.conversations.where('teamId', '==', id).where('status', '==', 'abierta').count().get(),
    refs.leads.where('teamId', '==', id).where('archived', '==', false).count().get(),
    refs.members.where('teamIds', 'array-contains', id).where('active', '==', true).count().get(),
    refs.channels.where('teamId', '==', id).count().get(),
  ]);
  const uses = (
    [
      [chats.data().count, 'chat abierto', 'chats abiertos'],
      [leads.data().count, 'lead', 'leads'],
      [members.data().count, 'persona', 'personas'],
      [channels.data().count, 'número', 'números'],
    ] as const
  ).filter(([n]) => n > 0);
  if (uses.length > 0) {
    throw conflict(
      'equipo_en_uso',
      `Todavía tiene ${uses.map(([n, one, many]) => `${n} ${n === 1 ? one : many}`).join(', ')}. Pasalos a otro equipo primero`,
    );
  }
  const batch = db().batch();
  batch.delete(refs.teams.doc(id));
  audit(batch, tenant.id, actor, {
    action: 'eliminar',
    entity: 'equipo',
    entityId: id,
    summary: team.name,
  });
  await batch.commit();
  forget(tenant.id);
}
