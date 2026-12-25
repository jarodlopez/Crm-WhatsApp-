import { readFileSync } from 'node:fs';
import {
  assertFails,
  assertSucceeds,
  initializeTestEnvironment,
  type RulesTestEnvironment,
} from '@firebase/rules-unit-testing';
import {
  and,
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  or,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  type Firestore,
  type QueryCompositeFilterConstraint,
  type QueryFilterConstraint,
} from 'firebase/firestore';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  canSeeConversation,
  canSeeLead,
  canSeeReply,
  canSeeTask,
  can,
  type Actor,
} from '@/shared/permissions';
import * as q from '@/shared/queries';
import { ROLES, type Role } from '@/shared/types';

/** Comprueba las reglas contra el emulador y que coincidan con permissions.ts. */

let env: RulesTestEnvironment;

const PEOPLE: Record<string, { role: Role; teamIds: string[]; active?: boolean }> = {
  admin: { role: 'admin', teamIds: [] },
  super: { role: 'supervisor', teamIds: ['ventas'] },
  ana: { role: 'asesor', teamIds: ['ventas'] },
  luis: { role: 'asesor', teamIds: ['ventas'] },
  sara: { role: 'asesor', teamIds: ['soporte'] },
  lector: { role: 'lectura', teamIds: [] },
  baja: { role: 'admin', teamIds: [], active: false },
};

const actor = (uid: string): Actor => ({
  id: uid,
  role: PEOPLE[uid]!.role,
  teamIds: PEOPLE[uid]!.teamIds,
});

/** Combinaciones de equipo y responsable */
const OWNED = [
  { id: 'x_ana', teamId: 'ventas', owner: 'ana' },
  { id: 'x_luis', teamId: 'ventas', owner: 'luis' },
  { id: 'x_cola', teamId: 'ventas', owner: null },
  { id: 'x_sara', teamId: 'soporte', owner: 'sara' },
  { id: 'x_cola_soporte', teamId: 'soporte', owner: null },
  { id: 'x_ana_fuera', teamId: 'soporte', owner: 'ana' },
];

const REPLIES = [
  { id: 'negocio', scope: 'negocio', teamId: null, ownerId: 'admin' },
  { id: 'ventas', scope: 'equipo', teamId: 'ventas', ownerId: 'super' },
  { id: 'soporte', scope: 'equipo', teamId: 'soporte', ownerId: 'admin' },
  { id: 'de_ana', scope: 'personal', teamId: null, ownerId: 'ana' },
] as const;

beforeAll(async () => {
  env = await initializeTestEnvironment({
    projectId: 'demo-reglas',
    firestore: {
      rules: readFileSync(new URL('../../firestore.rules', import.meta.url), 'utf8'),
      host: '127.0.0.1',
      port: 8080,
    },
  });
  await env.clearFirestore();
  await env.withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.firestore() as unknown as Firestore;
    const put = (path: string, data: object) => setDoc(doc(db, path), data);
    for (const t of ['uno', 'dos', 'suspendido']) {
      await put(`tenants/${t}`, { name: t });
    }
    for (const [uid, p] of Object.entries(PEOPLE)) {
      await put(`users/${uid}`, { name: uid });
      await put(`tenants/uno/members/${uid}`, {
        name: uid,
        role: p.role,
        teamIds: p.teamIds,
        active: p.active ?? true,
        tenantActive: true,
      });
    }
    await put('tenants/dos/members/vecino', {
      name: 'vecino',
      role: 'admin',
      teamIds: [],
      active: true,
      tenantActive: true,
    });
    await put('tenants/suspendido/members/dueno', {
      name: 'dueno',
      role: 'admin',
      teamIds: [],
      active: true,
      tenantActive: false,
    });
    for (const { id, teamId, owner } of OWNED) {
      await put(`tenants/uno/conversations/${id}`, {
        teamId,
        assigneeId: owner,
        status: 'abierta',
        lastMessageAt: 1,
        sla: { dueAt: 5 },
      });
      await put(`tenants/uno/conversations/${id}/messages/m1`, { text: 'hola', at: 1 });
      await put(`tenants/uno/conversations/${id}/assignments/a1`, { at: 1 });
      await put(`tenants/uno/conversations/${id}/presence/otro`, { uid: 'otro' });
      await put(`tenants/uno/leads/${id}`, {
        teamId,
        ownerId: owner,
        archived: false,
        stageId: 'nuevo',
        createdAt: 1,
        stageChangedAt: 1,
      });
      await put(`tenants/uno/leads/${id}/timeline/e1`, { text: 'creado', at: 1 });
      if (owner) {
        await put(`tenants/uno/tasks/${id}`, {
          teamId,
          assigneeId: owner,
          done: false,
          dueAt: 1,
          leadId: 'x',
        });
      }
    }
    for (const r of REPLIES) await put(`tenants/uno/quickReplies/${r.id}`, r);
    await put('tenants/uno/teams/ventas', { name: 'Ventas' });
    await put('tenants/uno/channels/c1', { name: 'Canal' });
    await put('tenants/uno/templates/p1', { name: 'promo' });
    await put('tenants/uno/segments/s1', { name: 'todos' });
    await put('tenants/uno/campaigns/k1', { name: 'promo', createdAt: 1 });
    await put('tenants/uno/campaigns/k1/recipients/r1', { phone: '505' });
    await put('tenants/uno/notifications/n_ana', { uid: 'ana', at: 1 });
    await put('tenants/uno/audit/a1', { at: 1 });
    await put('tenants/uno/stats/2026-01-01_ventas_0', { in: 1 });
    await put('tenants/uno/media/f1', { name: 'foto' });
    await put('tenants/uno/media/f1/chunks/0', { data: 'x' });
    await put('tenants/uno/identities/tel_505', { leadId: 'x' });
    await put('tenants/uno/usage/c1_2026-01', { servicio: 1 });
    await put('secrets/uno__c1', { token: 'v1.x' });
    await put('channelIndex/123', { tenantId: 'uno' });
    await put('rateLimits/x', { count: 1 });
    await put('locks/x', { until: 1 });
    await put('plans/basico', { name: 'Básico' });
  });
});

