import { spawn } from 'node:child_process';

/**
 * Corre un comando contra los emuladores, sin credenciales reales:
 *   node scripts/local.mjs next dev
 * Los valores de abajo solo sirven en tu computadora.
 */
const local = {
  NEXT_PUBLIC_DEMO_MODE: 'true',
  NEXT_PUBLIC_USE_EMULATORS: 'true',
  FIRESTORE_EMULATOR_HOST: '127.0.0.1:8080',
  FIREBASE_AUTH_EMULATOR_HOST: '127.0.0.1:9099',
  GCLOUD_PROJECT: 'demo-kodialabs',
  ENCRYPTION_KEY: Buffer.alloc(32, 7).toString('base64'),
  CRON_SECRET: 'cron-solo-para-desarrollo',
  SETUP_KEY: 'instalacion-local',
  META_APP_SECRET: 'secreto-solo-para-desarrollo',
  META_VERIFY_TOKEN: 'verificacion-local',
  NEXT_TELEMETRY_DISABLED: '1',
};

const [command, ...args] = process.argv.slice(2);
if (!command) {
  console.error('Uso: node scripts/local.mjs <comando>');
  process.exit(1);
}
const child = spawn('npx', ['--no-install', command, ...args], {
  stdio: 'inherit',
  shell: process.platform === 'win32',
  env: { ...local, ...process.env },
});
child.on('exit', (code) => process.exit(code ?? 1));
