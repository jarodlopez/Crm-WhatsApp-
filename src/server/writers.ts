import 'server-only';
import {
  FieldValue,
  type DocumentReference,
  type Timestamp,
  type Transaction,
  type WriteBatch,
} from 'firebase-admin/firestore';
import { combine, type StatDelta } from '@/shared/stats';
import { dateKey } from '@/shared/time';
import type { AppNotification, AuditEntry, Role, Tenant, TimelineEvent } from '@/shared/types';
import { tenantRefs } from './refs';

/** Registros que acompañan a cada cambio: métricas, auditoría, avisos y línea de tiempo. */

export type Writer = Transaction | WriteBatch;

// Transaction y WriteBatch comparten la forma de set y update, pero no el tipo.
export function put(writer: Writer, ref: DocumentReference, data: object, merge = false): void {
  const target = writer as WriteBatch;
  if (merge) target.set(ref, data, { merge: true });
  else target.set(ref, data);
}

/** Con versión, solo escribe si el documento sigue como se leyó. */
export function change(writer: Writer, ref: DocumentReference, data: object, version?: Timestamp): void {
  (writer as WriteBatch).update(ref, data, version ? { lastUpdateTime: version } : {});
}

/** Particiones por día y equipo: reparten las escrituras simultáneas. */
const SHARDS = 3;

function increments(delta: StatDelta): Record<string, unknown> {
  return Object.fromEntries(
    Object.entries(delta).map(([k, v]) => [
      k,
      typeof v === 'number' ? FieldValue.increment(v) : typeof v === 'string' ? v : increments(v),
    ]),
  );
}

export function recordStats(
  writer: Writer,
  tenant: Pick<Tenant, 'id' | 'timezone'>,
  teamId: string,
  at: number,
  ...deltas: (StatDelta | null)[]
): void {
  const delta = combine(...deltas);
  if (Object.keys(delta).length === 0) return;
  const date = dateKey(at, tenant.timezone);
  const shard = Math.floor(Math.random() * SHARDS);
  const ref = tenantRefs(tenant.id).stats.doc(`${date}_${teamId}_${shard}`);
  put(writer, ref, { date, teamId, ...increments(delta) }, true);
}

export interface ActorInfo {
  id: string;
  name: string;
  role: Role | 'superadmin' | 'sistema';
}

export const SYSTEM: ActorInfo = { id: 'sistema', name: 'Sistema', role: 'sistema' };

export function audit(
  writer: Writer,
  tenantId: string,
  actor: ActorInfo,
  entry: Pick<AuditEntry, 'action' | 'entity' | 'entityId' | 'summary'>,
  at = Date.now(),
): void {
  put(writer, tenantRefs(tenantId).audit.doc(), {
    at,
    actorId: actor.id,
    actorName: actor.name,
    actorRole: actor.role,
    ...entry,
  });
}

export function notify(
  writer: Writer,
  tenantId: string,
  uid: string,
  n: Pick<AppNotification, 'type' | 'title' | 'body' | 'link'>,
  at = Date.now(),
): void {
  put(writer, tenantRefs(tenantId).notifications.doc(), { uid, read: false, at, ...n });
}

export function addTimeline(
  writer: Writer,
  tenantId: string,
  leadId: string,
  type: TimelineEvent['type'],
  text: string,
  actor: ActorInfo,
  at = Date.now(),
): void {
  put(writer, tenantRefs(tenantId).leads.doc(leadId).collection('timeline').doc(), {
    type,
    text,
    actorId: actor.role === 'sistema' ? null : actor.id,
    actorName: actor.name,
    at,
  });
}
