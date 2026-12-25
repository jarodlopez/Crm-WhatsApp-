import { z } from 'zod';
import { safeEqual } from '@/server/crypto';
import { env } from '@/server/env';
import { ApiError } from '@/server/errors';
import { clientIp, endpoint, json, readJson, validate } from '@/server/http';
import { enforceLimit } from '@/server/rate-limit';
import { publishFirestore } from '@/server/services/publish';
import { createSuperadmin, fullStatus, loadDemo, publicStatus } from '@/server/services/setup';

export const dynamic = 'force-dynamic';
export const maxDuration = 300;

const body = z.discriminatedUnion('action', [
  z.object({ action: z.literal('revisar'), key: z.string().max(200) }),
  z.object({ action: z.literal('demo'), key: z.string().max(200) }),
  z.object({ action: z.literal('publicar'), key: z.string().max(200) }),
  z.object({
    action: z.literal('superadmin'),
    key: z.string().max(200),
    name: z.string().trim().min(1, 'Falta el nombre').max(80),
    email: z.email('Correo no válido').max(160).toLowerCase(),
  }),
]);

export const GET = endpoint(async () => json(publicStatus()));

/** Todo lo demás exige SETUP_KEY. Al borrarla de Vercel, esta puerta se cierra. */
export const POST = endpoint(async (request) => {
  await enforceLimit(`instalacion:${clientIp(request)}`, { max: 10, windowSec: 300 });
  if (!env.setupKey) {
    throw new ApiError(403, 'cerrada', 'La instalación está cerrada. Para abrirla, poné SETUP_KEY en Vercel y volvé a desplegar');
  }
  const input = validate(body, await readJson(request));
  if (!safeEqual(input.key, env.setupKey)) {
    throw new ApiError(403, 'clave_incorrecta', 'Esa clave no coincide con SETUP_KEY');
  }
  if (input.action === 'superadmin') return json(await createSuperadmin(input));
  if (input.action === 'demo') await loadDemo();
  if (input.action === 'publicar') await publishFirestore();
  return json({ checks: await fullStatus() });
});
