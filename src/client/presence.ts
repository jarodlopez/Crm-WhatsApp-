'use client';

import { deleteDoc, doc, serverTimestamp, setDoc, type Timestamp } from 'firebase/firestore';
import { useCallback, useEffect, useRef } from 'react';
import { presence } from '@/shared/queries';
import { now, useNow } from './clock';
import { firebase } from './firebase';
import { useLive } from './live';
import { useWorkspace } from './session';

const HEARTBEAT = 45_000;
const STALE = 60_000;
const TYPING_FOR = 9_000;

interface Raw {
  id: string;
  name: string;
  state: 'viendo' | 'escribiendo';
  at: Timestamp | null;
}

/** Avisa quién más mira o escribe en el chat, para no responder dos veces. */
export function usePresence(chatId: string) {
  const { tenant, me } = useWorkspace();
  const live = useLive<Raw>(tenant.id, presence(chatId));
  const at = useNow(3000);
  const lastTyping = useRef(0);
  const path = `tenants/${tenant.id}/conversations/${chatId}/presence/${me.id}`;

  const write = useCallback(
    (state: Raw['state']) =>
      setDoc(doc(firebase().db, path), {
        uid: me.id,
        name: me.name,
        state,
        at: serverTimestamp(),
      }).catch(() => undefined),
    [path, me.id, me.name],
  );

  useEffect(() => {
    void write('viendo');
    const timer = setInterval(() => {
      if (!document.hidden) void write('viendo');
    }, HEARTBEAT);
    return () => {
      clearInterval(timer);
      void deleteDoc(doc(firebase().db, path)).catch(() => undefined);
    };
  }, [write, path]);

  const typing = useCallback(() => {
    if (now() - lastTyping.current < TYPING_FOR / 2) return;
    lastTyping.current = now();
    void write('escribiendo');
  }, [write]);

  const others = live.data
    .filter((p) => p.id !== me.id && p.at !== null && at - p.at.toMillis() < STALE)
    .map((p) => ({
      id: p.id,
      name: p.name,
      typing: p.state === 'escribiendo' && at - p.at!.toMillis() < TYPING_FOR + 3000,
    }));
  return { others, typing };
}