afterAll(() => env.cleanup());

function dbOf(uid: string | null, claims?: Record<string, unknown>): Firestore {
  const ctx = uid ? env.authenticatedContext(uid, claims) : env.unauthenticatedContext();
  return ctx.firestore() as unknown as Firestore;
}

/** Igual que lo arma la interfaz en src/client/live.ts */
function run(db: Firestore, tenant: string, spec: q.QuerySpec) {
  const base = spec.where.map(([f, op, v]) => where(f, op, v));
  const filters: QueryFilterConstraint[] = spec.any
    ? [...base, or(...spec.any.map((b) => and(...b.map(([f, op, v]) => where(f, op, v)))))]
    : base;
  const target = collection(db, `tenants/${tenant}/${spec.collection}`);
  const sort = [...spec.orderBy.map(([f, d]) => orderBy(f, d)), limit(spec.limit)];
  return getDocs(
    filters.length > 0
      ? query(target, and(...filters) as QueryCompositeFilterConstraint, ...sort)
      : query(target, ...sort),
  );
}

async function idsOf(uid: string, spec: q.QuerySpec | null): Promise<string[]> {
  if (!spec) return [];
  return (await assertSucceeds(run(dbOf(uid), 'uno', spec))).docs.map((d) => d.id).sort();
}

describe('matriz de permisos', () => {
  const people = Object.keys(PEOPLE).filter((p) => p !== 'baja');

  it.each(people)('%s ve exactamente los chats y leads que le tocan', async (uid) => {
    const db = dbOf(uid);
    for (const { id, teamId, owner } of OWNED) {
      const seesChat = canSeeConversation(actor(uid), { teamId, assigneeId: owner });
      const seesLead = canSeeLead(actor(uid), { teamId, ownerId: owner });
      const paths: [string, boolean][] = [
        [`conversations/${id}`, seesChat],
        [`conversations/${id}/messages/m1`, seesChat],
        [`conversations/${id}/assignments/a1`, seesChat],
        [`conversations/${id}/presence/otro`, seesChat],
        [`leads/${id}`, seesLead],
        [`leads/${id}/timeline/e1`, seesLead],
      ];
      for (const [path, allowed] of paths) {
        const read = getDoc(doc(db, `tenants/uno/${path}`));
        await (allowed ? assertSucceeds(read) : assertFails(read));
      }
      if (owner) {
        const read = getDoc(doc(db, `tenants/uno/tasks/${id}`));
        const allowed = canSeeTask(actor(uid), { teamId, assigneeId: owner });
        await (allowed ? assertSucceeds(read) : assertFails(read));
      }
    }
  });

  it.each(people)('%s ve las respuestas rápidas que le tocan', async (uid) => {
    for (const r of REPLIES) {
      const read = getDoc(doc(dbOf(uid), `tenants/uno/quickReplies/${r.id}`));
      const allowed = can(PEOPLE[uid]!.role, 'respuesta.usar') && canSeeReply(actor(uid), r);
      await (allowed ? assertSucceeds(read) : assertFails(read));
    }
  });

  it.each(people)('%s: configuración, campañas y auditoría según su rol', async (uid) => {
    const role = PEOPLE[uid]!.role;
    const expected: [string, Role[]][] = [
      ['tenants/uno', [...ROLES]],
      ['tenants/uno/members/ana', [...ROLES]],
      ['tenants/uno/teams/ventas', [...ROLES]],
      ['tenants/uno/channels/c1', [...ROLES]],
      ['tenants/uno/templates/p1', ['admin', 'supervisor', 'asesor']],
      ['tenants/uno/segments/s1', ['admin', 'supervisor', 'lectura']],
      ['tenants/uno/campaigns/k1', ['admin', 'supervisor', 'lectura']],
      ['tenants/uno/campaigns/k1/recipients/r1', ['admin']],
      ['tenants/uno/audit/a1', ['admin']],
    ];
    for (const [path, roles] of expected) {
      const read = getDoc(doc(dbOf(uid), path));
      await (roles.includes(role) ? assertSucceeds(read) : assertFails(read));
    }
  });
});

