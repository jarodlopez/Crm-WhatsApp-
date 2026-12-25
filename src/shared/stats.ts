import type { Campaign, CampaignStats, SlaMetric, Stage } from './types';
import { eachDay, weekdayOf } from './time';

/**
 * Agregados por día y equipo. Cada evento suma un "delta"; el servidor lo
 * convierte en incrementos de Firestore y los datos demo lo suman en memoria.
 * El tablero se arma con buildReport a partir de esos documentos.
 */

export interface Timing {
  /** Casos medidos */
  n: number;
  /** Casos con meta definida */
  goal: number;
  met: number;
  ms: number;
}

export interface AgentStats {
  out: number;
  assigned: number;
  closed: number;
  won: number;
  value: number;
  first: Timing;
  next: Timing;
  res: Timing;
}

export interface StatDoc {
  date: string;
  teamId: string;
  in: number;
  out: number;
  hours: Record<string, { in: number; out: number }>;
  conv: { opened: number; reopened: number; closed: number };
  leads: { new: number; won: number; lost: number; value: number };
  sources: Record<string, { leads: number; won: number; value: number }>;
  ads: Record<
    string,
    { title: string; campaign: string; leads: number; won: number; value: number }
  >;
  stages: Record<string, number>;
  lost: Record<string, number>;
  first: Timing;
  next: Timing;
  res: Timing;
  agents: Record<string, AgentStats>;
}

export type StatDelta = { [key: string]: number | string | StatDelta };

/** Suma números, reemplaza textos y recorre objetos. */
export function mergeDelta(target: Record<string, unknown>, delta: StatDelta): void {
  for (const [key, value] of Object.entries(delta)) {
    if (typeof value === 'number') {
      const current = target[key];
      target[key] = (typeof current === 'number' ? current : 0) + value;
    } else if (typeof value === 'string') {
      target[key] = value;
    } else {
      const child = (target[key] ??= {}) as Record<string, unknown>;
      mergeDelta(child, value);
    }
  }
}

export function combine(...deltas: (StatDelta | null | undefined)[]): StatDelta {
  const out: Record<string, unknown> = {};
  for (const d of deltas) if (d) mergeDelta(out, d);
  return out as StatDelta;
}

