import 'server-only';
import { db } from './firebase';

/**
 * Turnos sin transacciones. Leer y escribir el mismo documento dentro de una
 * transacción hace esperar a todos los que llegan a la vez. Aquí se lee, se
 * decide y se escribe solo si nadie lo cambió en el medio.
 */

/** Otra escritura se adelantó: el documento ya existe, ya no está o cambió. */
export function lostRace(error: unknown): boolean {
  const code = (error as { code?: unknown } | null)?.code;
  // NOT_FOUND, ALREADY_EXISTS, FAILED_PRECONDITION y ABORTED de Firestore.
  return code === 5 || code === 6 || code === 9 || code === 10;
}

/** Toma el turno por un rato. Devuelve false si alguien más lo tiene. */
export async function takeLease(id: string, ms: number): Promise<boolean> {
  const ref = db().collection('locks').doc(id);
  const snap = await ref.get();
  const now = Date.now();
  if (((snap.data()?.until as number | undefined) ?? 0) > now) return false;
  try {
    if (snap.exists) await ref.update({ until: now + ms }, { lastUpdateTime: snap.updateTime! });
    else await ref.create({ until: now + ms });
    return true;
  } catch (error) {
    if (lostRace(error)) return false;
    throw error;
  }
}
