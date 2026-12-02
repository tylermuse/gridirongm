/**
 * Seeded randomness for the league engine.
 *
 * Every league function takes an `rng: () => number` (BUILD-SPEC section 2):
 * nothing under lib/ calls Math.random() itself. The shared football package
 * still does (its generators were written for BS Football), so withRandom()
 * lends it our rng for the length of one synchronous call.
 */
export type Rng = () => number;

/** mulberry32: small, fast, and good enough for game balance. */
export function createRng(seed: number): Rng {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Run `fn` with Math.random replaced by `rng`, then put the original back (even if `fn` throws). `fn` must be synchronous. */
export function withRandom<T>(rng: Rng, fn: () => T): T {
  const original = Math.random;
  Math.random = rng;
  try {
    return fn();
  } finally {
    Math.random = original;
  }
}

export function gaussian(rng: Rng, mean: number, sd: number): number {
  const u = 1 - rng();
  const v = rng();
  return mean + sd * Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
}

export function pick<T>(rng: Rng, items: readonly T[]): T {
  return items[Math.floor(rng() * items.length)];
}
