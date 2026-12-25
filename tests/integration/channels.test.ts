import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { decrypt } from '@/server/crypto';
import { flush } from '@/server/defer';
import { channelIndexRef, forget, secretRef } from '@/server/refs';
import { saveChannel } from '@/server/services/channels';
import { SYSTEM } from '@/server/writers';
import type { Channel, Message, MessageTemplate } from '@/shared/types';
import { business, call, chatByPhone, clearLimit, deliver, fakeGraph, inbound, leadByPhone, messageId, messagesOf, newPhone, type Business, type GraphCall } from './helpers';

/** WhatsApp Cloud API con respuestas de mentira: comprueba qué se manda a Meta y qué se hace con lo que vuelve. */

const TOKEN = 'EAA-token-de-prueba-que-no-existe';
const digits = () => String(Math.floor(Math.random() * 1e15)).padStart(15, '1');

let b: Business;
let other: Business;
let graph: ReturnType<typeof fakeGraph> | null = null;

const asksLimit = (c: GraphCall) => c.query.get('fields') === 'whatsapp_business_manager_messaging_limit';

const healthy = (c: GraphCall) => {
  if (c.path.endsWith('/messages')) return { json: { messages: [{ id: `wamid.${messageId()}` }] } };
  if (c.path.endsWith('/subscribed_apps')) return { json: { success: true } };
  if (asksLimit(c)) return { json: { whatsapp_business_manager_messaging_limit: 'TIER_2K' } };
  return { json: { verified_name: 'Clínica Real', display_phone_number: '+505 2255 0000', quality_rating: 'GREEN' } };
};

const form = (extra: object = {}) => ({
  kind: 'whatsapp', name: 'Principal', teamId: 'atencion', phoneNumberId: digits(), wabaId: digits(), token: TOKEN, ...extra,
});

async function connect(owner: Business, input = form()) {
  await clearLimit(owner.people.admin, 'POST:canales');
  const a = await call<{ id: string; status: string; lastError: string | null }>(owner.id, owner.people.admin, 'POST', 'canales', input);
  return { ...a, input };
}

const channelOf = async (id: string) => (await b.refs.channels.doc(id).get()).data() as Channel;

beforeAll(async () => {
  [b, other] = await Promise.all([business(), business()]);
  await Promise.all([b, other].map((x) => x.refs.root.update({ 'limits.channels': 30 })));
  forget(b.id);
  forget(other.id);
});

afterEach(() => {
  graph?.restore();
  graph = null;
});

