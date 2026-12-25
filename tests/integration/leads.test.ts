import { beforeAll, describe, expect, it } from 'vitest';
import type { Lead, Task } from '@/shared/types';
import { business, call, customerWrites, leadByPhone, newPhone, type Business } from './helpers';

let b: Business;

beforeAll(async () => {
  b = await business();
});

async function newLead(person: { id: string; name: string }, input: object = {}) {
  const phone = newPhone();
  const a = await call<{ id: string }>(b.id, person, 'POST', 'leads', { name: 'Persona', phone, ...input });
  if (a.status !== 200) throw new Error(JSON.stringify(a.data));
  return { id: a.data.id, phone };
}

const leadOf = async (id: string) => (await b.refs.leads.doc(id).get()).data() as Lead;
const timeline = async (id: string) =>
  (await b.refs.leads.doc(id).collection('timeline').orderBy('at').get()).docs.map((d) => d.data().text as string);

describe('fichas', () => {
  it('normaliza el teléfono y avisa de duplicados', async () => {
    const digits = newPhone().slice(3);
    const first = await call<{ id: string }>(b.id, b.people.ana, 'POST', 'leads', { name: 'Marta', phone: `+505 ${digits.slice(0, 4)}-${digits.slice(4)}` });
    expect((await leadOf(first.data.id)).phone).toBe(`505${digits}`);

    const again = await call(b.id, b.people.ana, 'POST', 'leads', { name: 'Marta otra vez', phone: digits });
    expect(again.status).toBe(409);
    expect(again.data.error).toMatchObject({ code: 'duplicado' });

    const forced = await call<{ id: string }>(b.id, b.people.ana, 'POST', 'leads', { name: 'Marta bis', phone: digits, force: true });
    expect(forced.status).toBe(200);
    expect((await leadOf(first.data.id)).duplicated).toBe(true);
    const list = await call<{ groups: { leads: Lead[] }[] }>(b.id, b.people.supervisor, 'GET', 'leads/duplicados');
    expect(list.data.groups.some((g) => g.leads.map((l) => l.id).includes(forced.data.id))).toBe(true);
  });

  it('de una ficha ajena solo dice que existe', async () => {
    const { phone } = await newLead(b.people.ana, { name: 'Clienta de Ana' });
    const a = await call(b.id, b.people.luis, 'POST', 'leads', { name: 'La misma', phone });
    expect(a.status).toBe(409);
    expect(JSON.stringify(a.data)).not.toContain('Clienta de Ana');
  });

  it('un asesor no edita ni mueve fichas de otro', async () => {
    const { id } = await newLead(b.people.ana);
    for (const [method, path, body] of [
      ['PATCH', `leads/${id}`, { name: 'Cambiado' }],
      ['POST', `leads/${id}/etapa`, { stageId: 'x' }],
      ['POST', `leads/${id}/notas`, { text: 'hola' }],
      ['POST', `leads/${id}/consentimiento`, { granted: true, source: 'x' }],
    ] as const) {
      const a = await call(b.id, b.people.luis, method, path, body);
      expect([404, 422], path).toContain(a.status);
    }
    expect((await leadOf(id)).name).toBe('Persona');
  });

  it('corregir el teléfono de la ficha no cambia a dónde se responde', async () => {
    const chat = await customerWrites(b);
    const next = newPhone();
    const a = await call(b.id, b.people.supervisor, 'PATCH', `leads/${chat.leadId}`, { phone: next, name: 'Otro nombre' });
    expect(a.status).toBe(200);
    expect((await leadOf(chat.leadId)).phone).toBe(next);
    expect((await b.refs.conversations.doc(chat.id).get()).data()!.contact).toMatchObject({ phone: chat.contact.phone, name: 'Otro nombre' });
  });

  it('valida los campos propios del negocio', async () => {
    const tenant = await b.tenant();
    const list = tenant.customFields.find((f) => f.type === 'lista')!;
    const { id } = await newLead(b.people.ana);
    const bad = await call(b.id, b.people.ana, 'PATCH', `leads/${id}`, { custom: { [list.id]: 'No existe' } });
    expect(bad.status).toBe(422);
    const good = await call(b.id, b.people.ana, 'PATCH', `leads/${id}`, { custom: { [list.id]: list.options[0], inventado: 'x' } });
    expect(good.status).toBe(200);
    expect((await leadOf(id)).custom).toEqual({ [list.id]: list.options[0] });
  });

  it('une dos fichas sin perder conversación, tareas ni bajas', async () => {
    const chat = await customerWrites(b, 'BAJA');
    const { id: keep } = await newLead(b.people.admin, { name: 'Ficha buena', email: 'una@prueba.example' });
    const a = await call(b.id, b.people.supervisor, 'POST', 'leads/fusionar', { keepId: keep, mergeId: chat.leadId });
    expect(a.status).toBe(200);
    const merged = await leadOf(keep);
    expect(merged.consent.status).toBe('revocado');
    expect((await leadOf(chat.leadId)).archived).toBe(true);
    expect((await b.refs.conversations.doc(chat.id).get()).data()!.leadId).toBe(keep);
    // Lo que escriba después llega a la ficha que quedó, y se le contesta al número desde el que escribe.
    const phone = chat.contact.phone!;
    expect(merged.phone).not.toBe(phone);
    await customerWrites(b, 'Hola de nuevo', { phone });
    expect((await b.refs.conversations.doc(chat.id).get()).data()!).toMatchObject({ leadId: keep, status: 'abierta', contact: { phone } });
  });

  it('borra a una persona con todo su rastro', async () => {
    const chat = await customerWrites(b);
    expect((await call(b.id, b.people.supervisor, 'DELETE', `leads/${chat.leadId}`)).status).toBe(403);
    expect((await call(b.id, b.people.admin, 'DELETE', `leads/${chat.leadId}`)).status).toBe(200);
    expect((await b.refs.conversations.doc(chat.id).get()).exists).toBe(false);
    expect((await b.refs.conversations.doc(chat.id).collection('messages').get()).empty).toBe(true);
    expect((await b.refs.identities.where('leadId', '==', chat.leadId).get()).empty).toBe(true);
    const audit = await b.refs.audit.where('entityId', '==', chat.leadId).get();
    expect(JSON.stringify(audit.docs.map((d) => d.data()))).not.toContain(chat.contact.phone!);
  });
});

