import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { db } from '@/server/firebase';
import { flush } from '@/server/defer';
import { forget, getTenant } from '@/server/refs';
import { advanceCampaign } from '@/server/services/campaigns';
import { refreshCampaign } from '@/server/services/campaign-stats';
import { DAY, HOUR, MINUTE } from '@/shared/time';
import type { Campaign, CampaignRecipient, ConsentStatus, SegmentFilters } from '@/shared/types';
import { business, call, clearLimit, customerWrites, deliver, inbound, messagesOf, newPhone, type Business } from './helpers';

let b: Business;
let templateId: string;

const EVERYONE: SegmentFilters = {
  stageIds: [], tagIds: [], sources: [], teamIds: [], ownerIds: [], cities: [], interestContains: '',
  createdFrom: null, createdTo: null, inactiveDays: null, valueMin: null, valueMax: null,
};

async function template(status = 'aprobada'): Promise<string> {
  const ref = b.refs.templates.doc();
  await ref.set({
    name: `promo_${ref.id.toLowerCase()}`, language: 'es', category: 'marketing', status, externalId: '', header: '',
    body: 'Hola {{1}}, tenemos una promoción.', footer: 'Respondé BAJA para no recibir más', buttons: [],
    variables: [{ source: 'primer_nombre', value: '' }], rejectedReason: '', channelId: b.channel.id,
    createdAt: Date.now(), updatedAt: Date.now(),
  });
  return ref.id;
}

/** Fichas de una ciudad propia: cada prueba tiene su público. */
async function audience(city: string, consents: ConsentStatus[]): Promise<string[]> {
  return Promise.all(
    consents.map(async (status, i) => {
      const a = await call<{ id: string }>(b.id, b.people.supervisor, 'POST', 'leads', { name: `Persona ${i}`, phone: newPhone(), city, consent: status === 'otorgado' });
      if (status === 'revocado') await b.refs.leads.doc(a.data.id).update({ 'consent.status': 'revocado' });
      return a.data.id;
    }),
  );
}

async function campaign(city: string, extra: object = {}): Promise<string> {
  const a = await call<{ id: string }>(b.id, b.people.admin, 'POST', 'campanas', {
    name: `Campaña ${city}`, channelId: b.channel.id, templateId, filters: { ...EVERYONE, cities: [city] },
    variables: [{ source: 'primer_nombre', value: '' }], teamId: 'atencion', ...extra,
  });
  if (a.status !== 200) throw new Error(JSON.stringify(a.data));
  return a.data.id;
}

const act = async (id: string, action: string) => {
  await clearLimit(b.people.admin, 'POST:campanas/:id/accion');
  return call(b.id, b.people.admin, 'POST', `campanas/${id}/accion`, { action });
};
const get = async (id: string) => (await b.refs.campaigns.doc(id).get()).data() as Campaign;
const recipients = async (id: string) =>
  (await b.refs.campaigns.doc(id).collection('recipients').get()).docs.map((d) => ({ ...d.data(), id: d.id }) as CampaignRecipient);
const advance = async (id: string) => {
  await advanceCampaign(await getTenant(b.id), id);
  await flush();
};
const channel = async (changes: object) => {
  await b.refs.channels.doc(b.channel.id).update(changes);
  forget(b.id);
};
const resetQuota = () => db().collection('locks').doc(`cupo_${b.id}_${b.channel.id}`).delete();

beforeAll(async () => {
  b = await business();
  templateId = await template();
});

afterEach(async () => {
  vi.useRealTimers();
  await channel({ dailyLimit: 250, ratePerMinute: 60, simError: null });
  await resetQuota();
});

