import { expect, type Page } from '@playwright/test';

export type Rol = 'asesor' | 'supervisor' | 'admin' | 'lectura' | 'superadmin';

export const BOTON: Record<Rol, RegExp> = {
  asesor: /^Asesor/,
  supervisor: /^Supervisor/,
  admin: /^Admin/,
  lectura: /^Solo lectura/,
  superadmin: /^Superadmin/,
};

/** Sesión guardada por entrar.setup.ts: `test.use({ storageState: sesion('admin') })` */
export const sesion = (rol: Rol) => `test-results/.sesiones/${rol}.json`;

/** Nombre y teléfono nuevos, para que las pruebas no se pisen entre sí. */
export function cliente(nombre: string) {
  const n = String(Math.floor(Math.random() * 1_000_000)).padStart(6, '0');
  return { nombre: `${nombre} ${n}`, telefono: `+50587${n}` };
}

/** Escribe como cliente desde el simulador, por el mismo camino que un mensaje real. */
export async function escribirComoCliente(
  page: Page,
  quien: { nombre: string; telefono: string },
  mensaje: string,
  opciones: { anuncio?: boolean; numero?: string } = {},
) {
  await page.goto('/simulador');
  await page.getByLabel('Nombre', { exact: true }).fill(quien.nombre);
  await page.getByLabel('Teléfono', { exact: true }).fill(quien.telefono);
  if (opciones.numero) {
    const numero = page.getByLabel('Número del negocio');
    const opcion = numero.getByRole('option', { name: opciones.numero });
    await numero.selectOption((await opcion.getAttribute('value'))!);
  }
  if (opciones.anuncio) await page.getByLabel('Cómo llegó').selectOption('a');
  await page.getByLabel('Mensaje', { exact: true }).fill(mensaje);
  await page.getByRole('button', { name: 'Enviar como cliente' }).click();
  await expect(page.getByText(`Llegó el mensaje de ${quien.nombre}`)).toBeVisible();
}

export const mensajes = (page: Page) => page.getByRole('list', { name: 'Mensajes' });

/** Junta los errores de la página: una pantalla que "se ve bien" no debe esconderlos. */
export function vigilar(page: Page) {
  const errores: string[] = [];
  page.on('pageerror', (e) => errores.push(e.message));
  page.on('response', (r) => {
    if (r.status() >= 500) errores.push(`${r.status()} ${r.url()}`);
  });
  return errores;
}