describe('conectar un número', () => {
  it('cifra el token, lo comprueba con Meta y se suscribe a la cuenta', async () => {
    graph = fakeGraph(healthy);
    const { status, data, input } = await connect(b);
    expect(status).toBe(200);
    expect(data).toMatchObject({ status: 'conectado', lastError: null });
    const channel = await channelOf(data.id);
    expect(channel).toMatchObject({ verifiedName: 'Clínica Real', phone: '50522550000', dailyLimit: 2000, hasToken: true });
    expect(graph.calls.map((c) => `${c.method} ${c.path}`)).toEqual([
      `GET ${input.phoneNumberId}`,
      `GET ${input.phoneNumberId}`,
      `POST ${input.wabaId}/subscribed_apps`,
    ]);
    expect(graph.calls.every((c) => c.token === TOKEN)).toBe(true);

    const stored = (await secretRef(b.id, data.id).get()).data()!.token as string;
    expect(stored).not.toContain('EAA');
    expect(decrypt(stored, `${b.id}/${data.id}`)).toBe(TOKEN);
    // Atado a su dueño: copiarlo a otro negocio no sirve.
    expect(() => decrypt(stored, `${other.id}/${data.id}`)).toThrow();
    expect(JSON.stringify(channel)).not.toContain(TOKEN);
  });

  it('conecta aunque Meta no informe el límite de envío', async () => {
    graph = fakeGraph((c) => (asksLimit(c) ? { status: 400, json: { error: { code: 100, message: 'Tried accessing nonexisting field' } } } : healthy(c)));
    const { data } = await connect(b, form({ dailyLimit: 700 }));
    expect(data).toMatchObject({ status: 'conectado', lastError: null });
    expect(await channelOf(data.id)).toMatchObject({ verifiedName: 'Clínica Real', dailyLimit: 700 });
  });

  it('nadie puede quedarse con el número de otro negocio', async () => {
    graph = fakeGraph(healthy);
    const first = await connect(b);
    const second = await connect(other, first.input);
    expect(second.data).toMatchObject({ status: 'error', lastError: expect.stringContaining('otro negocio') });
    const phone = newPhone();
    await deliver(inbound({ key: first.input.phoneNumberId, phone }), 'meta');
    expect(await leadByPhone(b, phone)).toBeTruthy();
    expect(await leadByPhone(other, phone)).toBeNull();
  });

  it('con un token malo queda en error y no recibe mensajes', async () => {
    graph = fakeGraph(() => ({ status: 401, json: { error: { code: 190, message: 'Invalid OAuth access token' } } }));
    const { data, input } = await connect(b);
    expect(data).toMatchObject({ status: 'error', lastError: 'Invalid OAuth access token' });
    expect((await channelIndexRef(input.phoneNumberId).get()).exists).toBe(false);
  });

  it('cambiar datos sin volver a pegar el token lo conserva', async () => {
    graph = fakeGraph(healthy);
    const { data, input } = await connect(b);
    const a = await call(b.id, b.people.admin, 'PUT', `canales/${data.id}`, { ...input, token: '', name: 'Nuevo nombre' });
    expect(a.status).toBe(200);
    expect(await channelOf(data.id)).toMatchObject({ name: 'Nuevo nombre', hasToken: true, status: 'conectado' });
  });

  it('registra el número con su PIN', async () => {
    graph = fakeGraph(healthy);
    const { data, input } = await connect(b);
    const a = await call(b.id, b.people.admin, 'POST', `canales/${data.id}/registrar`, { pin: '123456' });
    expect(a.status).toBe(200);
    expect(graph.calls.find((c) => c.path === `${input.phoneNumberId}/register`)!.body).toEqual({ messaging_product: 'whatsapp', pin: '123456' });
    expect((await call(b.id, b.people.admin, 'POST', `canales/${data.id}/registrar`, { pin: '12' })).status).toBe(422);
  });

  it('al eliminarlo desaparecen token y ruta de entrada', async () => {
    graph = fakeGraph(healthy);
    const { data, input } = await connect(b);
    expect((await call(b.id, b.people.admin, 'DELETE', `canales/${data.id}`)).status).toBe(200);
    expect((await secretRef(b.id, data.id).get()).exists).toBe(false);
    expect((await channelIndexRef(input.phoneNumberId).get()).exists).toBe(false);
  });

  it('un negocio de demostración no conecta números reales', async () => {
    const demo = { ...(await b.tenant()), demo: true };
    const input = { ...form(), kind: 'whatsapp' as const, phone: '', active: true, dailyLimit: 250, ratePerMinute: 60 };
    await expect(saveChannel(demo, null, input, SYSTEM)).rejects.toMatchObject({ status: 403 });
  });
});

