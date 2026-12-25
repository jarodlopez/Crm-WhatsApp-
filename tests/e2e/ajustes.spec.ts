import { expect, test } from '@playwright/test';
import { sesion } from './ayuda';

test.use({ storageState: sesion('admin') });

const sello = () => String(Date.now()).slice(-6);

test('un campo propio nuevo aparece en la ficha del lead', async ({ page }) => {
  const campo = `Dato ${sello()}`;
  await page.goto('/ajustes?seccion=fichas');
  await page.getByRole('button', { name: 'Agregar campo' }).click();
  await page.getByLabel('Nombre del campo').last().fill(campo);
  await page.getByRole('button', { name: 'Guardar', exact: true }).click();
  await expect(page.getByText('Cambios guardados')).toBeVisible();

  await page.goto('/leads');
  await page.getByRole('button', { name: 'Nuevo lead' }).click();
  await expect(page.getByRole('dialog', { name: 'Nuevo lead' }).getByLabel(campo)).toBeVisible();

  // Queda como estaba.
  await page.goto('/ajustes?seccion=fichas');
  await page.getByRole('button', { name: `Quitar ${campo}` }).click();
  await page.getByRole('button', { name: 'Guardar', exact: true }).click();
  await expect(page.getByText('Cambios guardados')).toBeVisible();
});

test('agrega a una persona, le quita el acceso y todo queda en auditoría', async ({ page }) => {
  const id = sello();
  const nombre = `Persona ${id}`;
  await page.goto('/ajustes?seccion=personas');
  await page.getByRole('button', { name: 'Agregar persona' }).click();
  const ficha = page.getByRole('dialog', { name: 'Agregar persona' });
  await ficha.getByLabel('Nombre').fill(nombre);
  await ficha.getByLabel('Correo').fill(`persona${id}@prueba.example`);
  await ficha.getByRole('group', { name: 'Equipos' }).getByRole('button', { name: 'Tratamientos' }).click();
  await ficha.getByRole('button', { name: 'Guardar' }).click();
  // En la demo no se crean cuentas reales, así que no hay enlace de acceso.
  await page.getByRole('dialog', { name: `Se agregó a ${nombre}` }).getByRole('button', { name: 'Listo' }).click();

  await page.getByRole('button', { name: `Acciones para ${nombre}` }).click();
  await page.getByRole('menuitem', { name: 'Quitar acceso' }).click();
  await page.getByRole('dialog', { name: `Quitar acceso a ${nombre}` }).getByRole('button', { name: 'Quitar acceso' }).click();
  await expect(page.getByRole('listitem').filter({ hasText: nombre }).getByText('Sin acceso')).toBeVisible();

  await page.goto('/auditoria');
  await expect(page.getByRole('listitem').filter({ hasText: nombre }).first()).toBeVisible();
});

test('crea una respuesta rápida y la usa en un chat', async ({ page }) => {
  const atajo = `prueba${sello()}`;
  await page.goto('/respuestas');
  await page.getByRole('button', { name: 'Nueva respuesta' }).click();
  const ficha = page.getByRole('dialog', { name: 'Nueva respuesta rápida' });
  await ficha.getByLabel('Atajo').fill(atajo);
  await ficha.getByLabel('Título').fill('Texto de prueba');
  await ficha.getByLabel('Mensaje', { exact: true }).fill('Con gusto, ');
  await ficha.getByRole('button', { name: 'primer_nombre' }).click();
  await ficha.getByRole('button', { name: 'Guardar' }).click();
  await expect(ficha).toBeHidden();

  await page.goto('/bandeja');
  await page.getByRole('region', { name: 'Chats' }).getByRole('list').getByRole('button').first().click();
  const campo = page.getByLabel('Mensaje', { exact: true });
  await campo.click();
  await campo.pressSequentially(`/${atajo}`, { delay: 10 });
  await page.getByRole('listbox', { name: 'Respuestas rápidas' }).getByRole('option').first().click();
  await expect(campo).toHaveValue(/^Con gusto, \p{Lu}\p{Ll}+$/u);
  await campo.fill('');
});

test('cambia al modo claro y lo recuerda', async ({ page }) => {
  await page.goto('/bandeja');
  await page.getByRole('button', { name: /^Tu cuenta/ }).click();
  await page.getByRole('menuitem', { name: 'Usar modo claro' }).click();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
  await page.reload();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
});
