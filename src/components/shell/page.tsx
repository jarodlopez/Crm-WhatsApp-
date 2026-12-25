import clsx from 'clsx';
import type { ReactNode } from 'react';

/** Encabezado y zona con desplazamiento propio. Todas las pantallas lo usan. */
export function Page({
  title,
  subtitle,
  actions,
  toolbar,
  children,
  fill = false,
  narrow = false,
}: {
  title: string;
  subtitle?: ReactNode;
  actions?: ReactNode;
  toolbar?: ReactNode;
  children: ReactNode;
  /** El contenido maneja su propio desplazamiento */
  fill?: boolean;
  narrow?: boolean;
}) {
  return (
    <div className="flex h-full min-h-0 flex-col">
      <header className="shrink-0 border-b border-line bg-panel">
        <div className="flex min-h-14 flex-wrap items-center gap-x-4 gap-y-2 px-4 py-2 md:px-6">
          <div className="min-w-0 flex-1">
            <h1 className="truncate text-lg font-semibold tracking-tight">{title}</h1>
            {subtitle && <p className="truncate text-[0.8125rem] text-ink-3">{subtitle}</p>}
          </div>
          {actions && <div className="flex items-center gap-2">{actions}</div>}
        </div>
        {toolbar && <div className="border-t border-line px-4 py-2.5 md:px-6">{toolbar}</div>}
      </header>
      {fill ? (
        <div className="min-h-0 flex-1">{children}</div>
      ) : (
        <div tabIndex={0} className="scroll-thin min-h-0 flex-1 overflow-y-auto">
          <div className={clsx('mx-auto w-full px-4 py-5 md:px-6', narrow ? 'max-w-3xl' : 'max-w-7xl')}>
            {children}
          </div>
        </div>
      )}
    </div>
  );
}

export function Section({
  title,
  description,
  action,
  children,
  className,
}: {
  title: string;
  description?: ReactNode;
  action?: ReactNode;
  children: ReactNode;
  className?: string;
}) {
  return (
    <section className={clsx('rounded-2xl border border-line bg-panel p-4 md:p-5', className)}>
      <div className="mb-4 flex flex-wrap items-start gap-3">
        <div className="min-w-32 flex-1">
          <h2 className="text-[0.9375rem] font-semibold">{title}</h2>
          {description && <p className="mt-0.5 text-[0.8125rem] text-ink-3">{description}</p>}
        </div>
        {action}
      </div>
      {children}
    </section>
  );
}
