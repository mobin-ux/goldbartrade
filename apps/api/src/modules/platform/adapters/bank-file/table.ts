import { attribute, scanMarkup } from './markup.js';
import { readXlsx } from './xlsx.js';

export type BankFileFormat = 'XLSX' | 'CSV' | 'HTML';
export type BankFileProblem = 'EMPTY' | 'BINARY_XLS' | 'UNSUPPORTED' | 'TOO_MANY_ROWS';

export class BankFileError extends Error {
  constructor(
    readonly problem: BankFileProblem,
    message: string,
  ) {
    super(message);
    this.name = 'BankFileError';
  }
}

export interface BankFileTable {
  format: BankFileFormat;
  /** Every row as plain text cells, all of the same width; digits are ASCII. Blank rows are dropped. */
  rows: string[][];
}

export const MAX_BANK_FILE_ROWS = 20_000;
const MAX_COLUMNS = 60;

const ARABIC_DIGIT = /[\u06f0-\u06f9\u0660-\u0669]/g;
/** Direction marks, zero-width characters and BOMs that banks leave inside cells. */
const INVISIBLE = /[\u200b\u200d-\u200f\u202a-\u202e\u2060\u2066-\u2069\ufeff]/g;

/** One spelling per character: ASCII digits, Persian ye / kaf, single spaces, no invisible marks. */
export function normaliseCell(text: string): string {
  return text
    .replace(INVISIBLE, '')
    .replace(ARABIC_DIGIT, (d) => String(d.charCodeAt(0) & 0xf))
    .replace(/[يى]/g, 'ی')
    .replace(/ك/g, 'ک')
    .replace(/\s+/g, ' ')
    .trim();
}

function decodeText(bytes: Uint8Array): string {
  if (bytes[0] === 0xff && bytes[1] === 0xfe) return new TextDecoder('utf-16le').decode(bytes);
  if (bytes[0] === 0xfe && bytes[1] === 0xff) return new TextDecoder('utf-16be').decode(bytes);
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    return new TextDecoder('windows-1256').decode(bytes); // older Persian Windows exports
  }
}

function parseDelimited(text: string, delimiter: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let quoted = false;
  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i]!;
    if (quoted) {
      if (ch !== '"') cell += ch;
      else if (text[i + 1] === '"') {
        cell += '"';
        i += 1;
      } else quoted = false;
    } else if (ch === '"' && cell.trim() === '') {
      quoted = true;
      cell = '';
    } else if (ch === delimiter) {
      row.push(cell);
      cell = '';
    } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && text[i + 1] === '\n') i += 1;
      row.push(cell);
      cell = '';
      rows.push(row);
      row = [];
      if (rows.length > MAX_BANK_FILE_ROWS) throw new BankFileError('TOO_MANY_ROWS', 'too many rows');
    } else cell += ch;
  }
  if (cell !== '' || row.length > 0) rows.push([...row, cell]);
  return rows;
}

/** The separator that splits most lines into the same number of columns. */
function readDelimited(text: string): string[][] {
  const sample = text.slice(0, 20_000);
  let best = { delimiter: ',', score: 0 };
  for (const delimiter of [',', ';', '\t', '|']) {
    const widths = new Map<number, number>();
    for (const r of parseDelimited(sample, delimiter)) if (r.length > 1) widths.set(r.length, (widths.get(r.length) ?? 0) + 1);
    const score = Math.max(0, ...[...widths].map(([width, n]) => n * Math.min(width, 12)));
    if (score > best.score) best = { delimiter, score };
  }
  return parseDelimited(text, best.delimiter);
}

/** Many banks save an HTML table under the name .xls. The table with the most rows is the statement. */
function readHtmlTable(text: string): string[][] {
  const tables: string[][][] = [];
  const open: string[][][] = [];
  let cell: { text: string; span: number } | null = null;
  let skip: string | null = null;
  const endCell = (): void => {
    const row = open.at(-1)?.at(-1);
    if (cell && row) {
      row.push(cell.text);
      for (let i = 1; i < cell.span; i += 1) row.push('');
    }
    cell = null;
  };
  let total = 0;
  for (const tok of scanMarkup(text)) {
    if (tok.type === 'text') {
      if (cell && !skip) cell.text += tok.text;
      continue;
    }
    if (tok.name === 'script' || tok.name === 'style') {
      skip = tok.type === 'open' && !tok.selfClosing ? tok.name : null;
      continue;
    }
    if (tok.name === 'table') {
      endCell();
      if (tok.type === 'open') {
        const t: string[][] = [];
        open.push(t);
        tables.push(t);
      } else open.pop();
    } else if (tok.name === 'tr') {
      endCell();
      if (tok.type === 'open') {
        if (open.length === 0) {
          const t: string[][] = [];
          open.push(t);
          tables.push(t);
        }
        open.at(-1)!.push([]);
        total += 1;
        if (total > MAX_BANK_FILE_ROWS) throw new BankFileError('TOO_MANY_ROWS', 'too many rows');
      }
    } else if (tok.name === 'td' || tok.name === 'th') {
      endCell();
      if (tok.type === 'open') cell = { text: '', span: Math.min(MAX_COLUMNS, Math.max(1, Number(attribute(tok.attrs, 'colspan') ?? 1) || 1)) };
    } else if (tok.name === 'br' && cell) cell.text += ' ';
  }
  endCell();
  return tables.sort((a, b) => b.length - a.length)[0] ?? [];
}

/**
 * Reads a bank's own export as a plain table of text. The type comes from the content, never from
 * the file name. Amounts and dates stay text here: nothing is rounded or guessed at this step.
 */
export function readBankFile(bytes: Uint8Array): BankFileTable {
  let format: BankFileFormat;
  let raw: string[][];
  if (bytes.length === 0) throw new BankFileError('EMPTY', 'the file is empty');
  if (bytes[0] === 0xd0 && bytes[1] === 0xcf && bytes[2] === 0x11 && bytes[3] === 0xe0) {
    throw new BankFileError('BINARY_XLS', 'old binary .xls (or a password-protected workbook): save it as .xlsx or CSV first');
  }
  if (bytes[0] === 0x50 && bytes[1] === 0x4b) {
    format = 'XLSX';
    try {
      raw = readXlsx(bytes, MAX_BANK_FILE_ROWS, MAX_COLUMNS);
    } catch (err) {
      if (err instanceof Error && err.message === 'too many rows') throw new BankFileError('TOO_MANY_ROWS', err.message);
      throw new BankFileError('UNSUPPORTED', 'this Excel file cannot be read');
    }
  } else {
    const text = decodeText(bytes);
    if (text.includes('\u0000')) throw new BankFileError('UNSUPPORTED', 'not an Excel, CSV or table file');
    if (/<(table|html|tr)[\s>]/i.test(text.slice(0, 20_000))) {
      format = 'HTML';
      raw = readHtmlTable(text);
    } else {
      format = 'CSV';
      raw = readDelimited(text);
    }
  }
  const rows = raw.map((r) => Array.from(r.slice(0, MAX_COLUMNS), (c) => normaliseCell(c ?? ''))).filter((r) => r.some((c) => c !== ''));
  if (rows.length === 0) throw new BankFileError('EMPTY', 'the file has no rows');
  const width = Math.max(...rows.slice(0, 50_000).map((r) => r.length));
  if (width < 2) throw new BankFileError('UNSUPPORTED', 'the file is not a table');
  for (const r of rows) while (r.length < width) r.push('');
  return { format, rows };
}