describe('a quién le llega', () => {
  it('solo a quien aceptó, y cuenta a los que quedaron fuera', async () => {
    const [yes, pending, no] = await audience('León', ['otorgado', 'pendiente', 'revocado']);
    const id = await campaign('León');
    expect((await act(id, 'lanzar')).status).toBe(200);
    await flush();
    const list = await recipients(id);
    expect(list.map((r) => r.id)).toEqual([yes]);
    expect((await get(id)).stats).toMatchObject({ audiencia: 1, sinConsentimiento: 2 });
    for (const lead of [pending, no]) {
      expect((await b.refs.conversations.where('leadId', '==', lead).get()).empty).toBe(true);
    }
  });

  it('si nadie aceptó, no se lanza', async () => {
    await audience('Estelí', ['pendiente']);
    const a = await act(await campaign('Estelí'), 'lanzar');
    expect(a.status).toBe(422);
    expect(a.data.error?.message).toContain('Nadie del segmento aceptó');
  });

  it('una plantilla sin aprobar no sale', async () => {
    await audience('Rivas', ['otorgado']);
    const draft = await template('pendiente');
    const a = await act(await campaign('Rivas', { templateId: draft }), 'lanzar');
    expect(a.status).toBe(422);
  });

  it('nadie recibe dos veces aunque la cola avance dos veces a la vez', async () => {
    const leads = await audience('Masaya', Array(5).fill('otorgado'));
    const id = await campaign('Masaya');
    await act(id, 'lanzar');
    await Promise.all([advance(id), advance(id)]);
    await advance(id);
    for (const lead of leads) {
      const chats = await b.refs.conversations.where('leadId', '==', lead).get();
      expect(chats.size).toBe(1);
      const sent = (await messagesOf(b, chats.docs[0]!.id)).filter((m) => m.campaignId === id);
      expect(sent).toHaveLength(1);
      expect(sent[0]!.text).toContain('Hola Persona');
    }
    expect((await get(id)).status).toBe('terminada');
  });

  it('respeta una baja hecha mientras el mensaje esperaba en la cola', async () => {
    const [first, second] = await audience('Boaco', ['otorgado', 'otorgado']);
    await channel({ ratePerMinute: 1 });
    const id = await campaign('Boaco');
    await act(id, 'lanzar');
    await flush();
    const sentTo = (await recipients(id)).find((r) => r.status !== 'pendiente')!.id;
    const waiting = sentTo === first ? second! : first!;
    await b.refs.leads.doc(waiting).update({ 'consent.status': 'revocado' });
    await resetQuota();
    await advance(id);
    expect((await recipients(id)).find((r) => r.id === waiting)!.status).toBe('omitido');
  });
});

describe('ritmo, errores y estados', () => {
  it('respeta el límite por minuto y el diario, y sigue después', async () => {
    await audience('Granada', Array(4).fill('otorgado'));
    await channel({ ratePerMinute: 2, dailyLimit: 3 });
    const id = await campaign('Granada');
    vi.useFakeTimers({ toFake: ['Date'], now: Date.now() });
    await act(id, 'lanzar');
    await flush();
    const sent = async () => (await recipients(id)).filter((r) => r.status !== 'pendiente').length;
    expect(await sent()).toBe(2);
    vi.setSystemTime(Date.now() + MINUTE);
    await advance(id);
    expect(await sent()).toBe(3);
    expect((await get(id)).note).toContain('límite diario');
    vi.setSystemTime(Date.now() + DAY);
    await advance(id);
    expect(await sent()).toBe(4);
    expect((await get(id)).status).toBe('terminada');
  });

  it('reintenta los errores pasajeros con espera y luego se rinde', async () => {
    await audience('Matagalpa', ['otorgado']);
    await channel({ simError: 130429 });
    const id = await campaign('Matagalpa');
    vi.useFakeTimers({ toFake: ['Date'], now: Date.now() });
    await act(id, 'lanzar');
    await flush();
    const one = async () => (await recipients(id))[0]!;
    expect(await one()).toMatchObject({ status: 'pendiente', attempts: 1 });
    await advance(id);
    expect((await one()).attempts).toBe(1);
    for (const wait of [1, 5, 30]) {
      vi.setSystemTime(Date.now() + wait * MINUTE + 1000);
      await advance(id);
    }
    expect(await one()).toMatchObject({ status: 'fallido', attempts: 4, error: { code: 130429 } });
    await advance(id);
    expect((await get(id)).status).toBe('terminada');
  });

  it('un token vencido pausa la campaña sin gastar intentos', async () => {
    await audience('Jinotega', ['otorgado', 'otorgado']);
    await channel({ simError: 190 });
    const id = await campaign('Jinotega');
    await act(id, 'lanzar');
    await flush();
    const c = await get(id);
    expect(c.status).toBe('pausada');
    expect(c.note).toContain('token');
    expect((await recipients(id)).every((r) => r.status === 'pendiente' && r.attempts === 0)).toBe(true);

    await channel({ simError: null });
    expect((await act(id, 'reanudar')).status).toBe(200);
    await advance(id);
    expect((await get(id)).status).toBe('terminada');
  });

  it('programada espera su hora y arma el público al salir', async () => {
    const [a] = await audience('Somoto', ['otorgado']);
    const id = await campaign('Somoto', { scheduledAt: Date.now() + 2 * HOUR });
    await act(id, 'lanzar');
    await advance(id);
    expect(await get(id)).toMatchObject({ status: 'programada', startedAt: null });
    const [late] = await audience('Somoto', ['otorgado']);
    vi.useFakeTimers({ toFake: ['Date'], now: Date.now() + 2 * HOUR + 1000 });
    await advance(id);
    expect((await recipients(id)).map((r) => r.id).sort()).toEqual([a, late].sort());
  });

  it('pausa, reanuda y cancela solo desde el estado correcto', async () => {
    await audience('Ocotal', ['otorgado', 'otorgado']);
    await channel({ ratePerMinute: 1 });
    const id = await campaign('Ocotal');
    expect((await act(id, 'pausar')).status).toBe(409);
    await act(id, 'lanzar');
    await flush();
    expect((await act(id, 'pausar')).data).toMatchObject({ status: 'pausada' });
    await resetQuota();
    await advance(id);
    expect((await recipients(id)).filter((r) => r.status === 'pendiente')).toHaveLength(1);
    expect((await act(id, 'cancelar')).data).toMatchObject({ status: 'cancelada' });
    expect((await act(id, 'reanudar')).status).toBe(409);
  });

  it('no pasa del límite mensual del plan', async () => {
    await audience('Corinto', ['otorgado', 'otorgado']);
    const { limits } = await getTenant(b.id);
    await b.refs.root.update({ 'limits.campaignMessagesPerMonth': 1 });
    forget(b.id);
    try {
      const a = await act(await campaign('Corinto'), 'lanzar');
      expect(a.data.error?.code).toBe('limite_plan');
    } finally {
      await b.refs.root.update({ limits });
      forget(b.id);
    }
  });
});

