import 'server-only';
import { randomInt } from 'node:crypto';
import type { z } from 'zod';
import { normalizePhone } from '@/shared/phone';
import type * as schemas from '@/shared/schemas';
import type { Channel, Industry, Tenant } from '@/shared/types';
import { messagePayload, textPayload } from '../channels/sim-payload';
import { deliverWebhook, newWamid } from '../channels/simulator';
import type { Sender } from '../channels/types';
import { sha256 } from '../crypto';
import { invalid } from '../errors';
import { getChannel, tenantRefs, forget } from '../refs';

/** Mensajes de prueba: arma el mismo JSON que manda Meta y lo entrega firmado. */

export interface DemoAd {
  source_id: string;
  headline: string;
  body: string;
  ref: string;
}

const AD = (id: string, headline: string, body: string, ref: string): DemoAd => ({
  source_id: id,
  headline,
  body,
  ref,
});

/** Anuncios de ejemplo por rubro. "a", "b" y "c" en el simulador. */
export const DEMO_ADS: Record<Industry, Record<'a' | 'b' | 'c', DemoAd>> = {
  clinica: {
    a: AD('120210000000001', 'Limpieza dental a US$35', 'Agendá tu cita esta semana', 'Sonrisas diciembre'),
    b: AD('120210000000002', 'Ortodoncia sin prima', 'Valoración gratis para nuevos pacientes', 'Ortodoncia 2027'),
    c: AD('120210000000003', 'Blanqueamiento en una sesión', 'Resultados el mismo día', 'Sonrisas diciembre'),
  },
  dealer: {
    a: AD('120220000000001', 'Pick-up 2026 desde US$38,900', 'Entrega inmediata y crédito en 24 h', 'Pick-up fin de año'),
    b: AD('120220000000002', 'Estrená SUV con 20 % de prima', 'Hasta 72 meses de plazo', 'SUV familiar'),
    c: AD('120220000000003', 'Recibimos tu usado', 'Avalúo gratis en 15 minutos', 'Cambio de usado'),
  },
  tienda: {
    a: AD('120230000000001', 'Colección de lino', 'Envío gratis en compras de US$50', 'Verano 2027'),
    b: AD('120230000000002', 'Vestidos midi 2x1', 'Solo este fin de semana', 'Promo vestidos'),
    c: AD('120230000000003', 'Bolsos hechos a mano', 'Cuero nacional', 'Accesorios'),
  },
  otro: {
    a: AD('120240000000001', 'Promoción del mes', 'Escribinos por WhatsApp', 'Promo del mes'),
    b: AD('120240000000002', 'Conocé nuestro servicio', 'Primera asesoría gratis', 'Asesorías'),
    c: AD('120240000000003', 'Cupos limitados', 'Reservá el tuyo', 'Cupos'),
  },
};

export const GREETINGS: Record<Industry, string[]> = {
  clinica: [
    'Hola, quiero información de la limpieza dental',
    'Buenas, ¿tienen cita para mañana?',
    '¿Cuánto cuesta el blanqueamiento?',
    'Tengo dolor en una muela, ¿me pueden atender hoy?',
    'Hola, ¿aceptan seguro?',
  ],
  dealer: [
    'Hola, vi el anuncio de la pick-up. ¿Todavía la tienen?',
    '¿Qué requisitos piden para el crédito?',
    'Buenas, ¿reciben mi carro usado?',
    '¿Puedo hacer prueba de manejo el sábado?',
    '¿Cuánto es la prima de la SUV?',
  ],
  tienda: [
    'Hola, ¿tienen la camisa de lino en talla M?',
    '¿Hacen envíos a Masaya?',
    '¿El 2x1 en vestidos sigue disponible?',
    'Buenas, quiero comprar al por mayor',
    '¿Puedo pagar contra entrega?',
  ],
  otro: ['Hola, quiero más información', '¿Cuál es el precio?', '¿Dónde están ubicados?'],
};

