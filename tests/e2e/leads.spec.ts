import { readFile } from 'node:fs/promises';
import { expect, test } from '@playwright/test';
import { cliente, sesion } from './ayuda';

test.use({ storageState: sesion('admin') });

test('crea un lead, detecta el duplicado y une las dos fichas', async ({ page }) => {
  const ana = cliente('Ana Prueba');
  const crear = async (nombre: string, correo: string) => {
    await page.goto('/leads');
    await page.getByRole('button', { name: 'Nuevo lead' }).click();
    const ficha = page.getByRole('dialog', { name: 'Nuevo lead' });
    await ficha.getByLabel('Nombre').fill(nombre);
    await ficha.getByLabel('Teléfono').fill(ana.telefono);
    await ficha.getByLabel('Correo').fill(correo);
    await ficha.getByRole('button', { name: 'Crear lead' }).click();
    return ficha;
  };

  await crear(ana.nombre, '');
  const panel = page.getByRole('dialog', { name: 'Ficha del lead' });
  await expect(panel.getByRole('heading', { name: ana.nombre })).toBeVisible();

  const segunda = await crear(`${ana.nombre} otra vez`, 'ana.prueba@correo.example');
  await expect(segunda.getByText(ana.nombre, { exact: false }).first()).toBeVisible();
  await segunda.getByRole('button', { name: 'Crear igual' }).click();
  await expect(panel.getByRole('heading', { name: `${ana.nombre} otra vez` })).toBeVisible();

  await page.goto('/leads?vista=duplicados');
  const grupo = page.locator('section').filter({ hasText: ana.nombre }).last();
  await grupo.getByRole('button', { name: 'Unir fichas' }).click();
  await page.getByRole('button', { name: 'Unir', exact: true }).click();
  await expect(page.getByText('Fichas unidas')).toBeVisible();
  await expect(page.getByText(`${ana.nombre} otra vez`)).toHaveCount(0);

  await page.goto('/leads');
  await page.getByRole('searchbox', { name: /^Buscar nombre/ }).fill(ana.nombre);
  await expect(page.getByRole('table').getByRole('row')).toHaveCount(2);
  await page.getByRole('table').getByRole('button', { name: ana.nombre }).click();
  // La que se quedó heredó el correo de la otra.
  await expect(panel.getByText('ana.prueba@correo.example')).toBeVisible();
});

test('importa un CSV de Excel y explica cada fila con problema', async ({ page }) => {
  const nuevo = cliente('José Importado');
  const csv = [
    'Nombre;Teléfono;Correo;Ciudad;Valor;Consentimiento',
    `${nuevo.nombre};${nuevo.telefono};jose${nuevo.telefono.slice(1)}@correo.example;León;120;sí`,
    `${nuevo.nombre} repetido;${nuevo.telefono};;;;no`,
    'Sin contacto;;;;;',
  ].join('\r\n');
  await page.goto('/leads');
  await page.getByRole('button', { name: 'Importar' }).click();
  const dialogo = page.getByRole('dialog', { name: 'Importar leads' });
  await dialogo.locator('input[type=file]').setInputFiles({
    name: 'clientes.csv',
    mimeType: 'text/csv',
    buffer: Buffer.from(`\uFEFF${csv}`, 'utf8'),
  });
  await expect(dialogo.getByLabel('Teléfono', { exact: true })).toHaveValue('Teléfono');
  await dialogo.getByRole('checkbox', { name: /^Tengo el permiso/ }).check();
  await dialogo.getByRole('button', { name: 'Importar 3 filas' }).click();
  await expect(dialogo.getByText('1 creados, 0 actualizados, 1 omitidos, 1 con error.')).toBeVisible();
  await expect(dialogo.getByText(/^Fila 4:/)).toBeVisible();
  await dialogo.getByRole('button', { name: 'Listo' }).click();

  await page.getByRole('searchbox', { name: /^Buscar nombre/ }).fill('José Importado');
  await expect(page.getByRole('table').getByRole('button', { name: nuevo.nombre }).first()).toBeVisible();
});

