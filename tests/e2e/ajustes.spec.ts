import { expect, test } from '@playwright/test';
import { cliente, escribirComoCliente, sesion } from './ayuda';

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

test('el horario se guarda, avisa si cierra al día siguiente y no acepta uno vacío', async ({ page }) => {
  await page.goto('/ajustes?seccion=horario');
  const cierra = page.getByLabel('Sábado, cierra');
  await expect(cierra).toHaveValue(/^\d/);
  const original = await cierra.inputValue();

  await cierra.fill('02:00');
  await expect(page.getByText('del día siguiente')).toBeVisible();
  // Abrir y cerrar a la misma hora no dice nada: se explica y no se guarda.
  await cierra.fill('08:00');
  await page.getByRole('button', { name: 'Guardar', exact: true }).click();
  await expect(page.getByText('La hora de cierre debe ser distinta a la de apertura').first()).toBeVisible();

  await cierra.fill('14:30');
  await page.getByRole('button', { name: 'Agregar feriado' }).click();
  await page.getByRole('textbox', { name: 'Nombre' }).last().fill('Día de prueba');
  await page.getByRole('button', { name: 'Guardar', exact: true }).click();
  await expect(page.getByText('Cambios guardados')).toBeVisible();

  await page.reload();
  await expect(cierra).toHaveValue('14:30');
  await page.getByRole('button', { name: 'Quitar Día de prueba' }).click();
  await cierra.fill(original);
  await page.getByRole('button', { name: 'Guardar', exact: true }).click();
  await expect(page.getByText('Cambios guardados')).toBeVisible();
});

test('crea un equipo y una regla que le manda los chats que la cumplen', async ({ page }) => {
  test.setTimeout(120_000);
  const id = sello();
  const equipo = `Equipo ${id}`;
  const palabra = `clave${id}`;
  const quien = cliente('Regla Prueba');

  await test.step('equipo nuevo, con reparto manual', async () => {
    await page.goto('/ajustes?seccion=equipos');
    await page.getByRole('button', { name: 'Nuevo equipo' }).click();
    const ficha = page.getByRole('dialog', { name: 'Nuevo equipo' });
    await ficha.getByLabel('Nombre').fill(equipo);
    await ficha.getByLabel('Cómo se reparten').selectOption('manual');
    await ficha.getByLabel('Primera respuesta').fill('5');
    await ficha.getByRole('button', { name: 'Guardar' }).click();
    await expect(ficha).toBeHidden();
    const fila = page.getByRole('listitem').filter({ hasText: equipo });
    await expect(fila.getByText(/Manual\. Primera respuesta: 5 min/)).toBeVisible();
  });

  await test.step('regla por palabra', async () => {
    await page.goto('/ajustes?seccion=reglas');
    await page.getByRole('button', { name: 'Agregar regla' }).click();
    const regla = page.getByRole('listitem').filter({ has: page.getByLabel('Nombre de la regla') }).last();
    await regla.getByLabel('Nombre de la regla').fill(`Regla ${id}`);
    await regla.getByLabel('El mensaje contiene').fill(palabra);
    await regla.getByLabel('El mensaje contiene').press('Enter');
    await regla.getByLabel('Va al equipo').selectOption({ label: equipo });
    await page.getByRole('button', { name: 'Guardar', exact: true }).click();
    await expect(page.getByText('Cambios guardados')).toBeVisible();
  });

  await test.step('el chat llega a ese equipo', async () => {
    await escribirComoCliente(page, quien, `Hola, pregunto por ${palabra}`);
    await page.goto('/bandeja');
    await page.getByRole('tab', { name: /^Sin asignar/ }).click();
    await page.getByRole('button', { name: new RegExp(`^${quien.nombre}`) }).click();
    await expect(page.getByRole('complementary').getByText(equipo)).toBeVisible();
  });

  await test.step('con chats adentro no se borra; vacío, sí', async () => {
    await page.goto('/ajustes?seccion=reglas');
    await page.getByRole('button', { name: `Quitar Regla ${id}` }).click();
    await page.getByRole('button', { name: 'Guardar', exact: true }).click();
    await expect(page.getByText('Cambios guardados')).toBeVisible();

    const borrar = async () => {
      await page.goto('/ajustes?seccion=equipos');
      await page.getByRole('button', { name: `Borrar ${equipo}` }).click();
      await page.getByRole('dialog', { name: 'Borrar equipo' }).getByRole('button', { name: 'Borrar', exact: true }).click();
    };
    await borrar();
    await expect(page.getByText('Todavía tiene 1 chat abierto, 1 lead.').first()).toBeVisible();

    await page.goto('/bandeja');
    await page.getByRole('tab', { name: /^Sin asignar/ }).click();
    await page.getByRole('button', { name: new RegExp(`^${quien.nombre}`) }).click();
    await page.getByRole('button', { name: 'Asignar', exact: true }).click();
    const pase = page.getByRole('dialog', { name: 'Asignar chat' });
    await pase.getByRole('radio', { name: 'A la cola de un equipo' }).click();
    await pase.getByRole('radio', { name: /^Citas y recepción/ }).click();
    await pase.getByRole('button', { name: 'Enviar al equipo' }).click();
    await expect(pase).toBeHidden();

    await borrar();
    await expect(page.getByText('Equipo borrado')).toBeVisible();
    await expect(page.getByRole('listitem').filter({ hasText: equipo })).toBeHidden();
  });
});

