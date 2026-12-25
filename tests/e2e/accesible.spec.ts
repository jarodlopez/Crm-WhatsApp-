import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { sesion } from './ayuda';

// Solo leen: pueden ir a la vez.
test.describe.configure({ mode: 'parallel' });

/** Revisión automática WCAG 2.2 AA: contraste, nombres, roles y estructura. */
async function revisar(page: Page, pantalla: string) {
  await page.waitForTimeout(600);
  await expect(page.getByRole('status', { name: 'Cargando' })).toHaveCount(0);
  const { violations } = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'])
    .analyze();
  return violations.map((v) => `${pantalla}: ${v.id} en ${v.nodes.slice(0, 4).map((n) => n.html.slice(0, 160)).join(' | ')}`);
}

const PANTALLAS = ['bandeja', 'leads', 'pipeline', 'tareas', 'respuestas', 'campanas', 'monitoreo', 'analitica', 'auditoria', 'ajustes', 'simulador'];

for (const tema of ['oscuro', 'claro'] as const) {
  test.describe(`modo ${tema}`, () => {
    test.use({ storageState: sesion('admin') });
    test.beforeEach(({ page }) => page.addInitScript((t) => localStorage.setItem('kodialabs.tema', t), tema));

    test('las pantallas principales son accesibles', async ({ page }) => {
      test.setTimeout(120_000);
      const problemas: string[] = [];
      for (const pantalla of PANTALLAS) {
        await page.goto(`/${pantalla}`);
        await expect(page.getByRole('heading', { level: 1 }).first()).toBeAttached();
        problemas.push(...(await revisar(page, pantalla)));
      }
      expect(problemas).toEqual([]);
    });

    test('un chat abierto, su ficha y los formularios son accesibles', async ({ page }) => {
      await page.goto('/bandeja');
      await page.getByRole('region', { name: 'Chats' }).getByRole('list').getByRole('button').first().click();
      await expect(page.getByRole('complementary', { name: 'Ficha del lead' }).getByRole('heading', { level: 2 })).toBeVisible();
      const problemas = await revisar(page, 'chat');
      await page.getByRole('button', { name: /^(Transferir|Asignar)$/ }).click();
      problemas.push(...(await revisar(page, 'transferir')));
      await page.goto('/leads');
      await page.getByRole('button', { name: 'Nuevo lead' }).click();
      problemas.push(...(await revisar(page, 'nuevo lead')));
      await page.goto('/campanas');
      await page.getByRole('button', { name: 'Nueva campaña' }).click();
      problemas.push(...(await revisar(page, 'nueva campaña')));
      expect(problemas).toEqual([]);
    });
  });
}

test('la entrada es accesible', async ({ page }) => {
  await page.goto('/login');
  expect(await revisar(page, 'entrada')).toEqual([]);
});