describe('resultados', () => {
  it('cuenta la respuesta, la venta y el costo', async () => {
    const chat = await customerWrites(b, 'Acepto');
    await b.refs.leads.doc(chat.leadId).update({ city: 'Diriamba' });
    const id = await campaign('Diriamba');
    await act(id, 'lanzar');
    await flush();
    await deliver(inbound({ key: b.channel.phoneNumberId, phone: chat.contact.phone, text: 'Me interesa' }));
    const won = (await getTenant(b.id)).stages.find((s) => s.kind === 'ganada')!.id;
    await call(b.id, b.people.admin, 'POST', `leads/${chat.leadId}/etapa`, { stageId: won, value: 250 });
    await refreshCampaign(b.id, id);
    const { stats } = await get(id);
    expect(stats).toMatchObject({ audiencia: 1, respondidos: 1, convertidos: 1, ingresos: 250 });
    if (stats.entregados === 1) expect(stats.costo).toBeCloseTo(0.074);
  });

  it('responder BAJA cuenta como baja y saca a la persona del público', async () => {
    const chat = await customerWrites(b, 'Acepto');
    await b.refs.leads.doc(chat.leadId).update({ city: 'Jinotepe' });
    const id = await campaign('Jinotepe');
    await act(id, 'lanzar');
    await flush();
    await b.refs.leads.doc(chat.leadId).update({ 'lastCampaign.replied': false });
    await deliver(inbound({ key: b.channel.phoneNumberId, phone: chat.contact.phone, text: 'Baja' }));
    await refreshCampaign(b.id, id);
    expect((await get(id)).stats.bajas).toBe(1);
    const again = await act(await campaign('Jinotepe'), 'lanzar');
    expect(again.status).toBe(422);
  });

  it('exporta los destinatarios', async () => {
    const list = await b.refs.campaigns.where('status', '==', 'terminada').limit(1).get();
    const { response } = await call(b.id, b.people.admin, 'GET', `campanas/${list.docs[0]!.id}/exportar`);
    expect(await response.text()).toContain('Teléfono');
  });
});
