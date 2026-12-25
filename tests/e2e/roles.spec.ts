import { expect, test } from '@playwright/test';
import { sesion, type Rol } from './ayuda';

/** Lo que cada rol ve en el menú y a dónde va si escribe la dirección de algo que no le toca. */
const MENU: Record<Exclude<Rol, 'superadmin'>, { ve: string[]; prohibidas: string[] }> = {
  asesor: {
    ve: ['Bandeja', 'Leads', 'Pipeline', 'Tareas', 'Respuestas', 'Simulador'],
    prohibidas: ['/campanas', '/monitoreo', '/analitica', '/auditoria', '/ajustes'],
  },
  supervisor: {
    ve: ['Bandeja', 'Leads', 'Pipeline', 'Tareas', 'Respuestas', 'Campañas', 'Monitoreo', 'Analítica', 'Simulador'],
    prohibidas: ['/auditoria', '/ajustes'],
  },
  admin: {
    ve: ['Bandeja', 'Leads', 'Pipeline', 'Tareas', 'Respuestas', 'Campañas', 'Monitoreo', 'Analítica', 'Auditoría', 'Ajustes', 'Simulador'],
    prohibidas: [],
  },
  lectura: {
    ve: ['Campañas', 'Analítica'],
    prohibidas: ['/bandeja', '/leads', '/pipeline', '/tareas', '/ajustes'],
  },
};

for (const [rol, { ve, prohibidas }] of Object.entries(MENU)) {
  test.describe(rol, () => {
    test.use({ storageState: sesion(rol as Rol) });

    test('ve solo sus secciones', async ({ page }) => {
      await page.goto('/bandeja');
      const menu = page.getByRole('navigation', { name: 'Principal' }).filter({ visible: true });
      await expect(menu.getByRole('link')).toHaveText(ve);
      for (const ruta of prohibidas) {
        await page.goto(ruta);
        await expect(page).not.toHaveURL(new RegExp(ruta));
        await expect(page.getByRole('heading', { level: 1 }).first()).toBeVisible();
      }
    });
  });
}

test.describe('asesor', () => {
  test.use({ storageState: sesion('asesor') });

  test('en Todos aparecen sus chats y la cola, no los de otra persona', async ({ page }) => {
    await page.goto('/bandeja');
    await page.getByRole('tab', { name: /^Todos/ }).click();
    const lista = page.getByRole('region', { name: 'Chats' }).getByRole('list');
    await expect(lista.getByRole('listitem').first()).toBeVisible();
    await expect(lista.getByText(/Ana Pineda|Kevin Torres|Josué Lacayo/)).toHaveCount(0);
  });
});

test('sin sesión, cualquier pantalla lleva a entrar', async ({ page }) => {
  await page.goto('/leads');
  await expect(page).toHaveURL(/\/login/);
});

test('cerrar sesión vuelve a la entrada', async ({ browser }) => {
  // Entra aparte: cerrar la sesión guardada afectaría a las demás pruebas.
  const contexto = await browser.newContext();
  const page = await contexto.newPage();
  await page.goto('/login');
  await page.getByRole('button', { name: /^Asesor/ }).click();
  await page.waitForURL(/bandeja/);
  await page.getByRole('button', { name: /^Tu cuenta/ }).click();
  await page.getByRole('menuitem', { name: 'Cerrar sesión' }).click();
  await expect(page).toHaveURL(/\/login/);
  await contexto.close();
});
