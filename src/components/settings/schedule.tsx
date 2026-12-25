'use client';

import { Copy, Plus, X } from 'lucide-react';
import { useState } from 'react';
import { newId } from '@/client/api';
import { useWorkspace } from '@/client/session';
import { Section } from '@/components/shell/page';
import { IconButton } from '@/components/ui/button';
import { Checkbox, Input, Switch } from '@/components/ui/form';
import { WEEKDAYS } from '@/shared/schedule';
import { dateKey } from '@/shared/time';
import type { Holiday, Interval, WeekSchedule } from '@/shared/types';
import { Rows, SaveBar, useDraft } from './draft';

const ORDER = [1, 2, 3, 4, 5, 6, 0];

export function ScheduleEditor({ value, onChange }: { value: WeekSchedule; onChange: (value: WeekSchedule) => void }) {
  const setDay = (day: number, spans: Interval[]) => onChange({ ...value, [String(day)]: spans });
  const copy = (day: number) => {
    const spans = value[String(day)] ?? [];
    onChange({ ...value, ...Object.fromEntries([1, 2, 3, 4, 5].map((d) => [String(d), spans.map((s) => ({ ...s }))])) });
  };
  return (
    <ul className="divide-y divide-line">
      {ORDER.map((day) => {
        const spans = value[String(day)] ?? [];
        const name = WEEKDAYS[day]!;
        return (
          <li key={day} className="flex flex-wrap items-start gap-x-4 gap-y-2 py-3 first:pt-0 last:pb-0">
            <div className="w-36 shrink-0">
              <Switch label={name} checked={spans.length > 0} onChange={(on) => setDay(day, on ? [{ start: '08:00', end: '17:00' }] : [])} />
            </div>
            <div className="flex min-w-0 flex-1 flex-col gap-2">
              {spans.length === 0 && <p className="py-2 text-[0.8125rem] text-ink-3">Cerrado</p>}
              {spans.map((s, i) => (
                <div key={i} className="flex flex-wrap items-center gap-2">
                  <Input type="time" aria-label={`${name}, abre`} className="!w-32" value={s.start} onChange={(e) => setDay(day, spans.map((x, n) => (n === i ? { ...x, start: e.target.value } : x)))} />
                  <span className="text-xs text-ink-3">a</span>
                  <Input
                    type="time"
                    aria-label={`${name}, cierra`}
                    className="!w-32"
                    value={s.end === '24:00' ? '00:00' : s.end}
                    onChange={(e) => setDay(day, spans.map((x, n) => (n === i ? { ...x, end: e.target.value === '00:00' ? '24:00' : e.target.value } : x)))}
                  />
                  {s.end < s.start && <span className="text-xs text-ink-3">del día siguiente</span>}
                  {spans.length > 1 && <IconButton label={`Quitar tramo de ${name}`} icon={X} size="sm" onClick={() => setDay(day, spans.filter((_, n) => n !== i))} />}
                </div>
              ))}
            </div>
            {spans.length > 0 && (
              <div className="flex gap-1">
                {spans.length < 4 && <IconButton label={`Agregar tramo el ${name.toLowerCase()}`} icon={Plus} size="sm" onClick={() => setDay(day, [...spans, { start: '18:00', end: '20:00' }])} />}
                <IconButton label={`Copiar el horario del ${name.toLowerCase()} de lunes a viernes`} icon={Copy} size="sm" onClick={() => copy(day)} />
              </div>
            )}
          </li>
        );
      })}
    </ul>
  );
}

export function ScheduleSettings() {
  const { tenant } = useWorkspace();
  const draft = useDraft('schedule', 'holidays');
  // Los feriados no traen ID: se les pone uno solo para editar la lista.
  const [holidays, setHolidays] = useState(() => draft.draft.holidays.map((h) => ({ ...h, id: newId() })));
  const change = (next: (Holiday & { id: string })[]) => {
    setHolidays(next);
    draft.set({ holidays: next.map(({ date, name, yearly }) => ({ date, name, yearly })) });
  };
  return (
    <div className="flex flex-col gap-5">
      <Section title="Horario de atención" description="Fuera de este horario los relojes de SLA se detienen. Cada persona puede tener el suyo.">
        <ScheduleEditor value={draft.draft.schedule} onChange={(schedule) => draft.set({ schedule })} />
      </Section>
      <Section title="Feriados" description="Esos días cuentan como cerrados">
        <Rows
          items={holidays}
          onChange={change}
          max={100}
          addLabel="Agregar feriado"
          empty="Sin feriados cargados."
          nameOf={(h) => h.name || 'feriado'}
          create={() => ({ id: newId(), date: dateKey(Date.now(), tenant.timezone), name: '', yearly: true })}
        >
          {(h, set) => (
            <div className="grid items-center gap-3 sm:grid-cols-[10rem_1fr_auto]">
              <Input type="date" aria-label="Fecha" value={h.date} onChange={(e) => set({ date: e.target.value })} />
              <Input aria-label="Nombre" placeholder="Nombre del feriado" maxLength={60} value={h.name} onChange={(e) => set({ name: e.target.value })} />
              <Checkbox label="Cada año" checked={h.yearly} onChange={(e) => set({ yearly: e.target.checked })} />
            </div>
          )}
        </Rows>
      </Section>
      <SaveBar
        draft={{
          ...draft,
          reset: () => {
            draft.reset();
            setHolidays(tenant.holidays.map((h) => ({ ...h, id: newId() })));
          },
        }}
      />
    </div>
  );
}
