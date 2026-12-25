import 'server-only';

/** Error con mensaje apto para mostrar a la persona. */
export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    readonly details?: unknown,
  ) {
    super(message);
    this.name = 'ApiError';
  }
}

export const unauthorized = (message = 'Tu sesión venció. Volvé a entrar') =>
  new ApiError(401, 'sin_sesion', message);
export const forbidden = (message = 'No tenés permiso para hacer esto') =>
  new ApiError(403, 'sin_permiso', message);
export const notFound = (what = 'Lo que buscás') =>
  new ApiError(404, 'no_existe', `${what} no existe o ya no está disponible`);
export const invalid = (message: string, details?: unknown) =>
  new ApiError(422, 'datos_invalidos', message, details);
export const conflict = (code: string, message: string, details?: unknown) =>
  new ApiError(409, code, message, details);
export const tooMany = (seconds: number) =>
  new ApiError(429, 'demasiadas_solicitudes', `Demasiados intentos. Probá en ${seconds} segundos`, {
    retryAfter: seconds,
  });
