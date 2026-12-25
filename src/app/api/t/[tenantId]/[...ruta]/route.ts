import { handle } from '@/server/api';

export const dynamic = 'force-dynamic';
/** Las campañas y descargas siguen después de responder. */
export const maxDuration = 60;

interface Params {
  params: Promise<{ tenantId: string; ruta: string[] }>;
}

async function run(request: Request, { params }: Params): Promise<Response> {
  const { tenantId, ruta } = await params;
  return handle(request, tenantId, ruta);
}

export { run as DELETE, run as GET, run as PATCH, run as POST, run as PUT };
