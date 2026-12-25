import 'server-only';
import type { DocumentReference, Transaction } from 'firebase-admin/firestore';
import { normalize, searchTokens } from '@/shared/text';
import type { AdInfo, Lead, LeadSource, Stage, Tenant } from '@/shared/types';
import type { TenantRefs } from '../refs';

/** Construcción de fichas y llaves de identidad. Lo usan la API, el webhook y la demo. */

export function dupKeys(lead: Pick<Lead, 'phone' | 'email'>): string[] {
  const keys: string[] = [];
  if (lead.phone) keys.push(`t:${lead.phone}`);
  const email = normalize(lead.email);
  if (email) keys.push(`e:${email}`);
  return keys;
}

/** Campos calculados que deben acompañar a cualquier cambio de nombre, teléfono o correo. */
export function derived(lead: Pick<Lead, 'name' | 'phone' | 'email' | 'username'>) {
  return { search: searchTokens(lead), dupKeys: dupKeys(lead) };
}

export function firstStage(tenant: Pick<Tenant, 'stages'>): Stage {
  return tenant.stages.find((s) => s.kind === 'abierta') ?? tenant.stages[0]!;
}

export interface NewLead {
  name: string;
  phone: string | null;
  userId?: string | null;
  username?: string | null;
  email?: string;
  city?: string;
  source: LeadSource;
  ad?: AdInfo | null;
  interest?: string;
  budget?: number | null;
  value?: number | null;
  custom?: Lead['custom'];
  tagIds?: string[];
  teamId: string;
  owner?: { id: string; name: string } | null;
  consent?: Lead['consent'];
  duplicated?: boolean;
}

export function buildLead(
  id: string,
  tenant: Pick<Tenant, 'stages' | 'demo'>,
  input: NewLead,
  at: number,
): Lead {
  const stage = firstStage(tenant);
  const base = {
    name: input.name,
    phone: input.phone,
    email: input.email ?? '',
    username: input.username ?? null,
  };
  return {
    id,
    ...base,
    userId: input.userId ?? null,
    city: input.city ?? '',
    source: input.source,
    ad: input.ad ?? null,
    interest: input.interest ?? '',
    budget: input.budget ?? null,
    value: input.value ?? null,
    stageId: stage.id,
    stageKind: stage.kind,
    stageChangedAt: at,
    reached: { [stage.id]: at },
    ownerId: input.owner?.id ?? null,
    ownerName: input.owner?.name ?? null,
    teamId: input.teamId,
    nextAction: null,
    consent: input.consent ?? { status: 'pendiente', at: null, source: '' },
    lostReason: null,
    custom: input.custom ?? {},
    tagIds: input.tagIds ?? [],
    ...derived(base),
    duplicated: input.duplicated ?? false,
    lastCampaign: null,
    archived: false,
    demo: tenant.demo,
    createdAt: at,
    updatedAt: at,
    lastActivityAt: at,
  };
}

// ───────────────────────── Identidades

export interface Identity {
  leadId: string;
  /** canal → conversación */
  conversations: Record<string, string>;
}

const safe = (raw: string) => raw.replace(/[^A-Za-z0-9_-]/g, '_').slice(0, 200);

/** El identificador de usuario va primero: sigue sirviendo si la persona oculta su teléfono. */
export function identityIds(person: { phone: string | null; userId: string | null }): string[] {
  return [
    ...(person.userId ? [`bsuid_${safe(person.userId)}`] : []),
    ...(person.phone ? [`tel_${person.phone}`] : []),
  ];
}

export interface KnownPerson {
  leadId: string | null;
  conversations: Record<string, string>;
  /** Otra ficha con la que comparte identidad, si WhatsApp reveló que son la misma persona */
  otherLeadId: string | null;
  missing: DocumentReference[];
}

export async function findPerson(
  tx: Transaction,
  refs: TenantRefs,
  person: { phone: string | null; userId: string | null },
): Promise<KnownPerson> {
  const docs = identityIds(person).map((id) => refs.identities.doc(id));
  const out: KnownPerson = { leadId: null, conversations: {}, otherLeadId: null, missing: [] };
  if (docs.length === 0) return out;
  for (const snap of await tx.getAll(...docs)) {
    const data = snap.data() as Identity | undefined;
    if (!data) {
      out.missing.push(snap.ref);
      continue;
    }
    if (out.leadId === null) out.leadId = data.leadId;
    if (data.leadId === out.leadId) {
      out.conversations = { ...data.conversations, ...out.conversations };
    } else {
      out.otherLeadId = data.leadId;
    }
  }
  return out;
}
