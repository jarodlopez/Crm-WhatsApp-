'use client';

import clsx from 'clsx';
import { ChartLine, TableProperties } from 'lucide-react';
import { useEffect, useRef, useState, type KeyboardEvent, type PointerEvent, type ReactNode } from 'react';
import { Section } from '@/components/shell/page';
import { IconButton } from '@/components/ui/button';

/** Gráficos en SVG y HTML propios. Cada uno tiene su tabla equivalente. */

function useWidth() {
  const ref = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  useEffect(() => {
    if (!ref.current) return;
    const observer = new ResizeObserver(([entry]) => setWidth(Math.round(entry!.contentRect.width)));
    observer.observe(ref.current);
    return () => observer.disconnect();
  }, []);
  return [ref, width] as const;
}

/** Marcas redondas: 0, 5, 10… Nunca fracciones en conteos. */
export function ticksFor(max: number, count = 4): number[] {
  if (max <= 0) return [0, 1];
  const rough = max / count;
  const power = 10 ** Math.floor(Math.log10(rough));
  const step = Math.max(1, ([1, 2, 5, 10].find((m) => m * power >= rough) ?? 10) * power);
  const top = Math.ceil(max / step) * step;
  return Array.from({ length: Math.round(top / step) + 1 }, (_, i) => i * step);
}

export interface TableData {
  headers: string[];
  rows: (string | number)[][];
}

