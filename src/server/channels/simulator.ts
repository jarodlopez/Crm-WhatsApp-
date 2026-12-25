import 'server-only';
import { randomBytes } from 'node:crypto';
import { errorPolicy, toSendError } from '@/shared/campaigns';
import { sha256, signBody } from '../crypto';
import { defer } from '../defer';
import { env } from '../env';
import { invalid } from '../errors';
import { reactionPayload, statusPayload, textPayload } from './sim-payload';
import type { ChannelAdapter, ChannelContext, OutboundMessage } from './types';

/**
 * Canal de demostración. No manda nada a internet: responde como lo haría Meta,
 * con los mismos JSON firmados y por el mismo camino que un webhook real.
 */

/** Las pruebas lo ponen en 0 para no esperar. */
const speed = () => Number(process.env.SIM_SPEED ?? 1);
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms * speed()));

export function newWamid(): string {
  return `wamid.SIM${randomBytes(14).toString('hex').toUpperCase()}`;
}

/** Entrega un JSON al webhook, firmado con la clave del simulador. */
export async function deliverWebhook(payload: unknown): Promise<void> {
  const { handleWebhook } = await import('../services/webhook');
  const raw = JSON.stringify(payload);
  await handleWebhook(raw, signBody(raw, env.simulatorSecret), 'simulador');
}

const REPLIES = [
  'Hola, sí me interesa. ¿Qué horarios tienen?',
  '¿Cuánto cuesta?',
  'Buenas, quiero más información',
  '¿Hasta cuándo dura la promoción?',
  'Me interesa, ¿me pueden llamar?',
  'BAJA',
];

/** Número estable de 0 a 99 a partir de un texto: misma persona, mismo comportamiento. */
function dice(seed: string): number {
  return parseInt(sha256(seed).slice(0, 8), 16) % 100;
}

async function playback(ctx: ChannelContext, message: OutboundMessage, externalId: string) {
  const key = ctx.channel.phoneNumberId;
  const isCampaign = message.ref.split(':').length === 3;
  const base = { key, externalId, ref: message.ref, to: message.to };
  const template = message.content.kind === 'plantilla' ? message.content.template : null;
  const category =
    template?.category === 'marketing'
      ? 'marketing'
      : template?.category === 'utilidad'
        ? 'utility'
        : template
          ? 'authentication'
          : 'service';
  const luck = dice(`${message.to.phone ?? message.to.userId}${message.ref}`);

  await wait(350);
  if (isCampaign && luck >= 96) {
    await deliverWebhook(statusPayload({ ...base, status: 'failed', errorCode: 131026 }));
    return;
  }
  await deliverWebhook(statusPayload({ ...base, status: 'sent' }));
  await wait(700);
  await deliverWebhook(statusPayload({ ...base, status: 'delivered', category }));
  if (isCampaign && luck >= 72) return;
  await wait(1500);
  await deliverWebhook(statusPayload({ ...base, status: 'read', category }));

  if (isCampaign && luck < 24) {
    await wait(2500);
    await deliverWebhook(
      textPayload({
        key,
        from: { ...message.to, username: null, name: '' },
        text: REPLIES[luck % REPLIES.length]!,
        externalId: newWamid(),
        replyTo: externalId,
      }),
    );
  } else if (!isCampaign && luck % 7 === 0) {
    await wait(800);
    await deliverWebhook(
      reactionPayload({ key, from: { ...message.to, username: null, name: '' }, target: externalId, emoji: '👍' }),
    );
  }
}

export const simulator: ChannelAdapter = {
  kind: 'simulador',
  windowHours: 24,
  supportsTemplates: true,

  async send(ctx, message) {
    const code = ctx.channel.simError;
    if (code) {
      const policy = errorPolicy(code);
      return { ok: false, error: toSendError(code), pause: policy.pause, optOut: policy.optOut };
    }
    const externalId = newWamid();
    defer(() => playback(ctx, message, externalId));
    return { ok: true, externalId };
  },

  async markRead() {},

  /** Los archivos de ejemplo viven en public/demo */
  publicMedia: (id) => (/^demo:[a-z0-9-]+\.[a-z0-9]+$/.test(id) ? `/demo/${id.slice(5)}` : null),

  async downloadMedia() {
    throw invalid('El simulador solo usa archivos de ejemplo');
  },

  async check(ctx) {
    return {
      verifiedName: ctx.channel.name,
      phone: ctx.channel.phone,
      quality: 'GREEN',
      dailyLimit: null,
    };
  },

  async submitTemplate() {
    return { externalId: `sim_${randomBytes(6).toString('hex')}`, status: 'aprobada' };
  },

  async listTemplates() {
    return [];
  },
};
