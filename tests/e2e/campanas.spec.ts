import { expect, test } from '@playwright/test';
import { cliente, escribirComoCliente, mensajes, sesion } from './ayuda';

test.use({ storageState: sesion('admin') });

test('crea un segmento, envía una campaña y ve los resultados', async ({ page }) => {
  test.setTimeout(150_000);
  const nombre = `Campaña de prueba ${Date.now()}`;

  await page.goto('/campanas');
  await page.getByRole('tab', { name: 'Segmentos' }).click();
  await page.getByRole('button', { name: 'Nuevo segmento' }).click();
  const segmento = page.getByRole('dialog', { name: 'Nuevo segmento' });
  await segmento.getByLabel('Nombre').fill(`Segmento ${nombre}`);
  await segmento.getByRole('group', { name: 'Etapa' }).getByRole('button', { name: 'En valoración' }).click();
  await expect(segmento.getByText(/^\d+ personas? recibirán? el mensaje$/)).toBeVisible();
  await segmento.getByRole('button', { name: 'Guardar' }).click();
  await expect(segmento).toBeHidden();

  await page.getByRole('tab', { name: 'Campañas' }).click();
  await page.getByRole('button', { name: 'Nueva campaña' }).click();
  const campana = page.getByRole('dialog', { name: 'Nueva campaña' });
  await campana.getByLabel('Nombre', { exact: true }).fill(nombre);
  await campana.getByLabel('Segmento guardado').selectOption({ label: `Segmento ${nombre}` });
  await campana.getByLabel('Plantilla aprobada').selectOption({ index: 1 });
  await expect(campana.getByText(/Quedan fuera|Todos tienen/)).toBeVisible();
  await campana.getByRole('button', { name: 'Enviar ahora' }).click();
  await page.getByRole('dialog', { name: /Enviar/ }).last().getByRole('button', { name: /^Enviar/ }).click();

  // Los estados llegan solos. El simulador también inventa algún número sin WhatsApp.
  const resultado = (nombre: string) => page.locator('section').filter({ hasText: 'Resultados' }).getByRole('listitem').filter({ hasText: nombre });
  await expect(page.getByRole('heading', { name: nombre })).toBeVisible();
  await expect(resultado('Enviados')).toContainText(/Enviados[1-9]/, { timeout: 60_000 });
  await expect(resultado('Entregados')).toContainText(/Entregados[1-9]/, { timeout: 60_000 });
  await expect(page.getByText('Terminada').first()).toBeVisible({ timeout: 90_000 });
});

test('quien escribe BAJA sale de las campañas y recibe la confirmación', async ({ page }) => {
  const pedro = cliente('Pedro Prueba');
  await escribirComoCliente(page, pedro, 'Hola, ¿tienen citas?');
  await escribirComoCliente(page, pedro, 'BAJA');
  await page.goto('/leads');
  await page.getByRole('searchbox', { name: /^Buscar nombre/ }).fill(pedro.nombre);
  await page.getByRole('table').getByRole('button', { name: pedro.nombre }).click();
  const panel = page.getByRole('dialog', { name: 'Ficha del lead' });
  await expect(panel.getByText('Pidió no recibir mensajes').first()).toBeVisible();

  await page.goto('/bandeja');
  await page.getByRole('searchbox', { name: 'Buscar nombre o teléfono' }).fill(pedro.nombre);
  await page.getByRole('button', { name: new RegExp(`^${pedro.nombre}`) }).click();
  await expect(mensajes(page).getByRole('listitem').filter({ hasText: /baja|no te enviaremos|no vas a recibir/i }).last()).toBeVisible();
});

test('una plantilla nueva pasa por revisión antes de usarse', async ({ page }) => {
  const nombre = `prueba_${Date.now()}`;
  await page.goto('/campanas');
  await page.getByRole('tab', { name: 'Plantillas' }).click();
  await page.getByRole('button', { name: 'Nueva plantilla' }).click();
  const dialogo = page.getByRole('dialog', { name: 'Nueva plantilla' });
  await dialogo.getByLabel('Nombre interno').fill(nombre);
  await dialogo.getByLabel('Mensaje', { exact: true }).fill('Hola, {{1}}. Tu cita quedó confirmada.');
  await expect(dialogo.getByRole('paragraph').filter({ hasText: /^Hola, \p{L}+\. Tu cita quedó confirmada\.$/u })).toBeVisible();
  await dialogo.getByRole('button', { name: 'Enviar a revisión' }).click();
  await expect(dialogo).toBeHidden();
  const fila = page.getByRole('listitem').filter({ hasText: nombre.replaceAll('_', ' ') });
  await expect(fila.getByText(/En revisión|Aprobada/)).toBeVisible();
});
