import type { Lead, SegmentFilters } from './types';
import { normalize } from './text';
import { DAY } from './time';

export function emptyFilters(): SegmentFilters {
  return {
    stageIds: [],
    tagIds: [],
    sources: [],
    teamIds: [],
    ownerIds: [],
    cities: [],
    interestContains: '',
    createdFrom: null,
    createdTo: null,
    inactiveDays: null,
    valueMin: null,
    valueMax: null,
  };
}

export type SegmentLead = Pick<
  Lead,
  | 'stageId'
  | 'tagIds'
  | 'source'
  | 'teamId'
  | 'ownerId'
  | 'city'
  | 'interest'
  | 'createdAt'
  | 'lastActivityAt'
  | 'value'
  | 'archived'
  | 'consent'
  | 'phone'
  | 'userId'
>;

function anyOf<T>(allowed: T[], value: T | null): boolean {
  return allowed.length === 0 || (value !== null && allowed.includes(value));
}

export function matchesFilters(lead: SegmentLead, f: SegmentFilters, now: number): boolean {
  if (lead.archived) return false;
  if (!anyOf(f.stageIds, lead.stageId)) return false;
  if (!anyOf(f.sources, lead.source)) return false;
  if (!anyOf(f.teamIds, lead.teamId)) return false;
  if (!anyOf(f.ownerIds, lead.ownerId)) return false;
  if (f.tagIds.length > 0 && !f.tagIds.some((t) => lead.tagIds.includes(t))) return false;
  if (f.cities.length > 0) {
    const city = normalize(lead.city);
    if (!f.cities.some((c) => normalize(c) === city)) return false;
  }
  if (f.interestContains && !normalize(lead.interest).includes(normalize(f.interestContains))) {
    return false;
  }
  if (f.createdFrom !== null && lead.createdAt < f.createdFrom) return false;
  if (f.createdTo !== null && lead.createdAt > f.createdTo) return false;
  if (f.inactiveDays !== null && now - lead.lastActivityAt < f.inactiveDays * DAY) return false;
  if (f.valueMin !== null && (lead.value ?? 0) < f.valueMin) return false;
  if (f.valueMax !== null && (lead.value ?? 0) > f.valueMax) return false;
  return true;
}

export type Eligibility = 'elegible' | 'sin_consentimiento' | 'sin_telefono';

/** El consentimiento es obligatorio y no se puede saltar desde la interfaz. */
export function eligibilityOf(lead: Pick<Lead, 'consent' | 'phone' | 'userId'>): Eligibility {
  if (lead.consent.status !== 'otorgado') return 'sin_consentimiento';
  if (!lead.phone && !lead.userId) return 'sin_telefono';
  return 'elegible';
}

export interface Audience<T> {
  eligible: T[];
  matched: number;
  sinConsentimiento: number;
  sinTelefono: number;
}

export function buildAudience<T extends SegmentLead>(
  leads: T[],
  filters: SegmentFilters,
  now: number,
): Audience<T> {
  const out: Audience<T> = { eligible: [], matched: 0, sinConsentimiento: 0, sinTelefono: 0 };
  for (const lead of leads) {
    if (!matchesFilters(lead, filters, now)) continue;
    out.matched++;
    const state = eligibilityOf(lead);
    if (state === 'elegible') out.eligible.push(lead);
    else if (state === 'sin_consentimiento') out.sinConsentimiento++;
    else out.sinTelefono++;
  }
  return out;
}