test('exporta los leads a CSV', async ({ page }) => {
  await page.goto('/leads');
  const descarga = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Exportar' }).click();
  const archivo = await descarga;
  expect(archivo.suggestedFilename()).toMatch(/\.csv$/);
  const texto = await readFile(await archivo.path(), 'utf8');
  const [encabezado, ...filas] = texto.trim().split('\n');
  expect(encabezado).toContain('Nombre');
  expect(encabezado).toContain('Teléfono');
  expect(filas.length).toBeGreaterThan(100);
});

test('mueve una tarjeta del pipeline arrastrando, con teclado y desde el menú', async ({ page }) => {
  const luz = cliente('Luz Prueba');
  await page.goto('/pipeline');
  await page.getByRole('button', { name: 'Nuevo lead' }).click();
  const ficha = page.getByRole('dialog', { name: 'Nuevo lead' });
  await ficha.getByLabel('Nombre').fill(luz.nombre);
  await ficha.getByLabel('Teléfono').fill(luz.telefono);
  await ficha.getByRole('button', { name: 'Crear lead' }).click();
  await expect(page.getByText('Lead creado')).toBeVisible();
  await page.goto('/pipeline');

  const columna = (nombre: string) => page.getByRole('region', { name: nombre, exact: true });
  const tarjeta = page.getByRole('button', { name: new RegExp(`^${luz.nombre} `) });
  await expect(columna('Nuevo').getByRole('button', { name: new RegExp(`^${luz.nombre} `) })).toBeVisible();

  // Con el mouse
  const origen = (await tarjeta.boundingBox())!;
  const destino = (await columna('Contactado').boundingBox())!;
  await page.mouse.move(origen.x + 40, origen.y + 20);
  await page.mouse.down();
  await page.mouse.move(origen.x + 80, origen.y + 40, { steps: 5 });
  await page.mouse.move(destino.x + destino.width / 2, destino.y + 200, { steps: 12 });
  await page.mouse.up();
  await expect(page.getByText(`${luz.nombre} pasó a Contactado`)).toBeVisible();
  await expect(columna('Contactado').getByRole('button', { name: new RegExp(`^${luz.nombre} `) })).toBeVisible();

  // Con teclado: espacio la toma, cada flecha pasa una etapa y espacio la suelta
  await tarjeta.focus();
  await page.keyboard.press('Space');
  await expect(page.getByText('Sobre Contactado')).toBeAttached();
  await page.keyboard.press('ArrowRight');
  await expect(page.getByText('Sobre Cita agendada')).toBeAttached();
  await page.keyboard.press('Space');
  await expect(page.getByText(`${luz.nombre} pasó a Cita agendada`)).toBeVisible();
  await expect(columna('Cita agendada').getByRole('button', { name: new RegExp(`^${luz.nombre} `) })).toBeVisible();

  // Desde el menú: al ganar pide el valor de la venta
  await page.getByRole('button', { name: `Mover a ${luz.nombre}` }).click();
  await page.getByRole('menuitem', { name: 'Tratamiento aceptado' }).click();
  const venta = page.getByRole('dialog', { name: 'Registrar venta' });
  await venta.getByLabel(/^Valor de la venta/).fill('350');
  await venta.getByRole('button', { name: 'Guardar venta' }).click();
  await expect(page.getByText(`${luz.nombre} pasó a Tratamiento aceptado`)).toBeVisible();

  // Al perder pide el motivo
  await page.getByRole('button', { name: `Mover a ${luz.nombre}` }).click();
  await page.getByRole('menuitem', { name: 'Perdido' }).click();
  const perdido = page.getByRole('dialog', { name: 'Marcar como perdido' });
  await expect(perdido.getByRole('button', { name: 'Marcar perdido' })).toBeDisabled();
  await perdido.getByLabel('Motivo').selectOption({ index: 1 });
  await perdido.getByRole('button', { name: 'Marcar perdido' }).click();
  await expect(page.getByText(`${luz.nombre} pasó a Perdido`)).toBeVisible();
});