export function DataTable({ headers, rows, caption }: TableData & { caption: string }) {
  return (
    <div className="scroll-thin max-h-80 overflow-auto">
      <table className="w-full text-[0.8125rem]">
        <caption className="sr-only">{caption}</caption>
        <thead className="sticky top-0 bg-panel text-xs text-ink-3">
          <tr className="border-b border-line">
            {headers.map((h, i) => (
              <th key={h} scope="col" className={clsx('px-2 py-2 font-medium whitespace-nowrap first:pl-0 last:pr-0', i > 0 ? 'text-right' : 'text-left')}>
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((r, i) => (
            <tr key={i} className="border-b border-line last:border-0">
              {r.map((cell, n) => (
                <td key={n} className={clsx('px-2 py-1.5 first:pl-0 last:pr-0', n > 0 && 'num text-right')}>
                  {cell}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** Tarjeta con el gráfico y un botón para verlo como tabla */
export function ChartCard({ title, description, table, action, children }: { title: string; description?: string; table: TableData; action?: ReactNode; children: ReactNode }) {
  const [asTable, setAsTable] = useState(false);
  return (
    <Section
      title={title}
      description={description}
      action={
        <div className="flex items-center gap-2">
          {action}
          <IconButton label={asTable ? 'Ver gráfico' : 'Ver como tabla'} icon={asTable ? ChartLine : TableProperties} size="sm" onClick={() => setAsTable(!asTable)} />
        </div>
      }
    >
      {asTable ? <DataTable caption={title} {...table} /> : children}
    </Section>
  );
}

function Tip({ x, y, width, children }: { x: number; y: number; width: number; children: ReactNode }) {
  const right = x > width / 2;
  return (
    <div
      role="status"
      className="pointer-events-none absolute z-10 w-max max-w-52 rounded-lg border border-line-strong bg-raised px-3 py-2 text-xs shadow-pop"
      style={{ top: Math.max(0, y), ...(right ? { right: width - x + 12 } : { left: x + 12 }) }}
    >
      {children}
    </div>
  );
}

const Key = ({ color }: { color: string }) => <span aria-hidden className="h-0.5 w-3.5 shrink-0 rounded-full" style={{ background: color }} />;

const HEIGHT = 220;
const PAD = { top: 12, right: 14, bottom: 26, left: 44 };

/** El periodo elegido contra el anterior, día a día y en un solo eje */
export function TrendChart({
  label,
  days,
  previousDays,
  current,
  previous,
  format,
  axis,
}: {
  label: string;
  days: string[];
  previousDays: string[];
  current: number[];
  previous: number[];
  format: (value: number) => string;
  axis: (value: number) => string;
}) {
  const [box, width] = useWidth();
  const [at, setAt] = useState<number | null>(null);
  const n = current.length;
  const ticks = ticksFor(Math.max(...current, ...previous, 0));
  const top = ticks.at(-1)!;
  const w = Math.max(0, width - PAD.left - PAD.right);
  const h = HEIGHT - PAD.top - PAD.bottom;
  const x = (i: number) => PAD.left + (n > 1 ? (i / (n - 1)) * w : w / 2);
  const y = (v: number) => PAD.top + h - (v / top) * h;
  const path = (values: number[]) => values.map((v, i) => `${i === 0 ? 'M' : 'L'}${x(i).toFixed(1)} ${y(v).toFixed(1)}`).join('');
  const every = Math.max(1, Math.ceil(n / Math.max(2, Math.floor(w / 72))));

  const move = (e: PointerEvent<SVGSVGElement>) => {
    const left = e.clientX - e.currentTarget.getBoundingClientRect().left;
    setAt(Math.min(n - 1, Math.max(0, Math.round(((left - PAD.left) / w) * (n - 1)))));
  };
  const keys = (e: KeyboardEvent) => {
    const step = { ArrowLeft: -1, ArrowRight: 1 }[e.key];
    if (!step) return;
    e.preventDefault();
    setAt((v) => Math.min(n - 1, Math.max(0, (v ?? (step > 0 ? -1 : n)) + step)));
  };

  return (
    <div>
      <div className="mb-2 flex flex-wrap gap-4 text-xs text-ink-2">
        <span className="flex items-center gap-2">
          <Key color="var(--chart-1)" /> Este periodo
        </span>
        <span className="flex items-center gap-2">
          <Key color="var(--chart-muted)" /> Periodo anterior
        </span>
      </div>
      <div ref={box} className="relative" style={{ height: HEIGHT }}>
        {width > 0 && (
          <svg
            width={width}
            height={HEIGHT}
            role="img"
            aria-label={`${label} por día, con el periodo anterior. Usá las flechas para recorrer los días`}
            tabIndex={0}
            onPointerMove={move}
            onPointerLeave={() => setAt(null)}
            onKeyDown={keys}
            onFocus={() => setAt((v) => v ?? n - 1)}
            onBlur={() => setAt(null)}
            className="touch-pan-y"
          >
            {ticks.map((t) => (
              <g key={t}>
                <line x1={PAD.left} x2={width - PAD.right} y1={y(t)} y2={y(t)} stroke="var(--line)" />
                <text x={PAD.left - 8} y={y(t)} dy="0.32em" textAnchor="end" className="num fill-ink-3 text-[0.6875rem]">
                  {axis(t)}
                </text>
              </g>
            ))}
            {days.map((d, i) =>
              i % every === 0 ? (
                <text key={d} x={x(i)} y={HEIGHT - 8} textAnchor={i === 0 ? 'start' : i === n - 1 ? 'end' : 'middle'} className="fill-ink-3 text-[0.6875rem]">
                  {d}
                </text>
              ) : null,
            )}
            <path d={path(previous)} fill="none" stroke="var(--chart-muted)" strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" />
            <path d={`${path(current)}L${x(n - 1)} ${y(0)}L${x(0)} ${y(0)}Z`} fill="var(--chart-1)" opacity={0.1} />
            <path d={path(current)} fill="none" stroke="var(--chart-1)" strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" />
            {at === null ? (
              <circle cx={x(n - 1)} cy={y(current[n - 1]!)} r={4} fill="var(--chart-1)" stroke="var(--panel)" strokeWidth={2} />
            ) : (
              <>
                <line x1={x(at)} x2={x(at)} y1={PAD.top} y2={PAD.top + h} stroke="var(--line-strong)" />
                <circle cx={x(at)} cy={y(previous[at] ?? 0)} r={4} fill="var(--chart-muted)" stroke="var(--panel)" strokeWidth={2} />
                <circle cx={x(at)} cy={y(current[at]!)} r={4} fill="var(--chart-1)" stroke="var(--panel)" strokeWidth={2} />
              </>
            )}
          </svg>
        )}
        {at !== null && width > 0 && (
          <Tip x={x(at)} y={PAD.top} width={width}>
            <p className="flex items-center gap-2">
              <Key color="var(--chart-1)" />
              <strong className="num text-sm font-semibold">{format(current[at]!)}</strong>
              <span className="text-ink-3">{days[at]}</span>
            </p>
            <p className="mt-1 flex items-center gap-2">
              <Key color="var(--chart-muted)" />
              <strong className="num text-sm font-semibold">{format(previous[at] ?? 0)}</strong>
              <span className="text-ink-3">{previousDays[at]}</span>
            </p>
          </Tip>
        )}
      </div>
    </div>
  );
}

/** Barras ordenadas con el valor en la punta. La fila completa es la zona activa. */
export function RankBars({ rows, format }: { rows: { id: string; label: string; value: number; detail?: string }[]; format: (value: number) => string }) {
  const max = Math.max(1, ...rows.map((r) => r.value));
  return (
    <ul className="flex flex-col gap-0.5">
      {rows.map((r) => (
        <li key={r.id} className="-mx-2 rounded-lg px-2 py-1.5 transition-colors hover:bg-hover">
          <div className="flex items-baseline justify-between gap-3 text-[0.8125rem]">
            <span className="min-w-0 truncate" title={r.label}>
              {r.label}
            </span>
            {r.detail && <span className="shrink-0 text-xs text-ink-3">{r.detail}</span>}
          </div>
          <div className="mt-1 flex items-center gap-2">
            <span className="block h-2.5 rounded-r bg-[var(--chart-1)]" style={{ width: `calc((100% - 3.5rem) * ${r.value / max})`, minWidth: r.value > 0 ? 3 : 0 }} />
            <span className="num text-xs font-medium">{format(r.value)}</span>
          </div>
        </li>
      ))}
    </ul>
  );
}

const STEPS = [0, 18, 36, 56, 78, 100];
const shade = (level: number) => `color-mix(in oklab, var(--chart-1) ${STEPS[level]}%, var(--raised))`;

/** Mensajes por día de la semana y hora: un solo tono, más color es más volumen */
export function HeatMap({ rows, days, hourLabel, unit }: { rows: number[][]; days: string[]; hourLabel: (hour: number) => string; unit: (n: number) => string }) {
  const [box, width] = useWidth();
  const [at, setAt] = useState<{ d: number; h: number } | null>(null);
  const max = Math.max(1, ...rows.flat());
  const level = (v: number) => (v === 0 ? 0 : Math.min(STEPS.length - 1, Math.max(1, Math.ceil((v / max) * (STEPS.length - 1)))));
  const LEFT = 34;
  const cell = Math.max(0, (width - LEFT) / 24);
  const tall = Math.min(30, Math.max(18, cell));

  const move = (e: PointerEvent<HTMLDivElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    const h = Math.floor((e.clientX - r.left - LEFT) / cell);
    const d = Math.floor((e.clientY - r.top) / tall);
    setAt(h >= 0 && h < 24 && d >= 0 && d < 7 ? { d, h } : null);
  };
  const keys = (e: KeyboardEvent) => {
    const step = { ArrowLeft: [0, -1], ArrowRight: [0, 1], ArrowUp: [-1, 0], ArrowDown: [1, 0] }[e.key];
    if (!step) return;
    e.preventDefault();
    setAt((v) => ({ d: Math.min(6, Math.max(0, (v?.d ?? 0) + step[0]!)), h: Math.min(23, Math.max(0, (v?.h ?? 8) + step[1]!)) }));
  };

  return (
    <div>
      <div
        ref={box}
        className="relative"
        tabIndex={0}
        role="img"
        aria-label="Mensajes recibidos por día de la semana y hora. Usá las flechas para recorrerlo"
        onPointerMove={move}
        onPointerLeave={() => setAt(null)}
        onKeyDown={keys}
        onFocus={() => setAt((v) => v ?? { d: 0, h: 9 })}
        onBlur={() => setAt(null)}
        style={{ height: width > 0 ? tall * 7 + 20 : 200 }}
      >
        {width > 0 && (
          <>
            {rows.map((row, d) => (
              <div key={d}>
                <span className="absolute left-0 text-[0.6875rem] text-ink-3" style={{ top: d * tall, lineHeight: `${tall - 2}px` }}>
                  {days[d]}
                </span>
                {row.map((v, h) => (
                  <span
                    key={h}
                    className={clsx('absolute rounded-[3px]', at?.d === d && at.h === h && 'outline-2 outline-ink')}
                    style={{ left: LEFT + h * cell, top: d * tall, width: Math.max(1, cell - 2), height: tall - 2, background: shade(level(v)) }}
                  />
                ))}
              </div>
            ))}
            {[0, 6, 12, 18].map((h) => (
              <span key={h} className="num absolute text-[0.6875rem] text-ink-3" style={{ left: LEFT + h * cell, top: tall * 7 + 2 }}>
                {hourLabel(h)}
              </span>
            ))}
          </>
        )}
        {at && (
          <Tip x={LEFT + (at.h + 0.5) * cell} y={at.d * tall - 8} width={width}>
            <strong className="num text-sm font-semibold">{unit(rows[at.d]![at.h]!)}</strong>
            <p className="text-ink-3">
              {days[at.d]}, {hourLabel(at.h)}
            </p>
          </Tip>
        )}
      </div>
      <p className="mt-3 flex items-center gap-1.5 text-xs text-ink-3">
        Menos
        {STEPS.map((_, i) => (
          <span key={i} aria-hidden className="size-3 rounded-[3px]" style={{ background: shade(i) }} />
        ))}
        Más, hasta {unit(max)}
      </p>
    </div>
  );
}

/** Porcentaje dentro de la meta, con el color de su estado y el número al lado */
export function GoalMeter({ value, target }: { value: number | null; target: number }) {
  if (value === null) return <span className="text-xs text-ink-3">Sin metas medidas</span>;
  const tone = value >= target ? 'var(--ok)' : value >= target - 15 ? 'var(--warn)' : 'var(--bad)';
  return (
    <span className="flex items-center gap-2.5">
      <span className="relative h-2 min-w-16 flex-1 overflow-hidden rounded-full" style={{ background: `color-mix(in oklab, ${tone} 20%, var(--panel))` }}>
        <span className="absolute inset-y-0 left-0 rounded-full" style={{ width: `${value}%`, background: tone }} />
      </span>
      <span className="num w-10 text-right text-[0.8125rem] font-medium">{Math.round(value)} %</span>
    </span>
  );
}
