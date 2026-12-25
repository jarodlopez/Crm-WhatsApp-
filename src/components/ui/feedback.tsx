'use client';

import clsx from 'clsx';
import { CircleAlert, CircleCheck, Info, LoaderCircle, TriangleAlert, X, type LucideIcon } from 'lucide-react';
import type { ReactNode } from 'react';
import { dismissToast, useToasts } from '@/client/toast';
import { colorVar } from '@/shared/colors';
import { Button } from './button';

export function Spinner({ label = 'Cargando' }: { label?: string }) {
  return (
    <span role="status" className="inline-flex items-center gap-2 text-ink-3">
      <LoaderCircle aria-hidden className="size-4 animate-spin" />
      <span className="sr-only">{label}</span>
    </span>
  );
}

export function PageLoading() {
  return (
    <div className="grid h-full min-h-60 place-items-center">
      <Spinner />
    </div>
  );
}

export function Skeleton({ className }: { className?: string }) {
  return <div aria-hidden className={clsx('animate-shimmer rounded-lg bg-hover', className)} />;
}

export function SkeletonRows({ rows = 6, className }: { rows?: number; className?: string }) {
  return (
    <div role="status" aria-label="Cargando" className={clsx('flex flex-col', className)}>
      {Array.from({ length: rows }, (_, i) => (
        <div key={i} className="flex items-center gap-3 px-4 py-3.5">
          <Skeleton className="size-10 shrink-0 rounded-full" />
          <div className="flex flex-1 flex-col gap-2">
            <Skeleton className="h-3 w-2/5" />
            <Skeleton className="h-3 w-4/5" />
          </div>
        </div>
      ))}
    </div>
  );
}

/** Vacío con una salida: dice qué falta y qué hacer. */
export function Empty({
  icon: Icon,
  title,
  children,
  action,
  className,
}: {
  icon: LucideIcon;
  title: string;
  children?: ReactNode;
  action?: ReactNode;
  className?: string;
}) {
  return (
    <div
      className={clsx(
        'mx-auto flex max-w-sm flex-col items-center gap-3 px-6 py-14 text-center',
        className,
      )}
    >
      <span className="grid size-11 place-items-center rounded-xl border border-line bg-raised text-ink-3">
        <Icon aria-hidden className="size-5" />
      </span>
      <div>
        <p className="font-medium">{title}</p>
        {children && <div className="mt-1 text-sm text-ink-3">{children}</div>}
      </div>
      {action}
    </div>
  );
}

export function ErrorState({
  message,
  onRetry,
  className,
}: {
  message: string;
  onRetry?: () => void;
  className?: string;
}) {
  return (
    <div role="alert" className={className}>
      <Empty
        icon={TriangleAlert}
        title="No pudimos cargar esto"
        action={
          onRetry && (
            <Button size="sm" onClick={onRetry}>
              Reintentar
            </Button>
          )
        }
      >
        {message}
      </Empty>
    </div>
  );
}

const TONE = {
  info: { icon: Info, box: 'border-line-strong bg-raised', mark: 'text-info' },
  ok: { icon: CircleCheck, box: 'border-ok/35 bg-ok/8', mark: 'text-ok' },
  aviso: { icon: TriangleAlert, box: 'border-warn/35 bg-warn/8', mark: 'text-warn' },
  error: { icon: CircleAlert, box: 'border-bad/40 bg-bad/8', mark: 'text-bad' },
} as const;

export type Tone = keyof typeof TONE;

export function Notice({
  tone = 'info',
  title,
  children,
  action,
  className,
}: {
  tone?: Tone;
  title?: string;
  children?: ReactNode;
  action?: ReactNode;
  className?: string;
}) {
  const { icon: Icon, box, mark } = TONE[tone];
  return (
    <div
      role={tone === 'error' ? 'alert' : undefined}
      className={clsx('flex items-start gap-3 rounded-xl border px-3.5 py-3 text-sm', box, className)}
    >
      <Icon aria-hidden className={clsx('mt-0.5 size-4 shrink-0', mark)} />
      <div className="min-w-0 flex-1">
        {title && <p className="font-medium">{title}</p>}
        {children && <div className={clsx('text-ink-2', title && 'mt-0.5')}>{children}</div>}
      </div>
      {action}
    </div>
  );
}

/** Etiqueta con color. El color nunca es la única señal: siempre lleva texto. */
export function Chip({
  color = 'gris',
  children,
  onRemove,
  className,
}: {
  color?: string;
  children: ReactNode;
  onRemove?: () => void;
  className?: string;
}) {
  return (
    <span
      style={{
        color: colorVar(color),
        background: `color-mix(in oklab, ${colorVar(color)} var(--tint), transparent)`,
      }}
      className={clsx(
        'inline-flex max-w-full items-center gap-1 rounded-full px-2 py-0.5 text-xs font-medium',
        className,
      )}
    >
      <span className="truncate">{children}</span>
      {onRemove && (
        <button
          type="button"
          aria-label="Quitar"
          onClick={onRemove}
          className="tap -mr-0.5 rounded-full p-0.5 opacity-70 hover:opacity-100"
        >
          <X aria-hidden className="size-3" />
        </button>
      )}
    </span>
  );
}

export function Toaster() {
  const toasts = useToasts();
  return (
    <div
      aria-live="polite"
      className="pointer-events-none fixed inset-x-3 bottom-[calc(4.75rem+env(safe-area-inset-bottom))] z-70 flex flex-col items-center gap-2 md:inset-x-auto md:right-5 md:bottom-5 md:items-end"
    >
      {toasts.map((t) => {
        const { icon: Icon, mark } = TONE[t.tone];
        return (
          <div
            key={t.id}
            role={t.tone === 'error' ? 'alert' : 'status'}
            className="pointer-events-auto flex w-full max-w-sm animate-rise items-start gap-3 rounded-xl border border-line-strong bg-raised px-3.5 py-3 text-sm shadow-pop"
          >
            <Icon aria-hidden className={clsx('mt-0.5 size-4 shrink-0', mark)} />
            <span className="min-w-0 flex-1 break-words">{t.text}</span>
            {t.action && (
              <button
                type="button"
                onClick={() => {
                  t.action!.run();
                  dismissToast(t.id);
                }}
                className="shrink-0 font-medium text-lime-text hover:underline"
              >
                {t.action.label}
              </button>
            )}
            <button
              type="button"
              aria-label="Cerrar aviso"
              onClick={() => dismissToast(t.id)}
              className="tap shrink-0 text-ink-3 hover:text-ink"
            >
              <X aria-hidden className="size-4" />
            </button>
          </div>
        );
      })}
    </div>
  );
}
