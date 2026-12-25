/** Texto: normalización, búsqueda y variables de plantillas. */

/** Minúsculas, sin acentos y con espacios simples. */
export function normalize(text: string): string {
  return text
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

export function initials(name: string): string {
  const words = name.trim().split(/\s+/).filter(Boolean);
  const first = words[0]?.[0] ?? '?';
  const second = words.length > 1 ? (words[words.length - 1]?.[0] ?? '') : '';
  return (first + second).toUpperCase();
}

export function firstName(name: string): string {
  return name.trim().split(/\s+/)[0] ?? '';
}

export function truncate(text: string, max: number): string {
  const clean = text.replace(/\s+/g, ' ').trim();
  return clean.length <= max ? clean : `${clean.slice(0, max - 1).trimEnd()}…`;
}

const MAX_TOKENS = 60;
const MAX_PREFIX = 12;

/**
 * Prefijos para buscar en Firestore, que no tiene búsqueda de texto. "Ana López"
 * genera an, ana, lo, lop… El teléfono se puede buscar por el inicio o el final.
 */
export function searchTokens(input: {
  name: string;
  phone?: string | null;
  email?: string;
  username?: string | null;
}): string[] {
  const out = new Set<string>();
  const words = normalize(`${input.name} ${input.username ?? ''}`)
    .split(/[^a-z0-9ñ]+/)
    .filter((w) => w.length > 1);
  for (const word of words) {
    for (let i = 2; i <= Math.min(word.length, MAX_PREFIX); i++) out.add(word.slice(0, i));
  }
  const phone = input.phone ?? '';
  if (phone.length >= 4) {
    for (const size of [4, 5, 6, 7, 8]) if (phone.length >= size) out.add(phone.slice(-size));
    for (const size of [6, 8, 10]) if (phone.length >= size) out.add(phone.slice(0, size));
    out.add(phone);
  }
  const mail = normalize(input.email ?? '');
  if (mail) out.add(mail.split('@')[0]!.slice(0, 24)).add(mail);
  return [...out].slice(0, MAX_TOKENS);
}

/** Token para consultar el índice y función que filtra con la búsqueda completa. */
export function parseQuery(query: string): { token: string | null; words: string[] } {
  const raw = normalize(query);
  if (raw.includes('@')) return { token: raw, words: [raw] };
  const digits = raw.replace(/\D/g, '');
  if (digits.length >= 4 && digits.length >= raw.replace(/[\s+()-]/g, '').length) {
    return { token: digits.length > 8 ? digits : digits.slice(-8), words: [digits] };
  }
  const words = raw.split(/[^a-z0-9ñ]+/).filter((w) => w.length > 1);
  const longest = [...words].sort((a, b) => b.length - a.length)[0];
  return { token: longest ? longest.slice(0, MAX_PREFIX) : null, words };
}

export function matchesWords(haystack: string, words: string[]): boolean {
  const text = normalize(haystack);
  return words.every((w) => text.includes(w));
}

// ───────────────────────── Variables

export interface ReplyContext {
  nombre: string;
  primer_nombre: string;
  asesor: string;
  negocio: string;
  ciudad: string;
  interes: string;
}

export const REPLY_VARIABLES: { key: keyof ReplyContext; label: string }[] = [
  { key: 'primer_nombre', label: 'Primer nombre del cliente' },
  { key: 'nombre', label: 'Nombre completo del cliente' },
  { key: 'asesor', label: 'Tu nombre' },
  { key: 'negocio', label: 'Nombre del negocio' },
  { key: 'ciudad', label: 'Ciudad del cliente' },
  { key: 'interes', label: 'Interés del cliente' },
];

/** Reemplaza {{variable}}. Lo desconocido o vacío se deja a la vista para corregirlo. */
export function fillVariables(text: string, context: ReplyContext): string {
  return text.replace(/\{\{\s*([a-z_]+)\s*\}\}/gi, (whole, key: string) => {
    const value = context[key.toLowerCase() as keyof ReplyContext];
    return value ? value : whole;
  });
}

/** Números usados como {{1}}, {{2}}… en una plantilla de WhatsApp. */
export function templateIndexes(body: string): number[] {
  const found = new Set<number>();
  for (const m of body.matchAll(/\{\{\s*(\d+)\s*\}\}/g)) found.add(Number(m[1]));
  return [...found].sort((a, b) => a - b);
}

export function fillIndexes(body: string, values: string[]): string {
  return body.replace(/\{\{\s*(\d+)\s*\}\}/g, (whole, n: string) => values[Number(n) - 1] ?? whole);
}