describe('pipeline y tareas', () => {
  it('ganar suma la venta, corregirla no la duplica y perder exige motivo', async () => {
    const tenant = await b.tenant();
    const won = tenant.stages.find((s) => s.kind === 'ganada')!.id;
    const lost = tenant.stages.find((s) => s.kind === 'perdida')!.id;
    const { id } = await newLead(b.people.ana);
    const move = (body: object) => call(b.id, b.people.ana, 'POST', `leads/${id}/etapa`, body);
    const sales = async () => {
      const stats = await b.refs.stats.get();
      const sum = (k: 'won' | 'value') => stats.docs.reduce((n, d) => n + ((d.data().leads?.[k] as number) ?? 0), 0);
      return { won: sum('won'), value: sum('value') };
    };
    expect(await sales()).toEqual({ won: 0, value: 0 });

    expect((await move({ stageId: won, value: 500 })).status).toBe(200);
    expect((await move({ stageId: won, value: 800 })).status).toBe(200);
    expect(await leadOf(id)).toMatchObject({ stageKind: 'ganada', value: 800 });
    expect(await sales()).toEqual({ won: 1, value: 800 });

    expect((await move({ stageId: lost })).status).toBe(422);
    expect((await move({ stageId: lost, lostReason: 'Precio' })).status).toBe(200);
    expect(await leadOf(id)).toMatchObject({ stageKind: 'perdida', lostReason: 'Precio' });
    expect(await sales()).toEqual({ won: 0, value: 0 });
    expect((await timeline(id)).filter((t) => t.startsWith('Pasó de'))).toHaveLength(2);
  });

  it('la próxima acción aparece como tarea y se completa desde la ficha', async () => {
    const { id } = await newLead(b.people.ana);
    const at = Date.now() + 3_600_000;
    await call(b.id, b.people.ana, 'POST', `leads/${id}/proxima`, { text: 'Llamar', at });
    const { nextAction } = await leadOf(id);
    const task = () => b.refs.tasks.doc(nextAction!.taskId).get().then((s) => s.data() as Task);
    expect(await task()).toMatchObject({ title: 'Llamar', dueAt: at, done: false, assigneeId: b.people.ana.id });
    await call(b.id, b.people.ana, 'PATCH', `tareas/${nextAction!.taskId}`, { done: true });
    expect((await task()).done).toBe(true);
    expect((await leadOf(id)).nextAction).toBeNull();
  });

  it('una tarea ajena no se toca', async () => {
    const a = await call<{ id: string }>(b.id, b.people.ana, 'POST', 'tareas', { title: 'Mía', dueAt: Date.now() + 1000 });
    expect((await call(b.id, b.people.luis, 'PATCH', `tareas/${a.data.id}`, { done: true })).status).toBe(404);
    expect((await call(b.id, b.people.luis, 'DELETE', `tareas/${a.data.id}`)).status).toBe(404);
  });
});

