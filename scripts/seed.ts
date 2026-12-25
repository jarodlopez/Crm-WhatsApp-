import { seedDemo } from '@/server/demo/seed';

/** Carga los datos de demostración en el emulador o en el proyecto configurado. */
const started = Date.now();
const { documents } = await seedDemo();
console.log(`Demo lista: ${documents} documentos en ${Math.round((Date.now() - started) / 1000)} s`);
process.exit(0);
