import { expect, test, type Page } from '@playwright/test';
import { cliente, escribirComoCliente, mensajes, sesion } from './ayuda';

const sinDesborde = async (page: Page, ruta: string) => {
  const sobra = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(sobra, `${ruta} se sale de la pantalla`).toBeLessThanOrEqual(0);
};

test.describe('asesor en el teléfono', () => {
  test.use({ storageState: sesion('asesor') });

  test('atiende un chat a pantalla completa y vuelve a la lista', async ({ page }) => {
    const eva = cliente('Eva Móvil');
    await escribirComoCliente(page, eva, '¿Atienden hoy?', { numero: 'Sucursal Masaya' });
    await page.goto('/bandeja');
    await page.getByRole('tab', { name: /^Sin asignar/ }).click();
    await page.getByRole('button', { name: new RegExp(`^${eva.nombre}`) }).click();
    await expect(page.getByRole('navigation', { name: 'Principal' })).toBeHidden();
    await page.getByRole('button', { name: 'Tomar chat' }).click();
    await page.getByLabel('Mensaje', { exact: true }).fill('Sí, hasta las 5');
    await page.getByRole('button', { name: 'Enviar', exact: true }).click();
    await expect(mensajes(page).getByText('Sí, hasta las 5')).toBeVisible();
    await sinDesborde(page, 'chat');

    await page.getByRole('button', { name: new RegExp(`^Ver ficha de ${eva.nombre}`) }).click();
    const ficha = page.getByRole('dialog', { name: 'Ficha del lead' });
    await expect(ficha.getByRole('heading', { name: eva.nombre })).toBeVisible();
    await ficha.getByRole('button', { name: 'Cerrar' }).first().click();
    await page.getByRole('button', { name: 'Volver a la lista' }).click();
    await expect(page.getByRole('navigation', { name: 'Principal' }).filter({ visible: true })).toBeVisible();
  });
});

test.describe('admin en el teléfono', () => {
  test.use({ storageState: sesion('admin') });

  test('todas las pantallas caben', async ({ page }) => {
    test.setTimeout(120_000);
    const secciones = ['negocio', 'horario', 'personas', 'equipos', 'numeros', 'reglas', 'pipeline', 'fichas', 'catalogo', 'mensajes'];
    const rutas = [
      ...['bandeja', 'leads', 'leads?vista=duplicados', 'pipeline', 'tareas', 'respuestas', 'campanas', 'monitoreo', 'analitica', 'auditoria', 'simulador'].map((r) => `/${r}`),
      ...secciones.map((s) => `/ajustes?seccion=${s}`),
    ];
    for (const ruta of rutas) {
      await page.goto(ruta);
      await expect(page.getByRole('heading', { level: 1 }).first()).toBeAttached();
      await expect(page.locator('[aria-busy=true]')).toHaveCount(0);
      await sinDesborde(page, ruta);
    }
  });

  test('el menú Más lleva a las demás secciones', async ({ page }) => {
    await page.goto('/bandeja');
    await page.getByRole('button', { name: 'Más', exact: true }).click();
    await page.getByRole('dialog', { name: 'Más opciones' }).getByRole('link', { name: 'Analítica' }).click();
    await expect(page).toHaveURL(/analitica/);
    await expect(page.getByRole('heading', { name: 'Analítica' })).toBeVisible();
  });
});
