'use client';

import { toast } from './toast';

export async function copyText(text: string, done: string): Promise<void> {
  try {
    await navigator.clipboard.writeText(text);
    toast.ok(done);
  } catch {
    toast.error('No pudimos copiarlo. Seleccioná el texto y copialo a mano');
  }
}
