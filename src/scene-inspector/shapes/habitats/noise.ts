/** Integer hash to [0, 1). */
export function hash(...values: number[]): number {
  let h = 0x811c9dc5;
  for (const value of values) {
    h = Math.imul(h ^ (value | 0), 0x01000193);
    h ^= h >>> 15;
    h = Math.imul(h, 0x2c1b3c6d);
    h ^= h >>> 12;
  }
  return (h >>> 0) / 4294967296;
}

/** 2D value noise in [0, 1), periodic in x with integer `periodX` — so it wraps seamlessly around a ring. */
export function periodicNoise(x: number, y: number, periodX: number, seed: number): number {
  const xi = Math.floor(x);
  const yi = Math.floor(y);
  const fx = smooth(x - xi);
  const fy = smooth(y - yi);
  const wrap = (value: number): number => ((value % periodX) + periodX) % periodX;
  const corner = (dx: number, dy: number): number => hash(wrap(xi + dx), yi + dy, seed);
  const bottom = corner(0, 0) + (corner(1, 0) - corner(0, 0)) * fx;
  const top = corner(0, 1) + (corner(1, 1) - corner(0, 1)) * fx;
  return bottom + (top - bottom) * fy;
}

function smooth(t: number): number {
  return t * t * (3 - 2 * t);
}
