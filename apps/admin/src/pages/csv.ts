import { staffText } from '../api.js';

const BOM = String.fromCharCode(0xfeff);
const LEADING_BOM = new RegExp(`^${BOM}`);

/** Fetch a CSV from the staff API and save it; the BOM keeps Persian readable in Excel (fetch drops it while decoding). */
export async function saveCsv(path: string, fileName: string): Promise<void> {
  const csv = await staffText(path);
  const url = URL.createObjectURL(new Blob([BOM + csv.replace(LEADING_BOM, '')], { type: 'text/csv;charset=utf-8' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  a.click();
  URL.revokeObjectURL(url);
}
