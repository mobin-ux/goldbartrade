import { attribute, scanMarkup } from './markup.js';
import { openZip } from './zip.js';

/** Built-in Excel number formats that show a date or a time (ECMA-376 §18.8.30). */
const DATE_FORMATS = new Set([14, 15, 16, 17, 18, 19, 20, 21, 22, 27, 28, 29, 30, 31, 32, 33, 34, 35, 36, 45, 46, 47, 50, 51, 52, 53, 54, 55, 56, 57, 58]);

/** `"B"` → 1, `"AA"` → 26; -1 when there is no column part. */
function columnIndex(ref: string | null): number {
  const letters = /^[A-Z]{1,3}/.exec(ref ?? '')?.[0];
  if (!letters) return -1;
  let n = 0;
  for (const ch of letters) n = n * 26 + (ch.charCodeAt(0) - 64);
  return n - 1;
}

function sharedStrings(xml: string | null): string[] {
  const out: string[] = [];
  if (xml === null) return out;
  let current: string | null = null;
  let inText = false;
  let phonetic = false;
  for (const tok of scanMarkup(xml)) {
    if (tok.type === 'open') {
      if (tok.name === 'si') {
        if (tok.selfClosing) out.push('');
        else current = '';
      } else if (tok.name === 't') inText = !tok.selfClosing;
      else if (tok.name === 'rph') phonetic = !tok.selfClosing;
    } else if (tok.type === 'close') {
      if (tok.name === 'si' && current !== null) {
        out.push(current);
        current = null;
      } else if (tok.name === 't') inText = false;
      else if (tok.name === 'rph') phonetic = false;
    } else if (inText && !phonetic && current !== null) current += tok.text;
  }
  return out;
}

