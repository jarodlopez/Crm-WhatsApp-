import 'server-only';
import type { DocumentReference, DocumentSnapshot } from 'firebase-admin/firestore';
import type { Calendar } from '@/shared/schedule';
import type { Channel, Team, Tenant } from '@/shared/types';
import { notFound } from './errors';
import { db } from './firebase';

/** Rutas de un negocio. Centralizarlas impide salirse de su árbol por error. */
export function tenantRefs(tenantId: string) {
  const root = db().collection('tenants').doc(tenantId);
  return {
    root,
    members: root.collection('members'),
    teams: root.collection('teams'),
    channels: root.collection('channels'),
    leads: root.collection('leads'),
    conversations: root.collection('conversations'),
    tasks: root.collection('tasks'),
    quickReplies: root.collection('quickReplies'),
    templates: root.collection('templates'),
    segments: root.collection('segments'),
    campaigns: root.collection('campaigns'),
    notifications: root.collection('notifications'),
    audit: root.collection('audit'),
    stats: root.collection('stats'),
    media: root.collection('media'),
    identities: root.collection('identities'),
    usage: root.collection('usage'),
  };
}

export type TenantRefs = ReturnType<typeof tenantRefs>;

export function secretRef(tenantId: string, channelId: string): DocumentReference {
  return db().collection('secrets').doc(`${tenantId}__${channelId}`);
}

export function channelIndexRef(key: string): DocumentReference {
  return db().collection('channelIndex').doc(key);
}

/** Documento con su ID, o null si no existe. */
export function read<T extends { id: string }>(snap: DocumentSnapshot): T | null {
  return snap.exists ? ({ ...snap.data(), id: snap.id } as T) : null;
}

// ───────────────────────── Caché corta de configuración

const TTL = 15_000;
const cache = new Map<string, { value: unknown; until: number }>();

async function cached<T>(key: string, load: () => Promise<T>): Promise<T> {
  const hit = cache.get(key);
  if (hit && hit.until > Date.now()) return hit.value as T;
  const value = await load();
  cache.set(key, { value, until: Date.now() + TTL });
  return value;
}

/** Se llama al guardar ajustes para que esta instancia los vea de inmediato. */
export function forget(tenantId: string): void {
  for (const key of cache.keys()) if (key.startsWith(`${tenantId}/`)) cache.delete(key);
}

export async function getTenant(tenantId: string): Promise<Tenant> {
  const tenant = await cached(`${tenantId}/`, async () =>
    read<Tenant>(await tenantRefs(tenantId).root.get()),
  );
  if (!tenant) throw notFound('El negocio');
  return tenant;
}

/** Todos los equipos del negocio, por ID. */
export async function getTeams(tenantId: string): Promise<Map<string, Team>> {
  return cached(`${tenantId}/teams`, async () => {
    const snap = await tenantRefs(tenantId).teams.get();
    return new Map(snap.docs.map((d) => [d.id, read<Team>(d)!]));
  });
}

export async function getTeam(tenantId: string, teamId: string): Promise<Team> {
  const teams = await getTeams(tenantId);
  const team = teams.get(teamId) ?? [...teams.values()][0];
  if (!team) throw notFound('El equipo');
  return team;
}

export function calendarOf(tenant: Tenant): Calendar {
  return { timezone: tenant.timezone, schedule: tenant.schedule, holidays: tenant.holidays };
}

export async function getChannel(tenantId: string, channelId: string): Promise<Channel | null> {
  return cached(`${tenantId}/channel/${channelId}`, async () =>
    read<Channel>(await tenantRefs(tenantId).channels.doc(channelId).get()),
  );
}
