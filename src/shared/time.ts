/**
 * Fechas en la zona horaria del negocio, sin dependencias. Se apoya en Intl,
 * así que el horario de verano sale bien sin tablas propias.
 */

export const MINUTE = 60_000;
export const HOUR = 60 * MINUTE;
export const DAY = 24 * HOUR;

export interface ZonedParts {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
  second: number;
  /** 0 = domingo */
  weekday: number;
}

const formatters = new Map<string, Intl.DateTimeFormat>();

function formatter(timezone: string): Intl.DateTimeFormat {
  let f = formatters.get(timezone);
  if (!f) {
    f = new Intl.DateTimeFormat('en-US', {
      timeZone: timezone,
      hourCycle: 'h23',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    });
    formatters.set(timezone, f);
  }
  return f;
}

export function isValidTimezone(timezone: string): boolean {
  try {
    formatter(timezone);
    return true;
  } catch {
    return false;
  }
}

export function zoned(ts: number, timezone: string): ZonedParts {
  const out: Record<string, number> = {};
  for (const part of formatter(timezone).formatToParts(ts)) {
    if (part.type !== 'literal') out[part.type] = Number(part.value);
  }
  const year = out.year ?? 1970;
  const month = out.month ?? 1;
  const day = out.day ?? 1;
  return {
    year,
    month,
    day,
    hour: out.hour ?? 0,
    minute: out.minute ?? 0,
    second: out.second ?? 0,
    weekday: new Date(Date.UTC(year, month - 1, day)).getUTCDay(),
  };
}

function offsetAt(ts: number, timezone: string): number {
  const p = zoned(ts, timezone);
  const asUtc = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second);
  return asUtc - Math.floor(ts / 1000) * 1000;
}

/** Hora local del negocio → instante UTC. Acepta hora 24 como medianoche siguiente. */
export function zonedToUtc(key: string, hour: number, minute: number, timezone: string): number {
  const { year, month, day } = parseKey(key);
  const guess = Date.UTC(year, month - 1, day, hour, minute);
  const first = offsetAt(guess, timezone);
  const candidate = guess - first;
  const second = offsetAt(candidate, timezone);
  return second === first ? candidate : guess - second;
}

/** "YYYY-MM-DD" en la zona del negocio */
export function dateKey(ts: number, timezone: string): string {
  const p = zoned(ts, timezone);
  return `${p.year}-${pad(p.month)}-${pad(p.day)}`;
}

/** "YYYY-MM" en la zona del negocio */
export function monthKey(ts: number, timezone: string): string {
  return dateKey(ts, timezone).slice(0, 7);
}

export function parseKey(key: string): { year: number; month: number; day: number } {
  const [year = 1970, month = 1, day = 1] = key.split('-').map(Number);
  return { year, month, day };
}

export function addDays(key: string, days: number): string {
  const { year, month, day } = parseKey(key);
  const d = new Date(Date.UTC(year, month - 1, day + days));
  return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
}

/** Días de `from` a `to`, ambos incluidos */
export function daysBetween(from: string, to: string): number {
  const a = parseKey(from);
  const b = parseKey(to);
  const diff = Date.UTC(b.year, b.month - 1, b.day) - Date.UTC(a.year, a.month - 1, a.day);
  return Math.round(diff / DAY) + 1;
}

export function eachDay(from: string, to: string): string[] {
  const total = Math.max(0, daysBetween(from, to));
  return Array.from({ length: total }, (_, i) => addDays(from, i));
}

export function weekdayOf(key: string): number {
  const { year, month, day } = parseKey(key);
  return new Date(Date.UTC(year, month - 1, day)).getUTCDay();
}

export function isDateKey(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  return addDays(value, 0) === value;
}

function pad(n: number): string {
  return String(n).padStart(2, '0');
}