describe('Embedded Signup', () => {
  const input = { code: 'codigo-de-un-solo-uso', phoneNumberId: digits(), wabaId: digits(), teamId: 'atencion' };

  it('está apagado hasta que se active', async () => {
    const a = await call(b.id, b.people.admin, 'POST', 'canales/conectar', input);
    expect(a.data.error?.code).toBe('apagado');
  });

  it('encendido, cambia el código por el token y conecta', async () => {
    process.env.NEXT_PUBLIC_META_EMBEDDED_SIGNUP = 'true';
    process.env.NEXT_PUBLIC_META_APP_ID = '1234567890';
    graph = fakeGraph((c) => (c.path === 'oauth/access_token' ? { json: { access_token: TOKEN } } : healthy(c)));
    try {
      const a = await call<{ id: string; status: string }>(b.id, b.people.admin, 'POST', 'canales/conectar', input);
      expect(a.data.status).toBe('conectado');
      expect(Object.fromEntries(graph.calls[0]!.query)).toMatchObject({ client_id: '1234567890', client_secret: 'secreto-de-pruebas', code: input.code });
      expect(JSON.stringify(a.data)).not.toContain(TOKEN);
    } finally {
      process.env.NEXT_PUBLIC_META_EMBEDDED_SIGNUP = 'false';
      delete process.env.NEXT_PUBLIC_META_APP_ID;
    }
  });
});

