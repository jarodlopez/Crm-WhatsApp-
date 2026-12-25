import { safeEqual } from '@/server/crypto';
import { env } from '@/server/env';
import { endpoint, json } from '@/server/http';
import { handleWebhook } from '@/server/services/webhook';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

/** Verificación que hace Meta al guardar la URL del webhook. */
export function GET(request: Request): Response {
  const q = new URL(request.url).searchParams;
  const ok =
    q.get('hub.mode') === 'subscribe' &&
    env.meta.verifyToken !== '' &&
    safeEqual(q.get('hub.verify_token') ?? '', env.meta.verifyToken);
  return ok
    ? new Response(q.get('hub.challenge') ?? '', { headers: { 'Content-Type': 'text/plain' } })
    : new Response('No autorizado', { status: 403 });
}

const MAX_BODY = 3_500_000;

export const POST = endpoint(async (request) => {
  if (Number(request.headers.get('content-length') ?? 0) > MAX_BODY) {
    return new Response('Demasiado grande', { status: 413 });
  }
  // La firma se calcula sobre el texto exacto que llegó.
  const raw = await request.text();
  const { events } = await handleWebhook(raw, request.headers.get('x-hub-signature-256'), 'meta');
  return json({ ok: true, events });
});
