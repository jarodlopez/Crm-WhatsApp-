'use client';

import clsx from 'clsx';
import { ArrowDown, ArrowUp, Plus, Trash2, X } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { useAction } from '@/client/action';
import { useWorkspace } from '@/client/session';
import { Button, IconButton } from '@/components/ui/button';
import { Notice } from '@/components/ui/feedback';
import { Field, Input } from '@/components/ui/form';
import { Popover } from '@/components/ui/overlay';
import { COLORS, colorVar, type ColorName } from '@/shared/colors';
import type { Tenant } from '@/shared/types';

const COLOR_LABEL: Record<ColorName, string> = {
  gris: 'Gris',
  lima: 'Lima',
  verde: 'Verde',
  cian: 'Cian',
  azul: 'Azul',
  violeta: 'Violeta',
  rosa: 'Rosa',
  rojo: 'Rojo',
  naranja: 'Naranja',
  ambar: 'Ámbar',
};

/** Compara sin contar espacios al borde ni el orden de las llaves. */
function plain(value: unknown): unknown {
  if (typeof value === 'string') return value.trim();
  if (Array.isArray(value)) return value.map(plain);
  if (value && typeof value === 'object') {
    return Object.fromEntries(
      Object.entries(value)
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([k, v]) => [k, plain(v)]),
    );
  }
  return value;
}
const same = (a: unknown, b: unknown) => JSON.stringify(plain(a)) === JSON.stringify(plain(b));

/** Borrador de una parte de los ajustes: nada cambia hasta guardar. */
export function useDraft<K extends keyof Tenant>(...keys: K[]) {
  const { tenant, api } = useWorkspace();
  const base = Object.fromEntries(keys.map((k) => [k, tenant[k]])) as Pick<Tenant, K>;
  const [draft, setDraft] = useState(base);
  const action = useAction({ quiet: true });
  return {
    draft,
    set: (change: Partial<Pick<Tenant, K>>) => setDraft((d) => ({ ...d, ...change })),
    dirty: !same(draft, base),
    reset: () => {
      setDraft(base);
      action.clear();
    },
    save: () => action.run(() => api.send('PATCH', 'ajustes', draft), 'Cambios guardados'),
    pending: action.pending,
    error: action.error,
    field: action.field,
  };
}

export function SaveBar({ draft }: { draft: { dirty: boolean; reset: () => void; save: () => Promise<boolean>; pending: boolean; error: Error | null } }) {
  if (!draft.dirty && !draft.error) return null;
  return (
    <div className="sticky bottom-0 z-10 -mx-1 flex flex-col gap-2 pb-1">
      {draft.error && <Notice tone="error">{draft.error.message}</Notice>}
      {draft.dirty && (
        <div className="flex items-center gap-2 rounded-xl border border-line-strong bg-raised px-4 py-2.5 shadow-pop">
          <p className="min-w-0 flex-1 truncate text-[0.8125rem]">Hay cambios sin guardar</p>
          <Button size="sm" variant="ghost" onClick={draft.reset}>
            Descartar
          </Button>
          <Button size="sm" variant="primary" loading={draft.pending} onClick={() => void draft.save()}>
            Guardar
          </Button>
        </div>
      )}
    </div>
  );
}

