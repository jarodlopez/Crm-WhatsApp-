import 'server-only';
import { cert, getApps, initializeApp, type App } from 'firebase-admin/app';
import { getAuth, type Auth } from 'firebase-admin/auth';
import { initializeFirestore, type Firestore } from 'firebase-admin/firestore';
import { ApiError } from './errors';
import { env } from './env';

interface Services {
  app: App;
  db: Firestore;
  auth: Auth;
}

// En desarrollo Next recarga los módulos: se conserva una sola instancia.
const store = globalThis as typeof globalThis & { __kodialabs?: Services };

function services(): Services {
  if (store.__kodialabs) return store.__kodialabs;
  const account = env.serviceAccount;
  if (!account && !env.useEmulators) {
    throw new ApiError(
      503,
      'sin_configurar',
      'Falta conectar Firebase. Abrí /instalacion para ver los pasos',
    );
  }
  const app =
    getApps()[0] ??
    initializeApp(
      env.useEmulators || !account
        ? { projectId: env.projectId }
        : { credential: cert(account), projectId: account.projectId },
    );
  // REST arranca más rápido que gRPC en funciones sin servidor. En local manda gRPC,
  // salvo que FIRESTORE_PREFER_REST=true pida probar como en producción.
  const db = initializeFirestore(app, env.useEmulators ? {} : { preferRest: true });
  db.settings({ ignoreUndefinedProperties: true });
  store.__kodialabs = { app, db, auth: getAuth(app) };
  return store.__kodialabs;
}

export const db = (): Firestore => services().db;
export const auth = (): Auth => services().auth;
export const firebaseApp = (): App => services().app;

/** Enlace de un solo uso para crear o cambiar la contraseña, con la página en español. */
export async function passwordLink(email: string): Promise<string> {
  const link = new URL(await auth().generatePasswordResetLink(email));
  link.searchParams.set('lang', 'es');
  return link.toString();
}
