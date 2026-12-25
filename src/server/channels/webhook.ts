import 'server-only';
import { canonicalPhone } from '@/shared/phone';
import type { AdInfo, TemplateStatus } from '@/shared/types';
import type { ChannelEvent, InboundMessage, Sender, StatusUpdate } from './types';

/**
 * Interpreta el JSON de WhatsApp Cloud API. Es tolerante: un campo desconocido o
 * ausente nunca detiene el resto del lote.
 */

type Json = Record<string, unknown>;

const obj = (v: unknown): Json => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Json) : {});
const list = (v: unknown): Json[] => (Array.isArray(v) ? v.map(obj) : []);
const str = (v: unknown): string => (typeof v === 'string' ? v : typeof v === 'number' ? String(v) : '');
const num = (v: unknown): number => Number(v) || 0;

function millis(v: unknown): number {
  const seconds = num(v);
  return seconds > 0 ? seconds * 1000 : Date.now();
}

function phoneOf(v: unknown): string | null {
  const digits = str(v).replace(/\D/g, '');
  return digits.length >= 8 ? canonicalPhone(digits) : null;
}

/** El teléfono puede faltar: desde 2026 basta el identificador de usuario. */
function senderOf(message: Json, contacts: Json[]): Sender {
  const from = str(message.from);
  const userId = str(message.from_user_id);
  const contact =
    contacts.find(
      (c) => (from && str(c.wa_id) === from) || (userId && str(c.user_id) === userId),
    ) ??
    contacts[0] ??
    {};
  const profile = obj(contact.profile);
  return {
    phone: phoneOf(from || contact.wa_id),
    userId: userId || str(contact.user_id) || null,
    username: str(profile.username) || str(contact.username) || null,
    name: str(profile.name).slice(0, 120),
  };
}

/** Anuncio de clic a WhatsApp. Meta puede mandar solo source_url. */
export function parseReferral(v: unknown): AdInfo | null {
  const r = obj(v);
  if (Object.keys(r).length === 0) return null;
  return {
    id: str(r.source_id),
    title: str(r.headline).slice(0, 300) || 'Anuncio de clic a WhatsApp',
    body: str(r.body).slice(0, 1000),
    url: str(r.source_url).slice(0, 1000),
    campaign: str(r.ref).slice(0, 200),
    clickId: str(r.ctwa_clid).slice(0, 500),
    image: (str(r.image_url) || str(r.thumbnail_url)).slice(0, 1000),
  };
}

const MEDIA = {
  image: 'imagen',
  audio: 'audio',
  video: 'video',
  document: 'documento',
  sticker: 'sticker',
} as const;

const EXTENSION: Record<string, string> = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
  'audio/ogg': 'ogg',
  'audio/mpeg': 'mp3',
  'audio/mp4': 'm4a',
  'audio/aac': 'aac',
  'video/mp4': 'mp4',
  'application/pdf': 'pdf',
};

function contentOf(
  m: Json,
): Pick<InboundMessage, 'type' | 'text' | 'media' | 'location'> {
  const base = { text: '', media: null, location: null };
  const type = str(m.type);
  if (type in MEDIA) {
    const kind = MEDIA[type as keyof typeof MEDIA];
    const file = obj(m[type]);
    const mime = str(file.mime_type).split(';')[0]!.trim() || 'application/octet-stream';
    return {
      ...base,
      type: kind,
      text: str(file.caption).slice(0, 4096),
      media: {
        externalId: str(file.id),
        mime,
        name: str(file.filename).slice(0, 160) || `${kind}.${EXTENSION[mime] ?? 'bin'}`,
      },
    };
  }
  switch (type) {
    case 'text':
      return { ...base, type: 'texto', text: str(obj(m.text).body).slice(0, 4096) };
    case 'location': {
      const l = obj(m.location);
      return {
        ...base,
        type: 'ubicacion',
        location: {
          lat: num(l.latitude),
          lng: num(l.longitude),
          name: str(l.name).slice(0, 200),
          address: str(l.address).slice(0, 300),
        },
      };
    }
    case 'contacts': {
      const names = list(m.contacts).map((c) => {
        const phone = str(list(c.phones)[0]?.phone);
        return [str(obj(c.name).formatted_name), phone].filter(Boolean).join(' · ');
      });
      return { ...base, type: 'contacto', text: names.join('\n').slice(0, 1000) };
    }
    case 'button':
      return { ...base, type: 'interactivo', text: str(obj(m.button).text).slice(0, 1000) };
    case 'interactive': {
      const i = obj(m.interactive);
      const reply = obj(i.button_reply ?? i.list_reply);
      return { ...base, type: 'interactivo', text: str(reply.title).slice(0, 1000) };
    }
    default:
      return { ...base, type: 'no_soportado' };
  }
}

