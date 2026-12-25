/** Colores con nombre: cada tema define su tono en globals.css. */
export const COLORS = [
  'gris',
  'lima',
  'verde',
  'cian',
  'azul',
  'violeta',
  'rosa',
  'rojo',
  'naranja',
  'ambar',
] as const;

export type ColorName = (typeof COLORS)[number];

export function colorVar(name: string): string {
  return `var(--c-${COLORS.includes(name as ColorName) ? name : 'gris'})`;
}

/** Color estable para un avatar a partir del nombre o ID */
export function colorFor(seed: string): ColorName {
  let hash = 0;
  for (let i = 0; i < seed.length; i++) hash = (hash * 31 + seed.charCodeAt(i)) >>> 0;
  return COLORS[1 + (hash % (COLORS.length - 1))]!;
}