/** For each cell style: does it show the number as a date or time? */
function dateStyles(xml: string | null): boolean[] {
  const out: boolean[] = [];
  if (xml === null) return out;
  const custom = new Map<number, boolean>();
  let inCellXfs = false;
  for (const tok of scanMarkup(xml)) {
    if (tok.type === 'text') continue;
    if (tok.name === 'cellxfs') inCellXfs = tok.type === 'open' && !tok.selfClosing;
    if (tok.type !== 'open') continue;
    if (tok.name === 'numfmt') {
      const code = (attribute(tok.attrs, 'formatCode') ?? '').replace(/"[^"]*"|\\.|\[(?![hms]+\])[^\]]*\]/gi, '');
      custom.set(Number(attribute(tok.attrs, 'numFmtId')), /[ymdhs]/i.test(code) && !/[0#?]/.test(code.replace(/[.,]0+/g, '')));
    } else if (tok.name === 'xf' && inCellXfs) {
      const id = Number(attribute(tok.attrs, 'numFmtId') ?? 0);
      out.push(custom.get(id) ?? DATE_FORMATS.has(id));
    }
  }
  return out;
}

const two = (n: number): string => String(n).padStart(2, '0');

/** Excel serial day → `YYYY-MM-DD HH:mm:ss` (Gregorian wall clock), or `HH:mm:ss` for a bare time. */
function serialToText(raw: string, date1904: boolean): string {
  const serial = Number(raw);
  if (!Number.isFinite(serial) || serial < 0 || serial > 2_958_466) return raw;
  const seconds = Math.round(serial * 86_400);
  const d = new Date(Date.UTC(date1904 ? 1904 : 1899, date1904 ? 0 : 11, date1904 ? 1 : 30) + seconds * 1000);
  const time = `${two(d.getUTCHours())}:${two(d.getUTCMinutes())}:${two(d.getUTCSeconds())}`;
  return serial < 1 ? time : `${d.getUTCFullYear()}-${two(d.getUTCMonth() + 1)}-${two(d.getUTCDate())} ${time}`;
}

/**
 * A stored number as exact text. Excel keeps 15 digits: a longer number in exponent form has lost
 * its last digits, so it is left as written and can never pass for a tracking number.
 */
function numberText(raw: string): string {
  const m = /^(-?)(\d)(?:\.(\d+))?E\+?(\d{1,2})$/i.exec(raw.trim());
  if (!m) return raw.trim().replace(/^(-?\d+)\.0+$/, '$1');
  const digits = m[2]! + (m[3] ?? '');
  const exponent = Number(m[4]);
  if (digits.length > 15 || exponent < digits.length - 1) return raw.trim();
  return m[1]! + digits.padEnd(exponent + 1, '0');
}

function sheetRows(xml: string, strings: readonly string[], dates: readonly boolean[], date1904: boolean, maxRows: number, maxColumns: number): string[][] {
  const rows: string[][] = [];
  let row: string[] | null = null;
  let cell: { column: number; type: string; date: boolean } | null = null;
  let value = '';
  let reading = false;
  for (const tok of scanMarkup(xml)) {
    if (tok.type === 'text') {
      if (reading) value += tok.text;
      continue;
    }
    if (tok.type === 'open') {
      if (tok.name === 'row') {
        row = [];
        rows.push(row);
        if (rows.length > maxRows) throw new Error('too many rows');
      } else if (tok.name === 'c' && row) {
        const at = columnIndex(attribute(tok.attrs, 'r'));
        cell = { column: at < 0 ? row.length : at, type: attribute(tok.attrs, 't') ?? 'n', date: dates[Number(attribute(tok.attrs, 's') ?? 0)] ?? false };
        value = '';
        if (tok.selfClosing) cell = null;
      } else if ((tok.name === 'v' || tok.name === 't') && cell) reading = !tok.selfClosing;
    } else if (tok.name === 'v' || tok.name === 't') reading = false;
    else if (tok.name === 'c' && cell && row) {
      if (cell.column < maxColumns) {
        while (row.length < cell.column) row.push('');
        const text =
          cell.type === 's' ? (strings[Number(value)] ?? '') : cell.type !== 'n' ? value : value === '' ? '' : cell.date ? serialToText(value, date1904) : numberText(value);
        row[cell.column] = text;
      }
      cell = null;
    }
  }
  return rows;
}

/** The rows of the first visible sheet that holds data. */
export function readXlsx(bytes: Uint8Array, maxRows: number, maxColumns: number): string[][] {
  const entry = openZip(bytes);
  const workbook = entry('xl/workbook.xml');
  if (workbook === null) throw new Error('not an Excel workbook');
  const targets = new Map<string, string>();
  for (const tok of scanMarkup(entry('xl/_rels/workbook.xml.rels') ?? '')) {
    if (tok.type === 'open' && tok.name === 'relationship') targets.set(attribute(tok.attrs, 'Id') ?? '', attribute(tok.attrs, 'Target') ?? '');
  }
  const sheets: string[] = [];
  let date1904 = false;
  for (const tok of scanMarkup(workbook)) {
    if (tok.type !== 'open') continue;
    if (tok.name === 'workbookpr') date1904 = /^(1|true)$/i.test(attribute(tok.attrs, 'date1904') ?? '');
    if (tok.name === 'sheet' && !/hidden/i.test(attribute(tok.attrs, 'state') ?? '')) {
      const target = targets.get(/\sr:id\s*=\s*["']([^"']+)/i.exec(tok.attrs)?.[1] ?? '');
      if (target) sheets.push(target.startsWith('/') ? target.slice(1) : `xl/${target.replace(/^\.\//, '')}`);
    }
  }
  if (sheets.length === 0) sheets.push('xl/worksheets/sheet1.xml');
  const strings = sharedStrings(entry('xl/sharedStrings.xml'));
  const dates = dateStyles(entry('xl/styles.xml'));
  for (const name of sheets) {
    const xml = entry(name);
    if (xml === null) continue;
    const rows = sheetRows(xml, strings, dates, date1904, maxRows, maxColumns);
    if (rows.some((r) => r.some((c) => c.trim() !== ''))) return rows;
  }
  return [];
}
