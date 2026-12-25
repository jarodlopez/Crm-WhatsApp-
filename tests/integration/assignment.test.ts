import { beforeEach, describe, expect, it } from 'vitest';
import { forget, getTenant } from '@/server/refs';
import { recountOpenChats, tick } from '@/server/services/tick';
import { MINUTE } from '@/shared/time';
import type { AssignmentPolicy, RoutingRule } from '@/shared/types';
import { business, call, chatById, customerWrites, memberOf, messageId, messagesOf, newPhone, type Business } from './helpers';

let b: Business;

async function policy(changes: Partial<AssignmentPolicy>): Promise<void> {
  await b.refs.teams.doc('atencion').update(Object.fromEntries(Object.entries(changes).map(([k, v]) => [`assignment.${k}`, v])));
  forget(b.id);
}

async function rules(list: RoutingRule[]): Promise<void> {
  await b.refs.root.update({ routingRules: list });
  forget(b.id);
}

const run = async () => tick(await getTenant(b.id), { force: true });

beforeEach(async () => {
  b = await business();
});

describe('reparto automático', () => {
  it('round robin alterna entre el equipo', async () => {
    await policy({ strategy: 'turno' });
    const owners: (string | null)[] = [];
    for (let i = 0; i < 4; i++) owners.push((await customerWrites(b)).assigneeId);
    expect(owners[0]).not.toBe(owners[1]);
    expect(owners.slice(0, 2)).toEqual(owners.slice(2));
  });

  it('por carga elige a quien tiene menos chats', async () => {
    await b.refs.members.doc(b.people.ana.id).update({ openCount: 5 });
    const chats = [await customerWrites(b), await customerWrites(b), await customerWrites(b)];
    expect(chats.every((c) => c.assigneeId === b.people.luis.id)).toBe(true);
    expect((await memberOf(b, b.people.luis.id)).openCount).toBe(3);
  });

  it('mensajes simultáneos no pierden la cuenta de carga', async () => {
    await Promise.all(Array.from({ length: 6 }, () => customerWrites(b)));
    const [ana, luis] = await Promise.all([memberOf(b, b.people.ana.id), memberOf(b, b.people.luis.id)]);
    expect(ana.openCount + luis.openCount).toBe(6);
    expect(Math.abs(ana.openCount - luis.openCount)).toBeLessThanOrEqual(2);
  });

  it('mensajes y revisiones a la vez reparten cada chat una sola vez', async () => {
    const [chats] = await Promise.all([
      Promise.all(Array.from({ length: 6 }, () => customerWrites(b))),
      ...Array.from({ length: 4 }, run),
    ]);
    for (const { id } of chats) {
      expect((await chatById(b, id)).assigneeId).toBeTruthy();
      const moves = await b.refs.conversations.doc(id).collection('assignments').get();
      expect(moves.size).toBe(1);
    }
    const [ana, luis] = await Promise.all([memberOf(b, b.people.ana.id), memberOf(b, b.people.luis.id)]);
    expect(ana.openCount + luis.openCount).toBe(6);
  });

  it('por palabra o anuncio busca la habilidad indicada', async () => {
    await b.refs.members.doc(b.people.luis.id).update({ skills: ['Ortodoncia'], openCount: 9 });
    const rule = (id: string, when: Partial<RoutingRule['when']>): RoutingRule => ({
      id,
      name: id,
      active: true,
      when: { channelIds: [], adIds: [], campaignContains: [], keywords: [], ...when },
      then: { teamId: 'atencion', skill: 'Ortodoncia', memberIds: [], tagIds: [] },
    });
    await rules([rule('palabra', { keywords: ['brackets'] }), rule('anuncio', { adIds: ['120210000000002'] })]);
    expect((await customerWrites(b, '¿Cuánto cuestan los brackets?')).assigneeId).toBe(b.people.luis.id);
    expect((await customerWrites(b, 'Hola', { referral: { source_id: '120210000000002', headline: 'Orto' } })).assigneeId).toBe(b.people.luis.id);
    expect((await customerWrites(b, 'Solo una limpieza')).assigneeId).toBe(b.people.ana.id);
  });

  it('sin nadie disponible queda en cola y se reparte al volver', async () => {
    await Promise.all([b.people.ana.id, b.people.luis.id].map((id) => b.refs.members.doc(id).update({ availability: 'ausente' })));
    await b.refs.members.doc(b.people.supervisor.id).update({ availability: 'ausente' });
    const chat = await customerWrites(b);
    expect(chat.assigneeId).toBeNull();
    const back = await call(b.id, b.people.ana, 'POST', 'yo/disponibilidad', { availability: 'disponible' });
    expect(back.status).toBe(200);
    await run();
    expect((await chatById(b, chat.id)).assigneeId).toBe(b.people.ana.id);
  });

  it('respeta el tope de chats por persona', async () => {
    await policy({ maxOpen: 1 });
    await b.refs.members.doc(b.people.supervisor.id).update({ availability: 'ausente' });
    await customerWrites(b);
    await customerWrites(b);
    const third = await customerWrites(b);
    expect(third.assigneeId).toBeNull();
  });

  it('en modo manual espera a que alguien lo tome', async () => {
    await policy({ strategy: 'manual' });
    const chat = await customerWrites(b);
    expect(chat.assigneeId).toBeNull();
    expect((await run()).assigned).toBe(0);
  });

  it('en modo manual, un cliente que vuelve regresa con quien lo atendió', async () => {
    await policy({ strategy: 'manual' });
    const from = { phone: newPhone() };
    const chat = await customerWrites(b, 'Hola', from);
    await call(b.id, b.people.luis, 'POST', `chats/${chat.id}/tomar`);
    expect((await call(b.id, b.people.luis, 'POST', `chats/${chat.id}/cerrar`, { reason: '' })).status).toBe(200);
    const again = await customerWrites(b, 'Una consulta más', from);
    expect(again).toMatchObject({ id: chat.id, status: 'abierta', assigneeId: b.people.luis.id });
  });
});

