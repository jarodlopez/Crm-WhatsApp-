/**
 * Teléfonos en formato internacional, solo dígitos ("50588880001"), igual que
 * los entrega WhatsApp.
 */

interface Country {
  code: string;
  name: string;
  dial: string;
  /** Longitudes válidas del número nacional */
  lengths: number[];
}

export const COUNTRIES: Country[] = [
  { code: 'NI', name: 'Nicaragua', dial: '505', lengths: [8] },
  { code: 'CR', name: 'Costa Rica', dial: '506', lengths: [8] },
  { code: 'SV', name: 'El Salvador', dial: '503', lengths: [8] },
  { code: 'GT', name: 'Guatemala', dial: '502', lengths: [8] },
  { code: 'HN', name: 'Honduras', dial: '504', lengths: [8] },
  { code: 'PA', name: 'Panamá', dial: '507', lengths: [8, 7] },
  { code: 'MX', name: 'México', dial: '52', lengths: [10] },
  { code: 'CO', name: 'Colombia', dial: '57', lengths: [10] },
  { code: 'PE', name: 'Perú', dial: '51', lengths: [9] },
  { code: 'CL', name: 'Chile', dial: '56', lengths: [9] },
  { code: 'AR', name: 'Argentina', dial: '54', lengths: [10, 11] },
  { code: 'EC', name: 'Ecuador', dial: '593', lengths: [9] },
  { code: 'BO', name: 'Bolivia', dial: '591', lengths: [8] },
  { code: 'PY', name: 'Paraguay', dial: '595', lengths: [9] },
  { code: 'UY', name: 'Uruguay', dial: '598', lengths: [8] },
  { code: 'VE', name: 'Venezuela', dial: '58', lengths: [10] },
  { code: 'DO', name: 'República Dominicana', dial: '1', lengths: [10] },
  { code: 'US', name: 'Estados Unidos', dial: '1', lengths: [10] },
  { code: 'ES', name: 'España', dial: '34', lengths: [9] },
];

function findCountry(code: string): Country | undefined {
  return COUNTRIES.find((c) => c.code === code);
}

/** Convierte lo que escriba la persona a formato internacional, o null si no es válido. */
export function normalizePhone(raw: string, country: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  let digits = trimmed.replace(/\D/g, '');
  const international = trimmed.startsWith('+') || digits.startsWith('00');
  if (digits.startsWith('00')) digits = digits.slice(2);

  const local = findCountry(country);
  if (!international && local) {
    const national = digits.replace(/^0+/, '');
    if (local.lengths.includes(national.length)) digits = local.dial + national;
  }
  if (digits.length < 8 || digits.length > 15 || digits.startsWith('0')) return null;
  return canonicalPhone(digits);
}

/**
 * México y Argentina tienen dos formas válidas del mismo número (52 1… y 54 9…).
 * Se unifican para que la misma persona no aparezca dos veces.
 */
export function canonicalPhone(digits: string): string {
  if (/^521\d{10}$/.test(digits)) return `52${digits.slice(3)}`;
  if (/^54\d{10}$/.test(digits) && digits[2] !== '9') return `549${digits.slice(2)}`;
  return digits;
}

/** "50588880001" → "+505 8888 0001" */
export function formatPhone(digits: string | null | undefined): string {
  if (!digits) return '';
  const country = COUNTRIES.find(
    (c) => digits.startsWith(c.dial) && c.lengths.includes(digits.length - c.dial.length),
  );
  if (!country) return `+${digits}`;
  const national = digits.slice(country.dial.length);
  const groups =
    national.length === 8
      ? [national.slice(0, 4), national.slice(4)]
      : national.length === 9
        ? [national.slice(0, 3), national.slice(3, 6), national.slice(6)]
        : national.length === 10
          ? [national.slice(0, 3), national.slice(3, 6), national.slice(6)]
          : [national];
  return `+${country.dial} ${groups.join(' ')}`;
}

/** Para mostrar sin exponer el número completo */
export function maskPhone(digits: string | null): string {
  if (!digits) return '';
  return `+${digits.slice(0, 3)} •••• ${digits.slice(-4)}`;
}
