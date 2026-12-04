/**
 * Checksum-valid Iranian identifiers for tests: a national id the identity fake accepts, a card
 * number that passes Luhn and an IBAN that passes mod-97. The same seed always gives the same value.
 */
export function nationalId(seed: number): string {
  for (let n = seed; ; n += 1) {
    const body = String(100_000_000 + ((n * 7_919) % 899_999_999)).padStart(9, '0').slice(-9);
    let sum = 0;
    for (let i = 0; i < 9; i += 1) sum += Number(body[i]) * (10 - i);
    const r = sum % 11;
    const check = r < 2 ? r : 11 - r;
    // the identity fake treats a trailing 0 as mismatch and 9 as unknown
    if (check !== 0 && check !== 9) return `${body}${check}`;
  }
}

export function card(seed: number): string {
  const body = `603799${String(seed).padStart(9, '0')}`;
  let sum = 0;
  const digits = `${body}0`.split('').reverse().map(Number);
  digits.forEach((d, i) => {
    let x = d;
    if (i % 2 === 1) {
      x *= 2;
      if (x > 9) x -= 9;
    }
    sum += x;
  });
  return `${body}${(10 - (sum % 10)) % 10}`;
}

export function iban(seed: number): string {
  const bban = `012${String(seed).padStart(19, '0')}`;
  const check = String(98n - (BigInt(`${bban}182700`) % 97n)).padStart(2, '0');
  return `IR${check}${bban}`;
}
