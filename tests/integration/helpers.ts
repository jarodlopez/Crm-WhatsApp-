import { randomInt, randomUUID } from 'node:crypto';
import { vi } from 'vitest';
import type { AssignmentPolicy, Channel, Conversation, Industry, Lead, Member, Message, Role, Tenant } from '@/shared/types';
import { handle } from '@/server/api';
import { sha256, signBody } from '@/server/crypto';
import { flush } from '@/server/defer';
import { auth, db } from '@/server/firebase';
import { resetMemoryLimits } from '@/server/rate-limit';
import { forget, getTenant, read, tenantRefs } from '@/server/refs';
import { addMember } from '@/server/services/accounts';
import { createTenant, DEFAULT_ASSIGNMENT } from '@/server/services/platform';
import { handleWebhook } from '@/server/services/webhook';
import { SYSTEM } from '@/server/writers';

/** Negocio nuevo y aislado para cada archivo de pruebas, con una persona por rol. */

export interface Person {
  id: string;
  name: string;
}

export interface Business {
  id: string;
  tenant: () => Promise<Tenant>;
  people: Record<'admin' | 'supervisor' | 'ana' | 'luis' | 'lectura', Person>;
  refs: ReturnType<typeof tenantRefs>;
  channel: Channel;
}

const ROLES: [keyof Business['people'], Role][] = [
  ['supervisor', 'supervisor'],
  ['ana', 'asesor'],
  ['luis', 'asesor'],
  ['lectura', 'lectura'],
];

export async function business(options: { industry?: Industry; assignment?: Partial<AssignmentPolicy> } = {}): Promise<Business> {
  const tag = randomUUID().slice(0, 8);
  const { id } = await createTenant(
    {
      name: `Negocio ${tag}`,
      industry: options.industry ?? 'clinica',
      planId: 'crecimiento',
      country: 'NI',
      timezone: 'America/Managua',
      currency: 'USD',
      adminName: 'Admin de prueba',
      adminEmail: `admin-${tag}@prueba.example`,
    },
    SYSTEM,
    false,
  );
  const refs = tenantRefs(id);
  const adminDoc = (await refs.members.where('role', '==', 'admin').get()).docs[0]!;
  const people = { admin: { id: adminDoc.id, name: 'Admin de prueba' } } as Business['people'];
  for (const [key, role] of ROLES) {
    const name = `${key} ${tag}`;
    const member = await addMember(
      await getTenant(id),
      { name, email: `${key}-${tag}@prueba.example`, role, teamIds: role === 'lectura' ? [] : ['atencion'], skills: [], schedule: null, maxOpen: null },
      SYSTEM,
    );
    people[key] = { id: member.id, name };
  }
  // El admin no recibe chats: así el reparto queda entre Ana y Luis.
  await adminDoc.ref.update({ teamIds: [] });
  // Las pruebas corren a cualquier hora: ni el reparto ni el SLA dependen del horario.
  await refs.teams.doc('atencion').update({
    assignment: { ...DEFAULT_ASSIGNMENT, respectSchedule: false, ...options.assignment },
    'sla.businessHoursOnly': false,
  });
  forget(id);
  const channel = read<Channel>(await refs.channels.doc('pruebas').get())!;
  return { id, tenant: () => getTenant(id), people, refs, channel };
}

const tokens = new Map<string, string>();

/** Token real del emulador de Auth, como el que manda el navegador. */
export async function tokenFor(uid: string, claims: object = {}): Promise<string> {
  const cached = tokens.get(uid);
  if (cached) return cached;
  const custom = await auth().createCustomToken(uid, claims);
  const response = await fetch(
    `http://${process.env.FIREBASE_AUTH_EMULATOR_HOST}/identitytoolkit.googleapis.com/v1/accounts:signInWithCustomToken?key=demo`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ token: custom, returnSecureToken: true }),
    },
  );
  const { idToken } = (await response.json()) as { idToken: string };
  tokens.set(uid, idToken);
  return idToken;
}

export interface Reply<T = Record<string, unknown>> {
  status: number;
  data: T & { error?: { code: string; message: string } };
  response: Response;
}

/** Llama a la API igual que la pantalla: con token, permisos, validación y límites. */
export async function call<T = Record<string, unknown>>(
  tenantId: string,
  person: Person | null,
  method: 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE',
  path: string,
  body?: unknown,
): Promise<Reply<T>> {
  const [route] = path.split('?');
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (person) headers.Authorization = `Bearer ${await tokenFor(person.id)}`;
  const request = new Request(`http://localhost/api/t/${tenantId}/${path}`, {
    method,
    headers,
    body: body === undefined ? undefined : body instanceof Uint8Array ? new Uint8Array(body) : JSON.stringify(body),
  });
  const response = await handle(request, tenantId, route!.split('/'));
  await flush();
  const type = response.headers.get('content-type') ?? '';
  const data = type.includes('json') ? await response.clone().json() : {};
  return { status: response.status, data, response };
}

/** Borra el contador de una acción costosa: las pruebas la repiten más que una persona. */
export async function clearLimit(person: Person, route: string): Promise<void> {
  resetMemoryLimits();
  await db().collection('rateLimits').doc(sha256(`${person.id}:${route}`).slice(0, 40)).delete();
}

// ───────────────────────── Mensajes de clientes

export const newPhone = () => `5058${randomInt(1_000_000, 9_999_999)}`;
export const newWamid = () => `wamid.${randomUUID()}`;

