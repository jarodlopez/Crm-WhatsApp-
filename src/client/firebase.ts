'use client';

import { getApps, initializeApp, type FirebaseApp } from 'firebase/app';
import { connectAuthEmulator, getAuth, type Auth } from 'firebase/auth';
import { connectFirestoreEmulator, getFirestore, type Firestore } from 'firebase/firestore';
import { parseFirebaseConfig } from '@/shared/firebase-config';

export const DEMO = process.env.NEXT_PUBLIC_DEMO_MODE === 'true';
const EMULATORS = process.env.NEXT_PUBLIC_USE_EMULATORS === 'true';

const config = EMULATORS
  ? { apiKey: 'demo', projectId: 'demo-kodialabs', authDomain: 'localhost' }
  : parseFirebaseConfig(process.env.NEXT_PUBLIC_FIREBASE_CONFIG ?? '');

/** false = falta conectar Firebase: la interfaz lleva a /instalacion */
export const CONFIGURED = config !== null;

let services: { app: FirebaseApp; auth: Auth; db: Firestore } | null = null;

export function firebase() {
  if (services) return services;
  if (!config) throw new Error('Falta NEXT_PUBLIC_FIREBASE_CONFIG');
  const existing = getApps()[0];
  const app = existing ?? initializeApp(config);
  const auth = getAuth(app);
  // Los correos para cambiar la contraseña salen en español.
  auth.languageCode = 'es';
  const db = getFirestore(app);
  if (EMULATORS && !existing) {
    connectAuthEmulator(auth, 'http://127.0.0.1:9099', { disableWarnings: true });
    connectFirestoreEmulator(db, '127.0.0.1', 8080);
  }
  services = { app, auth, db };
  return services;
}
