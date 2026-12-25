'use client';

import { useCallback, useRef, useState } from 'react';
import { ApiFailure, errorText } from './api';
import { toast } from './toast';

/**
 * Ejecuta una acción una sola vez aunque se toque dos veces el botón, y muestra
 * el error. Devuelve true si salió bien.
 */
export function useAction(options: { quiet?: boolean } = {}) {
  const { quiet = false } = options;
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<ApiFailure | Error | null>(null);
  const busy = useRef(false);

  const run = useCallback(
    async (task: () => Promise<unknown>, success?: string): Promise<boolean> => {
      if (busy.current) return false;
      busy.current = true;
      setPending(true);
      setError(null);
      try {
        await task();
        if (success) toast.ok(success);
        return true;
      } catch (e) {
        setError(e instanceof Error ? e : new Error(errorText(e)));
        if (!quiet) toast.error(errorText(e));
        return false;
      } finally {
        busy.current = false;
        setPending(false);
      }
    },
    [quiet],
  );

  const field = (name: string) => (error instanceof ApiFailure ? error.field(name) : undefined);
  return { run, pending, error, field, clear: () => setError(null) };
}
