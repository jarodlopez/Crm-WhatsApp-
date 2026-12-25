import 'server-only';
import { errorPolicy, toSendError } from '@/shared/campaigns';
import { templateIndexes } from '@/shared/text';
import type { MessageTemplate, SendError } from '@/shared/types';
import { env } from '../env';
import { templateStatus } from './webhook';
import type {
  ChannelAdapter,
  ChannelContext,
  OutboundContent,
  OutboundMessage,
  RemoteTemplate,
  SendOutcome,
} from './types';

/** WhatsApp Cloud API oficial. Solo este archivo sabe hablar con Graph API. */

const TIMEOUT_MS = 20_000;

export class GraphError extends Error {
  constructor(
    readonly code: number | null,
    message: string,
    readonly detail: string,
  ) {
    super(message);
    this.name = 'GraphError';
  }
}

type Json = Record<string, unknown>;

export async function graph<T = Json>(
  path: string,
  init: {
    method?: 'GET' | 'POST' | 'DELETE';
    token?: string;
    body?: Json | FormData;
    query?: Record<string, string>;
  } = {},
): Promise<T> {
  const url = new URL(`https://graph.facebook.com/${env.meta.graphVersion}/${path}`);
  for (const [k, v] of Object.entries(init.query ?? {})) url.searchParams.set(k, v);
  const isForm = init.body instanceof FormData;
  const response = await fetch(url, {
    method: init.method ?? 'GET',
    headers: {
      ...(init.token ? { Authorization: `Bearer ${init.token}` } : {}),
      ...(init.body && !isForm ? { 'Content-Type': 'application/json' } : {}),
    },
    body: isForm ? (init.body as FormData) : init.body ? JSON.stringify(init.body) : undefined,
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  const data = (await response.json().catch(() => ({}))) as Json;
  if (!response.ok || data.error) {
    const e = (data.error ?? {}) as { code?: number; message?: string; error_data?: { details?: string } };
    throw new GraphError(
      e.code ?? null,
      e.message ?? `Graph respondió ${response.status}`,
      e.error_data?.details ?? '',
    );
  }
  return data as T;
}

function tokenOf(ctx: ChannelContext): string {
  if (!ctx.token) throw new GraphError(190, 'Falta el token de este número', '');
  return ctx.token;
}

function failure(error: unknown): SendOutcome {
  if (error instanceof GraphError) {
    const policy = errorPolicy(error.code, error.detail || error.message);
    return {
      ok: false,
      error: toSendError(error.code, error.detail || error.message),
      pause: policy.pause,
      optOut: policy.optOut,
    };
  }
  // Corte de red o tiempo agotado: puede que Meta sí lo haya recibido.
  const uncertain: SendError = {
    code: null,
    message: 'Meta no respondió a tiempo. Revisá si el mensaje llegó antes de reintentar',
    retryable: false,
  };
  return { ok: false, error: uncertain, pause: false, optOut: false };
}

/** Componentes de una plantilla con parámetros por posición */
export function templatePayload(template: MessageTemplate, values: string[]): Json {
  const count = templateIndexes(template.body).length;
  const components: Json[] = [];
  if (count > 0) {
    components.push({
      type: 'body',
      parameters: values.slice(0, count).map((text) => ({ type: 'text', text })),
    });
  }
  return {
    name: template.name,
    language: { code: template.language },
    ...(components.length > 0 ? { components } : {}),
  };
}

const MEDIA_FIELD = {
  imagen: 'image',
  audio: 'audio',
  video: 'video',
  documento: 'document',
} as const;

async function bodyOf(ctx: ChannelContext, content: OutboundContent): Promise<Json> {
  if (content.kind === 'texto') {
    return { type: 'text', text: { body: content.text, preview_url: true } };
  }
  if (content.kind === 'plantilla') {
    return { type: 'template', template: templatePayload(content.template, content.values) };
  }
  const form = new FormData();
  form.set('messaging_product', 'whatsapp');
  form.set('type', content.mime);
  form.set(
    'file',
    new Blob([new Uint8Array(await content.load())], { type: content.mime }),
    content.name,
  );
  const { id } = await graph<{ id: string }>(`${ctx.channel.phoneNumberId}/media`, {
    method: 'POST',
    token: tokenOf(ctx),
    body: form,
  });
  const field = MEDIA_FIELD[content.type];
  return {
    type: field,
    [field]: {
      id,
      // El audio no admite texto; el documento conserva su nombre.
      ...(content.caption && content.type !== 'audio' ? { caption: content.caption } : {}),
      ...(content.type === 'documento' ? { filename: content.name } : {}),
    },
  };
}

/** Cuerpo de POST /{phone_number_id}/messages, sin el contenido. */
export function envelope(message: OutboundMessage): Json {
  return {
    messaging_product: 'whatsapp',
    recipient_type: 'individual',
    ...(message.to.phone ? { to: message.to.phone } : { recipient: message.to.userId }),
    biz_opaque_callback_data: message.ref,
    ...(message.replyToExternalId ? { context: { message_id: message.replyToExternalId } } : {}),
  };
}

const CATEGORY_OUT = {
  marketing: 'MARKETING',
  utilidad: 'UTILITY',
  autenticacion: 'AUTHENTICATION',
} as const;

const CATEGORY_IN: Record<string, MessageTemplate['category']> = {
  MARKETING: 'marketing',
  UTILITY: 'utilidad',
  AUTHENTICATION: 'autenticacion',
};

interface GraphTemplate {
  id: string;
  name: string;
  language: string;
  category: string;
  status: string;
  rejected_reason?: string;
  components?: { type: string; format?: string; text?: string; buttons?: { text: string }[] }[];
}

function fromGraph(t: GraphTemplate): RemoteTemplate {
  const part = (type: string) => t.components?.find((c) => c.type === type);
  const header = part('HEADER');
  return {
    externalId: t.id,
    name: t.name,
    language: t.language,
    category: CATEGORY_IN[t.category] ?? 'marketing',
    status: templateStatus(t.status) ?? 'pendiente',
    header: header?.format === 'TEXT' || !header?.format ? (header?.text ?? '') : '',
    body: part('BODY')?.text ?? '',
    footer: part('FOOTER')?.text ?? '',
    buttons: part('BUTTONS')?.buttons?.map((b) => b.text) ?? [],
    rejectedReason: t.rejected_reason && t.rejected_reason !== 'NONE' ? t.rejected_reason : '',
  };
}

/** Personas distintas en 24 h. Desde octubre de 2025 es un solo límite por portafolio. */
const TIERS: Record<string, number> = {
  TIER_50: 50,
  TIER_250: 250,
  TIER_1K: 1000,
  TIER_2K: 2000,
  TIER_10K: 10_000,
  TIER_100K: 100_000,
  TIER_UNLIMITED: 1_000_000,
};

export const whatsapp: ChannelAdapter = {
  kind: 'whatsapp',
  windowHours: 24,
  supportsTemplates: true,

  async send(ctx, message) {
    try {
      const body = { ...envelope(message), ...(await bodyOf(ctx, message.content)) };
      const data = await graph<{ messages?: { id: string }[] }>(
        `${ctx.channel.phoneNumberId}/messages`,
        { method: 'POST', token: tokenOf(ctx), body },
      );
      const externalId = data.messages?.[0]?.id;
      if (!externalId) throw new GraphError(null, 'Meta no devolvió el ID del mensaje', '');
      return { ok: true, externalId };
    } catch (error) {
      return failure(error);
    }
  },

  async markRead(ctx, externalId) {
    await graph(`${ctx.channel.phoneNumberId}/messages`, {
      method: 'POST',
      token: tokenOf(ctx),
      body: { messaging_product: 'whatsapp', status: 'read', message_id: externalId },
    });
  },

  publicMedia: () => null,

  async downloadMedia(ctx, id) {
    const token = tokenOf(ctx);
    const info = await graph<{ url: string; mime_type?: string; file_size?: number }>(id, {
      token,
      query: { phone_number_id: ctx.channel.phoneNumberId },
    });
    const url = new URL(info.url);
    // El token solo viaja a dominios de Meta.
    if (url.protocol !== 'https:' || !/(^|\.)(fbsbx\.com|facebook\.com|whatsapp\.net)$/.test(url.hostname)) {
      throw new Error('Dirección de archivo no reconocida');
    }
    const response = await fetch(url, {
      headers: { Authorization: `Bearer ${token}` },
      signal: AbortSignal.timeout(45_000),
    });
    if (!response.ok) throw new Error(`Descarga rechazada (${response.status})`);
    return {
      data: Buffer.from(await response.arrayBuffer()),
      mime: (info.mime_type ?? response.headers.get('content-type') ?? '').split(';')[0]!.trim(),
    };
  },

  async check(ctx) {
    const token = tokenOf(ctx);
    const ask = <T>(fields: string) =>
      graph<T>(ctx.channel.phoneNumberId, { token, query: { fields } });
    const [info, limit] = await Promise.all([
      ask<{ verified_name?: string; display_phone_number?: string; quality_rating?: string }>(
        'verified_name,display_phone_number,quality_rating',
      ),
      // Aparte: es un dato de ayuda y Meta ya lo cambió una vez. Si falla, el número igual conecta.
      ask<{ whatsapp_business_manager_messaging_limit?: string }>(
        'whatsapp_business_manager_messaging_limit',
      ).catch(() => null),
    ]);
    return {
      verifiedName: info.verified_name ?? '',
      phone: (info.display_phone_number ?? '').replace(/\D/g, ''),
      quality: info.quality_rating ?? '',
      dailyLimit: TIERS[limit?.whatsapp_business_manager_messaging_limit ?? ''] ?? null,
    };
  },

  async submitTemplate(ctx, template) {
    const samples = templateIndexes(template.body).map(
      (n) => template.variables[n - 1]?.value || ['Ana', 'Mi negocio', 'mañana'][n - 1] || 'ejemplo',
    );
    const components: Json[] = [];
    if (template.header) components.push({ type: 'HEADER', format: 'TEXT', text: template.header });
    components.push({
      type: 'BODY',
      text: template.body,
      ...(samples.length > 0 ? { example: { body_text: [samples] } } : {}),
    });
    if (template.footer) components.push({ type: 'FOOTER', text: template.footer });
    if (template.buttons.length > 0) {
      components.push({
        type: 'BUTTONS',
        buttons: template.buttons.map((text) => ({ type: 'QUICK_REPLY', text })),
      });
    }
    const data = await graph<{ id: string; status?: string }>(
      `${ctx.channel.wabaId}/message_templates`,
      {
        method: 'POST',
        token: tokenOf(ctx),
        body: {
          name: template.name,
          language: template.language,
          category: CATEGORY_OUT[template.category],
          parameter_format: 'positional',
          components,
        },
      },
    );
    return { externalId: data.id, status: templateStatus(data.status ?? '') ?? 'pendiente' };
  },

  async listTemplates(ctx) {
    const out: RemoteTemplate[] = [];
    let after: string | undefined;
    // Tope de páginas: una cuenta admite unos miles de plantillas como máximo.
    for (let page = 0; page < 10; page++) {
      const data = await graph<{
        data?: GraphTemplate[];
        paging?: { cursors?: { after?: string }; next?: string };
      }>(`${ctx.channel.wabaId}/message_templates`, {
        token: tokenOf(ctx),
        query: {
          fields: 'id,name,language,category,status,rejected_reason,components',
          limit: '100',
          ...(after ? { after } : {}),
        },
      });
      out.push(...(data.data ?? []).map(fromGraph));
      after = data.paging?.next ? data.paging.cursors?.after : undefined;
      if (!after) break;
    }
    return out;
  },
};
