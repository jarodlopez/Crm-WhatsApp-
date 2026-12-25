import { z } from 'zod';
import { authenticate } from '@/server/auth';
import { safeEqual } from '@/server/crypto';
import { DEMO_USERS, ensureDemo } from '@/server/demo/seed';
import { env } from '@/server/env';
import { ApiError, forbidden, notFound } from '@/server/errors';
import { auth } from '@/server/firebase';
import { clientIp, endpoint, json, readJson, validate } from '@/server/http';
import { enforceLimit } from '@/server/rate-limit';
import { ROLES } from '@/shared/types';

export const dynamic = 'force-dynamic';
export const maxDuration = 300;

const enter = z.object({
  role: z.enum([...ROLES, 'superadmin']),
  code: z.string().max(100).default(''),
});

export const POST = endpoint(
  async (request: Request, { params }: { params: Promise<{ accion: string }> }) => {
    const { accion } = await params;
    if (!env.demo) throw notFound('Esa ruta');

    if (accion === 'entrar') {
      await enforceLimit(`demo:${clientIp(request)}`, { max: 20, windowSec: 60, durable: true });
      const { role, code } = validate(enter, await readJson(request));
      if (env.demoAccessCode && !safeEqual(code, env.demoAccessCode)) {
        throw new ApiError(403, 'codigo_demo', code ? 'Ese código no es correcto' : 'Escribí el código de acceso a la demo');
      }
      await ensureDemo();
      const token = await auth().createCustomToken(DEMO_USERS[role].uid, {
        demo: true,
        ...(role === 'superadmin' ? { superadmin: true } : {}),
      });
      return json({ token });
    }

    if (accion === 'reiniciar') {
      const user = await authenticate(request);
      if (user.uid !== DEMO_USERS.admin.uid && user.uid !== DEMO_USERS.superadmin.uid) {
        throw forbidden('Solo el admin de la demo puede reiniciarla');
      }
      // Cada carga escribe unos 4,000 documentos y el plan gratuito permite 20,000 al día.
      await enforceLimit('demo:reiniciar', { max: 2, windowSec: 86_400, durable: true });
      await ensureDemo(true);
      return json(null);
    }
    throw notFound('Esa ruta');
  },
);
