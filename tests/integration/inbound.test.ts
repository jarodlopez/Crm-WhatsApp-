import { beforeAll, describe, expect, it } from 'vitest';
import { GET, POST } from '@/app/api/webhooks/whatsapp/route';
import { signBody } from '@/server/crypto';
import { handleWebhook } from '@/server/services/webhook';
import { DAY, HOUR } from '@/shared/time';
import {
  business,
  call,
  chatById,
  chatByPhone,
  customerWrites,
  deliver,
  inbound,
  leadByPhone,
  memberOf,
  messageId,
  messagesOf,
  newPhone,
  newWamid,
  statusUpdate,
  type Business,
} from './helpers';

let b: Business;
let key: string;
const person = (id: string | null) => Object.values(b.people).find((p) => p.id === id)!;

async function sumStats(field: string): Promise<number> {
  const snap = await b.refs.stats.get();
  return snap.docs.reduce((sum, d) => {
    const value = field.split('.').reduce<unknown>((o, k) => (o as Record<string, unknown> | undefined)?.[k], d.data());
    return sum + (typeof value === 'number' ? value : 0);
  }, 0);
}

beforeAll(async () => {
  b = await business();
  key = b.channel.phoneNumberId;
});

describe('puerta de entrada', () => {
  it('responde la verificación de Meta solo con el token correcto', async () => {
    const ask = (token: string) =>
      GET(new Request(`http://localhost/api/webhooks/whatsapp?hub.mode=subscribe&hub.verify_token=${token}&hub.challenge=12345`));
    const good = ask('verificacion-de-pruebas');
    expect(good.status).toBe(200);
    expect(await good.text()).toBe('12345');
    expect(ask('otro').status).toBe(403);
  });

  it('rechaza una firma falsa o ausente', async () => {
    const raw = JSON.stringify(inbound({ key }));
    const send = (signature?: string) =>
      POST(new Request('http://localhost/api/webhooks/whatsapp', { method: 'POST', body: raw, headers: signature ? { 'X-Hub-Signature-256': signature } : {} }));
    expect((await send()).status).toBe(401);
    expect((await send(signBody(raw, 'otra-clave'))).status).toBe(401);
    expect((await send(signBody(raw, 'secreto-de-pruebas'))).status).toBe(200);
  });

  it('la firma de Meta no puede escribir en un número del simulador', async () => {
    const phone = newPhone();
    await deliver(inbound({ key, phone }), 'meta');
    expect(await leadByPhone(b, phone)).toBeNull();
  });

  it('ignora números desconocidos sin fallar', async () => {
    await expect(deliver(inbound({ key: '999' }))).resolves.toBe(1);
  });

  it('un JSON raro no rompe el lote', async () => {
    const raw = JSON.stringify({ entry: [{ changes: [{ field: 'messages', value: null }, {}] }, null, 5] });
    await expect(handleWebhook(raw, signBody(raw, 'secreto-de-pruebas'), 'meta')).resolves.toEqual({ events: 0 });
  });
});

