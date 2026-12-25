import 'server-only';
import type { z } from 'zod';
import type * as schemas from '@/shared/schemas';
import { monthKey } from '@/shared/time';
import type { Channel, ChannelUsage, Tenant } from '@/shared/types';
import { normalizePhone } from '@/shared/phone';
import { adapterFor, contextFor } from '../channels';
import { graph } from '../channels/whatsapp';
import { encrypt } from '../crypto';
import { env } from '../env';
import { conflict, forbidden, invalid, notFound } from '../errors';
import { db } from '../firebase';
import { channelIndexRef, forget, getTeams, read, secretRef, tenantRefs } from '../refs';
import { audit, type ActorInfo } from '../writers';

/** Números conectados. El token entra cifrado y nunca vuelve al navegador. */

type ChannelInput = z.infer<typeof schemas.saveChannel>;

const why = (error: unknown) => (error instanceof Error ? error.message : 'Error desconocido');

/** Reserva el número para este negocio. Si es de otro, se rechaza. */
async function claim(
  tenantId: string,
  channelId: string,
  key: string,
  kind: 'meta' | 'simulador',
): Promise<void> {
  const ref = channelIndexRef(key);
  await db().runTransaction(async (tx) => {
    const current = (await tx.get(ref)).data() as { tenantId: string } | undefined;
    if (current && current.tenantId !== tenantId) {
      throw conflict('numero_ocupado', 'Ese número ya está conectado a otro negocio');
    }
    tx.set(ref, { tenantId, channelId, kind });
  });
}

/**
 * Comprueba el token contra Meta y recién entonces activa la entrada de mensajes.
 * Así nadie puede recibir los mensajes de un número que no controla.
 */
export async function verifyChannel(tenant: Tenant, id: string): Promise<Channel> {
  const refs = tenantRefs(tenant.id);
  const channel = read<Channel>(await refs.channels.doc(id).get());
  if (!channel) throw notFound('El número');
  try {
    const health = await adapterFor(channel.kind).check(await contextFor(tenant.id, channel));
    if (channel.kind === 'whatsapp') {
      await claim(tenant.id, id, channel.phoneNumberId, 'meta');
      if (channel.wabaId) {
        await claim(tenant.id, id, `waba_${channel.wabaId}`, 'meta');
        const ctx = await contextFor(tenant.id, channel);
        await graph(`${channel.wabaId}/subscribed_apps`, { method: 'POST', token: ctx.token ?? '' });
      }
    }
    await refs.channels.doc(id).update({
      status: 'conectado',
      verifiedName: health.verifiedName,
      phone: health.phone || channel.phone,
      quality: health.quality,
      ...(health.dailyLimit ? { dailyLimit: health.dailyLimit } : {}),
      lastError: null,
    });
  } catch (error) {
    await refs.channels.doc(id).update({ status: 'error', lastError: why(error) });
  }
  forget(tenant.id);
  return read<Channel>(await refs.channels.doc(id).get())!;
}

export async function saveChannel(
  tenant: Tenant,
  id: string | null,
  input: ChannelInput,
  actor: ActorInfo,
): Promise<{ id: string; status: Channel['status']; lastError: string | null }> {
  const refs = tenantRefs(tenant.id);
  const before = id ? read<Channel>(await refs.channels.doc(id).get()) : null;
  if (id && !before) throw notFound('El número');
  const kind = before?.kind ?? input.kind;
  if (tenant.demo && kind !== 'simulador') {
    throw forbidden('El negocio de demostración no conecta números reales');
  }
  if (!(await getTeams(tenant.id)).has(input.teamId)) throw invalid('Elegí el equipo que atenderá');
  if (!before) {
    const count = (await refs.channels.count().get()).data().count;
    if (count >= tenant.limits.channels) {
      throw conflict('limite_plan', `Tu plan permite ${tenant.limits.channels} números`);
    }
  }
  if (kind === 'whatsapp') {
    if (!input.phoneNumberId || !input.wabaId) throw invalid('Completá los identificadores de Meta');
    if (!before?.hasToken && !input.token) throw invalid('Pegá el token de acceso de Meta');
    if (input.token && !env.encryptionKey) {
      throw conflict('sin_clave', 'Falta ENCRYPTION_KEY en Vercel: sin ella no se guardan tokens');
    }
  }

  const ref = id ? refs.channels.doc(id) : refs.channels.doc();
  const phoneNumberId = kind === 'simulador' ? `sim_${ref.id}` : input.phoneNumberId;
  const channel: Omit<Channel, 'id'> = {
    kind,
    name: input.name,
    phone: normalizePhone(input.phone, tenant.country) ?? before?.phone ?? '',
    phoneNumberId,
    wabaId: kind === 'simulador' ? '' : input.wabaId,
    verifiedName: before?.verifiedName ?? '',
    status: kind === 'simulador' ? 'conectado' : (before?.status ?? 'pendiente'),
    active: input.active,
    teamId: input.teamId,
    hasToken: Boolean(input.token) || (before?.hasToken ?? false),
    dailyLimit: input.dailyLimit,
    ratePerMinute: input.ratePerMinute,
    quality: before?.quality ?? '',
    lastInboundAt: before?.lastInboundAt ?? null,
    lastError: before?.lastError ?? null,
    simError: before?.simError ?? null,
    createdAt: before?.createdAt ?? Date.now(),
  };
  const batch = db().batch();
  batch.set(ref, channel);
  if (kind === 'whatsapp' && input.token) {
    batch.set(secretRef(tenant.id, ref.id), {
      token: encrypt(input.token, `${tenant.id}/${ref.id}`),
      updatedAt: Date.now(),
    });
  }
  if (before && before.phoneNumberId !== phoneNumberId) {
    batch.delete(channelIndexRef(before.phoneNumberId));
  }
  audit(batch, tenant.id, actor, {
    action: before ? 'editar' : 'crear',
    entity: 'canal',
    entityId: ref.id,
    summary: `${input.name}${input.token ? ' (token actualizado)' : ''}`,
  });
  await batch.commit();
  forget(tenant.id);

  if (kind === 'simulador') {
    await claim(tenant.id, ref.id, phoneNumberId, 'simulador');
    return { id: ref.id, status: 'conectado', lastError: null };
  }
  const checked = await verifyChannel(tenant, ref.id);
  return { id: ref.id, status: checked.status, lastError: checked.lastError };
}