/** Firestore no acepta llaves vacías ni con ciertos caracteres en mapas anidados */
export function safeKey(raw: string): string {
  return raw.replace(/[.#$/[\]*~`]/g, '_').slice(0, 80) || 'sin_dato';
}

export const stat = {
  incoming: (hour: number): StatDelta => ({ in: 1, hours: { [hour]: { in: 1 } } }),

  outgoing: (hour: number, agentId: string | null): StatDelta => ({
    out: 1,
    hours: { [hour]: { out: 1 } },
    ...(agentId ? { agents: { [agentId]: { out: 1 } } } : {}),
  }),

  opened: (reopened: boolean): StatDelta => ({ conv: reopened ? { reopened: 1 } : { opened: 1 } }),

  closed: (agentId: string | null): StatDelta => ({
    conv: { closed: 1 },
    ...(agentId ? { agents: { [agentId]: { closed: 1 } } } : {}),
  }),

  assigned: (agentId: string): StatDelta => ({ agents: { [agentId]: { assigned: 1 } } }),

  metric: (m: SlaMetric, agentId: string | null): StatDelta => {
    const timing = { n: 1, goal: m.met === null ? 0 : 1, met: m.met ? 1 : 0, ms: m.ms };
    const key = m.kind === 'primera' ? 'first' : m.kind === 'siguiente' ? 'next' : 'res';
    return {
      [key]: timing,
      ...(agentId ? { agents: { [agentId]: { [key]: { ...timing } } } } : {}),
    };
  },

  newLead: (source: string, ad: { id: string; title: string; campaign: string } | null): StatDelta => ({
    leads: { new: 1 },
    sources: { [safeKey(source)]: { leads: 1 } },
    ...(ad
      ? {
          ads: {
            [safeKey(ad.id || ad.title)]: { title: ad.title, campaign: ad.campaign, leads: 1 },
          },
        }
      : {}),
  }),

  stage: (stageIds: string[]): StatDelta => ({
    stages: Object.fromEntries(stageIds.map((id) => [safeKey(id), 1])),
  }),

  /** sign = -1 revierte una venta reabierta */
  won: (
    value: number,
    source: string,
    ad: { id: string; title: string } | null,
    agentId: string | null,
    sign: 1 | -1 = 1,
  ): StatDelta => ({
    leads: { won: sign, value: sign * value },
    sources: { [safeKey(source)]: { won: sign, value: sign * value } },
    ...(ad ? { ads: { [safeKey(ad.id || ad.title)]: { won: sign, value: sign * value } } } : {}),
    ...(agentId ? { agents: { [agentId]: { won: sign, value: sign * value } } } : {}),
  }),

  lost: (reason: string, sign: 1 | -1 = 1): StatDelta => ({
    leads: { lost: sign },
    lost: { [safeKey(reason || 'Sin motivo')]: sign },
  }),
};

/**
 * Etapas alcanzadas por primera vez al mover un lead. Si salta de la 1 a la 4,
 * cuentan también la 2 y la 3: el embudo nunca crece hacia abajo.
 */
export function newlyReached(
  stages: Stage[],
  reached: Record<string, number>,
  targetId: string,
): string[] {
  const target = stages.find((s) => s.id === targetId);
  if (!target) return [];
  if (target.kind === 'perdida') return reached[targetId] ? [] : [targetId];
  const path = stages.filter((s) => s.kind !== 'perdida');
  const index = path.findIndex((s) => s.id === targetId);
  return path
    .slice(0, index + 1)
    .map((s) => s.id)
    .filter((id) => !reached[id]);
}

// ───────────────────────── Informe

const zeroTiming = (): Timing => ({ n: 0, goal: 0, met: 0, ms: 0 });

export interface TimingSummary {
  cases: number;
  /** Promedio en ms, o null sin casos */
  avgMs: number | null;
  /** Porcentaje dentro de la meta, o null sin meta */
  compliance: number | null;
}

export function summarizeTiming(t: Partial<Timing> | undefined): TimingSummary {
  const { n, goal, met, ms } = { ...zeroTiming(), ...t };
  return {
    cases: n,
    avgMs: n > 0 ? ms / n : null,
    compliance: goal > 0 ? (met / goal) * 100 : null,
  };
}

export interface ReportTotals {
  leads: number;
  won: number;
  lost: number;
  value: number;
  /** Ventas entre leads nuevos del periodo */
  conversion: number | null;
  avgTicket: number | null;
  incoming: number;
  outgoing: number;
  opened: number;
  closed: number;
  first: TimingSummary;
  next: TimingSummary;
  resolution: TimingSummary;
}

export interface AgentRow {
  id: string;
  assigned: number;
  closed: number;
  out: number;
  won: number;
  value: number;
  first: TimingSummary;
  next: TimingSummary;
  resolution: TimingSummary;
}

export type CampaignTotals = Omit<CampaignStats, 'audiencia' | 'sinConsentimiento' | 'sinTelefono'>;
export interface CampaignRow extends CampaignTotals {
  id: string;
  name: string;
}

const NO_CAMPAIGNS: CampaignTotals = {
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

/** Suma las campañas lanzadas en el periodo. Cada una ya trae sus totales contados. */
function campaignReport(campaigns: Pick<Campaign, 'id' | 'name' | 'stats'>[]): Report['campaigns'] {
  const totals = { ...NO_CAMPAIGNS };
  const keys = Object.keys(NO_CAMPAIGNS) as (keyof CampaignTotals)[];
  const rows = campaigns.map((c) => {
    const row: CampaignRow = { id: c.id, name: c.name, ...NO_CAMPAIGNS };
    for (const key of keys) {
      row[key] = c.stats[key] ?? 0;
      totals[key] += row[key];
    }
    return row;
  });
  return { totals, rows };
}

export interface Report {
  from: string;
  to: string;
  totals: ReportTotals;
  series: {
    date: string;
    leads: number;
    incoming: number;
    outgoing: number;
    won: number;
    value: number;
  }[];
  /** [día de la semana][hora] mensajes entrantes */
  heatmap: number[][];
  hours: { hour: number; incoming: number; outgoing: number }[];
  sources: { id: string; leads: number; won: number; value: number }[];
  ads: { id: string; title: string; campaign: string; leads: number; won: number; value: number }[];
  stages: { id: string; count: number }[];
  lost: { reason: string; count: number }[];
  agents: AgentRow[];
  teams: AgentRow[];
  campaigns: { totals: CampaignTotals; rows: CampaignRow[] };
}

export type PartialStatDoc = Pick<StatDoc, 'date' | 'teamId'> & Partial<Record<string, unknown>>;

function rowFrom(id: string, s: Partial<AgentStats>): AgentRow {
  return {
    id,
    assigned: s.assigned ?? 0,
    closed: s.closed ?? 0,
    out: s.out ?? 0,
    won: s.won ?? 0,
    value: s.value ?? 0,
    first: summarizeTiming(s.first),
    next: summarizeTiming(s.next),
    resolution: summarizeTiming(s.res),
  };
}

export function buildReport(
  docs: PartialStatDoc[],
  from: string,
  to: string,
  campaigns: Pick<Campaign, 'id' | 'name' | 'stats'>[] = [],
): Report {
  const all = {} as Record<string, unknown>;
  const byDay = new Map<string, Partial<StatDoc>>();
  const byTeam = new Map<string, Partial<StatDoc>>();

  for (const { date, teamId, ...numbers } of docs) {
    if (date < from || date > to) continue;
    const delta = numbers as StatDelta;
    mergeDelta(all, delta);
    if (!byDay.has(date)) byDay.set(date, {});
    mergeDelta(byDay.get(date) as Record<string, unknown>, delta);
    if (!byTeam.has(teamId)) byTeam.set(teamId, {});
    mergeDelta(byTeam.get(teamId) as Record<string, unknown>, delta);
  }

  const total = all as Partial<StatDoc>;
  const leads = total.leads?.new ?? 0;
  const won = total.leads?.won ?? 0;
  const value = total.leads?.value ?? 0;

  const heatmap = Array.from({ length: 7 }, () => Array.from({ length: 24 }, () => 0));
  for (const [date, day] of byDay) {
    const row = heatmap[weekdayOf(date)]!;
    for (const [hour, h] of Object.entries(day.hours ?? {})) row[Number(hour)]! += h.in ?? 0;
  }

  return {
    from,
    to,
    totals: {
      leads,
      won,
      lost: total.leads?.lost ?? 0,
      value,
      conversion: leads > 0 ? (won / leads) * 100 : null,
      avgTicket: won > 0 ? value / won : null,
      incoming: total.in ?? 0,
      outgoing: total.out ?? 0,
      opened: (total.conv?.opened ?? 0) + (total.conv?.reopened ?? 0),
      closed: total.conv?.closed ?? 0,
      first: summarizeTiming(total.first),
      next: summarizeTiming(total.next),
      resolution: summarizeTiming(total.res),
    },
    series: eachDay(from, to).map((date) => {
      const d = byDay.get(date);
      return {
        date,
        leads: d?.leads?.new ?? 0,
        incoming: d?.in ?? 0,
        outgoing: d?.out ?? 0,
        won: d?.leads?.won ?? 0,
        value: d?.leads?.value ?? 0,
      };
    }),
    heatmap,
    hours: Array.from({ length: 24 }, (_, hour) => ({
      hour,
      incoming: total.hours?.[hour]?.in ?? 0,
      outgoing: total.hours?.[hour]?.out ?? 0,
    })),
    sources: Object.entries(total.sources ?? {})
      .map(([id, s]) => ({ id, leads: s.leads ?? 0, won: s.won ?? 0, value: s.value ?? 0 }))
      .sort((a, b) => b.leads - a.leads),
    ads: Object.entries(total.ads ?? {})
      .map(([id, a]) => ({
        id,
        title: a.title ?? id,
        campaign: a.campaign ?? '',
        leads: a.leads ?? 0,
        won: a.won ?? 0,
        value: a.value ?? 0,
      }))
      .sort((a, b) => b.leads - a.leads),
    stages: Object.entries(total.stages ?? {}).map(([id, count]) => ({ id, count })),
    lost: Object.entries(total.lost ?? {})
      .map(([reason, count]) => ({ reason, count }))
      .filter((r) => r.count > 0)
      .sort((a, b) => b.count - a.count),
    agents: Object.entries(total.agents ?? {})
      .map(([id, a]) => rowFrom(id, a))
      .sort((a, b) => b.closed - a.closed || b.out - a.out),
    teams: [...byTeam].map(([id, t]) =>
      rowFrom(id, {
        assigned: Object.values(t.agents ?? {}).reduce((sum, a) => sum + (a.assigned ?? 0), 0),
        closed: t.conv?.closed ?? 0,
        out: t.out ?? 0,
        won: t.leads?.won ?? 0,
        value: t.leads?.value ?? 0,
        first: t.first,
        next: t.next,
        res: t.res,
      }),
    ),
    campaigns: campaignReport(campaigns),
  };
}

/** Variación porcentual, o null si no hay base para comparar */
export function change(current: number | null, previous: number | null): number | null {
  if (current === null || previous === null || previous === 0) return null;
  return ((current - previous) / Math.abs(previous)) * 100;
}
