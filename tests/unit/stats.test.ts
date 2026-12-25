import { describe, expect, it } from 'vitest';
import { INDUSTRY_TEMPLATES } from '@/shared/industries';
import {
  buildReport,
  change,
  combine,
  mergeDelta,
  newlyReached,
  safeKey,
  stat,
  type PartialStatDoc,
} from '@/shared/stats';

const doc = (date: string, teamId: string, ...deltas: Parameters<typeof combine>): PartialStatDoc =>
  ({ date, teamId, ...combine(...deltas) }) as PartialStatDoc;

describe('agregados', () => {
  it('suma números y conserva textos', () => {
    const target: Record<string, unknown> = {};
    mergeDelta(target, { a: 1, b: { c: 2, t: 'x' } });
    mergeDelta(target, { a: 2, b: { c: 3, t: 'y' } });
    expect(target).toEqual({ a: 3, b: { c: 5, t: 'y' } });
  });

  it('limpia llaves que Firestore no admite', () => {
    expect(safeKey('a.b/c')).toBe('a_b_c');
    expect(safeKey('')).toBe('sin_dato');
  });

  const docs = [
    doc(
      '2026-12-21',
      'ventas',
      stat.incoming(9),
      stat.incoming(9),
      stat.outgoing(10, 'ana'),
      stat.newLead('anuncio', { id: '120', title: 'Promo', campaign: 'Enero' }),
      stat.metric({ kind: 'primera', ms: 60_000, met: true }, 'ana'),
      stat.metric({ kind: 'primera', ms: 180_000, met: false }, 'luis'),
      stat.closed('ana'),
    ),
    doc('2026-12-21', 'soporte', stat.incoming(15), stat.newLead('whatsapp', null)),
    doc(
      '2026-12-22',
      'ventas',
      stat.won(500, 'anuncio', { id: '120', title: 'Promo' }, 'ana'),
      stat.lost('Precio'),
      stat.metric({ kind: 'resolucion', ms: 5000, met: null }, 'ana'),
    ),
    doc('2026-12-01', 'ventas', stat.incoming(1)),
  ];

  it('arma el informe del rango pedido', () => {
    const r = buildReport(docs, '2026-12-21', '2026-12-22');
    expect(r.totals).toMatchObject({ leads: 2, won: 1, lost: 1, value: 500, incoming: 3, outgoing: 1 });
    expect(r.totals.conversion).toBe(50);
    expect(r.totals.avgTicket).toBe(500);
    expect(r.totals.first).toEqual({ cases: 2, avgMs: 120_000, compliance: 50 });
    // Sin meta hay promedio, pero no cumplimiento
    expect(r.totals.resolution).toEqual({ cases: 1, avgMs: 5000, compliance: null });
    expect(r.series).toHaveLength(2);
    expect(r.series[0]).toMatchObject({ leads: 2, incoming: 3 });
    expect(r.heatmap[1]![9]).toBe(2); // lunes a las 9
    expect(r.ads[0]).toMatchObject({ title: 'Promo', campaign: 'Enero', leads: 1, won: 1, value: 500 });
    expect(r.sources.find((s) => s.id === 'anuncio')).toMatchObject({ leads: 1, won: 1 });
    expect(r.agents.find((a) => a.id === 'ana')).toMatchObject({ closed: 1, won: 1, value: 500 });
    expect(r.teams).toHaveLength(2);
  });

  it('los totales por equipo cuadran con el total', () => {
    const r = buildReport(docs, '2026-12-01', '2026-12-31');
    const perTeam = r.teams.reduce((sum, t) => sum + t.closed, 0);
    expect(perTeam).toBe(r.totals.closed);
    const perHour = r.hours.reduce((sum, h) => sum + h.incoming, 0);
    expect(perHour).toBe(r.totals.incoming);
    expect(r.heatmap.flat().reduce((a, b) => a + b, 0)).toBe(r.totals.incoming);
  });

  it('un rango vacío no revienta', () => {
    const r = buildReport([], '2026-01-01', '2026-01-03');
    expect(r.totals).toMatchObject({ leads: 0, conversion: null, avgTicket: null });
    expect(r.series).toHaveLength(3);
  });

  it('revertir una venta deja los números en cero', () => {
    const r = buildReport(
      [doc('2026-12-21', 'v', stat.won(100, 'web', null, 'a'), stat.won(100, 'web', null, 'a', -1))],
      '2026-12-21',
      '2026-12-21',
    );
    expect(r.totals).toMatchObject({ won: 0, value: 0 });
  });

  it('compara con el periodo anterior', () => {
    expect(change(150, 100)).toBe(50);
    expect(change(0, 100)).toBe(-100);
    expect(change(5, 0)).toBeNull();
    expect(change(null, 5)).toBeNull();
  });
});

describe('embudo', () => {
  const { stages } = INDUSTRY_TEMPLATES.clinica;

  it('cuenta las etapas saltadas', () => {
    expect(newlyReached(stages, { nuevo: 1 }, 'cita')).toEqual(['contactado', 'cita']);
  });

  it('no repite una etapa ya alcanzada ni cuenta retrocesos', () => {
    expect(newlyReached(stages, { nuevo: 1, contactado: 2, cita: 3 }, 'contactado')).toEqual([]);
  });

  it('perder no rellena las etapas anteriores', () => {
    expect(newlyReached(stages, { nuevo: 1 }, 'perdido')).toEqual(['perdido']);
    expect(newlyReached(stages, { perdido: 1 }, 'perdido')).toEqual([]);
    expect(newlyReached(stages, {}, 'no-existe')).toEqual([]);
  });
});
