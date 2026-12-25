/** Exportación CSV segura para Excel y Google Sheets. */

export type Cell = string | number | boolean | null | undefined;

/**
 * Un texto que empieza con =, +, - o @ se ejecuta como fórmula al abrir el
 * archivo. Se le antepone un apóstrofo, salvo a números y teléfonos.
 */
function neutralize(value: string): string {
  if (!/^[=+\-@\t\r]/.test(value)) return value;
  if (/^[+-]?\d[\d\s.,()-]*$/.test(value)) return value;
  return `'${value}`;
}

export function toCsv(headers: string[], rows: Cell[][]): string {
  const line = (cells: Cell[]) =>
    cells
      .map((cell) => {
        if (cell === null || cell === undefined) return '';
        if (typeof cell === 'number') return String(cell);
        if (typeof cell === 'boolean') return cell ? 'Sí' : 'No';
        const text = neutralize(cell);
        return /[",\r\n;]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
      })
      .join(',');
  // La marca BOM hace que Excel lea bien los acentos.
  return `\ufeff${[headers, ...rows].map(line).join('\r\n')}\r\n`;
}
