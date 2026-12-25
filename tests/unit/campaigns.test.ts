import { describe, expect, it } from 'vitest';
import {
  DEFAULT_RATES,
  errorPolicy,
  estimateCost,
  resolveVariables,
  retryDelay,
  serviceCost,
  toSendError,
} from '@/shared/campaigns';
import { toCsv } from '@/shared/csv';
import { buildAudience, emptyFilters, matchesFilters, type SegmentLead } from '@/shared/segments';
import { DAY, MINUTE } from '@/shared/time';

const NOW = 1_800_000_000_000;

function lead(extra: Partial<SegmentLead> = {}): SegmentLead {
  return {
    stageId: 'nuevo',
    tagIds: ['vip'],
    source: 'anuncio',
    teamId: 'ventas',
    ownerId: 'ana',
    city: 'León',
    interest: 'Ortodoncia',
    createdAt: NOW - 10 * DAY,
    lastActivityAt: NOW - 5 * DAY,
    value: 500,
    archived: false,
    consent: { status: 'otorgado', at: NOW, source: 'whatsapp' },
    phone: '50588880001',
    userId: null,
    ...extra,
  };
}

describe('segmentos', () => {
  const match = (f: Partial<ReturnType<typeof emptyFilters>>, l = lead()) =>
    matchesFilters(l, { ...emptyFilters(), ...f }, NOW);

  it('sin filtros incluye a todos menos los archivados', () => {
    expect(match({})).toBe(true);
    expect(match({}, lead({ archived: true }))).toBe(false);
  });

  it('combina filtros con "y", y valores con "o"', () => {
    expect(match({ stageIds: ['nuevo', 'otro'], cities: ['leon'] })).toBe(true);
    expect(match({ stageIds: ['nuevo'], cities: ['Managua'] })).toBe(false);
    expect(match({ tagIds: ['otra', 'vip'] })).toBe(true);
    expect(match({ interestContains: 'ORTO' })).toBe(true);
    expect(match({ ownerIds: ['ana'] }, lead({ ownerId: null }))).toBe(false);
  });

  it('filtra por fechas, inactividad y valor', () => {
    expect(match({ createdFrom: NOW - 11 * DAY, createdTo: NOW })).toBe(true);
    expect(match({ createdFrom: NOW - DAY })).toBe(false);
    expect(match({ inactiveDays: 5 })).toBe(true);
    expect(match({ inactiveDays: 6 })).toBe(false);
    expect(match({ valueMin: 500, valueMax: 500 })).toBe(true);
    expect(match({ valueMin: 1 }, lead({ value: null }))).toBe(false);
  });

  it('nunca incluye a quien no dio consentimiento', () => {
    const audience = buildAudience(
      [
        lead(),
        lead({ consent: { status: 'pendiente', at: null, source: '' } }),
        lead({ consent: { status: 'revocado', at: NOW, source: '' } }),
        lead({ phone: null }),
        lead({ phone: null, userId: 'NI.123' }),
      ],
      emptyFilters(),
      NOW,
    );
    expect(audience).toMatchObject({ matched: 5, sinConsentimiento: 2, sinTelefono: 1 });
    expect(audience.eligible).toHaveLength(2);
  });
});

describe('envíos', () => {
  it('reintenta solo errores temporales', () => {
    expect(errorPolicy(130429).retryable).toBe(true);
    expect(errorPolicy(131056).retryable).toBe(true);
    expect(errorPolicy(131026).retryable).toBe(false);
    expect(errorPolicy(131050)).toMatchObject({ optOut: true, retryable: false });
    expect(errorPolicy(131042)).toMatchObject({ pause: true });
    expect(errorPolicy(190)).toMatchObject({ pause: true });
  });

  it('un código desconocido no se reintenta y conserva el detalle', () => {
    expect(toSendError(999999, 'Algo raro')).toEqual({
      code: 999999,
      message: 'Algo raro',
      retryable: false,
    });
  });

  it('espera cada vez más', () => {
    expect([1, 2, 3, 9].map((n) => retryDelay(n) / MINUTE)).toEqual([1, 5, 30, 30]);
  });

  it('estima costos y descuenta los mensajes de servicio gratuitos', () => {
    expect(estimateCost(1000, 'marketing', DEFAULT_RATES)).toBe(74);
    expect(serviceCost(1000, DEFAULT_RATES)).toBe(0);
    expect(serviceCost(1100, DEFAULT_RATES)).toBe(1.13);
  });

  it('nunca deja una variable vacía', () => {
    const person = { name: 'Ana Pérez', city: '', interest: '', ownerName: null };
    expect(
      resolveVariables(
        [
          { source: 'primer_nombre', value: '' },
          { source: 'ciudad', value: 'tu ciudad' },
          { source: 'interes', value: '' },
          { source: 'fijo', value: '20 %' },
          { source: 'negocio', value: '' },
        ],
        person,
        'Clínica',
      ),
    ).toEqual(['Ana', 'tu ciudad', '-', '20 %', 'Clínica']);
  });
});

describe('CSV', () => {
  it('escapa comillas, comas y saltos', () => {
    expect(toCsv(['a', 'b'], [['uno, "dos"', 'x\ny']])).toBe('\ufeffa,b\r\n"uno, ""dos""","x\ny"\r\n');
  });

  it('neutraliza fórmulas sin dañar teléfonos ni números', () => {
    const body = toCsv(['v'], [['=1+1'], ['@SUM(A1)'], ['+505 8888 0001'], [-5], ['-cmd'], [null], [true]]);
    expect(body.split('\r\n').slice(1, -1)).toEqual([
      "'=1+1",
      "'@SUM(A1)",
      '+505 8888 0001',
      '-5',
      "'-cmd",
      '',
      'Sí',
    ]);
  });
});
