import { expect, test } from '@playwright/test';
import { sesion } from './ayuda';

test.describe('superadmin', () => {
  test.use({ storageState: sesion('superadmin') });

  test('crea un negocio, le cambia el límite y lo suspende', async ({ page }) => {
    const nombre = `Negocio de prueba ${String(Date.now()).slice(-6)}`;
    await page.goto('/kodialabs');
    await page.getByRole('button', { name: 'Nuevo negocio' }).click();
    const alta = page.getByRole('dialog', { name: 'Nuevo negocio' });
    await alta.getByLabel('Nombre comercial').fill(nombre);
    await alta.getByLabel('Rubro').selectOption('tienda');
    await alta.getByLabel('Nombre del administrador').fill('Admin de prueba');
    await alta.getByLabel('Correo del administrador').fill(`admin${Date.now()}@prueba.example`);
    await alta.getByRole('button', { name: 'Crear negocio' }).click();
    await page.getByRole('dialog', { name: 'Se agregó a Admin de prueba' }).getByRole('button', { name: 'Listo' }).click();

    const acciones = page.getByRole('button', { name: `Acciones para ${nombre}` });
    await acciones.click();
    await page.getByRole('menuitem', { name: 'Plan y límites' }).click();
    const plan = page.getByRole('dialog', { name: `Plan y límites de ${nombre}` });
    await plan.getByLabel('Personas').fill('7');
    await plan.getByRole('button', { name: 'Guardar' }).click();
    await expect(plan).toBeHidden();
    const ficha = page.getByRole('listitem').filter({ has: acciones });
    await expect(ficha.getByText(/de 7$|\/ ?7$/)).toBeVisible();

    await acciones.click();
    await page.getByRole('menuitem', { name: 'Suspender' }).click();
    await page.getByRole('dialog').getByRole('button', { name: 'Suspender' }).click();
    await expect(ficha.getByText('Suspendido')).toBeVisible();
  });
});

test('la instalación pide su clave', async ({ page }) => {
  await page.goto('/instalacion');
  await page.getByLabel('Clave de instalación').fill('no-es-la-clave');
  await page.getByRole('button', { name: 'Revisar' }).click();
  await expect(page.getByText(/clave.*(no|incorrecta)/i).first()).toBeVisible();
  await expect(page.getByText('Cuenta de superadmin')).toHaveCount(0);
});
