import 'server-only';
import type { z } from 'zod';
import { DEFAULT_RATES } from '@/shared/campaigns';
import { INDUSTRY_TEMPLATES } from '@/shared/industries';
import type * as schemas from '@/shared/schemas';
import { officeWeek } from '@/shared/schedule';
import { DEFAULT_SLA } from '@/shared/sla';
import type { Channel, Industry, Plan, PlanLimits, Team, Tenant } from '@/shared/types';
import { conflict, invalid, notFound } from '../errors';
import { db } from '../firebase';
import { channelIndexRef, forget, read, tenantRefs } from '../refs';
import { audit, type ActorInfo } from '../writers';
import { addMember } from './accounts';
import { addIndustryContent } from './settings';

/** Alta y administración de negocios. Solo Kodialabs. */

export const DEFAULT_PLANS: Plan[] = [
  {
    id: 'inicio',
    name: 'Inicio',
    price: 39,
    limits: { members: 3, channels: 1, leads: 2_000, campaignMessagesPerMonth: 1_000 },
    active: true,
    order: 1,
  },
  {
    id: 'crecimiento',
    name: 'Crecimiento',
    price: 99,
    limits: { members: 12, channels: 3, leads: 20_000, campaignMessagesPerMonth: 10_000 },
    active: true,
    order: 2,
  },
  {
    id: 'empresa',
    name: 'Empresa',
    price: 249,
    limits: { members: 60, channels: 10, leads: 200_000, campaignMessagesPerMonth: 100_000 },
    active: true,
    order: 3,
  },
];

export const DEFAULT_ASSIGNMENT: Team['assignment'] = {
  strategy: 'carga',
  maxOpen: 25,
  sticky: true,
  respectSchedule: true,
  requireOnline: false,
  reassignOnBreach: false,
  maxReassignments: 2,
};

export function buildTenant(input: {
  id: string;
  name: string;
  industry: Industry;
  plan: Plan;
  country: string;
  timezone: string;
  currency: string;
  defaultTeamId: string;
  demo: boolean;
  at: number;
}): Tenant {
  const t = INDUSTRY_TEMPLATES[input.industry];
  return {
    id: input.id,
    name: input.name,
    legalName: '',
    industry: input.industry,
    status: 'activo',
    planId: input.plan.id,
    planName: input.plan.name,
    limits: input.plan.limits,
    country: input.country,
    timezone: input.timezone,
    currency: input.currency,
    contact: { person: '', email: '', phone: '', website: '', address: '' },
    branches: [],
    schedule: officeWeek({ start: '08:00', end: '18:00' }, { start: '08:00', end: '13:00' }),
    holidays: [],
    catalog: t.catalog.map((c) => ({ ...c, active: true })),
    stages: t.stages,
    lostReasons: t.lostReasons,
    customFields: t.customFields,
    tags: t.tags,
    skills: t.skills,
    replyCategories: t.replyCategories,
    routingRules: [],
    defaultTeamId: input.defaultTeamId,
    optOut: {
      keywords: ['baja', 'salir', 'stop', 'cancelar suscripcion', 'no mas mensajes'],
      reply: 'Listo, no te enviaremos más promociones. Si cambiás de idea, respondé ALTA.',
    },
    optIn: {
      keywords: ['alta', 'acepto', 'suscribirme'],
      reply: '¡Gracias! Vas a recibir nuestras novedades. Respondé BAJA cuando quieras dejar de recibirlas.',
    },
    rates: DEFAULT_RATES,
    attributionDays: 7,
    demo: input.demo,
    createdAt: input.at,
    updatedAt: input.at,
  };
}

export async function ensurePlans(): Promise<Plan[]> {
  const col = db().collection('plans');
  const snap = await col.get();
  if (!snap.empty) return snap.docs.map((d) => read<Plan>(d)!).sort((a, b) => a.order - b.order);
  const batch = db().batch();
  for (const plan of DEFAULT_PLANS) batch.set(col.doc(plan.id), plan);
  await batch.commit();
  return DEFAULT_PLANS;
}

