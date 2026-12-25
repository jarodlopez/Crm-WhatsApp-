import { DAY, HOUR, MINUTE, dateKey, daysBetween, zonedToUtc } from '@/shared/time';

/** Formatos en español, en la zona horaria y moneda del negocio. */

const cache = new Map<string, Intl.DateTimeFormat | Intl.NumberFormat>();

function dates(locale: string, timeZone: string, options: Intl.DateTimeFormatOptions) {
  const key = `d${locale}${timeZone}${JSON.stringify(options)}`;
  if (!cache.has(key)) cache.set(key, new Intl.DateTimeFormat(locale, { timeZone, ...options }));
  return cache.get(key) as Intl.DateTimeFormat;
}

function numbers(locale: string, options: Intl.NumberFormatOptions) {
  const key = `n${locale}${JSON.stringify(options)}`;
  if (!cache.has(key)) cache.set(key, new Intl.NumberFormat(locale, options));
  return cache.get(key) as Intl.NumberFormat;
}

export interface Formatter {
  time: (ts: number) => string;
  day: (ts: number) => string;
  dayTime: (ts: number) => string;
  /** Hora si es hoy, "ayer", día o fecha */
  short: (ts: number, now: number) => string;
  /** Separador de días en el chat */
  dayLabel: (ts: number, now: number) => string;
  keyLabel: (key: string, weekday?: boolean) => string;
  money: (value: number | null | undefined, decimals?: boolean) => string;
  number: (value: number, digits?: number) => string;
}

export function formatter(timezone: string, currency: string, country: string): Formatter {
  const locale = `es-${country || 'NI'}`;
  const f: Formatter = {
    time: (ts) => dates(locale, timezone, { hour: 'numeric', minute: '2-digit' }).format(ts),
    day: (ts) => dates(locale, timezone, { day: 'numeric', month: 'short', year: 'numeric' }).format(ts),
    dayTime: (ts) =>
      dates(locale, timezone, {
        day: 'numeric',
        month: 'short',
        hour: 'numeric',
        minute: '2-digit',
      }).format(ts),
    short: (ts, now) => {
      const days = daysBetween(dateKey(ts, timezone), dateKey(now, timezone)) - 1;
      if (days <= 0) return f.time(ts);
      if (days === 1) return 'Ayer';
      if (days < 7) return dates(locale, timezone, { weekday: 'short' }).format(ts);
      return dates(locale, timezone, { day: 'numeric', month: 'short' }).format(ts);
    },
    dayLabel: (ts, now) => {
      const days = daysBetween(dateKey(ts, timezone), dateKey(now, timezone)) - 1;
      if (days <= 0) return 'Hoy';
      if (days === 1) return 'Ayer';
      return dates(locale, timezone, { weekday: 'long', day: 'numeric', month: 'long' }).format(ts);
    },
    keyLabel: (key, weekday = false) =>
      dates(locale, 'UTC', {
        day: 'numeric',
        month: 'short',
        ...(weekday ? { weekday: 'short' } : {}),
      }).format(Date.parse(`${key}T12:00:00Z`)),
    money: (value, decimals = false) =>
      value === null || value === undefined
        ? '—'
        : numbers(locale, {
            style: 'currency',
            currency,
            currencyDisplay: 'narrowSymbol',
            maximumFractionDigits: decimals ? 2 : 0,
            minimumFractionDigits: decimals ? 2 : 0,
          }).format(value),
    number: (value, digits = 0) => numbers(locale, { maximumFractionDigits: digits }).format(value),
  };
  return f;
}

/** "45 s", "12 min", "3 h 20 min", "2 d 4 h" */
export function duration(ms: number | null | undefined): string {
  if (ms === null || ms === undefined) return '—';
  const abs = Math.abs(ms);
  if (abs < MINUTE) return `${Math.round(abs / 1000)} s`;
  if (abs < HOUR) return `${Math.floor(abs / MINUTE)} min`;
  if (abs < DAY) {
    const h = Math.floor(abs / HOUR);
    const m = Math.floor((abs % HOUR) / MINUTE);
    return m > 0 ? `${h} h ${m} min` : `${h} h`;
  }
  const d = Math.floor(abs / DAY);
  const h = Math.floor((abs % DAY) / HOUR);
  return h > 0 ? `${d} d ${h} h` : `${d} d`;
}

export function ago(ts: number, now: number): string {
  const ms = Math.max(0, now - ts);
  return ms < MINUTE ? 'ahora' : `hace ${duration(ms)}`;
}

export function fileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 ** 2) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / 1024 ** 2).toFixed(1)} MB`;
}

export function percent(value: number | null | undefined, digits = 0): string {
  return value === null || value === undefined ? '—' : `${value.toFixed(digits)} %`;
}

/** Para <input type="datetime-local"> en la zona del negocio */
export function toLocalInput(ts: number, timezone: string): string {
  const parts = new Intl.DateTimeFormat('sv-SE', {
    timeZone: timezone,
    dateStyle: 'short',
    timeStyle: 'short',
  }).format(ts);
  return parts.replace(' ', 'T');
}

/** Lo contrario: de <input type="datetime-local"> a milisegundos. null si está vacío. */
export function fromLocalInput(value: string, timezone: string): number | null {
  const m = /^(\d{4}-\d{2}-\d{2})T(\d{2}):(\d{2})/.exec(value);
  return m ? zonedToUtc(m[1]!, Number(m[2]), Number(m[3]), timezone) : null;
}
