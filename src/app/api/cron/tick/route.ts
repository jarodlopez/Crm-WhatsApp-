import { ensureDemo } from '@/server/demo/seed';
import { safeEqual } from '@/server/crypto';
import { env } from '@/server/env';
import { unauthorized } from '@/server/errors';
import { db } from '@/server/firebase';
import { endpoint, json } from '@/server/http';
import { cleanLimits } from '@/server/rate-limit';
import { read } from '@/server/refs';
import { dailyMaintenance, tick } from '@/server/services/tick';
import type { Tenant } from '@/shared/types';

export const dynamic = 'force-dynamic';
export const maxDuration = 300;

/**
 * Lo llama el cron de Vercel. En el plan gratuito corre una vez al día; en Pro
 * puede correr cada minuto. `?diario=1` agrega el mantenimiento.
 */
export const GET = endpoint(async (request) => {
  const header = request.headers.get('authorization') ?? '';
  if (!env.cronSecret || !safeEqual(header, `Bearer ${env.cronSecret}`)) throw unauthorized('No autorizado');
  const daily = new URL(request.url).searchParams.get('diario') === '1';
  if (daily) await Promise.all([ensureDemo(), cleanLimits()]);
  const snap = await db().collection('tenants').where('status', '==', 'activo').get();
  const results: Record<string, unknown> = {};
  for (const d of snap.docs) {
    const tenant = read<Tenant>(d)!;
    // Con la demo apagada, sus negocios quedan guardados pero quietos.
    if (tenant.demo && !env.demo) continue;
    try {
      if (daily) await dailyMaintenance(tenant);
      results[tenant.id] = await tick(tenant);
    } catch (error) {
      console.error('Tick:', tenant.id, error);
      results[tenant.id] = 'error';
    }
  }
  return json(results);
});