interface Incoming {
  key: string;
  phone?: string | null;
  userId?: string;
  name?: string;
  text?: string;
  id?: string;
  at?: number;
  referral?: object;
  content?: object;
  replyTo?: string;
}

/** El JSON que documenta Meta para un mensaje entrante. */
export function inbound(m: Incoming): object {
  const phone = m.phone === undefined ? newPhone() : m.phone;
  return {
    object: 'whatsapp_business_account',
    entry: [
      {
        id: '100200300',
        changes: [
          {
            field: 'messages',
            value: {
              messaging_product: 'whatsapp',
              metadata: { display_phone_number: '50522000000', phone_number_id: m.key },
              contacts: [
                {
                  profile: { name: m.name ?? 'Cliente de prueba' },
                  ...(phone ? { wa_id: phone } : {}),
                  ...(m.userId ? { user_id: m.userId } : {}),
                },
              ],
              messages: [
                {
                  ...(phone ? { from: phone } : {}),
                  ...(m.userId ? { from_user_id: m.userId } : {}),
                  id: m.id ?? newWamid(),
                  timestamp: String(Math.floor((m.at ?? Date.now()) / 1000)),
                  ...(m.content ?? { type: 'text', text: { body: m.text ?? 'Hola' } }),
                  ...(m.referral ? { referral: m.referral } : {}),
                  ...(m.replyTo ? { context: { id: m.replyTo } } : {}),
                },
              ],
            },
          },
        ],
      },
    ],
  };
}

export function statusUpdate(key: string, status: object): object {
  return {
    object: 'whatsapp_business_account',
    entry: [
      {
        id: '100200300',
        changes: [
          {
            field: 'messages',
            value: {
              messaging_product: 'whatsapp',
              metadata: { display_phone_number: '50522000000', phone_number_id: key },
              statuses: [{ timestamp: String(Math.floor(Date.now() / 1000)), ...status }],
            },
          },
        ],
      },
    ],
  };
}

/** Entrega un webhook firmado con la clave que corresponde a cada fuente. */
export async function deliver(payload: object, source: 'meta' | 'simulador' = 'simulador'): Promise<number> {
  const raw = JSON.stringify(payload);
  const secret = source === 'meta' ? process.env.META_APP_SECRET! : `simulador:${process.env.ENCRYPTION_KEY}`;
  const { events } = await handleWebhook(raw, signBody(raw, secret), source);
  await flush();
  return events;
}

export async function leadByPhone(b: Business, phone: string): Promise<Lead | null> {
  const snap = await b.refs.leads.where('phone', '==', phone).get();
  return snap.docs[0] ? read<Lead>(snap.docs[0]) : null;
}

export async function chatByPhone(b: Business, phone: string): Promise<Conversation> {
  const snap = await b.refs.conversations.where('contact.phone', '==', phone).get();
  if (snap.size !== 1) throw new Error(`Se esperaba un chat y hay ${snap.size}`);
  return read<Conversation>(snap.docs[0]!)!;
}

export async function chatById(b: Business, id: string): Promise<Conversation> {
  return read<Conversation>(await b.refs.conversations.doc(id).get())!;
}

export async function messagesOf(b: Business, chatId: string): Promise<Message[]> {
  const snap = await b.refs.conversations.doc(chatId).collection('messages').orderBy('at').get();
  return snap.docs.map((d) => read<Message>(d)!);
}

export async function memberOf(b: Business, id: string): Promise<Member> {
  return read<Member>(await b.refs.members.doc(id).get())!;
}

/** Un cliente escribe y devuelve su chat. */
export async function customerWrites(b: Business, text = 'Hola', extra: Partial<Incoming> = {}): Promise<Conversation> {
  const phone = extra.phone ?? newPhone();
  await deliver(inbound({ key: b.channel.phoneNumberId, phone, text, ...extra }));
  return chatByPhone(b, phone);
}

export const messageId = () => randomUUID().replace(/-/g, '').slice(0, 20);

// ───────────────────────── Graph API de mentira

export interface GraphCall {
  method: string;
  path: string;
  query: URLSearchParams;
  token: string;
  body: Record<string, unknown>;
}

type GraphAnswer = { status?: number; json?: object; bytes?: Uint8Array; type?: string };

/** Intercepta solo a Meta. El resto (emuladores) sigue su curso. */
export function fakeGraph(answer: (call: GraphCall) => GraphAnswer): { calls: GraphCall[]; restore: () => void } {
  const calls: GraphCall[] = [];
  const real = globalThis.fetch;
  const spy = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
    const url = new URL(input instanceof Request ? input.url : String(input));
    if (!/(^|\.)(facebook\.com|fbsbx\.com)$/.test(url.hostname)) return real(input, init);
    const headers = new Headers(init?.headers);
    const body = init?.body;
    const parsed: GraphCall = {
      method: init?.method ?? 'GET',
      path: url.pathname.replace(/^\/v\d+\.\d+\//, ''),
      query: url.searchParams,
      token: (headers.get('authorization') ?? '').replace('Bearer ', ''),
      body: typeof body === 'string' ? JSON.parse(body) : body instanceof FormData ? Object.fromEntries(body) : {},
    };
    calls.push(parsed);
    const { status = 200, json, bytes, type } = answer(parsed);
    return bytes
      ? new Response(new Uint8Array(bytes), { status, headers: { 'Content-Type': type ?? 'application/octet-stream' } })
      : Response.json(json ?? {}, { status });
  });
  return { calls, restore: () => spy.mockRestore() };
}
