'use client';

import clsx from 'clsx';
import { Search, X } from 'lucide-react';
import { Switch as RadixSwitch } from 'radix-ui';
import {
  useId,
  type InputHTMLAttributes,
  type ReactNode,
  type Ref,
  type SelectHTMLAttributes,
  type TextareaHTMLAttributes,
} from 'react';

const CONTROL =
  'w-full rounded-lg border border-line-strong bg-bg text-ink transition-colors ' +
  'hover:border-ink-3 focus:border-lime-text focus:outline-none focus-visible:outline-none ' +
  'focus:ring-1 focus:ring-lime-text disabled:opacity-50 aria-invalid:border-bad aria-invalid:ring-bad';

interface FieldProps {
  label: string;
  hint?: ReactNode;
  error?: string | null;
  /** Oculta la etiqueta a la vista, no al lector de pantalla */
  hideLabel?: boolean;
  optional?: boolean;
  className?: string;
  children: (props: {
    id: string;
    'aria-invalid'?: true;
    'aria-describedby'?: string;
  }) => ReactNode;
}

export function Field({
  label,
  hint,
  error,
  hideLabel,
  optional,
  className,
  children,
}: FieldProps) {
  const id = useId();
  const message = error || hint;
  return (
    <div className={clsx('flex min-w-0 flex-col gap-1.5', className)}>
      <label
        htmlFor={id}
        className={hideLabel ? 'sr-only' : 'text-[0.8125rem] font-medium text-ink-2'}
      >
        {label}
        {optional && <span className="font-normal text-ink-3"> (opcional)</span>}
      </label>
      {children({
        id,
        ...(error ? { 'aria-invalid': true as const } : {}),
        ...(message ? { 'aria-describedby': `${id}-m` } : {}),
      })}
      {message && (
        <p
          id={`${id}-m`}
          role={error ? 'alert' : undefined}
          className={clsx('text-xs', error ? 'text-bad' : 'text-ink-3')}
        >
          {message}
        </p>
      )}
    </div>
  );
}

export function Input({
  className,
  ...rest
}: InputHTMLAttributes<HTMLInputElement> & { ref?: Ref<HTMLInputElement> }) {
  return <input className={clsx(CONTROL, 'h-10 px-3 text-sm', className)} {...rest} />;
}

export function Textarea({
  className,
  ...rest
}: TextareaHTMLAttributes<HTMLTextAreaElement> & { ref?: Ref<HTMLTextAreaElement> }) {
  return (
    <textarea
      className={clsx(CONTROL, 'min-h-20 resize-y px-3 py-2 text-sm', className)}
      {...rest}
    />
  );
}

export interface Option {
  value: string;
  label: string;
  disabled?: boolean;
}

export function Select({
  options,
  placeholder,
  className,
  size: _size,
  ...rest
}: SelectHTMLAttributes<HTMLSelectElement> & { options: Option[]; placeholder?: string }) {
  return (
    <select
      className={clsx(
        CONTROL,
        'h-10 appearance-none truncate bg-[length:1rem] bg-[right_0.625rem_center] bg-no-repeat pr-8 pl-3 text-sm',
        className,
      )}
      style={{
        backgroundImage:
          "url(\"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='%23838d7c' stroke-width='2' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpath d='m6 9 6 6 6-6'/%3E%3C/svg%3E\")",
      }}
      {...rest}
    >
      {placeholder !== undefined && <option value="">{placeholder}</option>}
      {options.map((o) => (
        <option key={o.value} value={o.value} disabled={o.disabled}>
          {o.label}
        </option>
      ))}
    </select>
  );
}

export function Checkbox({
  label,
  hint,
  className,
  ...rest
}: Omit<InputHTMLAttributes<HTMLInputElement>, 'type'> & { label: ReactNode; hint?: ReactNode }) {
  return (
    <label className={clsx('flex cursor-pointer items-start gap-2.5 py-1', className)}>
      <input
        type="checkbox"
        className="mt-0.5 size-4 shrink-0 cursor-pointer rounded accent-lime"
        {...rest}
      />
      <span className="min-w-0">
        <span className="block text-sm">{label}</span>
        {hint && <span className="block text-xs text-ink-3">{hint}</span>}
      </span>
    </label>
  );
}

export function Switch({
  label,
  hint,
  checked,
  onChange,
  disabled,
}: {
  label: string;
  hint?: ReactNode;
  checked: boolean;
  onChange: (value: boolean) => void;
  disabled?: boolean;
}) {
  const id = useId();
  return (
    <div className="flex items-start justify-between gap-4 py-1.5">
      <label htmlFor={id} className="min-w-0">
        <span className="block text-sm">{label}</span>
        {hint && <span className="block text-xs text-ink-3">{hint}</span>}
      </label>
      <RadixSwitch.Root
        id={id}
        checked={checked}
        onCheckedChange={onChange}
        disabled={disabled}
        className="tap mt-0.5 h-5 w-9 shrink-0 rounded-full bg-line-strong p-0.5 transition-colors disabled:opacity-50 data-[state=checked]:bg-lime"
      >
        <RadixSwitch.Thumb className="block size-4 rounded-full bg-ink transition-transform data-[state=checked]:translate-x-4 data-[state=checked]:bg-lime-ink light:bg-panel" />
      </RadixSwitch.Root>
    </div>
  );
}

/** Elección entre pocas opciones siempre visibles */
export function Segmented<T extends string>({
  label,
  options,
  value,
  onChange,
  className,
}: {
  label: string;
  options: { value: T; label: string }[];
  value: T;
  onChange: (value: T) => void;
  className?: string;
}) {
  return (
    <div
      role="radiogroup"
      aria-label={label}
      className={clsx('inline-flex rounded-lg border border-line bg-bg p-0.5', className)}
    >
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          role="radio"
          aria-checked={o.value === value}
          onClick={() => onChange(o.value)}
          className={clsx(
            'h-8 rounded-md px-3 text-[0.8125rem] font-medium whitespace-nowrap transition-colors',
            o.value === value ? 'bg-hover text-ink' : 'text-ink-3 hover:text-ink',
          )}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

export function SearchInput({
  value,
  onChange,
  label,
  className,
}: {
  value: string;
  onChange: (value: string) => void;
  label: string;
  className?: string;
}) {
  return (
    <div className={clsx('relative', className)}>
      <Search
        aria-hidden
        className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-ink-3"
      />
      <input
        type="search"
        aria-label={label}
        placeholder={label}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className={clsx(
          CONTROL,
          'h-9 pr-8 pl-9 text-sm [&::-webkit-search-cancel-button]:hidden',
        )}
      />
      {value && (
        <button
          type="button"
          aria-label="Borrar búsqueda"
          onClick={() => onChange('')}
          className="tap absolute top-1/2 right-2 -translate-y-1/2 rounded p-1 text-ink-3 hover:text-ink"
        >
          <X aria-hidden className="size-3.5" />
        </button>
      )}
    </div>
  );
}
