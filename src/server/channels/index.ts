import 'server-only';
import type { Channel, ChannelKind } from '@/shared/types';
import { decrypt } from '../crypto';
import { ApiError } from '../errors';
import { secretRef } from '../refs';
import { simulator } from './simulator';
import type { ChannelAdapter, ChannelContext } from './types';
import { whatsapp } from './whatsapp';

/**
 * Instagram y Messenger ya tienen su lugar: comparten este contrato y el mismo
 * flujo de entrada. Hasta tener su adaptador, rechazan con un mensaje claro.
 */
function unavailable(kind: ChannelKind, name: string): ChannelAdapter {
  const refuse = async (): Promise<never> => {
    throw new ApiError(501, 'canal_no_disponible', `${name} todavía no está disponible`);
  };
  return {
    kind,
    windowHours: 24,
    supportsTemplates: false,
    send: refuse,
    markRead: refuse,
    publicMedia: () => null,
    downloadMedia: refuse,
    check: refuse,
    submitTemplate: refuse,
    listTemplates: refuse,
  };
}

const ADAPTERS: Record<ChannelKind, ChannelAdapter> = {
  simulador: simulator,
  whatsapp,
  instagram: unavailable('instagram', 'Instagram'),
  messenger: unavailable('messenger', 'Messenger'),
};

export function adapterFor(kind: ChannelKind): ChannelAdapter {
  return ADAPTERS[kind];
}

/** Contexto con el token descifrado. Nunca se serializa ni se registra. */
export async function contextFor(tenantId: string, channel: Channel): Promise<ChannelContext> {
  if (!channel.hasToken) return { tenantId, channel, token: null };
  const stored = (await secretRef(tenantId, channel.id).get()).data() as { token?: string } | undefined;
  return {
    tenantId,
    channel,
    token: stored?.token ? decrypt(stored.token, `${tenantId}/${channel.id}`) : null,
  };
}
