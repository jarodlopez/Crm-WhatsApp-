import { expect, test } from '@playwright/test';
import { BOTON, sesion, type Rol } from './ayuda';

const INICIO: Record<Rol, RegExp> = {
  asesor: /\/bandeja/,
  supervisor: /\/bandeja/,
  admin: /\/bandeja/,
  lectura: /\/(campanas|analitica)/,
  superadmin: /\/kodialabs/,
};

test.describe.configure({ mode: 'serial', timeout: 120_000 });

for (const rol of Object.keys(BOTON) as Rol[]) {
  test(`entra como ${rol} y llega a su pantalla`, async ({ page }) => {
    await page.goto('/login');
    await page.getByRole('button', { name: BOTON[rol] }).click();
    await page.waitForURL(INICIO[rol], { timeout: 90_000 });
    await expect(page.getByRole('heading', { level: 1 }).first()).toBeVisible();
    await page.context().storageState({ path: sesion(rol), indexedDB: true });
  });
}
