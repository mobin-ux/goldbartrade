import { describe, expect, it } from 'vitest';
import { BankFileError, normaliseCell, readBankFile } from './table.js';
import { xlsx, zip } from '../../../../test-support/xlsx-fixture.js';

const utf8 = (s: string): Uint8Array => new TextEncoder().encode(s);
const problem = (bytes: Uint8Array): string => {
  try {
    readBankFile(bytes);
  } catch (err) {
    return err instanceof BankFileError ? err.problem : 'other';
  }
  return 'none';
};

describe('readBankFile', () => {
  it('reads an Excel workbook: shared text, numbers, dates and gaps', () => {
    const t = readBankFile(
      xlsx([
        ['تاريخ', 'شماره پيگيري', 'بستانکار', 'شرح'],
        [{ date: 45505.5 }, 140305123456, 12500000, null],
        ['۱۴۰۳/۰۵/۱۲', '۰۰۱۲۳۴', '۱٬۰۰۰٬۰۰۰', 'a & b < c'],
      ]),
    );
    expect(t).toEqual({
      format: 'XLSX',
      rows: [
        ['تاریخ', 'شماره پیگیری', 'بستانکار', 'شرح'],
        ['2024-08-01 12:00:00', '140305123456', '12500000', ''],
        ['1403/05/12', '001234', '1٬000٬000', 'a & b < c'],
      ],
    });
  });

  it('expands an exponent only when no digit was lost', () => {
    const sheet = (v: string): Uint8Array =>
      zip({ 'xl/workbook.xml': '<workbook/>', 'xl/worksheets/sheet1.xml': `<worksheet><sheetData><row><c><v>${v}</v></c><c><v>1</v></c></row></sheetData></worksheet>` });
    expect(readBankFile(sheet('1.25E+9')).rows[0]![0]).toBe('1250000000');
    expect(readBankFile(sheet('500.0')).rows[0]![0]).toBe('500');
    // 17 significant digits: Excel itself keeps 15, so this is not the number the bank issued
    expect(readBankFile(sheet('1.2345678901234568E+17')).rows[0]![0]).toBe('1.2345678901234568E+17');
  });

  it('reads CSV with quotes, separators inside cells, semicolons, tabs and old Persian encoding', () => {
    expect(readBankFile(utf8('\ufeffتاریخ,مبلغ\r\n1403/05/12,"1,250,000"\r\n\r\n')).rows).toEqual([
      ['تاریخ', 'مبلغ'],
      ['1403/05/12', '1,250,000'],
    ]);
    expect(readBankFile(utf8('a;b;c\n1;"x ""y""";3')).rows[1]).toEqual(['1', 'x "y"', '3']);
    expect(readBankFile(utf8('a\tb\n1,5\t2,5\n')).rows[1]).toEqual(['1,5', '2,5']);
    // windows-1256: "بانک" + comma
    expect(readBankFile(Uint8Array.from([0xc8, 0xc7, 0xe4, 0x98, 0x2c, 0x31, 0x0a, 0x32, 0x2c, 0x33])).rows[0]).toEqual(['بانک', '1']);
  });

  it('reads an HTML table saved as .xls, taking the largest table', () => {
    const html = '<html><style>td{a:b}</style><table><tr><td>سربرگ</td></tr></table><table><tr><th>تاریخ</th><th colspan=2>مبلغ</th></tr><tr><td>1403/05/12&nbsp;</td><td><b>1,000</b></td><td>x</td></tr></table>';
    expect(readBankFile(utf8(html))).toEqual({ format: 'HTML', rows: [['تاریخ', 'مبلغ', ''], ['1403/05/12', '1,000', 'x']] });
  });

  it('refuses what it cannot read, with the reason', () => {
    expect(problem(new Uint8Array())).toBe('EMPTY');
    expect(problem(Uint8Array.from([0xd0, 0xcf, 0x11, 0xe0, 0xa1]))).toBe('BINARY_XLS');
    expect(problem(Uint8Array.from([0x50, 0x4b, 3, 4, 0, 0]))).toBe('UNSUPPORTED');
    expect(problem(zip({ 'word/document.xml': '<a/>' }))).toBe('UNSUPPORTED');
    expect(problem(utf8('just one column\nof text'))).toBe('UNSUPPORTED');
    expect(problem(utf8(' \n \n'))).toBe('EMPTY');
    expect(problem(utf8('a,b\n'.repeat(20_002)))).toBe('TOO_MANY_ROWS');
  });

  it('does not unpack a zip bomb', () => {
    const bomb = zip({ 'xl/workbook.xml': '<workbook/>', 'xl/worksheets/sheet1.xml': ' '.repeat(41 * 1024 * 1024) });
    expect(bomb.length).toBeLessThan(100_000);
    expect(problem(bomb)).toBe('UNSUPPORTED');
  });

  it('one spelling per character', () => {
    expect(normaliseCell(' \u202b۱۲۳٤\u202c  علي‌ ')).toBe('1234 علی\u200c');
  });
});
