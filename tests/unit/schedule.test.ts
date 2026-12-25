import { describe, expect, it } from 'vitest';
import {
  addBusinessMs,
  businessMs,
  emptyWeek,
  isOpenAt,
  nextOpenAt,
  officeWeek,
  type Calendar,
} from '@/shared/schedule';
import { addDays, dateKey, eachDay, HOUR, isDateKey, MINUTE, zoned, zonedToUtc } from '@/shared/time';

const TZ = 'America/Managua'; // UTC-6, sin horario de verano
const at = (key: string, h: number, m = 0, tz = TZ) => zonedToUtc(key, h, m, tz);

const cal: Calendar = {
  timezone: TZ,
  // Lunes a viernes de 8 a 17, sábado de 8 a 12
  schedule: officeWeek({ start: '08:00', end: '17:00' }, { start: '08:00', end: '12:00' }),
  holidays: [{ date: '2026-12-25', name: 'Navidad', yearly: true }],
};

describe('zonas horarias', () => {
  it('convierte hora local a UTC y de regreso', () => {
    const ts = at('2026-12-24', 8);
    expect(new Date(ts).toISOString()).toBe('2026-12-24T14:00:00.000Z');
    expect(zoned(ts, TZ)).toMatchObject({ hour: 8, weekday: 4 });
    expect(dateKey(ts - 9 * HOUR, TZ)).toBe('2026-12-23');
  });

  it('respeta el cambio de horario de verano', () => {
    // Nueva York adelanta el reloj el 8 de marzo de 2026
    expect(new Date(at('2026-03-07', 9, 0, 'America/New_York')).toISOString()).toBe(
      '2026-03-07T14:00:00.000Z',
    );
    expect(new Date(at('2026-03-09', 9, 0, 'America/New_York')).toISOString()).toBe(
      '2026-03-09T13:00:00.000Z',
    );
  });

  it('suma días cruzando mes y año', () => {
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01');
    expect(addDays('2028-03-01', -1)).toBe('2028-02-29');
    expect(eachDay('2026-12-30', '2027-01-02')).toHaveLength(4);
    expect(isDateKey('2026-02-30')).toBe(false);
  });
});

describe('horario hábil', () => {
  it('cuenta solo el tiempo dentro del horario', () => {
    expect(businessMs(at('2026-12-21', 10), at('2026-12-21', 12), cal)).toBe(2 * HOUR);
    // De lunes 16:00 a martes 9:00 hay una hora de cada día
    expect(businessMs(at('2026-12-21', 16), at('2026-12-22', 9), cal)).toBe(2 * HOUR);
  });

  it('ignora noches, domingos y feriados', () => {
    // De sábado 11:00 a lunes 9:00: una hora del sábado y una del lunes
    expect(businessMs(at('2026-12-19', 11), at('2026-12-21', 9), cal)).toBe(2 * HOUR);
    // El 25 es feriado: de jueves 16:00 a sábado 9:00 quedan dos horas
    expect(businessMs(at('2026-12-24', 16), at('2026-12-26', 9), cal)).toBe(2 * HOUR);
    expect(businessMs(at('2026-12-25', 8), at('2026-12-25', 17), cal)).toBe(0);
  });

  it('un feriado anual aplica en otros años', () => {
    expect(isOpenAt(at('2028-12-25', 10), cal)).toBe(false);
  });

  it('calcula vencimientos que saltan al siguiente día hábil', () => {
    expect(addBusinessMs(at('2026-12-21', 16, 50), 20 * MINUTE, cal)).toBe(at('2026-12-22', 8, 10));
    // Jueves 24 a las 16:50 con feriado el viernes: sigue el sábado
    expect(addBusinessMs(at('2026-12-24', 16, 50), 20 * MINUTE, cal)).toBe(at('2026-12-26', 8, 10));
    // Un mensaje de madrugada empieza a contar al abrir
    expect(addBusinessMs(at('2026-12-22', 2), 15 * MINUTE, cal)).toBe(at('2026-12-22', 8, 15));
  });

  it('el tiempo sumado y el medido coinciden', () => {
    const start = at('2026-12-18', 15, 7);
    for (const minutes of [1, 45, 120, 600, 3000]) {
      const end = addBusinessMs(start, minutes * MINUTE, cal);
      expect(businessMs(start, end, cal)).toBe(minutes * MINUTE);
    }
  });

  it('admite turnos partidos y turnos que cruzan la medianoche', () => {
    const night: Calendar = {
      timezone: TZ,
      schedule: {
        ...emptyWeek(),
        '1': [
          { start: '08:00', end: '12:00' },
          { start: '22:00', end: '02:00' },
        ],
      },
      holidays: [],
    };
    expect(businessMs(at('2026-12-21', 0), at('2026-12-22', 12), night)).toBe(8 * HOUR);
    expect(isOpenAt(at('2026-12-22', 1), night)).toBe(true);
    expect(isOpenAt(at('2026-12-22', 3), night)).toBe(false);
  });

  it('no cuenta dos veces los traslapes', () => {
    const overlap: Calendar = {
      ...cal,
      schedule: {
        ...emptyWeek(),
        '1': [
          { start: '08:00', end: '12:00' },
          { start: '10:00', end: '14:00' },
        ],
      },
    };
    expect(businessMs(at('2026-12-21', 0), at('2026-12-21', 23), overlap)).toBe(6 * HOUR);
  });

  it('sin horario definido funciona 24/7', () => {
    const always: Calendar = { timezone: TZ, schedule: emptyWeek(), holidays: [] };
    expect(isOpenAt(at('2026-12-20', 3), always)).toBe(true);
    expect(businessMs(0, HOUR, always)).toBe(HOUR);
    expect(addBusinessMs(0, HOUR, always)).toBe(HOUR);
  });

  it('encuentra la próxima apertura', () => {
    expect(nextOpenAt(at('2026-12-24', 18), cal)).toBe(at('2026-12-26', 8));
    const open = at('2026-12-22', 9);
    expect(nextOpenAt(open, cal)).toBe(open);
  });
});
