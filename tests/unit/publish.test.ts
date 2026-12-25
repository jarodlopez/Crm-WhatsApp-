import { afterEach, describe, expect, it, vi } from 'vitest';
import file from '../../firestore.indexes.json';
import { publishIndexes } from '@/server/services/publish';

/** Lo que se le pide a Google al publicar los índices, con respuestas de mentira. */

interface Call {
  method: string;
  path: string;
  body: Record<string, unknown>;
  token: string | null;
}

function google(answer: (call: Call, n: number) => number): Call[] {
  const calls: Call[] = [];
  vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
    const call: Call = {
      method: init.method!,
      path: decodeURIComponent(url.replace('https://firestore.googleapis.com/v1/projects/mi-proyecto/databases/(default)/collectionGroups/', '')),
      body: JSON.parse(init.body as string),
      token: new Headers(init.headers).get('Authorization'),
    };
    calls.push(call);
    const status = answer(call, calls.length);
    return Response.json(status === 200 ? {} : { error: { message: `Error ${status}` } }, { status });
  });
  return calls;
}

afterEach(() => vi.unstubAllGlobals());

describe('publicar índices', () => {
  it('crea todos los del repositorio y no se detiene con los que ya existen', async () => {
    const calls = google((c) => (c.path === 'leads/indexes' ? 409 : 200));
    const result = await publishIndexes('mi-proyecto', 'token');
    const leads = file.indexes.filter((i) => i.collectionGroup === 'leads').length;
    expect(leads).toBeGreaterThan(0);
    expect(result).toEqual({ created: file.indexes.length - leads, existing: leads });

    const first = file.indexes[0]!;
    expect(calls).toContainEqual({
      method: 'POST',
      path: `${first.collectionGroup}/indexes`,
      body: { queryScope: first.queryScope, fields: first.fields },
      token: 'Bearer token',
    });
    const overrides = calls.filter((c) => c.method === 'PATCH');
    expect(overrides).toHaveLength(file.fieldOverrides.length);
    expect(overrides).toContainEqual(
      expect.objectContaining({ path: 'messages/fields/text?updateMask=indexConfig', body: { indexConfig: { indexes: [] } } }),
    );
  });

  it('espera y repite si Google pide ir más despacio', async () => {
    const calls = google((_, n) => (n === 1 ? 429 : 200));
    const result = await publishIndexes('mi-proyecto', 'token');
    expect(result.created).toBe(file.indexes.length);
    expect(calls).toHaveLength(file.indexes.length + file.fieldOverrides.length + 1);
  });

  it('sin permiso, avisa en vez de seguir', async () => {
    google(() => 403);
    await expect(publishIndexes('mi-proyecto', 'token')).rejects.toMatchObject({ status: 403 });
  });
});
