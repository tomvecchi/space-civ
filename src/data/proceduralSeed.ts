/**
 * Deterministic, seeded procedural generation utilities — shared by every "generate this property
 * on the fly from the object's own identity" feature (spectral type today; more habitat traits
 * later, as part of the eventual sci-fi layer). The point is to never store a giant precomputed
 * table for ~1.5M objects: the same input (an object's stable identity, plus a purpose-specific
 * salt) always reproduces the same output, so nothing needs to be persisted beyond the object's
 * own real data.
 */

/**
 * FNV-1a 32-bit string hash — fast, deterministic, good-enough distribution for seeding a PRNG.
 * Not cryptographic, and doesn't need to be: this is for reproducible flavor generation, not
 * security, so a fast, simple, well-understood hash beats a heavier one.
 */
function hashStringToSeed(input: string): number {
  let hash = 0x811c9dc5;
  for (let i = 0; i < input.length; i++) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return hash >>> 0;
}

/**
 * mulberry32 — a small, fast, deterministic PRNG. Not cryptographically secure, but that's not the
 * goal: given the same 32-bit seed it always produces the same sequence, which is the entire point
 * of "generate on the fly instead of storing it."
 */
function mulberry32(seed: number): () => number {
  let state = seed;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * A reproducible [0, 1) random-number generator for one object/purpose pair — e.g.
 * `seededRandom('2003 UB313', 'spectralType')`. Combining the object's stable identity with a
 * purpose-specific salt means a second, independent property generated for the same object later
 * (e.g. a future habitat trait) doesn't reuse the exact same draw the first property already made.
 */
export function seededRandom(identity: string, purpose: string): () => number {
  return mulberry32(hashStringToSeed(`${identity}:${purpose}`));
}

/**
 * Picks one key from `weights` (relative weights — they don't need to sum to any particular
 * total) using a single draw from `random`, via standard cumulative-weight selection.
 */
export function weightedChoice<T extends string>(weights: Record<T, number>, random: () => number): T {
  const entries = Object.entries(weights) as [T, number][];
  const total = entries.reduce((sum, [, weight]) => sum + weight, 0);
  let roll = random() * total;
  for (const [key, weight] of entries) {
    roll -= weight;
    if (roll <= 0) return key;
  }
  return entries[entries.length - 1][0];
}
