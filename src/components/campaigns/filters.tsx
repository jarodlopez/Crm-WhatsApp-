'use client';

import clsx from 'clsx';
import { useEffect, useState } from 'react';
import { errorText } from '@/client/api';
import { useWorkspace } from '@/client/session';
import { Notice, Spinner } from '@/components/ui/feedback';
import { Field, Input } from '@/components/ui/form';
import { SOURCE_LABEL } from '@/shared/labels';
import { addDays, dateKey, zonedToUtc } from '@/shared/time';
import { LEAD_SOURCES, type SegmentFilters } from '@/shared/types';

/** Varias opciones a la vez, siempre a la vista */
export function ToggleChips<T extends string>({
  label,
  options,
  value,
  onChange,
}: {
  label: string;
  options: { value: T; label: string }[];
  value: T[];
  onChange: (value: T[]) => void;
}) {
  return (
    <fieldset>
      <legend className="mb-1.5 text-[0.8125rem] font-medium text-ink-2">{label}</legend>
      <div className="flex flex-wrap gap-1.5">
        {options.map((o) => {
          const on = value.includes(o.value);
          return (
            <button
              key={o.value}
              type="button"
              aria-pressed={on}
              onClick={() => onChange(on ? value.filter((v) => v !== o.value) : [...value, o.value])}
              className={clsx(
                'rounded-full border px-3 py-1 text-[0.8125rem] transition-colors',
                on ? 'border-lime-text bg-lime-soft text-lime-text' : 'border-line text-ink-2 hover:bg-hover hover:text-ink',
              )}
            >
              {o.label}
            </button>
          );
        })}
        {options.length === 0 && <span className="text-[0.8125rem] text-ink-3">No hay opciones todavía</span>}
      </div>
    </fieldset>
  );
}

const number = (text: string) => (text.trim() === '' || Number.isNaN(Number(text)) ? null : Math.max(0, Number(text)));

export function FilterEditor({ value, onChange }: { value: SegmentFilters; onChange: (value: SegmentFilters) => void }) {
  const { tenant, teams, members } = useWorkspace();
  const set = (change: Partial<SegmentFilters>) => onChange({ ...value, ...change });
  const [cities, setCities] = useState(value.cities.join(', '));
  const toDay = (ts: number | null) => (ts === null ? '' : dateKey(ts, tenant.timezone));

  return (
    <div className="flex flex-col gap-4">
      <ToggleChips label="Etapa" options={tenant.stages.map((s) => ({ value: s.id, label: s.name }))} value={value.stageIds} onChange={(stageIds) => set({ stageIds })} />
      <ToggleChips label="Etiquetas" options={tenant.tags.map((t) => ({ value: t.id, label: t.name }))} value={value.tagIds} onChange={(tagIds) => set({ tagIds })} />
      <ToggleChips label="Origen" options={LEAD_SOURCES.map((s) => ({ value: s, label: SOURCE_LABEL[s] }))} value={value.sources} onChange={(sources) => set({ sources })} />
      {teams.length > 1 && <ToggleChips label="Equipo" options={teams.map((t) => ({ value: t.id, label: t.name }))} value={value.teamIds} onChange={(teamIds) => set({ teamIds })} />}
      <ToggleChips
        label="Responsable"
        options={members.filter((m) => m.role !== 'lectura').map((m) => ({ value: m.id, label: m.name }))}
        value={value.ownerIds}
        onChange={(ownerIds) => set({ ownerIds })}
      />
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Ciudades" hint="Separalas con coma">
          {(p) => (
            <Input
              {...p}
              value={cities}
              onChange={(e) => {
                setCities(e.target.value);
                set({ cities: e.target.value.split(',').map((c) => c.trim()).filter(Boolean) });
              }}
              placeholder="Managua, Masaya"
            />
          )}
        </Field>
        <Field label="El interés contiene">
          {(p) => <Input {...p} value={value.interestContains} onChange={(e) => set({ interestContains: e.target.value })} placeholder={tenant.catalog[0]?.name} />}
        </Field>
        <Field label="Creado desde">
          {(p) => <Input {...p} type="date" value={toDay(value.createdFrom)} onChange={(e) => set({ createdFrom: e.target.value ? zonedToUtc(e.target.value, 0, 0, tenant.timezone) : null })} />}
        </Field>
        <Field label="Creado hasta">
          {(p) => (
            <Input
              {...p}
              type="date"
              value={toDay(value.createdTo)}
              onChange={(e) => set({ createdTo: e.target.value ? zonedToUtc(addDays(e.target.value, 1), 0, 0, tenant.timezone) - 1 : null })}
            />
          )}
        </Field>
        <Field label="Sin actividad hace (días)">
          {(p) => <Input {...p} type="number" min={1} value={value.inactiveDays ?? ''} onChange={(e) => set({ inactiveDays: number(e.target.value) || null })} />}
        </Field>
        <div className="grid grid-cols-2 gap-2">
          <Field label="Valor mínimo">
            {(p) => <Input {...p} type="number" min={0} value={value.valueMin ?? ''} onChange={(e) => set({ valueMin: number(e.target.value) })} />}
          </Field>
          <Field label="Valor máximo">
            {(p) => <Input {...p} type="number" min={0} value={value.valueMax ?? ''} onChange={(e) => set({ valueMax: number(e.target.value) })} />}
          </Field>
        </div>
      </div>
    </div>
  );
}

export interface Preview {
  matched: number;
  eligible: number;
  sinConsentimiento: number;
  sinTelefono: number;
  sample: { id: string; name: string }[];
  cost: { marketing: number; utilidad: number };
}

/** A cuántas personas llega de verdad, contando solo a quienes aceptaron. */
export function usePreview(filters: SegmentFilters) {
  const { api } = useWorkspace();
  const key = JSON.stringify(filters);
  const [state, setState] = useState<{ key: string; preview: Preview | null; error: string | null }>({ key: '', preview: null, error: null });
  useEffect(() => {
    let active = true;
    const timer = setTimeout(() => {
      api
        .send<Preview>('POST', 'segmentos/vista', { filters: JSON.parse(key) })
        .then((preview) => active && setState({ key, preview, error: null }))
        .catch((e) => active && setState({ key, preview: null, error: errorText(e) }));
    }, 500);
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [api, key]);
  return { preview: state.preview, error: state.key === key ? state.error : null, loading: state.key !== key };
}

export function AudienceSummary({ state }: { state: ReturnType<typeof usePreview> }) {
  const { preview, error, loading } = state;
  if (error) return <Notice tone="error">{error}</Notice>;
  if (!preview) return <Spinner label="Contando personas" />;
  return (
    <div className={clsx('rounded-xl border border-line bg-raised p-4 transition-opacity', loading && 'opacity-60')}>
      <p className="text-sm">
        <span className="num text-2xl font-semibold text-lime-text">{preview.eligible}</span> {preview.eligible === 1 ? 'persona recibirá' : 'personas recibirán'} el mensaje
      </p>
      <p className="mt-1 text-xs text-ink-3">
        Cumplen los filtros {preview.matched}. Quedan fuera {preview.sinConsentimiento} sin consentimiento
        {preview.sinTelefono > 0 && ` y ${preview.sinTelefono} sin teléfono`}.
      </p>
      {preview.sample.length > 0 && <p className="mt-1 truncate text-xs text-ink-3">Por ejemplo: {preview.sample.map((s) => s.name).join(', ')}</p>}
    </div>
  );
}