describe('consultas de la interfaz', () => {
  it('la bandeja de cada rol pasa las reglas y trae solo lo suyo', async () => {
    expect(await idsOf('admin', q.chatsByStatus(actor('admin'), 'abierta', 50))).toHaveLength(6);
    expect(await idsOf('super', q.chatsByStatus(actor('super'), 'abierta', 50))).toEqual([
      'x_ana',
      'x_cola',
      'x_luis',
    ]);
    expect(await idsOf('ana', q.chatsByStatus(actor('ana'), 'abierta', 50))).toEqual([
      'x_ana',
      'x_ana_fuera',
      'x_cola',
    ]);
    expect(await idsOf('ana', q.myChats(actor('ana'), 50))).toEqual(['x_ana', 'x_ana_fuera']);
    expect(await idsOf('ana', q.queuedChats(actor('ana'), 50))).toEqual(['x_cola']);
    expect(await idsOf('ana', q.waitingChats(actor('ana'), 50))).toEqual([
      'x_ana',
      'x_ana_fuera',
      'x_cola',
    ]);
  });

  it('leads, pipeline, tareas y respuestas pasan las reglas por rol', async () => {
    for (const uid of ['admin', 'super', 'ana', 'sara']) {
      const me = actor(uid);
      for (const sort of ['recientes', 'actividad', 'valor'] as const) {
        await idsOf(uid, q.leadList(me, { sort }, 50));
      }
      await idsOf(uid, q.leadList(me, { sort: 'recientes', ownerId: uid }, 50));
      await idsOf(uid, q.stageLeads(me, 'nuevo', null, 50));
      await idsOf(uid, q.openTasks(me, false, 50));
      await idsOf(uid, q.doneTasks(me, true, 50));
      await idsOf(uid, q.leadTasks(me, 'x'));
      const replies = await idsOf(uid, q.quickReplies(me));
      expect(replies).toEqual(
        REPLIES.filter((r) => canSeeReply(me, r))
          .map((r) => r.id)
          .sort(),
      );
    }
  });

  it('un asesor no puede pedir la bandeja completa', async () => {
    const all = q.chatsByStatus(actor('admin'), 'abierta', 50)!;
    await assertFails(run(dbOf('ana'), 'uno', all));
    await assertFails(run(dbOf('super'), 'uno', all));
    await assertFails(run(dbOf('lector'), 'uno', all));
  });

  it('cada quien lee solo sus avisos', async () => {
    await assertSucceeds(run(dbOf('ana'), 'uno', q.notifications('ana', 10)));
    await assertFails(run(dbOf('admin'), 'uno', q.notifications('ana', 10)));
  });
});