const FIRST = ['Karla', 'Luis', 'Andrea', 'Mario', 'Sofía', 'Jorge', 'Paola', 'Erick', 'Daniela', 'Óscar', 'Gabriela', 'Néstor'];
const LAST = ['Rivas', 'Gutiérrez', 'Mendoza', 'Zelaya', 'Obando', 'Urbina', 'Pérez', 'Chávez', 'Bonilla', 'Téllez'];

const pick = <T,>(items: T[]): T => items[randomInt(items.length)]!;

async function simulatorChannel(tenantId: string, id: string): Promise<Channel> {
  const channel = await getChannel(tenantId, id);
  if (channel?.kind !== 'simulador') throw invalid('Elegí un número de tipo simulador');
  if (!channel.active) throw invalid('Ese número está desactivado');
  return channel;
}

function referral(tenant: Tenant, key: 'a' | 'b' | 'c') {
  return {
    source_type: 'ad',
    source_url: 'https://fb.me/anuncio-demo',
    media_type: 'image',
    image_url: '',
    ctwa_clid: `demo_${randomInt(1e9)}`,
    ...DEMO_ADS[tenant.industry][key],
  };
}

const CONTENT = {
  imagen: (caption: string) => ({
    type: 'image',
    image: { id: 'demo:foto.png', mime_type: 'image/png', caption },
  }),
  audio: () => ({ type: 'audio', audio: { id: 'demo:audio.wav', mime_type: 'audio/wav', voice: true } }),
  documento: (caption: string) => ({
    type: 'document',
    document: { id: 'demo:documento.pdf', mime_type: 'application/pdf', filename: 'Comprobante.pdf', caption },
  }),
  ubicacion: () => ({
    type: 'location',
    location: { latitude: 12.1328, longitude: -86.2504, name: 'Metrocentro', address: 'Managua, Nicaragua' },
  }),
};

export async function simulateMessage(
  tenant: Tenant,
  input: z.infer<typeof schemas.simulateInbound>,
): Promise<{ externalId: string }> {
  const channel = await simulatorChannel(tenant.id, input.channelId);
  const phone = normalizePhone(input.phone, tenant.country);
  if (!phone) throw invalid('El teléfono no es válido. Escribilo con código de país, como +505 8800 0101');
  if (input.kind === 'texto' && !input.text) throw invalid('Escribí el mensaje del cliente');
  const from: Sender = input.hidePhone
    ? {
        phone: null,
        userId: `${tenant.country}.${sha256(phone).slice(0, 24).toUpperCase()}`,
        username: `cliente_${phone.slice(-4)}`,
        name: input.name,
      }
    : { phone, userId: null, username: null, name: input.name };
  const externalId = newWamid();
  const base = {
    key: channel.phoneNumberId,
    from,
    externalId,
    ...(input.ad ? { referral: referral(tenant, input.ad) } : {}),
  };
  await deliverWebhook(
    input.kind === 'texto'
      ? textPayload({ ...base, text: input.text })
      : messagePayload(base, CONTENT[input.kind](input.text)),
  );
  return { externalId };
}

/** Varios clientes a la vez, para ver el reparto y el SLA en acción. */
export async function simulateBurst(
  tenant: Tenant,
  input: z.infer<typeof schemas.simulateBurst>,
): Promise<{ sent: number }> {
  const channel = await simulatorChannel(tenant.id, input.channelId);
  for (let i = 0; i < input.count; i++) {
    const ad = pick(['', '', 'a', 'b', 'c'] as const);
    await deliverWebhook(
      textPayload({
        key: channel.phoneNumberId,
        from: {
          phone: `5058800${randomInt(2000, 9999)}`,
          userId: null,
          username: null,
          name: `${pick(FIRST)} ${pick(LAST)}`,
        },
        externalId: newWamid(),
        text: pick(GREETINGS[tenant.industry]),
        ...(ad ? { referral: referral(tenant, ad) } : {}),
      }),
    );
  }
  return { sent: input.count };
}

/** Hace que los próximos envíos fallen con un error real de Meta. */
export async function simulateMetaError(tenant: Tenant, channelId: string, code: number | null) {
  await simulatorChannel(tenant.id, channelId);
  await tenantRefs(tenant.id).channels.doc(channelId).update({ simError: code });
  forget(tenant.id);
}
