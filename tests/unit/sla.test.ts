import { describe, expect, it } from 'vitest';
import { officeWeek, type Calendar } from '@/shared/schedule';
import {
  compliance,
  DEFAULT_SLA,
  lightOf,
  onAgentReply,
  onClose,
  onCustomerMessage,
  progressOf,
  rebase,
  startSla,
} from '@/shared/sla';
import { MINUTE, zonedToUtc } from '@/shared/time';
import type { SlaPolicy } from '@/shared/types';

const TZ = 'America/Managua';
const at = (key: string, h: number, m = 0) => zonedToUtc(key, h, m, TZ);
const cal: Calendar = {
  timezone: TZ,
  schedule: officeWeek({ start: '08:00', end: '17:00' }),
  holidays: [],
};
const policy: SlaPolicy = {
  ...DEFAULT_SLA,
  firstResponseMin: 10,
  nextResponseMin: 30,
  resolutionMin: 540, // un día hábil
  warnPct: 50,
};
const open = (t: number) => onCustomerMessage(startSla(t, policy, cal), t, policy, cal);

describe('primera respuesta', () => {
  it('arranca con el primer mensaje y no se reinicia con los siguientes', () => {
    const t = at('2026-12-21', 9);
    const first = open(t);
    expect(first).toMatchObject({ kind: 'primera', waitingSince: t, dueAt: t + 10 * MINUTE });
    const second = onCustomerMessage(first, t + 5 * MINUTE, policy, cal);
    expect(second).toBe(first);
  });

  it('se cumple si responde a tiempo', () => {
    const t = at('2026-12-21', 9);
    const { state, metric } = onAgentReply(open(t), t + 9 * MINUTE, policy, cal);
    expect(metric).toEqual({ kind: 'primera', ms: 9 * MINUTE, met: true });
    expect(state).toMatchObject({ firstMs: 9 * MINUTE, firstMet: true, dueAt: null, alert: 'ninguna' });
  });

  it('se incumple si responde tarde', () => {
    const t = at('2026-12-21', 9);
    const { metric } = onAgentReply(open(t), t + 11 * MINUTE, policy, cal);
    expect(metric).toMatchObject({ met: false });
  });

  it('justo en el límite cuenta como cumplido', () => {
    const t = at('2026-12-21', 9);
    expect(onAgentReply(open(t), t + 10 * MINUTE, policy, cal).metric?.met).toBe(true);
  });

  it('no cuenta la noche', () => {
    const { state, metric } = onAgentReply(
      open(at('2026-12-21', 16, 55)),
      at('2026-12-22', 8, 4),
      policy,
      cal,
    );
    expect(metric).toEqual({ kind: 'primera', ms: 9 * MINUTE, met: true });
    expect(state.firstMet).toBe(true);
  });

  it('con reloj corrido sí cuenta la noche', () => {
    const always = { ...policy, businessHoursOnly: false };
    const t = at('2026-12-21', 16, 55);
    const s = onCustomerMessage(startSla(t, always, cal), t, always, cal);
    expect(s.dueAt).toBe(t + 10 * MINUTE);
  });
});

describe('respuestas siguientes', () => {
  it('mide cada espera y acumula el promedio', () => {
    const t = at('2026-12-21', 9);
    let s = onAgentReply(open(t), t + MINUTE, policy, cal).state;
    for (const [wait, hour] of [
      [10, 10],
      [40, 13],
    ] as const) {
      const start = at('2026-12-21', hour);
      s = onCustomerMessage(s, start, policy, cal);
      expect(s.kind).toBe('siguiente');
      s = onAgentReply(s, start + wait * MINUTE, policy, cal).state;
    }
    expect(s).toMatchObject({ replies: 2, repliesMs: 50 * MINUTE, repliesMet: 1 });
  });

  it('escribir sin que el cliente espere no genera métrica', () => {
    const t = at('2026-12-21', 9);
    const answered = onAgentReply(open(t), t + MINUTE, policy, cal).state;
    const extra = onAgentReply(answered, t + 2 * MINUTE, policy, cal);
    expect(extra.metric).toBeNull();
    expect(extra.state).toBe(answered);
  });
});

describe('resolución', () => {
  it('mide de la apertura al cierre en horario hábil', () => {
    const s = open(at('2026-12-21', 16));
    const { state, metric } = onClose(s, at('2026-12-22', 10), policy, cal);
    expect(metric).toEqual({ kind: 'resolucion', ms: 180 * MINUTE, met: true });
    expect(state).toMatchObject({ resolutionMet: true, waitingSince: null, dueAt: null });
  });

  it('sin meta configurada mide el tiempo pero no el cumplimiento', () => {
    const free = { ...policy, resolutionMin: 0, firstResponseMin: 0 };
    const t = at('2026-12-21', 9);
    const s = onCustomerMessage(startSla(t, free, cal), t, free, cal);
    expect(s).toMatchObject({ dueAt: null, alert: 'ninguna', waitingSince: t });
    expect(onAgentReply(s, t + MINUTE, free, cal).metric).toEqual({
      kind: 'primera',
      ms: MINUTE,
      met: null,
    });
    expect(onClose(s, t + MINUTE, free, cal).metric.met).toBeNull();
  });
});

describe('semáforo y transferencia', () => {
  it('pasa de verde a amarillo y rojo', () => {
    const t = at('2026-12-21', 9);
    const s = open(t);
    expect(lightOf(s, t + MINUTE)).toBe('verde');
    expect(lightOf(s, t + 5 * MINUTE)).toBe('amarillo');
    expect(lightOf(s, t + 10 * MINUTE)).toBe('rojo');
    expect(progressOf(s, t + 5 * MINUTE)).toBeCloseTo(0.5);
    expect(progressOf(s, t + 60 * MINUTE)).toBe(1);
    expect(lightOf(onAgentReply(s, t + MINUTE, policy, cal).state, t + 99 * MINUTE)).toBe('al_dia');
  });

  it('al cambiar de equipo usa la meta nueva y conserva la espera', () => {
    const t = at('2026-12-21', 9);
    const strict = { ...policy, firstResponseMin: 5 };
    expect(rebase(open(t), strict, cal)).toMatchObject({
      waitingSince: t,
      dueAt: t + 5 * MINUTE,
      alert: 'pendiente',
    });
  });

  it('calcula el cumplimiento', () => {
    expect(compliance(9, 10)).toBe(90);
    expect(compliance(0, 0)).toBeNull();
  });
});