describe('aislamiento entre negocios', () => {
  const paths = [
    'tenants/uno',
    'tenants/uno/members/ana',
    'tenants/uno/conversations/x_cola',
    'tenants/uno/conversations/x_cola/messages/m1',
    'tenants/uno/leads/x_cola',
    'tenants/uno/campaigns/k1',
    'tenants/uno/audit/a1',
  ];

  it('el admin de otro negocio no lee nada', async () => {
    for (const path of paths) await assertFails(getDoc(doc(dbOf('vecino'), path)));
  });

  it('sin sesión no se lee nada', async () => {
    for (const path of paths) await assertFails(getDoc(doc(dbOf(null), path)));
  });

  it('una cuenta desactivada pierde el acceso', async () => {
    for (const path of paths) await assertFails(getDoc(doc(dbOf('baja'), path)));
  });

  it('un negocio suspendido queda bloqueado', async () => {
    await assertFails(getDoc(doc(dbOf('dueno'), 'tenants/suspendido')));
  });

  it('el superadmin ve negocios y planes, pero no chats ni leads', async () => {
    const db = dbOf('jefe', { superadmin: true });
    await assertSucceeds(getDocs(collection(db, 'tenants')));
    await assertSucceeds(getDocs(collection(db, 'plans')));
    for (const path of paths.slice(1)) await assertFails(getDoc(doc(db, path)));
    await assertFails(getDocs(collection(dbOf('admin'), 'plans')));
  });

  it('el superadmin de la demo no ve negocios ni planes por esta vía', async () => {
    const db = dbOf('jefe-demo', { superadmin: true, demo: true });
    await assertFails(getDocs(collection(db, 'tenants')));
    await assertFails(getDoc(doc(db, 'tenants/uno')));
    await assertFails(getDocs(collection(db, 'plans')));
    for (const path of paths.slice(1)) await assertFails(getDoc(doc(db, path)));
  });

  it('cada quien lee solo su perfil', async () => {
    await assertSucceeds(getDoc(doc(dbOf('ana'), 'users/ana')));
    await assertFails(getDoc(doc(dbOf('ana'), 'users/luis')));
  });
});

describe('datos solo del servidor', () => {
  it('nadie los lee desde el navegador, ni el admin', async () => {
    for (const path of [
      'secrets/uno__c1',
      'channelIndex/123',
      'rateLimits/x',
      'locks/x',
      'tenants/uno/stats/2026-01-01_ventas_0',
      'tenants/uno/media/f1',
      'tenants/uno/media/f1/chunks/0',
      'tenants/uno/identities/tel_505',
      'tenants/uno/usage/c1_2026-01',
    ]) {
      await assertFails(getDoc(doc(dbOf('admin'), path)));
      await assertFails(getDoc(doc(dbOf('jefe', { superadmin: true }), path)));
    }
  });
});

describe('escrituras', () => {
  it('nadie escribe directo, tampoco el admin', async () => {
    const db = dbOf('admin');
    await assertFails(updateDoc(doc(db, 'tenants/uno'), { name: 'otro' }));
    await assertFails(updateDoc(doc(db, 'tenants/uno/members/ana'), { role: 'admin' }));
    await assertFails(updateDoc(doc(db, 'tenants/uno/leads/x_ana'), { ownerId: 'admin' }));
    await assertFails(setDoc(doc(db, 'tenants/uno/conversations/x_ana/messages/m2'), { text: 'x' }));
    await assertFails(setDoc(doc(db, 'tenants/uno/campaigns/k2'), { name: 'x' }));
    await assertFails(deleteDoc(doc(db, 'tenants/uno/audit/a1')));
    await assertFails(setDoc(doc(db, 'users/admin'), { superadmin: true }));
    await assertFails(updateDoc(doc(dbOf('ana'), 'tenants/uno/members/ana'), { role: 'admin' }));
  });

  it('la presencia solo se escribe a nombre propio, donde se tiene acceso y con datos válidos', async () => {
    const good = { uid: 'ana', name: 'ana', state: 'escribiendo', at: serverTimestamp() };
    const at = (uid: string, chat: string, who = uid) =>
      doc(dbOf(uid), `tenants/uno/conversations/${chat}/presence/${who}`);

    await assertSucceeds(setDoc(at('ana', 'x_ana'), good));
    await assertSucceeds(setDoc(at('ana', 'x_ana'), { ...good, state: 'viendo' }));
    await assertFails(setDoc(at('ana', 'x_luis'), good));
    await assertFails(setDoc(at('ana', 'x_ana', 'luis'), { ...good, uid: 'luis' }));
    await assertFails(setDoc(at('ana', 'x_ana'), { ...good, name: 'Gerencia' }));
    await assertFails(setDoc(at('ana', 'x_ana'), { ...good, extra: 'x'.repeat(1000) }));
    await assertFails(setDoc(at('ana', 'x_ana'), { ...good, state: 'otro' }));
    await assertFails(setDoc(at('ana', 'x_ana'), { ...good, at: 1 }));
    await assertFails(
      setDoc(at('lector', 'x_ana'), { ...good, uid: 'lector', name: 'lector' }),
    );
    await assertSucceeds(deleteDoc(at('ana', 'x_ana')));
  });
});
