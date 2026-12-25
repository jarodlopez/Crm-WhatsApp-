import { expect, test } from '@playwright/test';
import { cliente, escribirComoCliente, mensajes, sesion } from './ayuda';

/** Dos personas con el mismo chat abierto, cada una en su navegador. */
test('avisa si otra persona responde, transfiere con nota y notifica', async ({ browser }) => {
  test.setTimeout(120_000);
  const deDiego = await browser.newContext({ storageState: sesion('supervisor') });
  const deMarcela = await browser.newContext({ storageState: sesion('asesor') });
  const diego = await deDiego.newPage();
  const marcela = await deMarcela.newPage();
  const julio = cliente('Julio Prueba');
  const chat = new RegExp(`^${julio.nombre}`);

  await marcela.goto('/bandeja');
  await expect(marcela.getByRole('tab', { name: /^Sin asignar/ })).toBeVisible();
  await escribirComoCliente(diego, julio, '¿Tienen cita para mañana?', { numero: 'Sucursal Masaya' });

  // A Marcela le aparece sin recargar.
  await marcela.getByRole('tab', { name: /^Sin asignar/ }).click();
  await marcela.getByRole('button', { name: chat }).click();
  await marcela.getByRole('button', { name: 'Tomar chat' }).click();

  await diego.goto('/bandeja');
  await diego.getByRole('tab', { name: /^Todos/ }).click();
  await diego.getByRole('button', { name: chat }).click();
  await expect(marcela.getByText('Diego Castillo también está viendo este chat')).toBeVisible();
  await marcela.getByLabel('Mensaje', { exact: true }).pressSequentially('Hola, dejame revisar la agenda', { delay: 20 });
  await expect(diego.getByText('Marcela Ruiz está respondiendo este chat')).toBeVisible();
  await marcela.getByRole('button', { name: 'Enviar', exact: true }).click();
  await expect(mensajes(diego).getByText('Hola, dejame revisar la agenda')).toBeVisible();

  await marcela.getByRole('button', { name: 'Transferir', exact: true }).click();
  const dialogo = marcela.getByRole('dialog', { name: 'Transferir chat' });
  await dialogo.getByRole('radio', { name: /^Diego Castillo/ }).click();
  await dialogo.getByLabel(/^Nota para quien recibe/).fill('Quiere cita mañana temprano');
  await dialogo.getByRole('button', { name: 'Asignar', exact: true }).click();

  // El chat pasa a Diego, con la nota, y deja de estar al alcance de Marcela.
  await expect(mensajes(diego).getByText('Quiere cita mañana temprano')).toBeVisible();
  await expect(diego.getByRole('button', { name: /^Avisos: \d+ sin leer/ })).toBeVisible();
  await expect(marcela.getByText('Este chat ya no está a tu cargo')).toBeVisible();

  await diego.getByRole('button', { name: 'Más acciones' }).click();
  await diego.getByRole('menuitem', { name: 'Historial de asignación' }).click();
  const historial = diego.getByRole('dialog', { name: 'Historial de asignación' });
  await expect(historial.getByText('Quiere cita mañana temprano')).toBeVisible();
  await expect(historial.getByRole('listitem')).toHaveCount(2);

  await deDiego.close();
  await deMarcela.close();
});