test('agrega un producto y sale como sugerencia de interés', async ({ page }) => {
  const producto = `Producto ${sello()}`;
  await page.goto('/ajustes?seccion=catalogo');
  await page.getByRole('button', { name: 'Agregar producto o servicio' }).click();
  await page.getByLabel('Nombre', { exact: true }).last().fill(producto);
  await page.getByLabel(/^Precio en/).last().fill('45');
  await page.getByRole('button', { name: 'Guardar', exact: true }).click();
  await expect(page.getByText('Cambios guardados')).toBeVisible();

  await page.reload();
  await expect(page.getByRole('button', { name: `Quitar ${producto}` })).toBeVisible();
  await expect(page.getByLabel(/^Precio en/).last()).toHaveValue('45');
  await page.getByRole('button', { name: `Quitar ${producto}` }).click();
  await page.getByRole('button', { name: 'Guardar', exact: true }).click();
  await expect(page.getByText('Cambios guardados')).toBeVisible();
});

test('agrega y borra un número; el que ya tiene chats no se puede borrar', async ({ page }) => {
  const id = sello();
  const numero = `Número ${id}`;
  await page.goto('/ajustes?seccion=numeros');
  await page.getByRole('button', { name: 'Agregar número' }).click();
  const ficha = page.getByRole('dialog', { name: 'Agregar número' });
  await ficha.getByLabel('Nombre').fill(numero);
  await ficha.getByLabel('Teléfono').fill(`+50522${id}`);
  await ficha.getByRole('button', { name: 'Guardar' }).click();
  await expect(ficha).toBeHidden();

  const borrar = async (nombre: string) => {
    await page.getByRole('button', { name: `Acciones para ${nombre}` }).click();
    await page.getByRole('menuitem', { name: 'Borrar' }).click();
    await page.getByRole('dialog', { name: `Borrar ${nombre}` }).getByRole('button', { name: 'Borrar', exact: true }).click();
  };
  await borrar(numero);
  await expect(page.getByText('Número borrado')).toBeVisible();
  await expect(page.getByRole('button', { name: `Acciones para ${numero}` })).toBeHidden();

  await borrar('Sucursal Masaya');
  await expect(page.getByText(/Tiene conversaciones guardadas/).first()).toBeVisible();
  await page.getByRole('dialog').getByRole('button', { name: 'Cancelar' }).click();
  await expect(page.getByRole('button', { name: 'Acciones para Sucursal Masaya' })).toBeVisible();
});

test('cambia los datos del negocio y se ven en el resto de la aplicación', async ({ page }) => {
  await page.goto('/ajustes?seccion=negocio');
  const nombre = page.getByLabel('Nombre comercial');
  await expect(nombre).toHaveValue(/\S/);
  const original = await nombre.inputValue();
  const nuevo = `${original} ${sello()}`;
  await nombre.fill(nuevo);
  await page.getByRole('button', { name: 'Guardar', exact: true }).click();
  await expect(page.getByText('Cambios guardados')).toBeVisible();
  await expect(page.getByRole('link', { name: `Kodialabs CRM, ${nuevo}` })).toBeVisible();

  await nombre.fill(original);
  await page.getByRole('button', { name: 'Guardar', exact: true }).click();
  await expect(page.getByRole('link', { name: `Kodialabs CRM, ${original}`, exact: true })).toBeVisible();
});

test('agrega una etapa, aparece en el pipeline y la quita', async ({ page }) => {
  const etapa = `Etapa ${sello()}`;
  await page.goto('/ajustes?seccion=pipeline');
  await page.getByRole('button', { name: 'Agregar etapa' }).click();
  await page.getByLabel('Nombre de la etapa').last().fill(etapa);
  await page.getByRole('button', { name: `Subir ${etapa}` }).click();
  await page.getByRole('button', { name: 'Guardar', exact: true }).click();
  await expect(page.getByText('Cambios guardados')).toBeVisible();

  await page.goto('/pipeline');
  await expect(page.getByRole('region', { name: etapa, exact: true })).toBeAttached();

  await page.goto('/ajustes?seccion=pipeline');
  await page.getByRole('button', { name: `Quitar ${etapa}` }).click();
  await page.getByRole('button', { name: 'Guardar', exact: true }).click();
  await expect(page.getByText('Cambios guardados')).toBeVisible();
});

test('una palabra de baja nueva saca al cliente de las campañas', async ({ page }) => {
  const palabra = `nomas${sello()}`;
  const quien = cliente('Baja Prueba');
  await page.goto('/ajustes?seccion=mensajes');
  const palabras = page.getByLabel('Palabras').first();
  await palabras.fill(palabra);
  await palabras.press('Enter');
  await page.getByRole('button', { name: 'Guardar', exact: true }).click();
  await expect(page.getByText('Cambios guardados')).toBeVisible();

  await escribirComoCliente(page, quien, 'Hola, una consulta');
  await escribirComoCliente(page, quien, palabra.toUpperCase());
  await page.goto('/leads');
  await page.getByRole('searchbox', { name: /^Buscar nombre/ }).fill(quien.nombre);
  await page.getByRole('table').getByRole('button', { name: quien.nombre }).click();
  const panel = page.getByRole('dialog', { name: 'Ficha del lead' });
  await expect(panel.getByText('Pidió no recibir mensajes').first()).toBeVisible();

  await page.goto('/ajustes?seccion=mensajes');
  await page.getByRole('button', { name: `Quitar ${palabra}` }).click();
  await page.getByRole('button', { name: 'Guardar', exact: true }).click();
  await expect(page.getByText('Cambios guardados')).toBeVisible();
});
