export interface FirebaseConfig {
  apiKey: string;
  projectId: string;
  authDomain?: string;
  [key: string]: string | undefined;
}

/**
 * Acepta lo que se copia de la consola de Firebase tal cual: el objeto de
 * JavaScript completo (con "const firebaseConfig = …") o JSON.
 */
export function parseFirebaseConfig(raw: string): FirebaseConfig | null {
  const out: Record<string, string> = {};
  for (const m of raw.matchAll(/["']?([A-Za-z]+)["']?\s*:\s*["']([^"']+)["']/g)) out[m[1]!] = m[2]!;
  return out.apiKey && out.projectId ? (out as FirebaseConfig) : null;
}