describe('importar y exportar', () => {
  it('crea, completa, omite y explica los errores', async () => {
    const known = await newLead(b.people.supervisor, { name: 'Conocida' });
    const fresh = newPhone();
    const row = (r: object) => ({ name: '', phone: '', email: '', city: '', interest: '', budget: '', value: '', tags: '', consent: '', ...r });
    const a = await call<{ created: number; updated: number; skipped: number; errors: { row: number }[] }>(b.id, b.people.supervisor, 'POST', 'leads/importar', {
      onDuplicate: 'actualizar',
      consentConfirmed: true,
      rows: [
        row({ name: 'Nueva', phone: fresh, value: 'US$ 1,250.50', consent: 'Sí' }),
        row({ name: 'Repetida en el archivo', phone: fresh }),
        row({ name: 'No pisa el nombre', phone: known.phone, city: 'Masaya' }),
        row({ name: 'Sin teléfono válido', phone: '12' }),
        row({ name: 'Correo malo', email: 'no-es-correo' }),
      ],
    });
    expect(a.data).toMatchObject({ created: 1, updated: 1, skipped: 1 });
    expect(a.data.errors.map((e) => e.row)).toEqual([4, 5]);
    expect(await leadByPhone(b, fresh)).toMatchObject({ name: 'Nueva', value: 1250.5, consent: { status: 'otorgado' }, source: 'importado' });
    expect(await leadOf(known.id)).toMatchObject({ name: 'Conocida', city: 'Masaya' });
  });

  it('sin confirmar el permiso, nadie importado queda apto para campañas', async () => {
    const phone = newPhone();
    await call(b.id, b.people.supervisor, 'POST', 'leads/importar', { onDuplicate: 'omitir', rows: [{ name: 'X', phone, consent: 'Sí' }] });
    expect((await leadByPhone(b, phone))!.consent.status).toBe('pendiente');
  });

  it('exporta un CSV que Excel no ejecuta y que solo trae lo visible', async () => {
    await newLead(b.people.ana, { name: '=HYPERLINK("http://malo")' });
    const { response } = await call(b.id, b.people.supervisor, 'GET', 'leads/exportar');
    const csv = await response.text();
    expect(response.headers.get('content-type')).toContain('text/csv');
    expect(csv).toContain('Nombre');
    expect(csv).not.toMatch(/(^|\n|,)"?=HYPERLINK/);
  });
});

describe('personas del equipo', () => {
  it('no deja al negocio sin administrador', async () => {
    const a = await call(b.id, b.people.admin, 'PATCH', `miembros/${b.people.admin.id}`, { role: 'asesor', teamIds: ['atencion'] });
    expect(a.data.error?.code).toBe('ultimo_admin');
  });

  it('nadie se sube de rol a sí mismo', async () => {
    const a = await call(b.id, b.people.supervisor, 'PATCH', `miembros/${b.people.supervisor.id}`, { role: 'admin' });
    expect(a.status).toBe(403);
  });

  it('respeta el límite de usuarios del plan', async () => {
    await b.refs.root.update({ 'limits.members': 5 });
    const { forget } = await import('@/server/refs');
    forget(b.id);
    const a = await call(b.id, b.people.admin, 'POST', 'miembros', { name: 'Sexta', email: `sexta-${b.id.toLowerCase()}@prueba.example`, role: 'asesor', teamIds: ['atencion'] });
    expect(a.data.error?.code).toBe('limite_plan');
  });
});
