'use client';

import { useSyncExternalStore } from 'react';
import { THEME_KEY } from './theme-script';

export type Theme = 'oscuro' | 'claro';

const listeners = new Set<() => void>();

function current(): Theme {
  return document.documentElement.dataset.theme === 'light' ? 'claro' : 'oscuro';
}

export function setTheme(theme: Theme): void {
  if (theme === 'claro') document.documentElement.dataset.theme = 'light';
  else delete document.documentElement.dataset.theme;
  try {
    localStorage.setItem(THEME_KEY, theme);
  } catch {
    // Navegación privada: el tema dura lo que dure la pestaña.
  }
  for (const l of listeners) l();
}

export function useTheme(): Theme {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    current,
    () => 'oscuro',
  );
}