describe('primer mensaje', () => {
  it('crea ficha, chat, SLA, responsable, historial y métricas', async () => {
    const phone = newPhone();
    const count = () => sumStats('sources.whatsapp.leads');
    const before = await count();
    await deliver(inbound({ key, phone, name: 'Karla Rivas', text: 'Quiero una cita' }));

    const lead = (await leadByPhone(b, phone))!;
    expect(lead).toMatchObject({ name: 'Karla Rivas', source: 'whatsapp', stageKind: 'abierta', archived: false });
    const chat = await chatByPhone(b, phone);
    expect(chat).toMatchObject({ leadId: lead.id, status: 'abierta', unread: 1, cycle: 1 });
    expect(chat.last.text).toBe('Quiero una cita');
    expect(chat.sla.dueAt).toBeGreaterThan(Date.now());
    expect(chat.windowExpiresAt! - chat.lastInboundAt!).toBe(24 * HOUR);
    expect([b.people.ana.id, b.people.luis.id]).toContain(chat.assigneeId);
    expect(lead.ownerId).toBe(chat.assigneeId);
    const [customer, event] = await messagesOf(b, chat.id);
    expect(customer).toMatchObject({ direction: 'entrante', text: 'Quiero una cita' });
    expect(event).toMatchObject({ direction: 'evento' });
    const notices = await b.refs.notifications.where('uid', '==', chat.assigneeId).get();
    expect(notices.docs.some((d) => d.data().link === `/bandeja?c=${chat.id}`)).toBe(true);
    expect(await count()).toBe(before + 1);
  });

  it('el mismo aviso repetido, aun a la vez, se guarda una sola vez', async () => {
    const phone = newPhone();
    const payload = inbound({ key, phone, id: newWamid(), text: 'Único' });
    await Promise.all([deliver(payload), deliver(payload), deliver(payload)]);
    await deliver(payload);
    const chat = await chatByPhone(b, phone);
    expect(chat.unread).toBe(1);
    expect((await messagesOf(b, chat.id)).filter((m) => m.direction === 'entrante')).toHaveLength(1);
    expect((await b.refs.leads.where('phone', '==', phone).get()).size).toBe(1);
  });

  it('dos mensajes simultáneos de alguien nuevo no crean dos fichas', async () => {
    const phone = newPhone();
    await Promise.all([deliver(inbound({ key, phone, text: 'Uno' })), deliver(inbound({ key, phone, text: 'Dos' }))]);
    expect((await b.refs.leads.where('phone', '==', phone).get()).size).toBe(1);
    expect((await chatByPhone(b, phone)).unread).toBe(2);
  });

  it('guarda el anuncio de clic a WhatsApp', async () => {
    const phone = newPhone();
    await deliver(
      inbound({
        key,
        phone,
        referral: {
          source_type: 'ad',
          source_id: '120210000000001',
          source_url: 'https://fb.me/abc',
          headline: 'Limpieza a US$35',
          body: 'Agendá hoy',
          ref: 'Campaña enero',
          ctwa_clid: 'clid-1',
        },
      }),
    );
    const lead = (await leadByPhone(b, phone))!;
    expect(lead.source).toBe('anuncio');
    expect(lead.ad).toMatchObject({ id: '120210000000001', title: 'Limpieza a US$35', campaign: 'Campaña enero', clickId: 'clid-1' });
    const chat = await chatByPhone(b, phone);
    expect(chat.freeEntryUntil! - chat.lastInboundAt!).toBe(72 * HOUR);
    const timeline = await b.refs.leads.doc(lead.id).collection('timeline').get();
    expect(timeline.docs.some((d) => String(d.data().text).includes('Limpieza a US$35'))).toBe(true);
  });

  it('reconoce a la misma persona cuando oculta su teléfono', async () => {
    const phone = newPhone();
    const userId = `NI.${messageId()}`;
    await deliver(inbound({ key, phone, userId, text: 'Con teléfono' }));
    await deliver(inbound({ key, phone: null, userId, text: 'Sin teléfono' }));
    const chat = await chatByPhone(b, phone);
    expect(chat.unread).toBe(2);
    expect(chat.last.text).toBe('Sin teléfono');
  });

  it('atiende a quien solo trae identificador de usuario', async () => {
    const userId = `NI.${messageId()}`;
    await deliver(inbound({ key, phone: null, userId, name: 'Sin número' }));
    const snap = await b.refs.leads.where('userId', '==', userId).get();
    expect(snap.docs[0]!.data()).toMatchObject({ name: 'Sin número', phone: null });
  });

  it('guarda ubicación, archivos de ejemplo y tipos desconocidos', async () => {
    const phone = newPhone();
    const chat = await customerWrites(b, '', { phone, content: { type: 'location', location: { latitude: 12.1, longitude: -86.2, name: 'Metrocentro' } } });
    await deliver(inbound({ key, phone, content: { type: 'image', image: { id: 'demo:foto.png', mime_type: 'image/png', caption: 'Mirá' } } }));
    await deliver(inbound({ key, phone, content: { type: 'algo_nuevo' } }));
    const received = (await messagesOf(b, chat.id)).filter((m) => m.direction === 'entrante');
    expect(received.map((m) => m.type)).toEqual(['ubicacion', 'imagen', 'no_soportado']);
    expect(received[1]!.media).toMatchObject({ url: '/demo/foto.png', state: 'lista' });
  });
});

