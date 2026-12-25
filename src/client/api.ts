'use client';

import { signOut } from 'firebase/auth';
import { syncClock } from './clock';
import { firebase } from './firebase';

export class ApiFailure extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly code: string,
    readonly details?: unknown,
  ) {
    super(message);
  }

  /** Error de un campo concreto del formulario */
  field(name: string): string | undefined {
    const d = this.details as { fieldErrors?: Record<string, string[]> } | undefined;
    return d?.fieldErrors?.[name]?.[0];
  }
}

export type Method = 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE';

/** Llamada con sesión. Los errores llegan con un mensaje listo para mostrar. */
export async function call(
  method: Method,
  url: string,
  body?: unknown,
  init: { raw?: BodyInit; anonymous?: boolean; signal?: AbortSignal } = {},
): Promise<Response> {
  const headers: Record<string, string> = {};
  if (!init.anonymous) {
    const user = firebase().auth.currentUser;
    if (!user) throw new ApiFailure('Tu sesión venció. Volvé a entrar', 401, 'sin_sesion');
    headers.Authorization = `Bearer ${await user.getIdToken()}`;
  }
  if (body !== undefined) headers['Content-Type'] = 'application/json';

  const sentAt = Date.now();
  let response: Response;
  try {
    response = await fetch(url, {
      method,
      headers,
      body: init.raw ?? (body === undefined ? undefined : JSON.stringify(body)),
      signal: init.signal,
    });
  } catch (error) {
    if (error instanceof DOMException && error.name === 'AbortError') throw error;
    throw new ApiFailure('Sin conexión. Revisá tu internet y probá de nuevo', 0, 'sin_conexion');
  }
  syncClock(response.headers.get('date'), sentAt);
  if (response.ok) return response;

  const data = (await response.json().catch(() => null)) as {
    error?: { code: string; message: string; details?: unknown };
  } | null;
  if (response.status === 401 && !init.anonymous) void signOut(firebase().auth);
  throw new ApiFailure(
    data?.error?.message ?? 'Algo falló de nuestro lado. Probá de nuevo',
    response.status,
    data?.error?.code ?? 'error',
    data?.error?.details,
  );
}

export async function send<T = { ok: true }>(
  method: Method,
  url: string,
  body?: unknown,
  init?: Parameters<typeof call>[3],
): Promise<T> {
  return (await call(method, url, body, init)).json() as Promise<T>;
}

/** Descarga un archivo de la API conservando el nombre que propone el servidor. */
export async function download(url: string): Promise<void> {
  const response = await call('GET', url);
  const blob = await response.blob();
  const name =
    /filename="([^"]+)"/.exec(response.headers.get('content-disposition') ?? '')?.[1] ??
    'archivo';
  const link = document.createElement('a');
  link.href = URL.createObjectURL(blob);
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 10_000);
}

export function errorText(error: unknown): string {
  return error instanceof Error ? error.message : 'Algo falló. Probá de nuevo';
}

/** ID corto y único para que repetir un envío no lo duplique */
export function newId(): string {
  return crypto.randomUUID().replace(/-/g, '').slice(0, 20);
}