export async function createTenant(
  input: z.infer<typeof schemas.createTenant>,
  actor: ActorInfo,
  demo: boolean,
): Promise<{ id: string; link: string | null; existing: boolean }> {
  const plan = (await ensurePlans()).find((p) => p.id === input.planId);
  if (!plan) throw invalid('Elegí un plan');
  const ref = db().collection('tenants').doc();
  const refs = tenantRefs(ref.id);
  const now = Date.now();
  const teamRef = refs.teams.doc('atencion');
  const channelRef = refs.channels.doc('pruebas');
  const tenant = buildTenant({
    id: ref.id,
    name: input.name,
    industry: input.industry,
    plan,
    country: input.country,
    timezone: input.timezone,
    currency: input.currency,
    defaultTeamId: teamRef.id,
    demo,
    at: now,
  });
  const batch = db().batch();
  batch.set(ref, tenant);
  batch.set(teamRef, {
    name: 'Atención al cliente',
    color: 'lima',
    assignment: DEFAULT_ASSIGNMENT,
    sla: DEFAULT_SLA,
    cursor: null,
    createdAt: now,
  } satisfies Omit<Team, 'id'>);
  batch.set(channelRef, {
    kind: 'simulador',
    name: 'Número de pruebas',
    phone: '',
    phoneNumberId: `sim_${ref.id}`,
    wabaId: '',
    verifiedName: '',
    status: 'conectado',
    active: true,
    teamId: teamRef.id,
    hasToken: false,
    dailyLimit: 1000,
    ratePerMinute: 120,
    quality: 'GREEN',
    lastInboundAt: null,
    lastError: null,
    simError: null,
    createdAt: now,
  } satisfies Omit<Channel, 'id'>);
  batch.set(channelIndexRef(`sim_${ref.id}`), {
    tenantId: ref.id,
    channelId: channelRef.id,
    kind: 'simulador',
  });
  addIndustryContent(batch, ref.id, input.industry, {
    ownerId: actor.id,
    channelId: channelRef.id,
    shortcuts: new Set(),
    names: new Set(),
    approved: false,
  });
  audit(batch, ref.id, actor, {
    action: 'crear',
    entity: 'negocio',
    entityId: ref.id,
    summary: input.name,
  });
  await batch.commit();
  const admin = await addMember(
    tenant,
    {
      name: input.adminName,
      email: input.adminEmail,
      role: 'admin',
      teamIds: [teamRef.id],
      skills: [],
      schedule: null,
      maxOpen: null,
    },
    actor,
  );
  return { id: ref.id, link: admin.link, existing: admin.existing };
}

export interface TenantSummary {
  id: string;
  name: string;
  industry: Industry;
  status: Tenant['status'];
  planId: string;
  planName: string;
  limits: PlanLimits;
  country: string;
  demo: boolean;
  createdAt: number;
  usage: { members: number; channels: number; leads: number; openChats: number };
}

/** La cuenta demo de superadmin solo ve negocios de demostración. */
export async function listTenants(demoOnly: boolean): Promise<TenantSummary[]> {
  const col = db().collection('tenants');
  const snap = await (demoOnly ? col.where('demo', '==', true) : col).limit(500).get();
  return Promise.all(
    snap.docs.map(async (d) => {
      const t = read<Tenant>(d)!;
      const refs = tenantRefs(t.id);
      const count = async (q: FirebaseFirestore.Query) => (await q.count().get()).data().count;
      const [members, channels, leads, openChats] = await Promise.all([
        count(refs.members.where('active', '==', true)),
        count(refs.channels),
        count(refs.leads),
        count(refs.conversations.where('status', '==', 'abierta')),
      ]);
      return {
        id: t.id,
        name: t.name,
        industry: t.industry,
        status: t.status,
        planId: t.planId,
        planName: t.planName,
        limits: t.limits,
        country: t.country,
        demo: t.demo,
        createdAt: t.createdAt,
        usage: { members, channels, leads, openChats },
      };
    }),
  );
}

export async function updateTenant(
  id: string,
  input: z.infer<typeof schemas.updateTenant>,
  actor: ActorInfo,
  demoOnly: boolean,
): Promise<void> {
  const refs = tenantRefs(id);
  const tenant = read<Tenant>(await refs.root.get());
  if (!tenant || (demoOnly && !tenant.demo)) throw notFound('El negocio');
  const changes: Partial<Tenant> = { updatedAt: Date.now() };
  if (input.planId && input.planId !== tenant.planId) {
    const plan = (await ensurePlans()).find((p) => p.id === input.planId);
    if (!plan) throw invalid('Ese plan ya no existe');
    Object.assign(changes, { planId: plan.id, planName: plan.name, limits: plan.limits });
  }
  if (input.limits) changes.limits = input.limits;
  if (input.status) changes.status = input.status;
  const batch = db().batch();
  batch.update(refs.root, changes);
  if (input.status && input.status !== tenant.status) {
    // Las reglas de Firestore leen esta copia: corta el acceso en el acto.
    const members = await refs.members.get();
    for (const m of members.docs) batch.update(m.ref, { tenantActive: input.status === 'activo' });
  }
  audit(batch, id, actor, {
    action: input.status === 'suspendido' ? 'suspender' : 'editar',
    entity: 'negocio',
    entityId: id,
    summary: [
      changes.planName && `Plan ${changes.planName}`,
      input.limits && 'Límites propios',
      input.status && `Estado: ${input.status}`,
    ]
      .filter(Boolean)
      .join(', '),
  });
  await batch.commit();
  forget(id);
}

export async function savePlan(id: string, input: z.infer<typeof schemas.savePlan>): Promise<void> {
  if (id !== input.id) throw invalid('El identificador del plan no coincide');
  await db().collection('plans').doc(id).set(input);
}

export async function deletePlan(id: string): Promise<void> {
  const used = await db().collection('tenants').where('planId', '==', id).limit(1).get();
  if (!used.empty) throw conflict('plan_en_uso', 'Hay negocios con ese plan. Desactivalo en su lugar');
  await db().collection('plans').doc(id).delete();
}
