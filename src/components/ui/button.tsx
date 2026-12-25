import clsx from 'clsx';
import { LoaderCircle, type LucideIcon } from 'lucide-react';
import type { ButtonHTMLAttributes, Ref } from 'react';

type Variant = 'primary' | 'secondary' | 'ghost' | 'danger';
type Size = 'sm' | 'md';

const VARIANT: Record<Variant, string> = {
  primary: 'bg-lime text-lime-ink hover:bg-lime-hover',
  secondary: 'border border-line-strong bg-raised text-ink hover:bg-hover',
  ghost: 'text-ink-2 hover:bg-hover hover:text-ink',
  danger: 'border border-bad/50 text-bad hover:bg-bad/10',
};

const SIZE: Record<Size, string> = {
  sm: 'h-8 gap-1.5 px-2.5 text-[0.8125rem]',
  md: 'h-10 gap-2 px-4 text-sm',
};

export function buttonClass(variant: Variant = 'secondary', size: Size = 'md', extra?: string) {
  return clsx(
    'inline-flex shrink-0 items-center justify-center rounded-lg font-medium whitespace-nowrap transition-colors select-none',
    'disabled:pointer-events-none disabled:opacity-45',
    VARIANT[variant],
    SIZE[size],
    extra,
  );
}

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: Variant;
  size?: Size;
  icon?: LucideIcon;
  loading?: boolean;
  ref?: Ref<HTMLButtonElement>;
}

export function Button({
  variant = 'secondary',
  size = 'md',
  icon: Icon,
  loading = false,
  disabled,
  className,
  children,
  type = 'button',
  ...rest
}: ButtonProps) {
  return (
    <button
      type={type}
      disabled={disabled || loading}
      aria-busy={loading || undefined}
      className={buttonClass(variant, size, className)}
      {...rest}
    >
      {loading ? (
        <LoaderCircle aria-hidden className="size-4 animate-spin" />
      ) : (
        Icon && <Icon aria-hidden className="size-4" />
      )}
      {children}
    </button>
  );
}

export interface IconButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  /** Nombre de la acción: es lo que anuncia el lector de pantalla */
  label: string;
  icon: LucideIcon;
  active?: boolean;
  size?: Size;
  /** Punto o número sobre el icono */
  badge?: number | boolean;
  ref?: Ref<HTMLButtonElement>;
}

export function IconButton({
  label,
  icon: Icon,
  active = false,
  size = 'md',
  badge,
  className,
  type = 'button',
  ...rest
}: IconButtonProps) {
  return (
    <button
      type={type}
      aria-label={label}
      title={label}
      className={clsx(
        'tap inline-flex shrink-0 items-center justify-center rounded-lg transition-colors',
        'disabled:pointer-events-none disabled:opacity-40',
        size === 'sm' ? 'size-8' : 'size-9',
        active ? 'bg-lime-soft text-lime-text' : 'text-ink-2 hover:bg-hover hover:text-ink',
        className,
      )}
      {...rest}
    >
      <Icon aria-hidden className={size === 'sm' ? 'size-4' : 'size-[1.125rem]'} />
      {badge ? <CountDot value={badge} /> : null}
    </button>
  );
}

export function CountDot({ value }: { value: number | boolean }) {
  if (value === true) {
    return <span className="absolute top-1.5 right-1.5 size-2 rounded-full bg-lime" />;
  }
  return (
    <span className="num absolute -top-0.5 -right-0.5 min-w-4 rounded-full bg-lime px-1 text-center text-[0.625rem] leading-4 font-semibold text-lime-ink">
      {Number(value) > 99 ? '99+' : value}
    </span>
  );
}
