import 'server-only';
import { after } from 'next/server';

/**
 * Trabajo que no debe retrasar la respuesta (estados simulados, descargas).
 * Dentro de una petición usa after(), que mantiene viva la función en Vercel.
 * Fuera (scripts, pruebas) corre de inmediato y se puede esperar con flush().
 */
const pending = new Set<Promise<void>>();

export function defer(task: () => Promise<void>): void {
  const safe = async () => {
    try {
      await task();
    } catch (error) {
      console.error('Tarea diferida falló:', error instanceof Error ? error.message : error);
    }
  };
  try {
    after(safe);
  } catch {
    const running = safe().finally(() => pending.delete(running));
    pending.add(running);
  }
}

export async function flush(): Promise<void> {
  while (pending.size > 0) await Promise.all([...pending]);
}
