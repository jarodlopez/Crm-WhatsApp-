import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

const alias = {
  '@': fileURLToPath(new URL('./src', import.meta.url)),
  // El paquete "server-only" solo existe para el compilador de Next.
  'server-only': fileURLToPath(new URL('./tests/server-only.ts', import.meta.url)),
};

const integration = {
  setupFiles: ['tests/integration/setup.ts'],
  environment: 'node',
  testTimeout: 30_000,
  hookTimeout: 60_000,
};

export default defineConfig({
  resolve: { alias },
  test: {
    projects: [
      {
        resolve: { alias },
        test: { name: 'unit', include: ['tests/unit/**/*.test.ts'], environment: 'node' },
      },
      {
        resolve: { alias },
        test: {
          name: 'rules',
          include: ['tests/rules/**/*.test.ts'],
          environment: 'node',
          testTimeout: 20_000,
          hookTimeout: 30_000,
        },
      },
      {
        resolve: { alias },
        test: {
          ...integration,
          name: 'integration',
          include: ['tests/integration/**/*.test.ts'],
          exclude: ['tests/integration/demo.test.ts'],
          sequence: { groupOrder: 1 },
        },
      },
      {
        // Recarga miles de documentos: va sola para no frenar a las demás en el emulador.
        resolve: { alias },
        test: {
          ...integration,
          name: 'integration-demo',
          include: ['tests/integration/demo.test.ts'],
          sequence: { groupOrder: 2 },
        },
      },
    ],
  },
});
