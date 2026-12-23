/*
 * What was typed in a money form, kept while the customer steps out to add a card or an account, so
 * they do not start over. In memory only: never stored, never in the address. A form reads it once.
 */

interface Draft<T> {
  keep(value: T): void;
  peek(): T | null;
  clear(): void;
}

function draft<T>(): Draft<T> {
  let kept: T | null = null;
  return {
    keep(value) {
      kept = value;
    },
    peek: () => kept,
    clear() {
      kept = null;
    },
  };
}

export interface DepositReceipt {
  name: string;
  sizeKb: number;
  contentType: 'image/jpeg' | 'image/png';
  dataBase64: string;
}

export interface DepositDraft {
  amount?: string;
  /** Whole Toman a purchase was short by; the form raises it to the smallest deposit. */
  shortToman?: bigint;
  tracking?: string;
  paidAt?: string;
  receipt?: DepositReceipt | null;
}

export const depositDraft = draft<DepositDraft>();
/** The typed amount, in Toman digits. */
export const withdrawDraft = draft<string>();

/** At sign-out: nothing typed by one person may be waiting for the next. */
export function clearDrafts(): void {
  depositDraft.clear();
  withdrawDraft.clear();
}
