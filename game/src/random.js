// Emberfall Vale — deterministic randomness. A small mulberry32 generator plus
// a value-noise field, so the valley is the same for a given seed and every
// screenshot run can be reproduced exactly.

// mulberry32: a tiny, fast seeded PRNG.
export function makeRng(seed) {
  let a = seed >>> 0;
  return function next() {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Pick an integer in [min, max] from rng.
export function randInt(rng, min, max) {
  return min + Math.floor(rng() * (max - min + 1));
}

// Pick one element of an array.
export function pick(rng, arr) {
  return arr[Math.floor(rng() * arr.length)];
}

// A 2D value-noise field: smooth, repeatable hills for ground tint and
// clearing placement. Returns a function f(x, y) in [0, 1].
export function makeNoise(seed) {
  const rng = makeRng(seed ^ 0x9e3779b9);
  const size = 64;
  const grid = new Float32Array(size * size);
  for (let i = 0; i < grid.length; i++) grid[i] = rng();
  const smooth = (t) => t * t * (3 - 2 * t);
  return function noise(x, y) {
    const gx = ((x / 260) % size + size) % size;
    const gy = ((y / 260) % size + size) % size;
    const x0 = Math.floor(gx);
    const y0 = Math.floor(gy);
    const x1 = (x0 + 1) % size;
    const y1 = (y0 + 1) % size;
    const fx = smooth(gx - x0);
    const fy = smooth(gy - y0);
    const v00 = grid[y0 * size + x0];
    const v10 = grid[y0 * size + x1];
    const v01 = grid[y1 * size + x0];
    const v11 = grid[y1 * size + x1];
    const top = v00 + (v10 - v00) * fx;
    const bottom = v01 + (v11 - v01) * fx;
    return top + (bottom - top) * fy;
  };
}

// Shuffle a copy of an array in place, Fisher-Yates.
export function shuffle(rng, arr) {
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    const tmp = arr[i];
    arr[i] = arr[j];
    arr[j] = tmp;
  }
  return arr;
}
