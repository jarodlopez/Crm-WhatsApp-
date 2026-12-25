import 'server-only';
import { z, type ZodType } from 'zod';
import { ApiError, invalid } from './errors';

export function json(data: unknown, status = 200, headers?: HeadersInit): Response {
  return Response.json(data ?? { ok: true }, { status, headers });
}

/** Convierte cualquier error en una respuesta clara, sin filtrar detalles internos. */
export function toResponse(error: unknown): Response {
  if (error instanceof ApiError) {
    const retry = (error.details as { retryAfter?: number } | undefined)?.retryAfter;
    return json(
      { error: { code: error.code, message: error.message, details: error.details } },
      error.status,
      retry ? { 'Retry-After': String(retry) } : undefined,
    );
  }
  console.error('Error no controlado:', error);
  return json(
    { error: { code: 'error_interno', message: 'Algo falló de nuestro lado. Probá de nuevo' } },
    500,
  );
}

export function validate<T>(schema: ZodType<T>, value: unknown): T {
  const result = schema.safeParse(value);
  if (result.success) return result.data;
  const first = result.error.issues[0];
  throw invalid(first?.message ?? 'Revisá los datos', z.flattenError(result.error));
}

/** Tope del cuerpo JSON. Vercel corta en 4.5 MB; aquí basta mucho menos. */
const MAX_JSON = 1_000_000;

export async function readJson(request: Request): Promise<unknown> {
  const text = await request.text();
  if (text.length > MAX_JSON) throw new ApiError(413, 'muy_grande', 'El envío es demasiado grande');
  if (!text) return {};
  try {
    return JSON.parse(text);
  } catch {
    throw invalid('El formato del envío no es válido');
  }
}

export function clientIp(request: Request): string {
  return (request.headers.get('x-forwarded-for') ?? '').split(',')[0]!.trim() || 'local';
}

/** Envuelve un endpoint suelto (fuera del registro por negocio). */
export function endpoint<A extends unknown[]>(
  handler: (request: Request, ...args: A) => Promise<Response>,
): (request: Request, ...args: A) => Promise<Response> {
  return async (request, ...args) => {
    try {
      return await handler(request, ...args);
    } catch (error) {
      return toResponse(error);
    }
  };
}
