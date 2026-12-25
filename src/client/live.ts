'use client';

import {
  and,
  collection,
  doc,
  getAggregateFromServer,
  count,
  limit,
  onSnapshot,
  or,
  orderBy,
  query,
  sum,
  where,
  type DocumentData,
  type Query,
  type QueryCompositeFilterConstraint,
  type QueryFilterConstraint,
} from 'firebase/firestore';
import { useCallback, useEffect, useMemo, useState } from 'react';
import type { QuerySpec, Where } from '@/shared/queries';
import { firebase } from './firebase';

export type LiveStatus = 'cargando' | 'listo' | 'error';

export interface Live<T> {
  data: T[];
  status: LiveStatus;
  error: string | null;
  /** Hay más resultados que los pedidos */
  more: boolean;
  retry: () => void;
}

const toFilter = ([field, op, value]: Where): QueryFilterConstraint => where(field, op, value);

function build(tenantId: string, spec: QuerySpec, withLimit = true): Query<DocumentData> {
  const base = spec.where.map(toFilter);
  const filters = spec.any
    ? [...base, or(...spec.any.map((branch) => and(...branch.map(toFilter))))]
    : base;
  const target = collection(firebase().db, `tenants/${tenantId}/${spec.collection}`);
  const rest = withLimit
    ? [...spec.orderBy.map(([f, d]) => orderBy(f, d)), limit(spec.limit)]
    : [];
  return filters.length > 0
    ? query(target, and(...filters) as QueryCompositeFilterConstraint, ...rest)
    : query(target, ...rest);
}

function describe(error: { code?: string; message: string }): string {
  if (error.code === 'permission-denied') return 'No tenés permiso para ver esto';
  if (error.code === 'failed-precondition') {
    return error.message.includes('building')
      ? 'Firestore está creando los índices. Probá de nuevo en unos minutos'
      : 'Falta un índice en Firestore. Publicalo desde /instalacion';
  }
  if (error.code === 'resource-exhausted') return 'Se alcanzó la cuota diaria de Firebase';
  return 'No pudimos leer los datos. Revisá tu conexión';
}

interface State<T> {
  key: string;
  data: T[];
  status: LiveStatus;
  error: string | null;
  size: number;
}

/** Escucha una consulta en tiempo real. `null` la deja en pausa y vacía. */
export function useLive<T extends { id: string }>(
  tenantId: string | null,
  spec: QuerySpec | null,
): Live<T> {
  const [attempt, setAttempt] = useState(0);
  const key = tenantId && spec ? JSON.stringify([tenantId, spec]) : '';
  // Cambiar solo el límite (ver más) no debe vaciar la lista mientras carga.
  const base = tenantId && spec ? JSON.stringify([tenantId, { ...spec, limit: 0 }]) : '';
  const [state, setState] = useState<State<T>>({
    key: '',
    data: [],
    status: 'cargando',
    error: null,
    size: 0,
  });

  useEffect(() => {
    if (!key) return;
    const [tenant, parsed] = JSON.parse(key) as [string, QuerySpec];
    const baseKey = JSON.stringify([tenant, { ...parsed, limit: 0 }]);
    return onSnapshot(
      build(tenant, parsed),
      (snap) =>
        setState({
          key: baseKey,
          data: snap.docs.map((d) => ({ ...d.data(), id: d.id }) as unknown as T),
          status: 'listo',
          error: null,
          size: snap.size,
        }),
      (error) => {
        console.warn('Firestore:', error.code, parsed.collection);
        setState({ key: baseKey, data: [], status: 'error', error: describe(error), size: 0 });
      },
    );
  }, [key, attempt]);

  const retry = useCallback(() => setAttempt((n) => n + 1), []);
  const fresh = state.key === base && base !== '';
  return useMemo(
    () => ({
      data: fresh ? state.data : [],
      status: !key ? 'listo' : fresh ? state.status : 'cargando',
      error: fresh ? state.error : null,
      more: fresh && spec !== null && state.size >= spec.limit,
      retry,
    }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [state, fresh, key, retry],
  );
}

export interface LiveDoc<T> {
  data: T | null;
  status: LiveStatus | 'no_existe';
  error: string | null;
}

export function useLiveDoc<T>(path: string | null): LiveDoc<T> {
  const [state, setState] = useState<LiveDoc<T> & { path: string | null }>({
    path: null,
    data: null,
    status: 'cargando',
    error: null,
  });
  useEffect(() => {
    if (!path) return;
    return onSnapshot(
      doc(firebase().db, path),
      (snap) =>
        setState({
          path,
          data: snap.exists() ? ({ ...snap.data(), id: snap.id } as T) : null,
          status: snap.exists() ? 'listo' : 'no_existe',
          error: null,
        }),
      (error) => setState({ path, data: null, status: 'error', error: describe(error) }),
    );
  }, [path]);
  return state.path === path
    ? state
    : { data: null, status: path ? 'cargando' : 'no_existe', error: null };
}

/** Total y suma sin leer los documentos: cuesta una lectura cada mil fichas. */
export async function countAndSum(
  tenantId: string,
  spec: QuerySpec,
  field: string,
): Promise<{ count: number; sum: number }> {
  const result = await getAggregateFromServer(build(tenantId, spec, false), {
    count: count(),
    sum: sum(field),
  });
  return result.data();
}
