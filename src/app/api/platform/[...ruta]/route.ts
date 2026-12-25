import { requireSuperadmin } from '@/server/auth';
import { forbidden, notFound } from '@/server/errors';
import { endpoint, json, readJson, validate } from '@/server/http';
import { enforceLimit } from '@/server/rate-limit';
import * as platform from '@/server/services/platform';
import * as s from '@/shared/schemas';

export const dynamic = 'force-dynamic';

interface Params {
  params: Promise<{ ruta: string[] }>;
}

/** Superadmin: negocios, planes y límites. */
const run = endpoint(async (request: Request, { params }: Params) => {
  const { ruta } = await params;
  const { demo, ...actor } = await requireSuperadmin(request);
  await enforceLimit(`plataforma:${actor.id}`, { max: 60, windowSec: 60 });
  const [resource, id] = ruta;
  const { method } = request;

  if (resource === 'negocios' && !id) {
    if (method === 'GET') {
      const [tenants, plans] = await Promise.all([
        platform.listTenants(demo),
        platform.ensurePlans(),
      ]);
      return json({ tenants, plans });
    }
    if (method === 'POST') {
      // La demo es pública: sin tope, cualquiera la llenaría de negocios.
      if (demo) await enforceLimit('demo:negocios', { max: 10, windowSec: 86_400, durable: true });
      return json(
        await platform.createTenant(validate(s.createTenant, await readJson(request)), actor, demo),
      );
    }
  }
  if (resource === 'negocios' && id && ruta.length === 2 && method === 'PATCH') {
    await platform.updateTenant(id, validate(s.updateTenant, await readJson(request)), actor, demo);
    return json(null);
  }
  if (resource === 'planes' && id && ruta.length === 2) {
    // Los planes son comunes a todos: la cuenta demo no los toca.
    if (demo) throw forbidden('En el modo demo los planes son solo de consulta');
    if (method === 'PUT') {
      await platform.savePlan(id, validate(s.savePlan, await readJson(request)));
      return json(null);
    }
    if (method === 'DELETE') {
      await platform.deletePlan(id);
      return json(null);
    }
  }
  throw notFound('Esa ruta');
});

export { run as DELETE, run as GET, run as PATCH, run as POST, run as PUT };
