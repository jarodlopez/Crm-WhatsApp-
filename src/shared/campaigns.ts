import type {
  CampaignStats,
  Lead,
  MessageRates,
  SendError,
  TemplateCategory,
  TemplateVariable,
} from './types';
import { firstName } from './text';
import { HOUR, MINUTE } from './time';

export const MAX_ATTEMPTS = 4;
/** Mensajes de servicio sin costo por número al mes, desde octubre de 2026 */
export const FREE_SERVICE_MESSAGES = 1000;
export const WINDOW_MS = 24 * HOUR;
export const FREE_ENTRY_MS = 72 * HOUR;

/**
 * Valores de referencia en USD para arrancar. Meta los cambia por país y hasta
 * cada trimestre: se editan en Ajustes > Negocio.
 */
export const DEFAULT_RATES: MessageRates = {
  marketing: 0.074,
  utilidad: 0.0113,
  autenticacion: 0.0113,
  servicio: 0.0113,
};

export function emptyCampaignStats(): CampaignStats {
  return {
    audiencia: 0,
    sinConsentimiento: 0,
    sinTelefono: 0,
    enviados: 0,
    entregados: 0,
    leidos: 0,
    respondidos: 0,
    convertidos: 0,
    fallidos: 0,
    bajas: 0,
    ingresos: 0,
    costo: 0,
  };
}

/** Espera creciente entre reintentos: 1, 5 y 30 minutos. */
export function retryDelay(attempts: number): number {
  return ([1, 5, 30][attempts - 1] ?? 30) * MINUTE;
}

export interface ErrorPolicy {
  message: string;
  retryable: boolean;
  /** Detiene la campaña: seguir solo repetiría el fallo */
  pause: boolean;
  /** La persona pidió no recibir más mensajes */
  optOut: boolean;
}

const policy = (
  message: string,
  extra: Partial<Omit<ErrorPolicy, 'message'>> = {},
): ErrorPolicy => ({ message, retryable: false, pause: false, optOut: false, ...extra });

/** Códigos de error de WhatsApp Cloud API que cambian qué hacer después. */
const ERRORS: Record<number, ErrorPolicy> = {
  1: policy('Error temporal de Meta', { retryable: true }),
  2: policy('Servicio de Meta no disponible por ahora', { retryable: true }),
  4: policy('Demasiadas solicitudes a Meta', { retryable: true }),
  190: policy('El token de Meta venció o fue revocado. Reconectá el número', { pause: true }),
  368: policy('Meta bloqueó temporalmente la cuenta por políticas', { pause: true }),
  80007: policy('La cuenta alcanzó su límite de solicitudes', { retryable: true }),
  130429: policy('Se superó la velocidad de envío del número', { retryable: true }),
  130472: policy('Meta no entregó el mensaje a este usuario'),
  131000: policy('Error temporal de Meta', { retryable: true }),
  131005: policy('El token no tiene permiso para enviar', { pause: true }),
  131008: policy('Falta un dato obligatorio en el mensaje'),
  131009: policy('Un dato del mensaje no es válido'),
  131016: policy('Servicio de Meta no disponible por ahora', { retryable: true }),
  131026: policy('El número no tiene WhatsApp o no puede recibir este mensaje'),
  131031: policy('Meta bloqueó la cuenta de WhatsApp Business', { pause: true }),
  131042: policy('Problema con el método de pago en Meta', { pause: true }),
  131047: policy('Pasaron más de 24 horas. Usá una plantilla aprobada'),
  131048: policy('Meta limitó el número por calidad', { pause: true }),
  131049: policy('Meta limitó los mensajes de marketing a esta persona. Probá otro día'),
  131050: policy('La persona dejó de aceptar mensajes de marketing', { optOut: true }),
  131051: policy('Tipo de mensaje no soportado'),
  131052: policy('No se pudo descargar el archivo del cliente'),
  131053: policy('No se pudo subir el archivo. Revisá formato y tamaño'),
  131056: policy('Demasiados mensajes seguidos a la misma persona', { retryable: true }),
  132000: policy('La cantidad de variables no coincide con la plantilla', { pause: true }),
  132001: policy('La plantilla no existe en ese idioma o no está aprobada', { pause: true }),
  132005: policy('El texto con variables quedó demasiado largo'),
  132007: policy('La plantilla incumple una política de Meta', { pause: true }),
  132012: policy('Formato de variables incorrecto', { pause: true }),
  132015: policy('Meta pausó la plantilla por baja calidad', { pause: true }),
  132016: policy('Meta desactivó la plantilla por baja calidad', { pause: true }),
  133010: policy('El número no está registrado en la API de WhatsApp', { pause: true }),
};

export function errorPolicy(code: number | null, fallback = ''): ErrorPolicy {
  return (code !== null && ERRORS[code]) || policy(fallback || 'Meta rechazó el mensaje');
}

export function toSendError(code: number | null, fallback = ''): SendError {
  const p = errorPolicy(code, fallback);
  return { code, message: p.message, retryable: p.retryable };
}

export function rateFor(category: TemplateCategory, rates: MessageRates): number {
  return rates[category];
}

export function estimateCost(
  recipients: number,
  category: TemplateCategory,
  rates: MessageRates,
): number {
  return round(recipients * rateFor(category, rates));
}

/** Costo de servicio del mes descontando los gratuitos */
export function serviceCost(delivered: number, rates: MessageRates): number {
  return round(Math.max(0, delivered - FREE_SERVICE_MESSAGES) * rates.servicio);
}

function round(n: number): number {
  return Math.round(n * 10_000) / 10_000;
}

export type VariableLead = Pick<Lead, 'name' | 'city' | 'interest' | 'ownerName'>;

/** Valores de {{1}}, {{2}}… para un lead. Meta rechaza variables vacías. */
export function resolveVariables(
  variables: TemplateVariable[],
  lead: VariableLead,
  businessName: string,
): string[] {
  return variables.map(({ source, value }) => {
    const resolved = {
      nombre: lead.name,
      primer_nombre: firstName(lead.name),
      ciudad: lead.city,
      interes: lead.interest,
      asesor: lead.ownerName ?? '',
      negocio: businessName,
      fijo: value,
    }[source];
    return resolved.trim() || value.trim() || '-';
  });
}

/** Porcentaje seguro para métricas */
export function pct(part: number, total: number): number {
  return total > 0 ? (part / total) * 100 : 0;
}
