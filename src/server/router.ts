import 'server-only';
import type { ZodType } from 'zod';
import { can, type Permission } from '@/shared/permissions';
import type { Member, Tenant } from '@/shared/types';
import { actorOf, authenticate, loadMember } from './auth';
import { forbidden, notFound } from './errors';
import { json, readJson, toResponse, validate } from './http';
import { enforceLimit, type Limit } from './rate-limit';
import type { ActorInfo } from './writers';

/**
 * Registro central de endpoints por negocio. Un endpoint solo existe si declara
 * permiso, esquema y límite, así que ninguno puede quedar abierto por descuido.
 */

export interface Context<B, Q> {
  tenant: Tenant;
  member: Member;
  actor: ActorInfo;
  params: Record<string, string>;
  body: B;
  query: Q;
  request: Request;
}

export type Method = 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE';

export interface RouteDefinition<B = unknown, Q = unknown> {
  method: Method;
  /** Ruta relativa al negocio, con parámetros ":id" */
  path: string;
  permission: Permission;
  limit: Limit;
  body?: ZodType<B>;
  query?: ZodType<Q>;
  handler: (ctx: Context<B, Q>) => Promise<unknown>;
}

interface Route {
  definition: RouteDefinition;
  segments: string[];
}

const routes: Route[] = [];

export function route<B = undefined, Q = undefined>(definition: RouteDefinition<B, Q>): void {
  const key = `${definition.method} ${definition.path}`;
  if (routes.some((r) => `${r.definition.method} ${r.definition.path}` === key)) {
    // La recarga en desarrollo vuelve a evaluar los módulos: se reemplaza.
    const index = routes.findIndex((r) => `${r.definition.method} ${r.definition.path}` === key);
    routes.splice(index, 1);
  }
  routes.push({
    definition: definition as unknown as RouteDefinition,
    segments: definition.path.split('/'),
  });
}

export function listRoutes(): RouteDefinition[] {
  return routes.map((r) => r.definition);
}

export function matchRoute(
  method: string,
  path: string[],
): { definition: RouteDefinition; params: Record<string, string> } | null {
  let best: { definition: RouteDefinition; params: Record<string, string>; fixed: number } | null =
    null;
  for (const { definition, segments } of routes) {
    if (definition.method !== method || segments.length !== path.length) continue;
    const params: Record<string, string> = {};
    let fixed = 0;
    const matches = segments.every((segment, i) => {
      if (segment.startsWith(':')) {
        params[segment.slice(1)] = path[i]!;
        return true;
      }
      fixed++;
      return segment === path[i];
    });
    // "leads/exportar" gana sobre "leads/:id".
    if (matches && (!best || fixed > best.fixed)) best = { definition, params, fixed };
  }
  return best;
}

const ID = /^[A-Za-z0-9_-]{1,120}$/;

/** Atajos de límites */
export const LIMITS = {
  read: { max: 120, windowSec: 60 },
  write: { max: 90, windowSec: 60 },
  send: { max: 60, windowSec: 60, durable: true },
  heavy: { max: 10, windowSec: 60, durable: true },
} satisfies Record<string, Limit>;

export async function handle(
  request: Request,
  tenantId: string,
  path: string[],
): Promise<Response> {
  try {
    const match = matchRoute(request.method, path);
    if (!match) throw notFound('Esa ruta');
    const { definition, params } = match;
    if (![tenantId, ...Object.values(params)].every((v) => ID.test(v))) throw notFound();

    const user = await authenticate(request);
    await enforceLimit(`${user.uid}:${definition.method}:${definition.path}`, definition.limit);
    const { tenant, member } = await loadMember(tenantId, user.uid);
    if (!can(member.role, definition.permission)) throw forbidden();

    const body = definition.body ? validate(definition.body, await readJson(request)) : undefined;
    const query = definition.query
      ? validate(definition.query, Object.fromEntries(new URL(request.url).searchParams))
      : undefined;

    const result = await definition.handler({
      tenant,
      member,
      actor: actorOf(member),
      params,
      body,
      query,
      request,
    });
    return result instanceof Response ? result : json(result);
  } catch (error) {
    return toResponse(error);
  }
}
