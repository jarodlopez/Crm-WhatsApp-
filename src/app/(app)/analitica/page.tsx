'use client';

import clsx from 'clsx';
import { Download, TrendingDown, TrendingUp } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useAction } from '@/client/action';
import { errorText } from '@/client/api';
import { useNow } from '@/client/clock';
import { duration, percent } from '@/client/format';
import { useWorkspace } from '@/client/session';
import { DataTable, ChartCard, GoalMeter, HeatMap, RankBars, TrendChart } from '@/components/charts';
import { Page, Section } from '@/components/shell/page';
import { Avatar } from '@/components/ui/avatar';
import { Button } from '@/components/ui/button';
import { ErrorState, Notice, Skeleton } from '@/components/ui/feedback';
import { Field, Input, Segmented, Select } from '@/components/ui/form';
import { pct } from '@/shared/campaigns';
import { SOURCE_LABEL } from '@/shared/labels';
import { teamsInReports } from '@/shared/permissions';
import { WEEKDAYS } from '@/shared/schedule';
import { change, type AgentRow, type Report } from '@/shared/stats';
import { addDays, dateKey, daysBetween } from '@/shared/time';
import type { LeadSource } from '@/shared/types';

const RANGES = [
  { value: 'hoy', label: 'Hoy' },
  { value: '7', label: 'Últimos 7 días' },
  { value: '30', label: 'Últimos 30 días' },
  { value: '90', label: 'Últimos 90 días' },
  { value: 'mes', label: 'Este mes' },
  { value: 'propio', label: 'Elegir fechas' },
];

function Kpi({ label, value, current, previous, upIsGood = true, hint }: { label: string; value: string; current: number | null; previous: number | null; upIsGood?: boolean; hint?: string }) {
  const { format } = useWorkspace();
  const diff = change(current, previous);
  const up = (diff ?? 0) > 0;
  const flat = diff !== null && Math.abs(diff) < 0.5;
  const Icon = up ? TrendingUp : TrendingDown;
  return (
    <div className="min-w-0 px-4 py-4">
      <p className="truncate text-xs text-ink-3" title={hint}>
        {label}
      </p>
      <p className="mt-1 truncate text-2xl font-semibold tracking-tight">{value}</p>
      <p className={clsx('mt-1 flex items-center gap-1 text-xs', diff === null || flat ? 'text-ink-3' : up === upIsGood ? 'text-ok' : 'text-bad')}>
        {diff === null ? (
          'Sin dato anterior'
        ) : flat ? (
          'Igual que antes'
        ) : (
          <>
            <Icon aria-hidden className="size-3.5" />
            {format.number(Math.abs(diff))} % {up ? 'más' : 'menos'}
          </>
        )}
      </p>
    </div>
  );
}

const METRICS = {
  leads: 'Leads',
  won: 'Ventas',
  value: 'Valor',
  incoming: 'Mensajes',
} as const;
type Metric = keyof typeof METRICS;

/** La semana empieza el lunes */
const WEEK = [1, 2, 3, 4, 5, 6, 0].map((value) => ({ value, short: WEEKDAYS[value]!.slice(0, 3) }));

