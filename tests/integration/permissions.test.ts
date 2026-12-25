import { beforeAll, describe, expect, it } from 'vitest';
import '@/server/api';
import { listRoutes } from '@/server/router';
import { updateTenant } from '@/server/services/platform';
import { SYSTEM } from '@/server/writers';
import { can } from '@/shared/permissions';
import type { Role } from '@/shared/types';
import { business, call, customerWrites, messageId, type Business } from './helpers';

/** Recorre todos los endpoints registrados: ninguno puede quedar abierto. */

let mine: Business;
let other: Business;
const fill = (path: string) => path.replace(/:\w+/g, 'inexistente');

beforeAll(async () => {
  [mine, other] = await Promise.all([business(), business()]);
});

describe('cada endpoint', () => {
  const routes = listRoutes();

  it('está registrado con permiso y límite', () => {
    expect(routes.length).toBeGreaterThan(70);
    for (const r of routes) {
      expect(r.permission, r.path).toBeTruthy();
      expect(r.limit.max, r.path).toBeGreaterThan(0);
    }
  });

  it('rechaza sin sesión', async () => {
    const answers = await Promise.all(routes.map((r) => call(mine.id, null, r.method, fill(r.path), r.method === 'GET' ? undefined : {})));
    expect(answers.filter((a) => a.status !== 401)).toEqual([]);
  });

  it('rechaza a quien es de otro negocio, aunque sea admin', async () => {
    const wrong: string[] = [];
    for (const r of routes) {
      const a = await call(mine.id, other.people.admin, r.method, fill(r.path), r.method === 'GET' ? undefined : {});
      if (a.status !== 403) wrong.push(`${r.method} ${r.path}: ${a.status}`);
    }
    expect(wrong).toEqual([]);
  });

  it.each([
    ['supervisor', 'supervisor'],
    ['asesor', 'ana'],
    ['lectura', 'lectura'],
  ] as const)('aplica la matriz de permisos a %s', async (role, person) => {
    const wrong: string[] = [];
    let denied = 0;
    for (const r of routes) {
      if (can(role as Role, r.permission)) continue;
      denied++;
      const a = await call(mine.id, mine.people[person], r.method, fill(r.path), r.method === 'GET' ? undefined : {});
      if (a.status !== 403 || a.data.error?.code !== 'sin_permiso') wrong.push(`${r.method} ${r.path}: ${a.status}`);
    }
    expect(wrong).toEqual([]);
    expect(denied).toBeGreaterThan(10);
  });

  it('no acepta identificadores raros en la ruta', async () => {
    const a = await call(mine.id, mine.people.admin, 'PATCH', 'leads/..%2F..%2Fotro', {});
    expect(a.status).toBe(404);
  });
});

describe('alcance dentro del negocio', () => {
  it('un asesor no abre ni responde el chat de otro', async () => {
    const chat = await customerWrites(mine);
    const owner = chat.assigneeId === mine.people.ana.id ? mine.people.ana : mine.people.luis;
    const outsider = owner === mine.people.ana ? mine.people.luis : mine.people.ana;
    const denied = await call(mine.id, outsider, 'POST', `chats/${chat.id}/mensajes`, { id: messageId(), text: 'Intruso' });
    expect(denied.status).toBe(404);
    const allowed = await call(mine.id, owner, 'POST', `chats/${chat.id}/mensajes`, { id: messageId(), text: 'Hola, con gusto' });
    expect(allowed.status).toBe(200);
  });

  it('valida los datos y explica el error', async () => {
    const a = await call(mine.id, mine.people.admin, 'POST', 'leads', { name: '' });
    expect(a.status).toBe(422);
    expect(a.data.error?.message).toBe('Falta el nombre');
  });

  it('un negocio suspendido no deja entrar a nadie', async () => {
    await updateTenant(other.id, { status: 'suspendido' }, SYSTEM, false);
    const a = await call(other.id, other.people.admin, 'GET', 'leads/buscar?q=ana');
    expect(a.status).toBe(403);
    expect(a.data.error?.message).toContain('suspendido');
  });

  it('corta los abusos con 429', async () => {
    const answers = await Promise.all(
      Array.from({ length: 12 }, () => call(mine.id, mine.people.admin, 'GET', 'leads/exportar')),
    );
    const blocked = answers.filter((a) => a.status === 429);
    expect(blocked.length).toBeGreaterThan(0);
    expect(blocked[0]!.response.headers.get('retry-after')).toBeTruthy();
  });
});
