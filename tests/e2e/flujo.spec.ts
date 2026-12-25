import { expect, test } from '@playwright/test';
import { cliente, escribirComoCliente, mensajes, sesion, vigilar } from './ayuda';

test.use({ storageState: sesion('asesor') });

/** El recorrido completo de una conversación, de la primera palabra al cierre. */
test('un cliente escribe desde un anuncio y el asesor lo atiende hasta cerrar', async ({ page }) => {
  test.setTimeout(120_000);
  const errores = vigilar(page);
  const rosa = cliente('Rosa Prueba');

  await test.step('entra a la cola con los datos del anuncio', async () => {
    await escribirComoCliente(page, rosa, 'Hola, vi el anuncio de la limpieza dental', {
      anuncio: true,
      numero: 'Sucursal Masaya',
    });
    await page.goto('/bandeja');
    await page.getByRole('tab', { name: /^Sin asignar/ }).click();
    await page.getByRole('button', { name: new RegExp(`^${rosa.nombre}`) }).click();
    await expect(mensajes(page).getByText('Llegó desde un anuncio')).toBeVisible();
    await expect(mensajes(page).getByText('Hola, vi el anuncio de la limpieza dental')).toBeVisible();
    await expect(page.getByText(/Vence en 1\d min/).first()).toBeVisible();
  });

  await test.step('lo toma', async () => {
    await page.getByRole('button', { name: 'Tomar chat' }).click();
    await expect(page.getByLabel('Mensaje', { exact: true })).toBeVisible();
    await expect(page.getByText(/Ventana: 2[34] h/)).toBeVisible();
  });

  await test.step('responde con una respuesta rápida y ve que lo leyeron', async () => {
    const campo = page.getByLabel('Mensaje', { exact: true });
    await campo.click();
    await campo.pressSequentially('/ho', { delay: 30 });
    await expect(page.getByRole('listbox', { name: 'Respuestas rápidas' })).toBeVisible();
    await page.keyboard.press('Enter');
    // La variable del nombre ya viene llena.
    await expect(campo).toHaveValue(/Rosa/);
    await page.getByRole('button', { name: 'Enviar', exact: true }).click();
    await expect(campo).toHaveValue('');
    await expect(mensajes(page).getByText('Leído')).toBeVisible({ timeout: 30_000 });
  });

  await test.step('deja una nota que el cliente no ve', async () => {
    await page.getByRole('button', { name: 'Escribir nota interna' }).click();
    await page.getByLabel('Nota interna').fill('Prefiere cita por la tarde');
    await page.getByRole('button', { name: 'Guardar nota' }).click();
    await expect(mensajes(page).getByText('Nota interna de Marcela Ruiz')).toBeVisible();
  });

  await test.step('avanza la etapa y crea un recordatorio desde la ficha', async () => {
    const ficha = page.getByRole('complementary', { name: 'Ficha del lead' });
    await ficha.getByRole('combobox', { name: 'Etapa' }).selectOption({ label: 'Cita agendada' });
    await expect(ficha.getByText('Pasó de Nuevo a Cita agendada')).toBeVisible();
    await ficha.getByRole('button', { name: 'Agregar' }).click();
    const tarea = page.getByRole('dialog', { name: 'Nueva tarea' });
    await tarea.getByLabel('Qué hay que hacer').fill('Confirmar la cita');
    await tarea.getByRole('button', { name: 'Guardar' }).click();
    await expect(tarea).toBeHidden();
    await expect(ficha.getByRole('checkbox', { name: 'Completar: Confirmar la cita' })).toBeVisible();
  });

  await test.step('cierra el chat y queda en Cerrados', async () => {
    await page.getByRole('button', { name: 'Cerrar', exact: true }).click();
    const cerrar = page.getByRole('dialog', { name: 'Cerrar chat' });
    await cerrar.getByLabel('Resultado').fill('Cita agendada');
    await cerrar.getByRole('button', { name: 'Cerrar chat' }).click();
    await expect(page.getByText(/^Chat cerrado .*Cita agendada$/)).toBeVisible();
    await page.getByRole('tab', { name: 'Cerrados' }).click();
    await expect(page.getByRole('button', { name: new RegExp(`^${rosa.nombre}`) })).toBeVisible();
  });

  await test.step('si el cliente vuelve a escribir, regresa con quien lo atendió', async () => {
    await escribirComoCliente(page, rosa, '¿Puedo mover la cita?', { numero: 'Sucursal Masaya' });
    await page.goto('/bandeja');
    await page.getByRole('tab', { name: /^Míos/ }).click();
    await page.getByRole('button', { name: new RegExp(`^${rosa.nombre}`) }).click();
    await expect(mensajes(page).getByText('¿Puedo mover la cita?')).toBeVisible();
  });
  expect(errores).toEqual([]);
});

test('con la ventana de 24 horas cerrada solo deja enviar una plantilla', async ({ page }) => {
  await page.goto('/bandeja');
  // La demo deja un chat de Marcela en este estado: es el más viejo de su lista.
  const lista = page.getByRole('region', { name: 'Chats' }).getByRole('list');
  await lista.getByRole('listitem').last().getByRole('button').click();
  await expect(page.getByText('La ventana de 24 horas está cerrada')).toBeVisible();
  await expect(page.getByLabel('Mensaje', { exact: true })).toBeHidden();
  await page.getByRole('button', { name: 'Enviar plantilla' }).click();
  const dialogo = page.getByRole('dialog', { name: 'Enviar plantilla' });
  const enviar = dialogo.getByRole('button', { name: 'Enviar', exact: true });
  await expect(enviar).toBeDisabled();
  await dialogo.getByRole('radio').first().click();
  await expect(enviar).toBeEnabled();
  await dialogo.getByRole('button', { name: 'Cancelar' }).click();
});