/** Lista corta de textos: se agrega con Enter o coma */
export function TextList({ label, hint, value, onChange, max, placeholder }: { label: string; hint?: ReactNode; value: string[]; onChange: (value: string[]) => void; max: number; placeholder?: string }) {
  const [text, setText] = useState('');
  const add = () => {
    const extra = text
      .split(',')
      .map((t) => t.trim())
      .filter((t) => t && !value.some((v) => v.toLowerCase() === t.toLowerCase()));
    if (extra.length > 0) onChange([...value, ...extra].slice(0, max));
    setText('');
  };
  return (
    <Field label={label} hint={hint}>
      {(p) => (
        <div>
          <div className="flex gap-2">
            <Input
              {...p}
              value={text}
              placeholder={placeholder}
              disabled={value.length >= max}
              onChange={(e) => setText(e.target.value)}
              onKeyDown={(e) => {
                if (e.key !== 'Enter' && e.key !== ',') return;
                e.preventDefault();
                add();
              }}
              onBlur={add}
            />
            <Button icon={Plus} onClick={add} disabled={text.trim() === ''}>
              Agregar
            </Button>
          </div>
          {value.length > 0 && (
            <ul className="mt-2 flex flex-wrap gap-1.5">
              {value.map((v) => (
                <li key={v} className="flex items-center gap-1 rounded-full border border-line bg-raised py-1 pr-1 pl-3 text-[0.8125rem]">
                  {v}
                  <button type="button" aria-label={`Quitar ${v}`} onClick={() => onChange(value.filter((x) => x !== v))} className="tap rounded-full p-1 text-ink-3 hover:bg-hover hover:text-ink">
                    <X aria-hidden className="size-3" />
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </Field>
  );
}

export function ColorPicker({ value, onChange, label }: { value: string; onChange: (value: string) => void; label: string }) {
  const [open, setOpen] = useState(false);
  return (
    <Popover
      open={open}
      onOpenChange={setOpen}
      align="start"
      trigger={
        <button type="button" aria-label={`${label}: ${COLOR_LABEL[value as ColorName] ?? 'Gris'}`} className="grid size-10 shrink-0 place-items-center rounded-lg border border-line-strong hover:border-ink-3">
          <span className="size-4 rounded-full" style={{ background: colorVar(value) }} />
        </button>
      }
    >
      <div role="radiogroup" aria-label={label} className="grid grid-cols-5 gap-1.5 p-2">
        {COLORS.map((c) => (
          <button
            key={c}
            type="button"
            role="radio"
            aria-checked={c === value}
            aria-label={COLOR_LABEL[c]}
            title={COLOR_LABEL[c]}
            onClick={() => {
              onChange(c);
              setOpen(false);
            }}
            className={clsx('grid size-8 place-items-center rounded-lg hover:bg-hover', c === value && 'ring-2 ring-lime-text')}
          >
            <span className="size-4 rounded-full" style={{ background: colorVar(c) }} />
          </button>
        ))}
      </div>
    </Popover>
  );
}

/** Filas editables con agregar, quitar y, si importa el orden, subir y bajar */
export function Rows<T extends { id: string }>({
  items,
  onChange,
  create,
  addLabel,
  empty,
  sortable = false,
  max,
  nameOf,
  children,
}: {
  items: T[];
  onChange: (items: T[]) => void;
  create: () => T;
  addLabel: string;
  empty: string;
  sortable?: boolean;
  max: number;
  nameOf: (item: T) => string;
  children: (item: T, set: (change: Partial<T>) => void) => ReactNode;
}) {
  const move = (from: number, to: number) => {
    const next = [...items];
    const [item] = next.splice(from, 1);
    next.splice(to, 0, item!);
    onChange(next);
  };
  return (
    <div className="flex flex-col gap-3">
      {items.length === 0 && <p className="text-[0.8125rem] text-ink-3">{empty}</p>}
      <ul className="flex flex-col gap-2">
        {items.map((item, i) => (
          <li key={item.id} className="flex items-start gap-2 rounded-xl border border-line bg-bg p-3">
            <div className="min-w-0 flex-1">{children(item, (change) => onChange(items.map((x) => (x.id === item.id ? { ...x, ...change } : x))))}</div>
            <div className="flex shrink-0 gap-0.5 max-sm:flex-col">
              {sortable && (
                <>
                  <IconButton label={`Subir ${nameOf(item)}`} icon={ArrowUp} size="sm" disabled={i === 0} onClick={() => move(i, i - 1)} />
                  <IconButton label={`Bajar ${nameOf(item)}`} icon={ArrowDown} size="sm" disabled={i === items.length - 1} onClick={() => move(i, i + 1)} />
                </>
              )}
              <IconButton label={`Quitar ${nameOf(item)}`} icon={Trash2} size="sm" onClick={() => onChange(items.filter((x) => x.id !== item.id))} />
            </div>
          </li>
        ))}
      </ul>
      <Button size="sm" icon={Plus} className="self-start" disabled={items.length >= max} onClick={() => onChange([...items, create()])}>
        {addLabel}
      </Button>
    </div>
  );
}
