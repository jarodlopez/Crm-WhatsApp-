'use client';

import { useCallback, useEffect, useState } from 'react';
import type { MediaRef } from '@/shared/types';
import { call, send } from './api';
import { useWorkspace, type Workspace } from './session';

/** Los archivos piden sesión: se descargan con el token y quedan en memoria. */
const cache = new Map<string, Promise<string>>();

function load(url: string): Promise<string> {
  const known = cache.get(url);
  if (known) return known;
  const task = call('GET', url).then(async (r) => URL.createObjectURL(await r.blob()));
  cache.set(url, task);
  task.catch(() => cache.delete(url));
  return task;
}

export interface LoadedMedia {
  src: string | null;
  failed: boolean;
  loading: boolean;
  /** Descarga bajo pedido: video y documentos no se bajan solos */
  request: () => void;
}

export function useMedia(ref: MediaRef | null, auto: boolean): LoadedMedia {
  const { api } = useWorkspace();
  const url = ref?.id && ref.state === 'lista' ? api.url(`archivos/${ref.id}`) : '';
  const [attempt, setAttempt] = useState(auto ? 1 : 0);
  const [state, setState] = useState<{ url: string; src: string | null; failed: boolean }>({
    url: '',
    src: null,
    failed: false,
  });
  useEffect(() => {
    if (!url || attempt === 0) return;
    let active = true;
    load(url).then(
      (src) => active && setState({ url, src, failed: false }),
      () => active && setState({ url, src: null, failed: true }),
    );
    return () => {
      active = false;
    };
  }, [url, attempt]);
  const request = useCallback(() => setAttempt((n) => n + 1), []);

  if (ref?.url) return { src: ref.url, failed: false, loading: false, request };
  const mine = state.url === url && url !== '';
  return {
    src: mine ? state.src : null,
    failed: mine && state.failed,
    loading: url !== '' && attempt > 0 && !mine,
    request,
  };
}

/** Sube en partes: así un archivo grande no choca con el límite de Vercel. */
export async function uploadMedia(
  api: Workspace['api'],
  file: File,
  onProgress: (percent: number) => void,
): Promise<MediaRef> {
  const { id, chunkBytes, chunks } = await api.send<{
    id: string;
    chunkBytes: number;
    chunks: number;
  }>('POST', 'archivos', {
    name: file.name || 'archivo',
    mime: file.type.split(';')[0] || 'application/octet-stream',
    size: file.size,
  });
  for (let n = 0; n < chunks; n++) {
    await send('PUT', api.url(`archivos/${id}/partes/${n}`), undefined, {
      raw: file.slice(n * chunkBytes, (n + 1) * chunkBytes),
    });
    onProgress(Math.round(((n + 1) / chunks) * 100));
  }
  return api.send<MediaRef>('POST', `archivos/${id}/listo`);
}

export const ACCEPTED_FILES =
  'image/jpeg,image/png,audio/ogg,audio/mpeg,audio/mp4,audio/aac,audio/amr,video/mp4,video/3gpp,' +
  'application/pdf,text/plain,.doc,.docx,.xls,.xlsx,.ppt,.pptx';
