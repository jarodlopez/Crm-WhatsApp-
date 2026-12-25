import 'server-only';
import type { AdInfo, Channel, ChannelKind, MessageTemplate, MessageType, SendError, TemplateStatus } from '@/shared/types';

/** Contrato que cumple cada canal. El resto del sistema no conoce a Meta. */

export interface ChannelContext {
  tenantId: string;
  channel: Channel;
  /** Token descifrado. null en el simulador */
  token: string | null;
}

export type OutboundContent =
  | { kind: 'texto'; text: string }
  | {
      kind: 'archivo';
      type: 'imagen' | 'audio' | 'video' | 'documento';
      mime: string;
      name: string;
      caption: string;
      load: () => Promise<Buffer>;
    }
  | { kind: 'plantilla'; template: MessageTemplate; values: string[] };

export interface OutboundMessage {
  /** Se usa el teléfono; si WhatsApp no lo comparte, el identificador de usuario */
  to: { phone: string | null; userId: string | null };
  content: OutboundContent;
  replyToExternalId: string | null;
  /** Vuelve en los estados: "conversación:mensaje:campaña" */
  ref: string;
}

export type SendOutcome =
  | { ok: true; externalId: string }
  | { ok: false; error: SendError; pause: boolean; optOut: boolean };

export interface RemoteTemplate {
  externalId: string;
  name: string;
  language: string;
  category: MessageTemplate['category'];
  status: TemplateStatus;
  header: string;
  body: string;
  footer: string;
  buttons: string[];
  rejectedReason: string;
}

export interface ChannelHealth {
  verifiedName: string;
  phone: string;
  quality: string;
  dailyLimit: number | null;
}

export interface ChannelAdapter {
  kind: ChannelKind;
  /** Horas que dura la ventana para escribir libremente */
  windowHours: number;
  supportsTemplates: boolean;
  send: (ctx: ChannelContext, message: OutboundMessage) => Promise<SendOutcome>;
  markRead: (ctx: ChannelContext, externalId: string) => Promise<void>;
  /** Archivo público de la demo, o null si hay que descargarlo */
  publicMedia: (externalMediaId: string) => string | null;
  downloadMedia: (ctx: ChannelContext, externalMediaId: string) => Promise<{ data: Buffer; mime: string }>;
  check: (ctx: ChannelContext) => Promise<ChannelHealth>;
  submitTemplate: (
    ctx: ChannelContext,
    template: MessageTemplate,
  ) => Promise<{ externalId: string; status: TemplateStatus }>;
  listTemplates: (ctx: ChannelContext) => Promise<RemoteTemplate[]>;
}

// ───────────────────────── Lo que llega por webhook, ya interpretado

export interface Sender {
  phone: string | null;
  userId: string | null;
  username: string | null;
  name: string;
}

export interface InboundMessage {
  externalId: string;
  at: number;
  from: Sender;
  type: MessageType;
  text: string;
  media: { externalId: string; mime: string; name: string } | null;
  location: { lat: number; lng: number; name: string; address: string } | null;
  replyToExternalId: string | null;
  ad: AdInfo | null;
}

export interface StatusUpdate {
  externalId: string;
  status: 'enviado' | 'entregado' | 'leido' | 'fallido';
  at: number;
  recipient: { phone: string | null; userId: string | null };
  ref: string | null;
  error: { code: number | null; detail: string } | null;
  pricing: { category: 'servicio' | 'utilidad' | 'marketing' | 'autenticacion'; free: boolean } | null;
}

export type ChannelEvent =
  | { type: 'mensaje'; key: string; message: InboundMessage }
  | { type: 'estado'; key: string; status: StatusUpdate }
  | { type: 'reaccion'; key: string; from: Sender; targetExternalId: string; emoji: string; at: number }
  | { type: 'preferencia'; key: string; from: Sender; optOut: boolean; at: number }
  | { type: 'identidad'; key: string; from: Sender; previousUserId: string | null; previousPhone: string | null; at: number }
  | {
      type: 'plantilla';
      wabaId: string;
      name: string;
      language: string;
      status: TemplateStatus;
      reason: string;
    };
