// Use nonnegative signed 32-bit seeds across providers. Zero is a valid seed.
export const MAX_SEED = 0x7fffffff;

export function randomSeed(previous) {
  const buffer = new Uint32Array(1);
  let seed;
  do {
    seed = crypto.getRandomValues(buffer)[0] & MAX_SEED;
  } while (seed === previous);
  return seed;
}

export function validSeed(value) {
  return (typeof value === 'string' || typeof value === 'number')
    && /^\d+$/.test(String(value)) && Number(value) <= MAX_SEED;
}
