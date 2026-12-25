import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { flush } from '@/server/defer';
import { db } from '@/server/firebase';
import { forget, getTenant, read, tenantRefs } from '@/server/refs';
import { DEMO_USERS, ensureDemo } from '@/server/demo/seed';
import { createTenant } from '@/server/services/platform';
import { deleteDemo, fullStatus } from '@/server/services/setup';
import { tick } from '@/server/services/tick';
import { SYSTEM } from '@/server/writers';
import { HOUR } from '@/shared/time';
import type { Campaign, Conversation, Lead, Member } from '@/shared/types';

/** La demo debe verse viva a cualquier hora, sin que nadie la cuide. */

const TENANT = 'demo-clinica';
const refs = tenantRefs(TENANT);
const open = async () =>
  (await refs.conversations.where('status', '==', 'abierta').get()).docs.map((d) => read<Conversation>(d)!);

beforeAll(async () => {
  await ensureDemo(true);
});

afterAll(() => {
  vi.useRealTimers();
});

describe('datos de demostración', () => {
  it('trae los tres negocios con equipo, chats, campañas y métricas', async () => {
    for (const id of ['demo-clinica', 'demo-dealer', 'demo-tienda']) {
      const r = tenantRefs(id);
      const [tenant, members, leads, chats, campaigns, stats] = await Promise.all([
        getTenant(id), r.members.get(), r.leads.count().get(), r.conversations.count().get(), r.campaigns.get(), r.stats.count().get(),
      ]);
      expect(tenant.demo).toBe(true);
      expect(new Set(members.docs.map((d) => (d.data() as Member).role)).size, id).toBeGreaterThanOrEqual(1);
      expect(leads.data().count, id).toBeGreaterThan(20);
      expect(chats.data().count, id).toBeGreaterThan(20);
      expect(campaigns.size + stats.data().count, id).toBeGreaterThan(20);

      // La campaña de ejemplo enseña todo el recorrido, y sus números salen de sus destinatarios.
      const sent = campaigns.docs.find((d) => d.id === 'terminada')!;
      const { convertidos, ingresos, respondidos } = (sent.data() as Campaign).stats;
      const buyers = await sent.ref.collection('recipients').where('convertedAt', '>', 0).get();
      expect(convertidos, id).toBeGreaterThan(0);
      expect(respondidos, id).toBeGreaterThanOrEqual(convertidos);
      expect(ingresos, id).toBeGreaterThan(0);
      expect(buyers.size, id).toBe(convertidos);
    }
  });

  it('muestra cola, chats en tiempo y algunos vencidos, no todos', async () => {
    const chats = await open();
    const now = Date.now();
    const late = chats.filter((c) => c.sla.dueAt && c.sla.dueAt < now);
    expect(chats.some((c) => !c.assigneeId)).toBe(true);
    expect(late.length).toBeGreaterThan(0);
    expect(late.length).toBeLessThan(chats.length / 2);
  });

  it('la cola sigue a la vista después de repartir', async () => {
    const before = (await open()).filter((c) => !c.assigneeId).length;
    await tick(await getTenant(TENANT), { force: true });
    await flush();
    expect((await open()).filter((c) => !c.assigneeId).length).toBe(before);
  });

  it('los contadores de carga coinciden con los chats abiertos', async () => {
    const [chats, members] = await Promise.all([open(), refs.members.get()]);
    for (const d of members.docs) {
      const m = read<Member>(d)!;
      expect(m.openCount, m.name).toBe(chats.filter((c) => c.assigneeId === m.id).length);
    }
  });

  it('cada ficha concuerda con su chat abierto', async () => {
    const chats = await open();
    const leads = new Map((await refs.leads.get()).docs.map((d) => [d.id, read<Lead>(d)!]));
    for (const c of chats) expect(leads.get(c.leadId)?.ownerId ?? null, c.contact.name).toBe(c.assigneeId);
  });

  it('horas después pone los chats abiertos en hora sin recargar todo', async () => {
    const state = db().collection('locks').doc('demo');
    const { seededAt } = (await state.get()).data()!;
    const old = await refs.leads.where('createdAt', '<', Date.now() - 24 * HOUR).limit(1).get();
    await old.docs[0]!.ref.update({ city: 'Marca de la prueba' });
    vi.useFakeTimers({ toFake: ['Date'], now: Date.now() + 5 * HOUR });
    await ensureDemo();
    const chats = await open();
    const now = Date.now();
    expect(chats.filter((c) => c.sla.dueAt && c.sla.dueAt < now).length).toBeLessThan(chats.length / 2);
    expect(Math.max(...chats.map((c) => c.lastMessageAt))).toBeGreaterThan(now - HOUR);
    expect((await state.get()).data()!.seededAt).toBe(seededAt);
    expect((await old.docs[0]!.ref.get()).data()!.city).toBe('Marca de la prueba');
  });

  it('al día siguiente se recarga completa y borra negocios de prueba', async () => {
    vi.useRealTimers();
    const extra = await createTenant(
      { name: 'Creado en la demo', industry: 'tienda', planId: 'inicio', country: 'NI', timezone: 'America/Managua', currency: 'USD', adminName: 'Quien prueba', adminEmail: 'quien-prueba@demo.example' },
      SYSTEM,
      true,
    );
    vi.useFakeTimers({ toFake: ['Date'], now: Date.now() + 26 * HOUR });
    await ensureDemo();
    expect((await refs.leads.where('city', '==', 'Marca de la prueba').get()).empty).toBe(true);
    expect((await tenantRefs(extra.id).root.get()).exists).toBe(false);
    vi.useRealTimers();
    forget(TENANT);
    await ensureDemo(true);
    // Son dos recargas de miles de documentos.
  }, 90_000);

  it('al apagarla se borra todo lo suyo y nada de un negocio real', async () => {
    const real = await createTenant(
      { name: 'Cliente real', industry: 'tienda', planId: 'inicio', country: 'NI', timezone: 'America/Managua', currency: 'USD', adminName: 'Admin real', adminEmail: 'admin-real@prueba.example' },
      SYSTEM,
      false,
    );
    const demoCheck = async () => (await fullStatus()).find((c) => c.id === 'demo')!;
    await expect(deleteDemo()).rejects.toMatchObject({ code: 'demo_encendida' });
    try {
      process.env.NEXT_PUBLIC_DEMO_MODE = 'false';
      expect(await demoCheck()).toMatchObject({ state: 'aviso', detail: expect.stringContaining('siguen guardados') });
      await deleteDemo();
      expect(await demoCheck()).toMatchObject({ state: 'ok' });
      expect((await db().collection('tenants').where('demo', '==', true).get()).empty).toBe(true);
      expect((await refs.leads.count().get()).data().count).toBe(0);
      expect((await db().collection('users').doc(DEMO_USERS.admin.uid).get()).exists).toBe(false);
      const kept = tenantRefs(real.id);
      expect((await kept.root.get()).exists).toBe(true);
      expect((await kept.members.get()).size).toBe(1);
    } finally {
      process.env.NEXT_PUBLIC_DEMO_MODE = 'true';
      await tenantRefs(real.id).root.update({ status: 'suspendido' });
      await ensureDemo(true);
    }
  }, 90_000);
});