describe('a mano', () => {
  it('lo que alguien devuelve a la cola no le regresa solo', async () => {
    await Promise.all(
      [b.people.luis.id, b.people.supervisor.id].map((id) =>
        b.refs.members.doc(id).update({ availability: 'ausente' }),
      ),
    );
    const chat = await customerWrites(b);
    expect(chat.assigneeId).toBe(b.people.ana.id);
    const back = await call(b.id, b.people.ana, 'POST', `chats/${chat.id}/asignar`, {
      teamId: 'atencion',
      note: 'No es de mi área',
    });
    expect(back.status).toBe(200);
    await run();
    expect((await chatById(b, chat.id)).assigneeId).toBeNull();
    // Otro cliente sí le llega, y el chat devuelto espera a otra persona.
    expect((await customerWrites(b)).assigneeId).toBe(b.people.ana.id);
    await b.refs.members.doc(b.people.luis.id).update({ availability: 'disponible' });
    await run();
    expect((await chatById(b, chat.id)).assigneeId).toBe(b.people.luis.id);
  });

  it('si dos toman el mismo chat, gana uno solo', async () => {
    await policy({ strategy: 'manual' });
    const chat = await customerWrites(b);
    const answers = await Promise.all([
      call(b.id, b.people.ana, 'POST', `chats/${chat.id}/tomar`),
      call(b.id, b.people.luis, 'POST', `chats/${chat.id}/tomar`),
    ]);
    expect(answers.map((a) => a.status).sort()).toEqual([200, 409]);
    expect(answers.find((a) => a.status === 409)!.data.error?.message).toContain('ya tomó este chat');
    const owner = (await chatById(b, chat.id)).assigneeId!;
    expect((await memberOf(b, owner)).openCount).toBe(1);
  });

  it('transfiere con nota, historial y aviso', async () => {
    await b.refs.members.doc(b.people.luis.id).update({ openCount: 5 });
    const chat = await customerWrites(b);
    expect(chat.assigneeId).toBe(b.people.ana.id);
    const path = `chats/${chat.id}/asignar`;
    const noNote = await call(b.id, b.people.ana, 'POST', path, { memberId: b.people.luis.id });
    expect(noNote.status).toBe(422);
    const ok = await call(b.id, b.people.ana, 'POST', path, { memberId: b.people.luis.id, note: 'Pide presupuesto' });
    expect(ok.status).toBe(200);

    expect((await chatById(b, chat.id)).assigneeId).toBe(b.people.luis.id);
    expect((await b.refs.leads.doc(chat.leadId).get()).data()!.ownerId).toBe(b.people.luis.id);
    const history = await b.refs.conversations.doc(chat.id).collection('assignments').orderBy('at').get();
    expect(history.docs.at(-1)!.data()).toMatchObject({ fromId: b.people.ana.id, toId: b.people.luis.id, note: 'Pide presupuesto' });
    expect((await messagesOf(b, chat.id)).some((m) => m.direction === 'nota' && m.text === 'Pide presupuesto')).toBe(true);
    expect((await memberOf(b, b.people.ana.id)).openCount).toBe(0);
    // Ana ya no lo ve.
    expect((await call(b.id, b.people.ana, 'POST', `chats/${chat.id}/notas`, { id: messageId(), text: 'x' })).status).toBe(404);
  });

  it('no asigna a quien solo lee ni a quien está desactivado', async () => {
    const chat = await customerWrites(b);
    const a = await call(b.id, b.people.supervisor, 'POST', `chats/${chat.id}/asignar`, { memberId: b.people.lectura.id });
    expect(a.status).toBe(422);
  });

  it('al desactivar a alguien, sus chats pasan a otra persona', async () => {
    await b.refs.members.doc(b.people.luis.id).update({ openCount: 5 });
    const chat = await customerWrites(b);
    expect(chat.assigneeId).toBe(b.people.ana.id);
    const a = await call<{ moved: number }>(b.id, b.people.admin, 'PATCH', `miembros/${b.people.ana.id}`, { active: false });
    expect(a.data.moved).toBe(1);
    expect((await chatById(b, chat.id)).assigneeId).not.toBe(b.people.ana.id);
    expect((await call(b.id, b.people.ana, 'GET', 'leads/buscar?q=ana')).status).toBe(403);
  });
});

