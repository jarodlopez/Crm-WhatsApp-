import type { SlaMetric, SlaPolicy, SlaState } from './types';
import { addBusinessMs, businessMs, type Calendar } from './schedule';
import { MINUTE } from './time';

/**
 * Motor de SLA. Funciones puras: reciben el estado y devuelven el nuevo.
 * El reloj corre desde el primer mensaje sin responder; los siguientes mensajes
 * del cliente no lo reinician.
 */

export type Light = 'verde' | 'amarillo' | 'rojo' | 'al_dia';

export const DEFAULT_SLA: SlaPolicy = {
  firstResponseMin: 10,
  nextResponseMin: 20,
  resolutionMin: 24 * 60,
  warnPct: 70,
  businessHoursOnly: true,
  targetPct: 90,
};

function due(from: number, minutes: number, policy: SlaPolicy, cal: Calendar): number | null {
  if (minutes <= 0) return null;
  const ms = minutes * MINUTE;
  return policy.businessHoursOnly ? addBusinessMs(from, ms, cal) : from + ms;
}

function elapsed(from: number, to: number, policy: SlaPolicy, cal: Calendar): number {
  return policy.businessHoursOnly ? businessMs(from, to, cal) : Math.max(0, to - from);
}

/** Abre un caso nuevo (conversación nueva o reabierta). */
export function startSla(at: number, policy: SlaPolicy, cal: Calendar): SlaState {
  return {
    startedAt: at,
    waitingSince: null,
    kind: null,
    dueAt: null,
    warnAt: null,
    alert: 'ninguna',
    firstMs: null,
    firstMet: null,
    replies: 0,
    repliesMs: 0,
    repliesMet: 0,
    resolutionDueAt: due(at, policy.resolutionMin, policy, cal),
    resolutionMs: null,
    resolutionMet: null,
    breaches: 0,
  };
}

function armClock(state: SlaState, since: number, policy: SlaPolicy, cal: Calendar): SlaState {
  const kind = state.firstMs === null ? 'primera' : 'siguiente';
  const minutes = kind === 'primera' ? policy.firstResponseMin : policy.nextResponseMin;
  const dueAt = due(since, minutes, policy, cal);
  return {
    ...state,
    waitingSince: since,
    kind,
    dueAt,
    warnAt: due(since, (minutes * policy.warnPct) / 100, policy, cal),
    alert: dueAt === null ? 'ninguna' : 'pendiente',
  };
}

export function onCustomerMessage(
  state: SlaState,
  at: number,
  policy: SlaPolicy,
  cal: Calendar,
): SlaState {
  return state.waitingSince === null ? armClock(state, at, policy, cal) : state;
}

export function onAgentReply(
  state: SlaState,
  at: number,
  policy: SlaPolicy,
  cal: Calendar,
): { state: SlaState; metric: SlaMetric | null } {
  if (state.waitingSince === null || state.kind === null) return { state, metric: null };

  const ms = elapsed(state.waitingSince, at, policy, cal);
  const met = state.dueAt === null ? null : at <= state.dueAt;
  const rested = {
    ...state,
    waitingSince: null,
    kind: null,
    dueAt: null,
    warnAt: null,
    alert: 'ninguna' as const,
  };

  if (state.kind === 'primera') {
    return {
      state: { ...rested, firstMs: ms, firstMet: met },
      metric: { kind: 'primera', ms, met },
    };
  }
  return {
    state: {
      ...rested,
      replies: state.replies + 1,
      repliesMs: state.repliesMs + ms,
      repliesMet: state.repliesMet + (met ? 1 : 0),
    },
    metric: { kind: 'siguiente', ms, met },
  };
}

export function onClose(
  state: SlaState,
  at: number,
  policy: SlaPolicy,
  cal: Calendar,
): { state: SlaState; metric: SlaMetric } {
  const ms = elapsed(state.startedAt, at, policy, cal);
  const met = state.resolutionDueAt === null ? null : at <= state.resolutionDueAt;
  return {
    state: {
      ...state,
      waitingSince: null,
      kind: null,
      dueAt: null,
      warnAt: null,
      alert: 'ninguna',
      resolutionMs: ms,
      resolutionMet: met,
    },
    metric: { kind: 'resolucion', ms, met },
  };
}

/** Recalcula vencimientos al pasar a otro equipo. El tiempo ya esperado se conserva. */
export function rebase(state: SlaState, policy: SlaPolicy, cal: Calendar): SlaState {
  const next = {
    ...state,
    resolutionDueAt: due(state.startedAt, policy.resolutionMin, policy, cal),
  };
  return state.waitingSince === null ? next : armClock(next, state.waitingSince, policy, cal);
}

export function lightOf(state: Pick<SlaState, 'dueAt' | 'warnAt'>, now: number): Light {
  if (state.dueAt === null) return 'al_dia';
  if (now >= state.dueAt) return 'rojo';
  if (state.warnAt !== null && now >= state.warnAt) return 'amarillo';
  return 'verde';
}

/** Porción de tiempo consumida, de 0 a 1. Alimenta el anillo de la bandeja. */
export function progressOf(
  state: Pick<SlaState, 'dueAt' | 'waitingSince'>,
  now: number,
): number {
  if (state.dueAt === null || state.waitingSince === null) return 0;
  const span = state.dueAt - state.waitingSince;
  if (span <= 0) return 1;
  return Math.min(1, Math.max(0, (now - state.waitingSince) / span));
}

/** Porcentaje de cumplimiento, o null si no hubo casos medidos. */
export function compliance(met: number, total: number): number | null {
  return total > 0 ? (met / total) * 100 : null;
}
