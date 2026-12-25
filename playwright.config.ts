import { defineConfig, devices } from '@playwright/test';

/**
 * Pruebas en navegador contra los emuladores. `npm run test:e2e` levanta todo.
 * Con E2E_URL se usa un servidor que ya está corriendo.
 */
const url = process.env.E2E_URL ?? 'http://localhost:3200';

export default defineConfig({
  testDir: './tests/e2e',
  outputDir: './test-results',
  // Todas comparten los datos de la demo: dentro de cada archivo van en orden.
  fullyParallel: false,
  workers: process.env.CI ? 2 : 3,
  retries: process.env.CI ? 1 : 0,
  timeout: 60_000,
  expect: { timeout: 15_000 },
  forbidOnly: Boolean(process.env.CI),
  reporter: process.env.CI ? [['github'], ['list']] : 'list',
  use: {
    baseURL: url,
    locale: 'es-NI',
    timezoneId: 'America/Managua',
    actionTimeout: 15_000,
    screenshot: 'only-on-failure',
  },
  projects: [
    { name: 'entrar', testMatch: /entrar\.setup\.ts/, use: { ...devices['Desktop Chrome'] } },
    {
      name: 'escritorio',
      testIgnore: /movil\.spec\.ts/,
      dependencies: ['entrar'],
      use: { ...devices['Desktop Chrome'], viewport: { width: 1440, height: 900 } },
    },
    {
      name: 'movil',
      testMatch: /movil\.spec\.ts/,
      dependencies: ['entrar'],
      use: { ...devices['Pixel 7'] },
    },
  ],
  webServer: process.env.E2E_URL
    ? undefined
    : {
        command: 'npx --no-install next build && npx --no-install next start -p 3200',
        url: `${url}/login`,
        timeout: 240_000,
        reuseExistingServer: !process.env.CI,
      },
});