describe('SLA', () => {
  const overdue = async (chatId: string) =>
    b.refs.conversations.doc(chatId).update({ 'sla.dueAt': Date.now() - MINUTE, 'sla.warnAt': Date.now() - 2 * MINUTE });

  it('avisa antes de vencer, una sola vez', async () => {
    const chat = await customerWrites(b);
    await b.refs.conversations.doc(chat.id).update({ 'sla.warnAt': Date.now() - 1000 });
    expect((await run()).warned).toBe(1);
    expect((await run()).warned).toBe(0);
    const notices = await b.refs.notifications.where('uid', '==', chat.assigneeId).get();
    expect(notices.docs.filter((d) => d.data().type === 'sla_aviso')).toHaveLength(1);
  });

  it('al vencer avisa al supervisor y reasigna hasta el tope', async () => {
    await policy({ reassignOnBreach: true, maxReassignments: 1 });
    const chat = await customerWrites(b);
    const first = chat.assigneeId!;
    await overdue(chat.id);
    const result = await run();
    expect(result).toMatchObject({ breached: 1, reassigned: 1 });
    const moved = await chatById(b, chat.id);
    expect(moved.assigneeId).not.toBe(first);
    expect(moved).toMatchObject({ reassignments: 1 });
    expect(moved.sla).toMatchObject({ alert: 'vencida', breaches: 1 });
    const boss = await b.refs.notifications.where('uid', '==', b.people.supervisor.id).get();
    expect(boss.docs.some((d) => d.data().type === 'sla_vencido')).toBe(true);
    // Ya vencido no se cuenta otra vez.
    expect(await run()).toMatchObject({ breached: 0, reassigned: 0 });

    await b.refs.conversations.doc(chat.id).update({ 'sla.alert': 'pendiente' });
    await overdue(chat.id);
    expect(await run()).toMatchObject({ breached: 1, reassigned: 0 });
  });

  it('sin esa opción solo avisa', async () => {
    const chat = await customerWrites(b);
    await overdue(chat.id);
    expect(await run()).toMatchObject({ breached: 1, reassigned: 0 });
    expect((await chatById(b, chat.id)).assigneeId).toBe(chat.assigneeId);
  });

  it('dos revisiones a la vez no se pisan', async () => {
    const tenant = await getTenant(b.id);
    const results = await Promise.all([tick(tenant), tick(tenant), tick(tenant)]);
    expect(results.filter((r) => r.ran)).toHaveLength(1);
  });

  it('recuenta los chats abiertos cuando un contador se desvía', async () => {
    const chat = await customerWrites(b);
    await b.refs.members.doc(chat.assigneeId!).update({ openCount: 40 });
    await recountOpenChats(b.id);
    expect((await memberOf(b, chat.assigneeId!)).openCount).toBe(1);
  });
});
