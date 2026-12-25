'use client';

import { useSyncExternalStore } from 'react';

export interface Toast {
  id: number;
  tone: 'info' | 'ok' | 'aviso' | 'error';
  text: string;
  action?: { label: string; run: () => void };
}

let toasts: Toast[] = [];
let nextId = 1;
const listeners = new Set<() => void>();

function emit(next: Toast[]) {
  toasts = next;
  for (const l of listeners) l();
}

export function dismissToast(id: number) {
  emit(toasts.filter((t) => t.id !== id));
}

function push(tone: Toast['tone'], text: string, action?: Toast['action']) {
  const id = nextId++;
  // Un mismo aviso repetido no se apila.
  emit([...toasts.filter((t) => t.text !== text).slice(-2), { id, tone, text, action }]);
  setTimeout(() => dismissToast(id), tone === 'error' || action ? 8000 : 4000);
}

export const toast = {
  ok: (text: string, action?: Toast['action']) => push('ok', text, action),
  info: (text: string, action?: Toast['action']) => push('info', text, action),
  warn: (text: string, action?: Toast['action']) => push('aviso', text, action),
  error: (text: string) => push('error', text),
};

const EMPTY: Toast[] = [];

export function useToasts(): Toast[] {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => toasts,
    () => EMPTY,
  );
}
