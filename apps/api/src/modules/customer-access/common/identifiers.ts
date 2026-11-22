/** Pure validation and masking of Iranian identifiers (no I/O). */

const PERSIAN_DIGITS = '۰۱۲۳۴۵۶۷۸۹';
const ARABIC_DIGITS = '٠١٢٣٤٥٦٧٨٩';

/** Persian / Arabic digits -> Latin digits (inputs accept all three, brief §15.3). */
export function normaliseDigits(input: string): string {
  return input.replace(/[۰-۹٠-٩]/g, (ch) => {
    const p = PERSIAN_DIGITS.indexOf(ch);
    return String(p >= 0 ? p : ARABIC_DIGITS.indexOf(ch));
  });
}

/** National ID (کد ملی): 10 digits, mod-11 check digit, not all-same digits. */
export function isValidNationalId(value: string): boolean {
  if (!/^[0-9]{10}$/.test(value) || /^(\d)\1{9}$/.test(value)) {
    return false;
  }
  const digits = [...value].map(Number);
  const check = digits[9]!;
  let sum = 0;
  for (let i = 0; i < 9; i += 1) {
    sum += digits[i]! * (10 - i);
  }
  const r = sum % 11;
  return r < 2 ? check === r : check === 11 - r;
}

/** 16-digit bank card with a valid Luhn check digit. */
export function isValidCardNumber(value: string): boolean {
  if (!/^[0-9]{16}$/.test(value)) {
    return false;
  }
  let sum = 0;
  for (let i = 0; i < 16; i += 1) {
    let d = Number(value[15 - i]);
    if (i % 2 === 1) {
      d *= 2;
      if (d > 9) d -= 9;
    }
    sum += d;
  }
  return sum % 10 === 0;
}

/** Iranian IBAN (شبا): `IR` + 24 digits, ISO 13616 mod-97 == 1. */
export function isValidIranIban(value: string): boolean {
  if (!/^IR[0-9]{24}$/.test(value)) {
    return false;
  }
  // move country code + check digits to the end; I=18, R=27
  const rearranged = `${value.slice(4)}1827${value.slice(2, 4)}`;
  return BigInt(rearranged) % 97n === 1n;
}

/** Bank code of an Iranian IBAN (digits 5–7). */
export function ibanBankCode(iban: string): string {
  return iban.slice(4, 7);
}

export function maskCard(card: string): string {
  return `${card.slice(0, 4)}-${card.slice(4, 6)}**-****-${card.slice(12)}`;
}

export function maskIban(iban: string): string {
  return `IR${iban.slice(2, 4)}-****-****-${iban.slice(-4)}`;
}

export function maskNationalId(id: string): string {
  return `${id.slice(0, 3)}-****-${id.slice(-3)}`;
}

export function maskMobile(e164: string): string {
  return `${e164.slice(0, 6)}***${e164.slice(-4)}`;
}

export function maskCounterparty(ref: string): string {
  return ref.startsWith('IR') ? maskIban(ref) : maskCard(ref);
}
