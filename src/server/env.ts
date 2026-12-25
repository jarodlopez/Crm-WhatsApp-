import 'server-only';
import { GRAPH_VERSION } from '@/shared/meta';

/**
 * Variables de entorno. Se leen al usarlas, no al importar, para que el build
 * funcione sin credenciales y el asistente de instalación pueda decir qué falta.
 */

function read(name: string): string {
  return (process.env[name] ?? '').trim();
}

export interface ServiceAccount {
  projectId: string;
  clientEmail: string;
  privateKey: string;
}

/** Acepta el JSON tal cual lo descarga Firebase o el mismo contenido en base64. */
export function parseServiceAccount(raw: string): ServiceAccount | null {
  if (!raw) return null;
  const candidates = [raw, Buffer.from(raw, 'base64').toString('utf8')];
  for (const candidate of candidates) {
    try {
      const json = JSON.parse(candidate) as Record<string, string>;
      if (json.project_id && json.client_email && json.private_key) {
        return {
          projectId: json.project_id,
          clientEmail: json.client_email,
          privateKey: json.private_key.replace(/\\n/g, '\n'),
        };
      }
    } catch {
      // Se prueba el siguiente formato.
    }
  }
  return null;
}

export const env = {
  get demo(): boolean {
    return process.env.NEXT_PUBLIC_DEMO_MODE === 'true';
  },
  get useEmulators(): boolean {
    return Boolean(read('FIRESTORE_EMULATOR_HOST'));
  },
  get projectId(): string {
    return this.serviceAccount?.projectId || read('GCLOUD_PROJECT') || 'demo-kodialabs';
  },
  get serviceAccount(): ServiceAccount | null {
    return parseServiceAccount(read('FIREBASE_SERVICE_ACCOUNT'));
  },
  get mediaBucket(): string {
    return read('FIREBASE_STORAGE_BUCKET');
  },
  get encryptionKey(): string {
    return read('ENCRYPTION_KEY');
  },
  get cronSecret(): string {
    return read('CRON_SECRET');
  },
  get setupKey(): string {
    return read('SETUP_KEY');
  },
  get demoAccessCode(): string {
    return read('DEMO_ACCESS_CODE');
  },
  meta: {
    get appId(): string {
      return read('NEXT_PUBLIC_META_APP_ID');
    },
    get appSecret(): string {
      return read('META_APP_SECRET');
    },
    get verifyToken(): string {
      return read('META_VERIFY_TOKEN');
    },
    get graphVersion(): string {
      return read('META_GRAPH_VERSION') || GRAPH_VERSION;
    },
    get embeddedSignup(): boolean {
      return process.env.NEXT_PUBLIC_META_EMBEDDED_SIGNUP === 'true';
    },
  },
  /**
   * El simulador firma sus mensajes igual que Meta, pero solo dentro del servidor:
   * la dirección pública del webhook acepta únicamente la firma de META_APP_SECRET.
   */
  get simulatorSecret(): string {
    return `simulador:${read('ENCRYPTION_KEY') || read('CRON_SECRET') || 'solo-desarrollo'}`;
  },
};
