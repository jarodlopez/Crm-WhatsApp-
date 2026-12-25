import { publishFirestore } from '@/server/services/publish';

/** Publica reglas e índices en el proyecto de FIREBASE_SERVICE_ACCOUNT. */
try {
  const { created, existing } = await publishFirestore();
  console.log(`Reglas publicadas. Índices: ${created} en creación, ${existing} ya estaban.`);
  process.exit(0);
} catch (error) {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
}