describe('respuesta y estados', () => {
  it('responde, cumple el SLA y no duplica con doble clic', async () => {
    const chat = await customerWrites(b);
    const agent = person(chat.assigneeId);
    const id = messageId();
    const path = `chats/${chat.id}/mensajes`;
    const answers = await Promise.all([
      call(b.id, agent, 'POST', path, { id, text: 'Con gusto' }),
      call(b.id, agent, 'POST', path, { id, text: 'Con gusto' }),
    ]);
    expect(answers.map((a) => a.status)).toEqual([200, 200]);
    const after = await chatById(b, chat.id);
    expect(after.unread).toBe(0);
    expect(after.sla).toMatchObject({ firstMet: true, waitingSince: null, dueAt: null });
    const sent = (await messagesOf(b, chat.id)).filter((m) => m.direction === 'saliente');
    expect(sent).toHaveLength(1);
    // El simulador reporta entregado y leído por el mismo camino que Meta.
    expect(sent[0]).toMatchObject({ status: 'leido', billed: true, authorId: agent.id });
    expect(after.last.status).toBe('leido');
  });

  it('los estados nunca retroceden y el consumo se cuenta una vez', async () => {
    const phone = newPhone();
    const chat = await customerWrites(b, 'Hola', { phone });
    const id = messageId();
    const externalId = newWamid();
    await b.refs.conversations.doc(chat.id).collection('messages').doc(id).set({
      ...(await messagesOf(b, chat.id))[0],
      id,
      direction: 'saliente',
      status: 'enviado',
      statusAt: {},
      externalId,
      billed: false,
      at: Date.now(),
    });
    const usage = async () => {
      const snap = await b.refs.usage.get();
      return snap.docs.reduce((n, d) => n + ((d.data().servicio as number) ?? 0), 0);
    };
    const before = await usage();
    const pricing = { pricing: { category: 'service', type: 'regular', billable: true } };
    const message = async () => (await b.refs.conversations.doc(chat.id).collection('messages').doc(id).get()).data()!;
    const ref = { biz_opaque_callback_data: `${chat.id}:${id}`, id: externalId, recipient_id: phone };
    await deliver(statusUpdate(key, { ...ref, status: 'read', ...pricing }));
    await deliver(statusUpdate(key, { ...ref, status: 'delivered', ...pricing }));
    await deliver(statusUpdate(key, { ...ref, status: 'sent' }));
    await deliver(statusUpdate(key, { ...ref, status: 'failed', errors: [{ code: 131026 }] }));
    expect(await message()).toMatchObject({ status: 'leido', error: null });
    expect((await usage()) - before).toBe(1);
  });

  it('ubica el mensaje aunque Meta no devuelva nuestra referencia', async () => {
    const phone = newPhone();
    const chat = await customerWrites(b, 'Hola', { phone });
    const id = messageId();
    const externalId = newWamid();
    await b.refs.conversations.doc(chat.id).collection('messages').doc(id).set({
      ...(await messagesOf(b, chat.id))[0],
      id,
      direction: 'saliente',
      status: 'enviado',
      externalId,
      at: Date.now(),
    });
    await deliver(statusUpdate(key, { id: externalId, recipient_id: phone, status: 'failed', errors: [{ code: 131047 }] }));
    const m = (await b.refs.conversations.doc(chat.id).collection('messages').doc(id).get()).data()!;
    expect(m.status).toBe('fallido');
    expect(m.error).toMatchObject({ code: 131047, message: expect.stringContaining('24 horas') });
  });

  it('guarda la reacción del cliente', async () => {
    const phone = newPhone();
    const chat = await customerWrites(b, 'Hola', { phone });
    const agent = person(chat.assigneeId);
    const id = messageId();
    await call(b.id, agent, 'POST', `chats/${chat.id}/mensajes`, { id, text: 'Listo' });
    const ref = b.refs.conversations.doc(chat.id).collection('messages').doc(id);
    const { externalId } = (await ref.get()).data()!;
    await deliver(inbound({ key, phone, content: { type: 'reaction', reaction: { message_id: externalId, emoji: '❤️' } } }));
    expect((await ref.get()).data()!.reaction).toBe('❤️');
  });
});

describe('ventana de 24 horas', () => {
  it('pasada la ventana solo salen plantillas aprobadas', async () => {
    const chat = await customerWrites(b, 'Hola', { at: Date.now() - 25 * HOUR });
    const agent = person(chat.assigneeId);
    const free = await call(b.id, agent, 'POST', `chats/${chat.id}/mensajes`, { id: messageId(), text: '¿Seguís ahí?' });
    expect(free.status).toBe(409);
    expect(free.data.error?.code).toBe('ventana_cerrada');

    const template = async (status: string) => {
      const ref = b.refs.templates.doc();
      await ref.set({ name: `recordatorio_${ref.id.toLowerCase()}`, language: 'es', category: 'utilidad', status, externalId: '', header: '', body: 'Hola {{1}}, te esperamos.', footer: '', buttons: [], variables: [{ source: 'primer_nombre', value: '' }], rejectedReason: '', channelId: b.channel.id, createdAt: Date.now(), updatedAt: Date.now() });
      return ref.id;
    };
    const draft = await call(b.id, agent, 'POST', `chats/${chat.id}/plantilla`, { id: messageId(), templateId: await template('borrador'), variables: ['Karla'] });
    expect(draft.status).toBe(422);
    const templateId = await template('aprobada');
    const empty = await call(b.id, agent, 'POST', `chats/${chat.id}/plantilla`, { id: messageId(), templateId, variables: [] });
    expect(empty.status).toBe(422);
    const sent = await call(b.id, agent, 'POST', `chats/${chat.id}/plantilla`, { id: messageId(), templateId, variables: ['Karla'] });
    expect(sent.status).toBe(200);
    const last = (await messagesOf(b, chat.id)).filter((m) => m.direction === 'saliente').at(-1)!;
    expect(last).toMatchObject({ type: 'plantilla', text: 'Hola Karla, te esperamos.' });
  });

  it('un número desactivado no deja mensajes colgados', async () => {
    const chat = await customerWrites(b);
    await b.refs.channels.doc(b.channel.id).update({ active: false });
    const { forget } = await import('@/server/refs');
    forget(b.id);
    try {
      const a = await call(b.id, person(chat.assigneeId), 'POST', `chats/${chat.id}/mensajes`, { id: messageId(), text: 'Hola' });
      expect(a.data.error?.code).toBe('canal_inactivo');
      expect((await messagesOf(b, chat.id)).filter((m) => m.direction === 'saliente')).toHaveLength(0);
    } finally {
      await b.refs.channels.doc(b.channel.id).update({ active: true });
      forget(b.id);
    }
  });
});

