export type Rial = bigint & { readonly __brand: 'Rial' };
export type Milligram = bigint & { readonly __brand: 'Milligram' };
export type CoinCount = bigint & { readonly __brand: 'CoinCount' };
/** Parts-per-million (e.g. 5000 = 0.5%). */
export type Ppm = bigint & { readonly __brand: 'Ppm' };

export function asRial(value: bigint): Rial {
  if (value < 0n) {
    throw new Error('Rial cannot be negative');
  }
  return value as Rial;
}

export function asMilligram(value: bigint): Milligram {
  if (value < 0n) {
    throw new Error('Milligram cannot be negative');
  }
  return value as Milligram;
}

export function asCoinCount(value: bigint): CoinCount {
  if (value < 0n) {
    throw new Error('CoinCount cannot be negative');
  }
  return value as CoinCount;
}

export function asPpm(value: bigint): Ppm {
  if (value < 0n) {
    throw new Error('Ppm cannot be negative');
  }
  return value as Ppm;
}

/** 1 Toman = 10 Rial. */
export function tomanToRial(toman: bigint): Rial {
  if (toman < 0n) {
    throw new Error('Toman cannot be negative');
  }
  return asRial(toman * 10n);
}

export function rialToTomanFloor(rial: Rial): bigint {
  return rial / 10n;
}

/**
 * Convert a Toman amount into milligrams of 750-equivalent gold at a Toman-per-gram price.
 * Rounds down to 1 mg (conservative for backing / customer quantity).
 */
export function tomanAmountToMilligrams(tomanAmount: bigint, tomanPerGram: bigint): Milligram {
  if (tomanAmount < 0n || tomanPerGram <= 0n) {
    throw new Error('Invalid amount or price');
  }
  // mg = floor(tomanAmount * 1000 / tomanPerGram)
  return asMilligram((tomanAmount * 1000n) / tomanPerGram);
}

/** Fee = ceil(base * ppm / 1_000_000) in Rial. */
export function feeCeilRial(base: Rial, feePpm: Ppm): Rial {
  if (feePpm === 0n) {
    return asRial(0n);
  }
  const numerator = base * feePpm;
  const denom = 1_000_000n;
  const q = numerator / denom;
  const r = numerator % denom;
  return asRial(r === 0n ? q : q + 1n);
}

/** Round a Toman price down/up to the nearest step (also in Toman). */
export function roundPriceToStepToman(toman: bigint, stepToman: bigint, mode: 'down' | 'up'): bigint {
  if (stepToman <= 0n) {
    throw new Error('Price step must be positive');
  }
  if (toman < 0n) {
    throw new Error('Price cannot be negative');
  }
  if (mode === 'down') {
    return (toman / stepToman) * stepToman;
  }
  const rem = toman % stepToman;
  return rem === 0n ? toman : toman + (stepToman - rem);
}

/** 750-equivalent mg = floor(weightMg * purityPpt / 750). */
export function to750EquivalentMg(weightMg: Milligram, purityPartsPerThousand: bigint): Milligram {
  if (purityPartsPerThousand <= 0n || purityPartsPerThousand > 1000n) {
    throw new Error('Invalid purity');
  }
  return asMilligram((weightMg * purityPartsPerThousand) / 750n);
}
