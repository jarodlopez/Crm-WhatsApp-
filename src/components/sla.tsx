'use client';

import clsx from 'clsx';
import { duration } from '@/client/format';
import { lightOf, progressOf } from '@/shared/sla';
import type { SlaState } from '@/shared/types';

export const LIGHT_TEXT = {
  verde: 'text-ok',
  amarillo: 'text-warn',
  rojo: 'text-bad',
  al_dia: 'text-ink-3',
} as const;

export function ringOf(sla: SlaState, now: number) {
  return { light: lightOf(sla, now), progress: progressOf(sla, now) };
}

/** Semáforo en palabras: el color nunca va solo. */
export function slaText(sla: SlaState, now: number): string {
  if (sla.waitingSince === null) return 'Al día';
  if (sla.dueAt === null) return `Espera hace ${duration(now - sla.waitingSince)}`;
  return now >= sla.dueAt
    ? `Vencido hace ${duration(now - sla.dueAt)}`
    : `Vence en ${duration(sla.dueAt - now)}`;
}

export function SlaTag({ sla, now, className }: { sla: SlaState; now: number; className?: string }) {
  const light = lightOf(sla, now);
  return (
    <span className={clsx('num inline-flex items-center gap-1.5 text-xs whitespace-nowrap', LIGHT_TEXT[light], className)}>
      <span aria-hidden className="size-1.5 rounded-full bg-current" />
      {slaText(sla, now)}
    </span>
  );
}
