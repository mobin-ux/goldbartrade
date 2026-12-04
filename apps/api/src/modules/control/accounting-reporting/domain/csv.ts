/** Byte order mark: Excel reads the CSV as UTF-8 (Persian) only with it (P5-15). */
export const BOM = String.fromCharCode(0xfeff);

/** One CSV cell: quoted when it holds a comma, quote or line break. */
export const csvCell = (v: string): string => (/[",\r\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v);

/** A whole CSV file: BOM, header, rows, CRLF line ends (as Excel writes them). */
export function toCsv(header: readonly string[], rows: ReadonlyArray<readonly string[]>): string {
  return `${BOM}${[header, ...rows].map((r) => r.map(csvCell).join(',')).join('\r\n')}\r\n`;
}