describe('cierre, regreso y bajas', () => {
  it('cierra, vuelve a abrir con ciclo nuevo y regresa a quien lo atendió', async () => {
    const phone = newPhone();
    const chat = await customerWrites(b, 'Hola', { phone });
    const agent = person(chat.assigneeId);
    const load = (await memberOf(b, agent.id)).openCount;
    expect((await call(b.id, agent, 'POST', `chats/${chat.id}/cerrar`, { reason: 'Resuelto' })).status).toBe(200);
    const closed = await chatById(b, chat.id);
    expect(closed).toMatchObject({ status: 'cerrada', closeReason: 'Resuelto' });
    expect((await memberOf(b, agent.id)).openCount).toBe(load - 1);

    await deliver(inbound({ key, phone, text: 'Otra consulta' }));
    const again = await chatById(b, chat.id);
    expect(again).toMatchObject({ status: 'abierta', cycle: 2, assigneeId: agent.id, unread: 1 });
    expect(again.sla).toMatchObject({ firstMs: null, replies: 0 });
    expect((await memberOf(b, agent.id)).openCount).toBe(load);
  });

  it('BAJA revoca el permiso sin ocupar a nadie, y ALTA lo devuelve', async () => {
    const phone = newPhone();
    await deliver(inbound({ key, phone, text: 'BAJA' }));
    const lead = (await leadByPhone(b, phone))!;
    expect(lead.consent.status).toBe('revocado');
    const chat = await chatByPhone(b, phone);
    expect(chat).toMatchObject({ status: 'cerrada', assigneeId: null });
    const auto = (await messagesOf(b, chat.id)).find((m) => m.direction === 'saliente');
    expect(auto).toMatchObject({ auto: true, text: expect.stringContaining('no te enviaremos más') });

    await deliver(inbound({ key, phone, text: 'Alta' }));
    expect((await leadByPhone(b, phone))!.consent.status).toBe('otorgado');
  });

  it('respeta la baja hecha desde el botón de WhatsApp', async () => {
    const phone = newPhone();
    await customerWrites(b, 'Acepto', { phone });
    expect((await leadByPhone(b, phone))!.consent.status).toBe('otorgado');
    await deliver({
      entry: [{ changes: [{ field: 'user_preferences', value: { metadata: { phone_number_id: key }, user_preferences: [{ wa_id: phone, category: 'marketing_messages', value: 'stop', timestamp: String(Math.floor(Date.now() / 1000)) }] } }] }],
    });
    expect((await leadByPhone(b, phone))!.consent.status).toBe('revocado');
  });

  it('sigue a la persona cuando cambia de número', async () => {
    const phone = newPhone();
    const next = newPhone();
    const chat = await customerWrites(b, 'Hola', { phone });
    await deliver(inbound({ key, phone, content: { type: 'system', system: { type: 'user_changed_number', wa_id: next, body: 'cambió' } } }));
    await deliver(inbound({ key, phone: next, text: 'Este es mi número nuevo' }));
    const after = await chatById(b, chat.id);
    expect(after.contact.phone).toBe(next);
    expect(after.last.text).toBe('Este es mi número nuevo');
  });

  it('un mensaje atrasado conserva su hora y no pasa al futuro', async () => {
    const chat = await customerWrites(b, 'Del futuro', { at: Date.now() + 3 * DAY });
    expect(chat.lastInboundAt!).toBeLessThanOrEqual(Date.now());
  });
});
