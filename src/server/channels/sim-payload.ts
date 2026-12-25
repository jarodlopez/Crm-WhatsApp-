import 'server-only';
import { errorPolicy } from '@/shared/campaigns';
import type { Sender } from './types';

/** Arma los JSON con la forma exacta de WhatsApp Cloud API. */

type Json = Record<string, unknown>;

function wrap(key: string, value: Json): Json {
  return {
    object: 'whatsapp_business_account',
    entry: [
      {
        id: 'simulador',
        changes: [
          {
            field: 'messages',
            value: {
              messaging_product: 'whatsapp',
              metadata: { display_phone_number: '', phone_number_id: key },
              ...value,
            },
          },
        ],
      },
    ],
  };
}

const stamp = (at?: number) => String(Math.floor((at ?? Date.now()) / 1000));

function contact(from: Sender): Json {
  return {
    profile: { name: from.name, ...(from.username ? { username: from.username } : {}) },
    ...(from.phone ? { wa_id: from.phone } : {}),
    ...(from.userId ? { user_id: from.userId } : {}),
  };
}

function sender(from: Sender): Json {
  return {
    ...(from.phone ? { from: from.phone } : {}),
    ...(from.userId ? { from_user_id: from.userId } : {}),
  };
}

export interface MessagePayloadInput {
  key: string;
  from: Sender;
  externalId: string;
  at?: number;
  replyTo?: string;
  referral?: Json;
}

export function messagePayload(input: MessagePayloadInput, content: Json): Json {
  return wrap(input.key, {
    contacts: [contact(input.from)],
    messages: [
      {
        ...sender(input.from),
        id: input.externalId,
        timestamp: stamp(input.at),
        ...content,
        ...(input.replyTo ? { context: { id: input.replyTo } } : {}),
        ...(input.referral ? { referral: input.referral } : {}),
      },
    ],
  });
}

export function textPayload(input: MessagePayloadInput & { text: string }): Json {
  return messagePayload(input, { type: 'text', text: { body: input.text } });
}

export function reactionPayload(input: {
  key: string;
  from: Sender;
  target: string;
  emoji: string;
}): Json {
  return wrap(input.key, {
    contacts: [contact(input.from)],
    messages: [
      {
        ...sender(input.from),
        id: `${input.target}.r`,
        timestamp: stamp(),
        type: 'reaction',
        reaction: { message_id: input.target, emoji: input.emoji },
      },
    ],
  });
}

export function statusPayload(input: {
  key: string;
  externalId: string;
  ref: string;
  to: { phone: string | null; userId: string | null };
  status: 'sent' | 'delivered' | 'read' | 'failed';
  category?: string;
  errorCode?: number;
}): Json {
  return wrap(input.key, {
    statuses: [
      {
        id: input.externalId,
        status: input.status,
        timestamp: stamp(),
        ...(input.to.phone ? { recipient_id: input.to.phone } : {}),
        ...(input.to.userId ? { recipient_user_id: input.to.userId } : {}),
        biz_opaque_callback_data: input.ref,
        ...(input.category
          ? { pricing: { pricing_model: 'PMP', type: 'regular', category: input.category } }
          : {}),
        ...(input.errorCode
          ? {
              errors: [
                {
                  code: input.errorCode,
                  title: 'Message undeliverable',
                  message: 'Message undeliverable',
                  error_data: { details: errorPolicy(input.errorCode).message },
                },
              ],
            }
          : {}),
      },
    ],
  });
}
