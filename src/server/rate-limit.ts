import 'server-only';
import { Timestamp } from 'firebase-admin/firestore';
import { sha256 } from './crypto';
import { tooMany } from './errors';
import { db } from './firebase';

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

async function hitDurable(key: string, limit: Limit, now: number): Promise<void> {
  const ref = db().collection('rateLimits').doc(sha256(key).slice(0, 40));
  const retryAfter = await db().runTransaction(async (tx) => {
    const data = (await tx.get(ref)).data() as { count: number; resetAt: number } | undefined;
    if (!data || data.resetAt <= now) {
      const resetAt = now + limit.windowSec * 1000;
      tx.set(ref, { count: 1, resetAt, expireAt: Timestamp.fromMillis(resetAt + 3_600_000) });
      return 0;
    }
    if (data.count >= limit.max) return Math.ceil((data.resetAt - now) / 1000);
    tx.update(ref, { count: data.count + 1 });
    return 0;
  });
  if (retryAfter > 0) throw tooMany(retryAfter);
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
