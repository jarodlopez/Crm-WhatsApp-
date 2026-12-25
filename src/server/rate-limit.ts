import 'server-only';
import { FieldValue } from 'firebase-admin/firestore';
import { sha256 } from './crypto';
import { tooMany } from './errors';
import { db } from './firebase';
import { lostRace } from './lease';

export interface Limit {
  max: number;
  windowSec: number;
  /**
   * true: cuenta en Firestore y vale para todas las instancias. Se reserva para
   * lo sensible porque cada petición cuesta una lectura y una escritura.
   */
  durable?: boolean;
}

const buckets = new Map<string, { count: number; resetAt: number }>();
const MAX_BUCKETS = 10_000;

function hitMemory(key: string, limit: Limit, now: number): void {
  const bucket = buckets.get(key);
  if (!bucket || bucket.resetAt <= now) {
    if (buckets.size > MAX_BUCKETS) {
      for (const [k, b] of buckets) if (b.resetAt <= now) buckets.delete(k);
    }
    buckets.set(key, { count: 1, resetAt: now + limit.windowSec * 1000 });
    return;
  }
  bucket.count++;
  if (bucket.count > limit.max) throw tooMany(Math.ceil((bucket.resetAt - now) / 1000));
}

/**
 * Primero suma y después mira: cuenta bien aunque lleguen varias a la vez (subir
 * cinco fotos juntas, por ejemplo) y ninguna espera a las otras.
 */
async function hitDurable(key: string, limit: Limit, now: number): Promise<void> {
  const ref = db().collection('rateLimits').doc(sha256(key).slice(0, 40));
  const first = { count: 1, resetAt: now + limit.windowSec * 1000 };
  for (let attempt = 0; attempt < 5; attempt++) {
    try {
      const known = await ref.update({ count: FieldValue.increment(1) }).then(
        () => true,
        (error) => {
          if (lostRace(error)) return false;
          throw error;
        },
      );
      if (!known) {
        await ref.create(first);
        return;
      }
      const snap = await ref.get();
      const data = snap.data() as typeof first | undefined;
      if (data && data.resetAt > now) {
        if (data.count > limit.max) throw tooMany(Math.ceil((data.resetAt - now) / 1000));
        return;
      }
      // La ventana anterior ya venció: empieza otra.
      if (data) {
        await ref.update(first, { lastUpdateTime: snap.updateTime! });
        return;
      }
    } catch (error) {
      if (!lostRace(error)) throw error;
    }
  }
}

/** Una vez al día: borra contadores que ya no sirven. */
export async function cleanLimits(): Promise<void> {
  const old = await db().collection('rateLimits').where('resetAt', '<', Date.now() - 3_600_000).limit(500).get();
  const batch = db().batch();
  for (const d of old.docs) batch.delete(d.ref);
  if (!old.empty) await batch.commit();
}

export async function enforceLimit(key: string, limit: Limit): Promise<void> {
  const now = Date.now();
  hitMemory(key, limit, now);
  if (limit.durable) await hitDurable(key, limit, now);
}

/** Solo para pruebas */
export function resetMemoryLimits(): void {
  buckets.clear();
}
