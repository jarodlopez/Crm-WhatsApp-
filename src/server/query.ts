import 'server-only';
import { Filter, type Query } from 'firebase-admin/firestore';
import type { QuerySpec, Where } from '@/shared/queries';
import { tenantRefs } from './refs';

const toFilter = ([field, op, value]: Where) => Filter.where(field, op, value);

/** Convierte una consulta compartida a la del SDK de administración. */
export function buildQuery(tenantId: string, spec: QuerySpec): Query {
  let q: Query = tenantRefs(tenantId).root.collection(spec.collection);
  for (const w of spec.where) q = q.where(toFilter(w));
  if (spec.any) q = q.where(Filter.or(...spec.any.map((b) => Filter.and(...b.map(toFilter)))));
  for (const [field, direction] of spec.orderBy) q = q.orderBy(field, direction);
  return q.limit(spec.limit);
}

export async function runQuery<T extends { id: string }>(
  tenantId: string,
  spec: QuerySpec,
): Promise<T[]> {
  const snap = await buildQuery(tenantId, spec).get();
  return snap.docs.map((d) => ({ ...d.data(), id: d.id }) as unknown as T);
}