export async function deleteChannel(tenant: Tenant, id: string, actor: ActorInfo): Promise<void> {
  const refs = tenantRefs(tenant.id);
  const channel = read<Channel>(await refs.channels.doc(id).get());
  if (!channel) throw notFound('El número');
  const used = await refs.conversations.where('channelId', '==', id).limit(1).get();
  if (!used.empty) {
    throw conflict('canal_en_uso', 'Tiene conversaciones guardadas. Desactivalo en vez de eliminarlo');
  }
  const shared = channel.wabaId
    ? (await refs.channels.where('wabaId', '==', channel.wabaId).count().get()).data().count > 1
    : true;
  const batch = db().batch();
  batch.delete(refs.channels.doc(id));
  batch.delete(secretRef(tenant.id, id));
  batch.delete(channelIndexRef(channel.phoneNumberId));
  if (!shared) batch.delete(channelIndexRef(`waba_${channel.wabaId}`));
  audit(batch, tenant.id, actor, {
    action: 'eliminar',
    entity: 'canal',
    entityId: id,
    summary: channel.name,
  });
  await batch.commit();
  forget(tenant.id);
}

/** Registra el número en la API de WhatsApp. Meta exige hacerlo una vez. */
export async function registerPhone(tenant: Tenant, id: string, pin: string, actor: ActorInfo) {
  const channel = read<Channel>(await tenantRefs(tenant.id).channels.doc(id).get());
  if (!channel || channel.kind !== 'whatsapp') throw notFound('El número');
  const { token } = await contextFor(tenant.id, channel);
  try {
    await graph(`${channel.phoneNumberId}/register`, {
      method: 'POST',
      token: token ?? '',
      body: { messaging_product: 'whatsapp', pin },
    });
  } catch (error) {
    throw conflict('meta_error', `Meta no registró el número: ${why(error)}`);
  }
  const batch = db().batch();
  audit(batch, tenant.id, actor, {
    action: 'registrar',
    entity: 'canal',
    entityId: id,
    summary: channel.name,
  });
  await batch.commit();
  await verifyChannel(tenant, id);
}

/**
 * Embedded Signup: cambia el código de un solo uso por el token del cliente.
 * Apagado hasta activar NEXT_PUBLIC_META_EMBEDDED_SIGNUP.
 */
export async function connectEmbedded(
  tenant: Tenant,
  input: z.infer<typeof schemas.embeddedSignup>,
  actor: ActorInfo,
) {
  if (!env.meta.embeddedSignup) {
    throw conflict('apagado', 'La conexión con un clic todavía no está activada');
  }
  if (tenant.demo) throw forbidden('El negocio de demostración no conecta números reales');
  if (!env.meta.appId || !env.meta.appSecret) {
    throw conflict('sin_configurar', 'Falta el ID o la clave de la app de Meta');
  }
  let token: string;
  try {
    const data = await graph<{ access_token: string }>('oauth/access_token', {
      query: { client_id: env.meta.appId, client_secret: env.meta.appSecret, code: input.code },
    });
    token = data.access_token;
  } catch (error) {
    throw conflict('meta_error', `Meta no aceptó la conexión: ${why(error)}`);
  }
  return saveChannel(
    tenant,
    null,
    {
      kind: 'whatsapp',
      name: input.name || 'WhatsApp',
      phone: '',
      teamId: input.teamId,
      active: true,
      dailyLimit: 250,
      ratePerMinute: 60,
      phoneNumberId: input.phoneNumberId,
      wabaId: input.wabaId,
      token,
    },
    actor,
  );
}

/** Mensajes facturables del mes por canal, según lo que informa Meta. */
export async function monthUsage(tenant: Tenant): Promise<{ month: string; channels: ChannelUsage[] }> {
  const month = monthKey(Date.now(), tenant.timezone);
  const snap = await tenantRefs(tenant.id).usage.where('month', '==', month).get();
  const byChannel = new Map<string, ChannelUsage>();
  for (const d of snap.docs) {
    const data = d.data() as Partial<ChannelUsage> & { channelId: string };
    const total = byChannel.get(data.channelId) ?? {
      id: data.channelId,
      channelId: data.channelId,
      month,
      servicio: 0,
      utilidad: 0,
      marketing: 0,
      autenticacion: 0,
      gratis: 0,
    };
    for (const k of ['servicio', 'utilidad', 'marketing', 'autenticacion', 'gratis'] as const) {
      total[k] += data[k] ?? 0;
    }
    byChannel.set(data.channelId, total);
  }
  return { month, channels: [...byChannel.values()] };
}