describe('mensajes reales', () => {
  let id: string;
  let key: string;

  beforeAll(async () => {
    const g = fakeGraph(healthy);
    const { data, input } = await connect(b);
    g.restore();
    id = data.id;
    key = input.phoneNumberId;
  });

  async function chatWith(extra: object = {}) {
    const phone = newPhone();
    await deliver(inbound({ key, phone, ...extra }), 'meta');
    const chat = await chatByPhone(b, phone);
    return { chat, phone, agent: Object.values(b.people).find((p) => p.id === chat.assigneeId)! };
  }

  it('manda el texto con el formato de Meta y guarda el ID', async () => {
    graph = fakeGraph(healthy);
    const { chat, phone, agent } = await chatWith();
    const mid = messageId();
    const a = await call(b.id, agent, 'POST', `chats/${chat.id}/mensajes`, { id: mid, text: 'Hola, ¿cómo estás?' });
    expect(a.data).toMatchObject({ status: 'enviado' });
    const sent = graph.calls.find((c) => c.path === `${key}/messages`)!;
    expect(sent.body).toEqual({
      messaging_product: 'whatsapp', recipient_type: 'individual', to: phone, type: 'text',
      text: { body: 'Hola, ¿cómo estás?', preview_url: true }, biz_opaque_callback_data: `${chat.id}:${mid}`,
    });
    const m = (await messagesOf(b, chat.id)).find((x) => x.id === mid)!;
    expect(m.externalId).toMatch(/^wamid\./);
  });

  it('a quien oculta su teléfono le escribe por identificador', async () => {
    graph = fakeGraph(healthy);
    const userId = `NI.${messageId()}`;
    await deliver(inbound({ key, phone: null, userId }), 'meta');
    const chat = (await b.refs.conversations.where('contact.userId', '==', userId).get()).docs[0]!;
    const agent = Object.values(b.people).find((p) => p.id === chat.data().assigneeId)!;
    await call(b.id, agent, 'POST', `chats/${chat.id}/mensajes`, { id: messageId(), text: 'Hola' });
    const sent = graph.calls.find((c) => c.path === `${key}/messages`)!;
    expect(sent.body).toMatchObject({ recipient: userId });
    expect(sent.body).not.toHaveProperty('to');
  });

  it('muestra el motivo cuando Meta rechaza, y un corte de red no se reenvía solo', async () => {
    const { chat, agent } = await chatWith();
    const send = async () => {
      const mid = messageId();
      await call(b.id, agent, 'POST', `chats/${chat.id}/mensajes`, { id: mid, text: 'Hola' });
      return (await messagesOf(b, chat.id)).find((x) => x.id === mid) as Message;
    };
    graph = fakeGraph(() => ({ status: 400, json: { error: { code: 131026, message: 'Undeliverable' } } }));
    expect(await send()).toMatchObject({ status: 'fallido', error: { code: 131026, message: expect.stringContaining('no tiene WhatsApp') } });
    graph.restore();
    graph = fakeGraph(() => {
      throw new TypeError('fetch failed');
    });
    expect(await send()).toMatchObject({ status: 'fallido', error: { code: null, retryable: false } });
    // Sin envío confirmado, el SLA sigue corriendo.
    expect((await b.refs.conversations.doc(chat.id).get()).data()!.sla.waitingSince).toBeTruthy();
  });

  it('descarga el archivo del cliente solo desde dominios de Meta', async () => {
    const png = Uint8Array.from([137, 80, 78, 71, 13, 10, 26, 10, 0, 0]);
    const photo = { content: { type: 'image', image: { id: '555', mime_type: 'image/png' } } };
    graph = fakeGraph((c) =>
      c.path === '555' ? { json: { url: 'https://lookaside.fbsbx.com/archivo', mime_type: 'image/png' } } : c.path === '/archivo' ? { bytes: png, type: 'image/png' } : healthy(c),
    );
    const { chat, agent } = await chatWith(photo);
    const media = (await messagesOf(b, chat.id))[0]!.media!;
    expect(media).toMatchObject({ state: 'lista', size: png.length });
    const file = await call(b.id, agent, 'GET', `archivos/${media.id}`);
    expect(new Uint8Array(await file.response.arrayBuffer())).toEqual(png);
    // El archivo de un chat ajeno no se abre.
    const outsider = agent.id === b.people.ana.id ? b.people.luis : b.people.ana;
    expect((await call(b.id, outsider, 'GET', `archivos/${media.id}`)).status).toBe(403);
    graph.restore();

    graph = fakeGraph((c) => (c.path === '555' ? { json: { url: 'https://malo.example/robar', mime_type: 'image/png' } } : healthy(c)));
    const second = await chatWith(photo);
    await flush();
    expect((await messagesOf(b, second.chat.id))[0]!.media!.state).toBe('error');
    expect(graph.calls.some((c) => c.path.includes('robar'))).toBe(false);
  });

  it('envía plantillas a revisión y actualiza su estado', async () => {
    graph = fakeGraph((c) => {
      if (c.path.endsWith('/message_templates') && c.method === 'POST') return { json: { id: '777', status: 'PENDING' } };
      if (c.path.endsWith('/message_templates')) return { json: { data: [{ id: '888', name: 'ya_existia', language: 'es', category: 'UTILITY', status: 'APPROVED', components: [{ type: 'BODY', text: 'Hola {{1}}, tu cita es hoy.' }] }] } };
      return healthy(c);
    });
    const name = `promo_${Date.now()}`;
    const created = await call<{ id: string }>(b.id, b.people.admin, 'POST', 'plantillas', {
      name, language: 'es', category: 'marketing', body: 'Hola {{1}}, hay promoción.', variables: [{ source: 'primer_nombre', value: '' }], channelId: id, buttons: ['Me interesa'],
    });
    expect(created.status).toBe(200);
    const sent = await call(b.id, b.people.admin, 'POST', `plantillas/${created.data.id}/enviar`);
    expect(sent.data).toMatchObject({ status: 'pendiente' });
    const request = graph.calls.find((c) => c.method === 'POST' && c.path.endsWith('/message_templates'))!;
    expect(request.body).toMatchObject({ name, category: 'MARKETING', language: 'es' });

    const waba = (await channelOf(id)).wabaId;
    await deliver({ entry: [{ id: waba, changes: [{ field: 'message_template_status_update', value: { event: 'REJECTED', message_template_name: name, message_template_language: 'es', reason: 'PROMOTIONAL' } }] }] }, 'meta');
    const doc = () => b.refs.templates.doc(created.data.id).get().then((s) => s.data() as MessageTemplate);
    expect(await doc()).toMatchObject({ status: 'rechazada', rejectedReason: 'PROMOTIONAL' });

    const sync = await call<{ total: number }>(b.id, b.people.admin, 'POST', 'plantillas/sincronizar', { channelId: id });
    expect(sync.data.total).toBe(1);
    const imported = await b.refs.templates.where('externalId', '==', '888').get();
    expect(imported.docs[0]!.data()).toMatchObject({ name: 'ya_existia', status: 'aprobada', category: 'utilidad' });
  });
});