const STATUS = {
  sent: 'enviado',
  delivered: 'entregado',
  read: 'leido',
  played: 'leido',
  failed: 'fallido',
} as const;

const CATEGORY: Record<string, NonNullable<StatusUpdate['pricing']>['category']> = {
  marketing: 'marketing',
  marketing_lite: 'marketing',
  utility: 'utilidad',
  authentication: 'autenticacion',
  authentication_international: 'autenticacion',
  service: 'servicio',
};

function statusOf(s: Json): StatusUpdate | null {
  const status = STATUS[str(s.status) as keyof typeof STATUS];
  if (!status || !str(s.id)) return null;
  const error = list(s.errors)[0];
  const pricing = obj(s.pricing);
  const category = CATEGORY[str(pricing.category)];
  return {
    externalId: str(s.id),
    status,
    at: millis(s.timestamp),
    recipient: { phone: phoneOf(s.recipient_id), userId: str(s.recipient_user_id) || null },
    ref: str(s.biz_opaque_callback_data) || null,
    error: error
      ? {
          code: num(error.code) || null,
          detail: str(obj(error.error_data).details) || str(error.message) || str(error.title),
        }
      : null,
    pricing: category
      ? { category, free: str(pricing.type).startsWith('free') || pricing.billable === false }
      : null,
  };
}

const TEMPLATE_STATUS: Record<string, TemplateStatus> = {
  APPROVED: 'aprobada',
  REJECTED: 'rechazada',
  PENDING: 'pendiente',
  IN_APPEAL: 'pendiente',
  PAUSED: 'pausada',
  DISABLED: 'pausada',
  FLAGGED: 'pausada',
};

export function templateStatus(raw: string): TemplateStatus | null {
  return TEMPLATE_STATUS[raw.toUpperCase()] ?? null;
}

export function parseWebhook(payload: unknown): ChannelEvent[] {
  const events: ChannelEvent[] = [];
  for (const entry of list(obj(payload).entry)) {
    for (const change of list(entry.changes)) {
      const value = obj(change.value);
      const field = str(change.field);

      if (field === 'message_template_status_update') {
        const status = templateStatus(str(value.event));
        if (status) {
          events.push({
            type: 'plantilla',
            wabaId: str(entry.id),
            name: str(value.message_template_name),
            language: str(value.message_template_language),
            status,
            reason: str(value.reason) === 'NONE' ? '' : str(value.reason).slice(0, 300),
          });
        }
        continue;
      }

      const key = str(obj(value.metadata).phone_number_id);
      if (!key) continue;
      const contacts = list(value.contacts);

      for (const m of list(value.messages)) {
        const from = senderOf(m, contacts);
        const at = millis(m.timestamp);
        if (str(m.type) === 'reaction') {
          const r = obj(m.reaction);
          events.push({
            type: 'reaccion',
            key,
            from,
            targetExternalId: str(r.message_id),
            emoji: str(r.emoji).slice(0, 16),
            at,
          });
          continue;
        }
        if (str(m.type) === 'system') {
          const s = obj(m.system);
          const kind = str(s.type);
          if (kind === 'user_changed_number' || kind === 'user_changed_user_id') {
            events.push({
              type: 'identidad',
              key,
              from: {
                ...from,
                phone: phoneOf(s.wa_id) ?? (kind === 'user_changed_number' ? null : from.phone),
                userId: str(s.user_id) || from.userId,
              },
              previousPhone: kind === 'user_changed_number' ? phoneOf(m.from) : null,
              previousUserId: str(s.previous_user_id) || str(m.from_user_id) || null,
              at,
            });
          }
          continue;
        }
        if (!str(m.id) || (!from.phone && !from.userId)) continue;
        events.push({
          type: 'mensaje',
          key,
          message: {
            externalId: str(m.id),
            at,
            from,
            ...contentOf(m),
            replyToExternalId: str(obj(m.context).id) || null,
            ad: parseReferral(m.referral),
          },
        });
      }

      for (const s of list(value.statuses)) {
        const status = statusOf(s);
        if (status) events.push({ type: 'estado', key, status });
      }

      for (const p of list(value.user_preferences)) {
        if (str(p.category) !== 'marketing_messages') continue;
        events.push({
          type: 'preferencia',
          key,
          from: {
            phone: phoneOf(p.wa_id),
            userId: str(p.user_id) || null,
            username: null,
            name: '',
          },
          optOut: str(p.value) === 'stop',
          at: millis(p.timestamp),
        });
      }
    }
  }
  return events;
}
