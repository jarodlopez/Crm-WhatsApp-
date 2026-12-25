'use client';

import { signInWithCustomToken } from 'firebase/auth';
import type { Role } from '@/shared/types';
import { send } from './api';
import { firebase } from './firebase';

const CODE_KEY = 'kodialabs.codigo-demo';

/** El servidor emite el token de la cuenta demo: no hay contraseñas en el navegador. */
export async function enterDemo(role: Role | 'superadmin', code?: string): Promise<void> {
  let access = code ?? '';
  try {
    if (code) sessionStorage.setItem(CODE_KEY, code);
    else access = sessionStorage.getItem(CODE_KEY) ?? '';
  } catch {
    // Sin almacenamiento, se pide el código cada vez.
  }
  const { token } = await send<{ token: string }>(
    'POST',
    '/api/demo/entrar',
    { role, code: access },
    { anonymous: true },
  );
  await signInWithCustomToken(firebase().auth, token);
}
