import 'server-only';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { getSecurityRules } from 'firebase-admin/security-rules';
import indexFile from '../../../firestore.indexes.json';
import { env } from '../env';
import { ApiError, conflict } from '../errors';
import { firebaseApp } from '../firebase';

/**
 * Publica las reglas e índices del repositorio en Firebase, sin instalar nada.
 * Se usa desde /instalacion y con "npm run publicar". Equivale a
 * "firebase deploy --only firestore": nunca borra índices que no conoce.
 */

// next.config.ts agrega el archivo a la función de /api/instalacion.
export const localRules = (): Promise<string> => readFile(join(process.cwd(), 'firestore.rules'), 'utf8');

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

class GoogleError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
    this.name = 'GoogleError';
  }
}

async function google(method: 'POST' | 'PATCH', path: string, body: object, token: string): Promise<void> {
  for (let attempt = 1; ; attempt++) {
    const response = await fetch(`https://firestore.googleapis.com/v1/${path}`, {
      method,
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(30_000),
    });
    if (response.ok) return;
    const busy = response.status === 429 || response.status >= 500;
    if (busy && attempt < 5) {
      await wait(1000 * attempt);
      continue;
    }
    const data = (await response.json().catch(() => ({}))) as { error?: { message?: string } };
    throw new GoogleError(response.status, data.error?.message ?? `Google respondió ${response.status}`);
  }
}

/** De a pocos a la vez: Google limita cuántos cambios de índices acepta juntos. */
async function inTurns<T>(items: T[], work: (item: T) => Promise<void>): Promise<void> {
  const queue = [...items];
  const worker = async () => {
    for (let item = queue.shift(); item !== undefined; item = queue.shift()) await work(item);
  };
  await Promise.all(Array.from({ length: 4 }, worker));
}

export async function publishIndexes(
  projectId: string,
  token: string,
): Promise<{ created: number; existing: number }> {
  const root = `projects/${projectId}/databases/(default)/collectionGroups`;
  const result = { created: 0, existing: 0 };
  await inTurns(indexFile.indexes, async ({ collectionGroup, ...index }) => {
    try {
      await google('POST', `${root}/${collectionGroup}/indexes`, index, token);
      result.created++;
    } catch (error) {
      if (!(error instanceof GoogleError) || error.status !== 409) throw error;
      result.existing++;
    }
  });
  await inTurns(indexFile.fieldOverrides, (field) =>
    google(
      'PATCH',
      `${root}/${field.collectionGroup}/fields/${field.fieldPath}?updateMask=indexConfig`,
      { indexConfig: { indexes: field.indexes } },
      token,
    ),
  );
  return result;
}

export async function publishFirestore(): Promise<{ created: number; existing: number }> {
  if (env.useEmulators) {
    throw conflict('emulador', 'Los emuladores ya cargan las reglas y los índices del proyecto');
  }
  const app = firebaseApp();
  try {
    await getSecurityRules(app).releaseFirestoreRulesetFromSource(await localRules());
  } catch (error) {
    throw new ApiError(502, 'reglas', `No se pudieron publicar las reglas: ${why(error)}`);
  }
  try {
    const token = (await app.options.credential!.getAccessToken()).access_token;
    return await publishIndexes(env.projectId, token);
  } catch (error) {
    const denied = error instanceof GoogleError && error.status === 403;
    throw new ApiError(
      502,
      'indices',
      denied
        ? 'Las reglas quedaron publicadas, pero la cuenta de servicio no puede crear índices. En Google Cloud, IAM, sumale el rol “Administrador de índices de Cloud Datastore” y probá otra vez'
        : `Las reglas quedaron publicadas, pero fallaron los índices: ${why(error)}`,
    );
  }
}

const why = (error: unknown) => (error instanceof Error ? error.message : String(error)).slice(0, 300);
