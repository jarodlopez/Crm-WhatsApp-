import 'server-only';
import { toCsv, type Cell } from '@/shared/csv';
import { SOURCE_LABEL } from '@/shared/labels';
import { teamsInReports } from '@/shared/permissions';
import { campaignsBetween, statsBetween } from '@/shared/queries';
import { buildReport, type PartialStatDoc, type Report, type TimingSummary } from '@/shared/stats';
import { addDays, dateKey, daysBetween, zonedToUtc } from '@/shared/time';
import type { Campaign, LeadSource, Member, Tenant } from '@/shared/types';
import { forbidden, invalid } from '../errors';
import { buildQuery, runQuery } from '../query';
import { getTeams, tenantRefs } from '../refs';

/** Reportes a partir de los agregados diarios: nunca recorre chats ni leads. */

const MAX_DAYS = 370;

export interface ReportInput {
  from: string;
  to: string;
  teamId: string;
}

async function load(tenant: Tenant, member: Member, input: ReportInput) {
  const days = daysBetween(input.from, input.to);
  if (days > MAX_DAYS) throw invalid('El rango máximo es de un año');
  const allowed = teamsInReports(member);
  if (input.teamId && allowed && !allowed.includes(input.teamId)) {
    throw forbidden('Ese equipo no es tuyo');
  }
  const previousTo = addDays(input.from, -1);
  const previousFrom = addDays(input.from, -days);
  const midnight = (day: string) => zonedToUtc(day, 0, 0, tenant.timezone);
  const [snap, campaigns] = await Promise.all([
    buildQuery(tenant.id, statsBetween(previousFrom, input.to)).get(),
    runQuery<Campaign>(tenant.id, campaignsBetween(midnight(previousFrom), midnight(addDays(input.to, 1)))),
  ]);
  const visible = (d: { teamId: string }) =>
    input.teamId ? d.teamId === input.teamId : !allowed || allowed.includes(d.teamId);
  const docs = snap.docs.map((d) => d.data() as PartialStatDoc).filter(visible);
  const build = (from: string, to: string) =>
    buildReport(
      docs,
      from,
      to,
      campaigns.filter((c) => {
        const day = dateKey(c.startedAt!, tenant.timezone);
        return visible(c) && day >= from && day <= to;
      }),
    );
  return { current: build(input.from, input.to), previous: build(previousFrom, previousTo) };
}

export async function getReport(
  tenant: Tenant,
  member: Member,
  input: ReportInput,
): Promise<{ current: Report; previous: Report }> {
  return load(tenant, member, input);
}

const minutes = (t: TimingSummary) => (t.avgMs === null ? null : Math.round(t.avgMs / 6000) / 10);
const share = (t: TimingSummary) => (t.compliance === null ? null : Math.round(t.compliance * 10) / 10);

/** Todo el reporte en un archivo, una sección debajo de otra. */
export async function exportReport(
  tenant: Tenant,
  member: Member,
  input: ReportInput,
): Promise<Response> {
  const { current: r, previous: p } = await load(tenant, member, input);
  const [teams, members] = await Promise.all([
    getTeams(tenant.id),
    tenantRefs(tenant.id).members.get(),
  ]);
  const names = new Map(members.docs.map((d) => [d.id, d.data().name as string]));
  const stages = new Map(tenant.stages.map((s) => [s.id, s.name]));
  const rows: Cell[][] = [];
  const section = (title: string, headers: string[], lines: Cell[][]) => {
    rows.push([], [title], headers, ...lines);
  };
  const t = r.totals;
  const b = p.totals;
  section('Resumen', ['Métrica', 'Periodo', 'Periodo anterior'], [
    ['Leads nuevos', t.leads, b.leads],
    ['Ventas', t.won, b.won],
    [`Valor vendido (${tenant.currency})`, t.value, b.value],
    ['Leads perdidos', t.lost, b.lost],
    ['Mensajes recibidos', t.incoming, b.incoming],
    ['Mensajes enviados', t.outgoing, b.outgoing],
    ['Chats abiertos', t.opened, b.opened],
    ['Chats cerrados', t.closed, b.closed],
    ['Primera respuesta (min)', minutes(t.first), minutes(b.first)],
    ['Respuesta promedio (min)', minutes(t.next), minutes(b.next)],
    ['Resolución (min)', minutes(t.resolution), minutes(b.resolution)],
    ['Cumplimiento primera respuesta (%)', share(t.first), share(b.first)],
  ]);
  section(
    'Por día',
    ['Fecha', 'Leads', 'Recibidos', 'Enviados', 'Ventas', 'Valor'],
    r.series.map((s) => [s.date, s.leads, s.incoming, s.outgoing, s.won, s.value]),
  );
  section(
    'Por fuente',
    ['Fuente', 'Leads', 'Ventas', 'Valor'],
    r.sources.map((s) => [SOURCE_LABEL[s.id as LeadSource] ?? s.id, s.leads, s.won, s.value]),
  );
  section(
    'Por anuncio',
    ['Anuncio', 'Campaña', 'Leads', 'Ventas', 'Valor'],
    r.ads.map((a) => [a.title, a.campaign, a.leads, a.won, a.value]),
  );
  section(
    'Embudo',
    ['Etapa', 'Leads que llegaron'],
    r.stages.map((s) => [stages.get(s.id) ?? s.id, s.count]),
  );
  section('Motivos de pérdida', ['Motivo', 'Leads'], r.lost.map((l) => [l.reason, l.count]));
  const people = ['Asignados', 'Cerrados', 'Enviados', 'Ventas', 'Valor', 'Primera respuesta (min)', 'Cumplimiento (%)'];
  const line = (a: Report['agents'][number]) => [
    a.assigned, a.closed, a.out, a.won, a.value, minutes(a.first), share(a.first),
  ];
  section('Por asesor', ['Asesor', ...people], r.agents.map((a) => [names.get(a.id) ?? 'Cuenta eliminada', ...line(a)]));
  section('Por equipo', ['Equipo', ...people], r.teams.map((a) => [teams.get(a.id)?.name ?? 'Equipo eliminado', ...line(a)]));
  section(
    'Campañas',
    ['Campaña', 'Enviados', 'Entregados', 'Leídos', 'Respondieron', 'Compraron', 'Bajas', `Ventas (${tenant.currency})`, 'Costo estimado (USD)'],
    r.campaigns.rows.map((c) => [
      c.name, c.enviados, c.entregados, c.leidos, c.respondidos, c.convertidos, c.bajas, c.ingresos, c.costo,
    ]),
  );
  section('Mensajes por hora', ['Hora', 'Recibidos', 'Enviados'], r.hours.map((h) => [`${h.hour}:00`, h.incoming, h.outgoing]));

  const csv = toCsv([`${tenant.name}: del ${input.from} al ${input.to}`], rows);
  return new Response(csv, {
    headers: {
      'Content-Type': 'text/csv; charset=utf-8',
      'Content-Disposition': `attachment; filename="reporte-${input.from}-${input.to}.csv"`,
    },
  });
}
