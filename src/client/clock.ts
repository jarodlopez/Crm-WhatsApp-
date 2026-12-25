'use client';

import { useSyncExternalStore } from 'react';

/**
 * Reloj compartido y corregido con la hora del servidor. Un celular con la hora
 * mal puesta mostraría vencido un SLA que no lo está.
 */
let offset = 0;
const listeners = new Set<() => void>();
let timer: ReturnType<typeof setInterval> | null = null;

export function now(): number {
  return Date.now() + offset;
}

/** Se llama con la cabecera Date de cada respuesta de la API. */
export function syncClock(dateHeader: string | null, sentAt: number): void {
  const server = dateHeader ? Date.parse(dateHeader) : NaN;
  if (Number.isNaN(server)) return;
  // La cabecera viene en segundos: solo importan diferencias de más de 2 s.
  const measured = server + 500 - (sentAt + Date.now()) / 2;
  offset = Math.abs(measured) > 2000 ? Math.round(measured) : 0;
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  timer ??= setInterval(() => {
    for (const l of listeners) l();
  }, 1000);
  return () => {
    listeners.delete(listener);
    if (listeners.size === 0 && timer) {
      clearInterval(timer);
      timer = null;
    }
  };
}

/** Hora actual redondeada a `step` ms: el componente solo se actualiza al cambiar. */
export function useNow(step = 1000): number {
  return useSyncExternalStore(
    subscribe,
    () => Math.floor(now() / step) * step,
    () => 0,
  );
}