function People({ rows, nameOf, target }: { rows: AgentRow[]; nameOf: (id: string) => string; target: number }) {
  const { format } = useWorkspace();
  if (rows.length === 0) return <p className="text-sm text-ink-3">Sin actividad en este periodo.</p>;
  return (
    <div className="scroll-thin -mx-1 overflow-x-auto px-1">
      <table className="w-full min-w-[46rem] text-[0.8125rem]">
        <thead className="text-xs text-ink-3">
          <tr className="border-b border-line">
            <th scope="col" className="py-2 pr-3 text-left font-medium">
              Nombre
            </th>
            {['Asignados', 'Cerrados', 'Mensajes', 'Primera respuesta', 'Respuesta promedio'].map((h) => (
              <th key={h} scope="col" className="px-3 py-2 text-right font-medium">
                {h}
              </th>
            ))}
            <th scope="col" className="w-36 px-3 py-2 text-left font-medium">
              Cumple meta
            </th>
            <th scope="col" className="px-3 py-2 text-right font-medium">
              Ventas
            </th>
            <th scope="col" className="py-2 pl-3 text-right font-medium">
              Valor
            </th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.id} className="border-b border-line last:border-0">
              <td className="py-2 pr-3">
                <span className="flex items-center gap-2.5">
                  <Avatar name={nameOf(r.id)} seed={r.id} size={26} />
                  <span className="max-w-40 truncate font-medium">{nameOf(r.id)}</span>
                </span>
              </td>
              {[format.number(r.assigned), format.number(r.closed), format.number(r.out), duration(r.first.avgMs), duration(r.next.avgMs)].map((v, i) => (
                <td key={i} className="num px-3 text-right">
                  {v}
                </td>
              ))}
              <td className="px-3">
                <GoalMeter value={r.first.compliance} target={target} />
              </td>
              <td className="num px-3 text-right">{format.number(r.won)}</td>
              <td className="num py-2 pl-3 text-right">{format.money(r.value)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export default function AnalyticsPage() {
  const { tenant, me, teams, format, api, memberOf, teamOf } = useWorkspace();
  const today = dateKey(useNow(60_000), tenant.timezone);
  const [range, setRange] = useState('30');
  const [own, setOwn] = useState({ from: addDays(today, -29), to: today });
  const [teamId, setTeam] = useState('');
  const [metric, setMetric] = useState<Metric>('leads');
  const [who, setWho] = useState<'asesores' | 'equipos'>('asesores');
  const [state, setState] = useState<{ key: string; data: { current: Report; previous: Report } | null; error: string | null }>({ key: '', data: null, error: null });
  const [attempt, setAttempt] = useState(0);
  const { run, pending } = useAction();

  const from = range === 'propio' ? own.from : range === 'hoy' ? today : range === 'mes' ? `${today.slice(0, 8)}01` : addDays(today, 1 - Number(range));
  const to = range === 'propio' ? own.to : today;
  const valid = Boolean(from && to) && from <= to;
  const key = `from=${from}&to=${to}&teamId=${teamId}`;
  useEffect(() => {
    if (!valid) return;
    let active = true;
    api
      .send<{ current: Report; previous: Report }>('GET', `reportes?${key}`)
      .then((data) => active && setState({ key, data, error: null }))
      .catch((e) => active && setState((s) => ({ ...s, key, error: errorText(e) })));
    return () => {
      active = false;
    };
  }, [api, key, valid, attempt]);

  const mine = teamsInReports(me);
  const myTeams = mine ? teams.filter((t) => mine.includes(t.id)) : teams;
  const loading = state.key !== key && valid;
  const r = state.data?.current;
  const p = state.data?.previous;
  const day = (k: string) => format.keyLabel(k);
  const hour = (h: number) => `${h % 12 === 0 ? 12 : h % 12} ${h < 12 ? 'a. m.' : 'p. m.'}`;
  const target = Math.min(...(teamId ? teams.filter((t) => t.id === teamId) : myTeams).map((t) => t.sla.targetPct), 100);

  const path = tenant.stages.filter((s) => s.kind !== 'perdida');
  const reached = (id: string) => r?.stages.find((s) => s.id === id)?.count ?? 0;
  const firstCount = path[0] ? reached(path[0].id) : 0;
  const money = metric === 'value';
  const show = (v: number) => (money ? format.money(v) : format.number(v));
  const days = r ? daysBetween(r.from, r.to) : 0;
  const compact = (v: number) => (v >= 10_000 ? `${format.number(v / 1000)}K` : format.number(v));

  return (
    <Page
      title="Analítica"
      actions={
        <Button size="sm" icon={Download} loading={pending} disabled={!valid} onClick={() => void run(() => api.download(`reportes/exportar?${key}`), 'Archivo descargado')}>
          Exportar
        </Button>
      }
      toolbar={
        <div className="flex flex-wrap items-center gap-2">
          <Select aria-label="Periodo" className="!h-9 !w-auto" value={range} onChange={(e) => setRange(e.target.value)} options={RANGES} />
          {range === 'propio' && (
            <>
              <Field label="Desde" hideLabel>
                {(f) => <Input {...f} type="date" className="!h-9" max={own.to} value={own.from} onChange={(e) => setOwn({ ...own, from: e.target.value })} />}
              </Field>
              <Field label="Hasta" hideLabel>
                {(f) => <Input {...f} type="date" className="!h-9" min={own.from} max={today} value={own.to} onChange={(e) => setOwn({ ...own, to: e.target.value })} />}
              </Field>
            </>
          )}
          {myTeams.length > 1 && <Select aria-label="Equipo" className="!h-9 !w-auto" placeholder="Todos los equipos" value={teamId} onChange={(e) => setTeam(e.target.value)} options={myTeams.map((t) => ({ value: t.id, label: t.name }))} />}
          {p && (
            <span className="text-xs text-ink-3">
              Comparado con {day(p.from)} – {day(p.to)}
            </span>
          )}
        </div>
      }
    >
      {!valid && <Notice tone="aviso">Elegí una fecha de inicio anterior a la final.</Notice>}
      {state.error && state.key === key ? (
        <ErrorState message={state.error} onRetry={() => setAttempt((n) => n + 1)} />
      ) : !r || !p ? (
        <div className="grid gap-5 lg:grid-cols-2">
          <Skeleton className="h-28 lg:col-span-2" />
          <Skeleton className="h-72" />
          <Skeleton className="h-72" />
        </div>
      ) : (
        <div className={clsx('flex flex-col gap-5 transition-opacity', loading && 'opacity-50')} aria-busy={loading}>
          <div className="grid grid-cols-2 overflow-hidden rounded-2xl border border-line bg-panel md:grid-cols-3 xl:grid-cols-6">
            <Kpi label="Leads nuevos" value={format.number(r.totals.leads)} current={r.totals.leads} previous={p.totals.leads} />
            <Kpi label="Ventas" value={format.number(r.totals.won)} current={r.totals.won} previous={p.totals.won} />
            <Kpi label="Valor vendido" value={format.money(r.totals.value)} current={r.totals.value} previous={p.totals.value} />
            <Kpi label="Conversión" value={percent(r.totals.conversion, 1)} current={r.totals.conversion} previous={p.totals.conversion} hint="Ventas del periodo sobre los leads nuevos del periodo" />
            <Kpi label="Primera respuesta" value={duration(r.totals.first.avgMs)} current={r.totals.first.avgMs} previous={p.totals.first.avgMs} upIsGood={false} hint="Promedio en horario hábil" />
            <Kpi label="Cumple primera respuesta" value={percent(r.totals.first.compliance)} current={r.totals.first.compliance} previous={p.totals.first.compliance} hint={`Meta: ${target} %`} />
          </div>

          {days > 1 && (
            <ChartCard
              title={`${METRICS[metric]} por día`}
              action={<Segmented label="Qué mostrar" value={metric} onChange={setMetric} options={Object.entries(METRICS).map(([value, label]) => ({ value: value as Metric, label }))} />}
              table={{
                headers: ['Día', METRICS[metric], 'Día anterior', 'Periodo anterior'],
                rows: r.series.map((s, i) => [day(s.date), show(s[metric]), p.series[i] ? day(p.series[i].date) : '—', show(p.series[i]?.[metric] ?? 0)]),
              }}
            >
              <TrendChart
                label={METRICS[metric]}
                days={r.series.map((s) => day(s.date))}
                previousDays={p.series.map((s) => day(s.date))}
                current={r.series.map((s) => s[metric])}
                previous={p.series.map((s) => s[metric])}
                format={show}
                axis={compact}
              />
            </ChartCard>
          )}

          <div className="grid items-start gap-5 lg:grid-cols-2">
            <ChartCard
              title="Embudo"
              description="Leads que llegaron a cada etapa en el periodo"
              table={{
                headers: ['Etapa', 'Leads', 'De la etapa anterior', 'Del total'],
                rows: path.map((s, i) => [
                  s.name,
                  reached(s.id),
                  i === 0 ? '—' : percent(reached(path[i - 1]!.id) > 0 ? pct(reached(s.id), reached(path[i - 1]!.id)) : null),
                  percent(firstCount > 0 ? pct(reached(s.id), firstCount) : null),
                ]),
              }}
            >
              <RankBars
                format={format.number}
                rows={path.map((s, i) => {
                  const before = i > 0 ? reached(path[i - 1]!.id) : 0;
                  return { id: s.id, label: s.name, value: reached(s.id), detail: i > 0 && before > 0 ? `${format.number(pct(reached(s.id), before))} % de la etapa anterior` : undefined };
                })}
              />
            </ChartCard>
            <ChartCard
              title="De dónde llegan"
              description="Leads nuevos por fuente"
              table={{
                headers: ['Fuente', 'Leads', 'Ventas', 'Conversión', 'Valor'],
                rows: r.sources.map((s) => [SOURCE_LABEL[s.id as LeadSource] ?? s.id, s.leads, s.won, percent(s.leads > 0 ? pct(s.won, s.leads) : null), format.money(s.value)]),
              }}
            >
              {r.sources.length === 0 ? (
                <p className="text-sm text-ink-3">Sin leads nuevos en este periodo.</p>
              ) : (
                <RankBars format={format.number} rows={r.sources.map((s) => ({ id: s.id, label: SOURCE_LABEL[s.id as LeadSource] ?? s.id, value: s.leads, detail: s.won > 0 ? `${s.won === 1 ? '1 venta' : `${s.won} ventas`}, ${format.money(s.value)}` : undefined }))} />
              )}
            </ChartCard>
          </div>

          <Section title="Anuncios" description="Leads que llegaron tocando un anuncio de clic a WhatsApp">
            {r.ads.length === 0 ? (
              <p className="text-sm text-ink-3">Ningún lead llegó por anuncio en este periodo.</p>
            ) : (
              <div className="scroll-thin overflow-x-auto">
                <table className="w-full min-w-[36rem] text-[0.8125rem]">
                  <thead className="text-xs text-ink-3">
                    <tr className="border-b border-line">
                      <th scope="col" className="py-2 pr-3 text-left font-medium">
                        Anuncio
                      </th>
                      {['Leads', 'Ventas', 'Conversión', 'Valor'].map((h) => (
                        <th key={h} scope="col" className="px-3 py-2 text-right font-medium last:pr-0">
                          {h}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {r.ads.map((a) => (
                      <tr key={a.id} className="border-b border-line last:border-0">
                        <td className="max-w-72 py-2 pr-3">
                          <span className="block truncate font-medium">{a.title}</span>
                          {a.campaign && <span className="block truncate text-xs text-ink-3">{a.campaign}</span>}
                        </td>
                        <td className="num px-3 text-right">{format.number(a.leads)}</td>
                        <td className="num px-3 text-right">{format.number(a.won)}</td>
                        <td className="num px-3 text-right">{percent(a.leads > 0 ? pct(a.won, a.leads) : null)}</td>
                        <td className="num pl-3 text-right">{format.money(a.value)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Section>

          <div className="grid items-start gap-5 xl:grid-cols-[1fr_24rem]">
            <ChartCard
              title="Cuándo escriben"
              description="Mensajes recibidos por día de la semana y hora"
              table={{
                headers: ['Hora', ...WEEK.map((d) => d.short)],
                rows: Array.from({ length: 24 }, (_, h) => [hour(h), ...WEEK.map((d) => r.heatmap[d.value]![h]!)]),
              }}
            >
              <HeatMap
                rows={WEEK.map((d) => r.heatmap[d.value]!)}
                days={WEEK.map((d) => d.short)}
                hourLabel={hour}
                unit={(n) => (n === 1 ? '1 mensaje' : `${format.number(n)} mensajes`)}
              />
            </ChartCard>
            <Section title="Nivel de servicio" description="En horario hábil del equipo">
              <dl className="flex flex-col gap-5">
                {(
                  [
                    ['Primera respuesta', r.totals.first],
                    ['Respuestas siguientes', r.totals.next],
                    ['Resolución', r.totals.resolution],
                  ] as const
                ).map(([label, t]) => (
                  <div key={label}>
                    <dt className="flex items-baseline justify-between text-[0.8125rem]">
                      <span>{label}</span>
                      <span className="font-semibold">{duration(t.avgMs)}</span>
                    </dt>
                    <dd className="mt-1.5">
                      <GoalMeter value={t.compliance} target={target} />
                      <span className="mt-1 block text-xs text-ink-3">{t.cases === 1 ? '1 caso' : `${format.number(t.cases)} casos`}</span>
                    </dd>
                  </div>
                ))}
              </dl>
            </Section>
          </div>

          <Section
            title="Rendimiento"
            description="Tiempos en horario hábil"
            action={<Segmented label="Agrupar" value={who} onChange={setWho} options={[{ value: 'asesores', label: 'Asesores' }, { value: 'equipos', label: 'Equipos' }]} />}
          >
            {who === 'asesores' ? (
              <People rows={r.agents} target={target} nameOf={(id) => memberOf(id)?.name ?? 'Cuenta eliminada'} />
            ) : (
              <People rows={r.teams} target={target} nameOf={(id) => teamOf(id)?.name ?? 'Equipo eliminado'} />
            )}
          </Section>

          <div className="grid items-start gap-5 lg:grid-cols-2">
            <ChartCard title="Por qué se pierden" table={{ headers: ['Motivo', 'Leads'], rows: r.lost.map((l) => [l.reason, l.count]) }}>
              {r.lost.length === 0 ? <p className="text-sm text-ink-3">No se perdió ningún lead en este periodo.</p> : <RankBars format={format.number} rows={r.lost.map((l) => ({ id: l.reason, label: l.reason, value: l.count }))} />}
            </ChartCard>
            <Section title="Campañas" description="Resultados de lo enviado en el periodo">
              <dl className="grid grid-cols-2 gap-4 sm:grid-cols-3">
                {[
                  ['Enviados', format.number(r.campaigns.totals.enviados)],
                  ['Entregados', format.number(r.campaigns.totals.entregados)],
                  ['Leídos', format.number(r.campaigns.totals.leidos)],
                  ['Respondieron', format.number(r.campaigns.totals.respondidos)],
                  ['Compraron', format.number(r.campaigns.totals.convertidos)],
                  ['Bajas', format.number(r.campaigns.totals.bajas)],
                  ['Ventas', format.money(r.campaigns.totals.ingresos)],
                  ['Costo estimado', `US$ ${format.number(r.campaigns.totals.costo, 2)}`],
                ].map(([label, value]) => (
                  <div key={label}>
                    <dt className="text-xs text-ink-3">{label}</dt>
                    <dd className="mt-0.5 text-lg font-semibold">{value}</dd>
                  </div>
                ))}
              </dl>
            </Section>
          </div>

          {r.campaigns.rows.length > 0 && (
            <Section title="Cada campaña" description="Los porcentajes son sobre lo entregado">
              <DataTable
                caption="Resultados por campaña"
                headers={['Campaña', 'Entregados', 'Leídos', 'Respondieron', 'Compraron', 'Ventas', 'Costo estimado']}
                rows={r.campaigns.rows.map((c) => [
                  c.name,
                  format.number(c.entregados),
                  percent(pct(c.leidos, c.entregados)),
                  percent(pct(c.respondidos, c.entregados)),
                  format.number(c.convertidos),
                  format.money(c.ingresos),
                  `US$ ${format.number(c.costo, 2)}`,
                ])}
              />
            </Section>
          )}
        </div>
      )}
    </Page>
  );
}
