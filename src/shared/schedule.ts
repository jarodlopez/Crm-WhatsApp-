import type { Holiday, Interval, WeekSchedule } from './types';
import { addDays, dateKey, weekdayOf, zonedToUtc } from './time';

/** Horario hábil en la zona del negocio, con feriados. */
export interface Calendar {
  timezone: string;
  schedule: WeekSchedule;
  holidays: Holiday[];
}

/** Tope de días a recorrer. Evita bucles largos con horarios casi vacíos. */
const MAX_DAYS = 400;

export const WEEKDAYS = [
  'Domingo',
  'Lunes',
  'Martes',
  'Miércoles',
  'Jueves',
  'Viernes',
  'Sábado',
] as const;

export function emptyWeek(): WeekSchedule {
  return { '0': [], '1': [], '2': [], '3': [], '4': [], '5': [], '6': [] };
}

/** Lunes a viernes con un horario y sábado con otro (opcional) */
export function officeWeek(weekday: Interval, saturday?: Interval): WeekSchedule {
  const week = emptyWeek();
  for (const d of ['1', '2', '3', '4', '5']) week[d] = [{ ...weekday }];
  if (saturday) week['6'] = [{ ...saturday }];
  return week;
}

export function hasHours(cal: Calendar): boolean {
  return Object.values(cal.schedule).some((day) => day.length > 0);
}

export function isHoliday(key: string, holidays: Holiday[]): boolean {
  return holidays.some((h) => h.date === key || (h.yearly && h.date.slice(5) === key.slice(5)));
}

export function toMinutes(hhmm: string): number {
  const [h = 0, m = 0] = hhmm.split(':').map(Number);
  return h * 60 + m;
}

/** Tramos abiertos de un día, en instantes UTC, ordenados y sin traslapes. */
function openSpans(key: string, cal: Calendar): [number, number][] {
  if (isHoliday(key, cal.holidays)) return [];
  const spans = (cal.schedule[String(weekdayOf(key))] ?? [])
    .map(({ start, end }): [number, number] => {
      const from = toMinutes(start);
      const to = toMinutes(end);
      const endKey = to <= from ? addDays(key, 1) : key;
      return [
        zonedToUtc(key, Math.floor(from / 60), from % 60, cal.timezone),
        zonedToUtc(endKey, Math.floor(to / 60), to % 60, cal.timezone),
      ];
    })
    .sort((a, b) => a[0] - b[0]);

  const merged: [number, number][] = [];
  for (const span of spans) {
    const last = merged[merged.length - 1];
    if (last && span[0] <= last[1]) last[1] = Math.max(last[1], span[1]);
    else merged.push([span[0], span[1]]);
  }
  return merged;
}

export function isOpenAt(ts: number, cal: Calendar): boolean {
  if (!hasHours(cal)) return true;
  const today = dateKey(ts, cal.timezone);
  // El día anterior cuenta por los turnos que cruzan la medianoche.
  return [addDays(today, -1), today].some((key) =>
    openSpans(key, cal).some(([from, to]) => ts >= from && ts < to),
  );
}

/** Tiempo hábil entre dos instantes. Sin horario definido cuenta 24/7. */
export function businessMs(from: number, to: number, cal: Calendar): number {
  if (to <= from) return 0;
  if (!hasHours(cal)) return to - from;
  const lastKey = dateKey(to, cal.timezone);
  let key = addDays(dateKey(from, cal.timezone), -1);
  let cursor = from;
  let total = 0;
  for (let i = 0; i < MAX_DAYS && key <= lastKey; i++, key = addDays(key, 1)) {
    for (const [start, end] of openSpans(key, cal)) {
      const a = Math.max(start, cursor);
      const b = Math.min(end, to);
      if (b > a) {
        total += b - a;
        cursor = b;
      }
    }
  }
  return total;
}

/** Instante en que se completan `ms` de tiempo hábil a partir de `from`. */
export function addBusinessMs(from: number, ms: number, cal: Calendar): number {
  if (!hasHours(cal)) return from + ms;
  let remaining = ms;
  let cursor = from;
  let key = addDays(dateKey(from, cal.timezone), -1);
  for (let i = 0; i < MAX_DAYS; i++, key = addDays(key, 1)) {
    for (const [start, end] of openSpans(key, cal)) {
      const a = Math.max(start, cursor);
      if (end <= a) continue;
      if (end - a >= remaining) return a + remaining;
      remaining -= end - a;
      cursor = end;
    }
  }
  return from + ms;
}

/** Próxima apertura. Devuelve `ts` si ya está abierto y null si nunca abre. */
export function nextOpenAt(ts: number, cal: Calendar): number | null {
  if (isOpenAt(ts, cal)) return ts;
  let key = dateKey(ts, cal.timezone);
  for (let i = 0; i < MAX_DAYS; i++, key = addDays(key, 1)) {
    for (const [start] of openSpans(key, cal)) if (start > ts) return start;
  }
  return null;
}
