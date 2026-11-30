// Emberfall Vale — the valley itself: terrain, ponds, and every node the
// player can gather from, plus the structures the player builds. The world
// is generated once from a seed, then mutated by play (nodes lose hits,
// campfires and shelters appear, wolves come and go).

import { CONFIG } from './config.js';
import { makeNoise, makeRng, randInt } from './random.js';

// A gatherable node: { kind, x, y, hits, maxHits, phase }.
// kind is one of 'pine' | 'boulder' | 'bush' | 'fiber'.
export function makeNode(kind, x, y, hits) {
  return { kind, x, y, hits, maxHits: hits, phase: Math.random() * Math.PI * 2 };
}

// A built structure: { kind: 'campfire' | 'shelter', x, y, lit, fuel }.
export function makeStructure(kind, x, y) {
  return { kind, x, y, lit: kind === 'campfire', fuel: kind === 'campfire' ? 100 : 0 };
}

// A gloomwolf: { x, y, hp, state, attackTimer, howlTimer, seed }.
// state: 'stalk' | 'chase' | 'flee' | 'dead'.
export function makeWolf(x, y, hp) {
  return {
    x, y, hp,
    state: 'stalk',
    attackTimer: 0,
    howlTimer: 0,
    seed: Math.random() * 1000,
    flash: 0,
    vx: 0, vy: 0,
  };
}

// Generate the valley for a seed. Returns the world object the rest of the
// game reads and mutates.
export function generateWorld(seed) {
  const rng = makeRng(seed);
  const noise = makeNoise(seed);
  const W = CONFIG.worldWidth;
  const H = CONFIG.worldHeight;

  // Two ponds, placed apart, kept away from the centre clearing.
  const ponds = [];
  for (let i = 0; i < CONFIG.pondCount; i++) {
    const px = 320 + rng() * (W - 640);
    const py = 300 + rng() * (H - 600);
    if (Math.hypot(px - W / 2, py - H / 2) < 420) continue;
    ponds.push({ x: px, y: py, rx: 150 + rng() * 90, ry: 100 + rng() * 60 });
  }

  const insidePond = (x, y) => ponds.some((p) => {
    const dx = (x - p.x) / p.rx;
    const dy = (y - p.y) / p.ry;
    return dx * dx + dy * dy < 1.15;
  });

  // Scatter a node kind, keeping it out of ponds and off the spawn clearing.
  const scatter = (kind, count, hits, minGap) => {
    const nodes = [];
    let tries = 0;
    while (nodes.length < count && tries < count * 40) {
      tries++;
      const x = 70 + rng() * (W - 140);
      const y = 70 + rng() * (H - 140);
      if (insidePond(x, y)) continue;
      if (Math.hypot(x - W / 2, y - H / 2) < 190) continue;
      if (nodes.some((n) => Math.hypot(n.x - x, n.y - y) < minGap)) continue;
      nodes.push(makeNode(kind, x, y, hits));
    }
    return nodes;
  };

  const nodes = [
    ...scatter('pine', CONFIG.pineCount, CONFIG.gatherHits.pine, 64),
    ...scatter('boulder', CONFIG.boulderCount, CONFIG.gatherHits.boulder, 80),
    ...scatter('bush', CONFIG.bushCount, CONFIG.gatherHits.bush, 70),
    ...scatter('fiber', CONFIG.fiberCount, CONFIG.gatherHits.fiber, 46),
  ];

  // A few decorative flower tufts and fallen leaves live in the noise field.
  const tufts = [];
  for (let i = 0; i < 260; i++) {
    const x = rng() * W;
    const y = rng() * H;
    if (insidePond(x, y)) continue;
    tufts.push({ x, y, kind: noise(x, y) > 0.62 ? 'flower' : 'tuft', hue: randInt(rng, 0, 2) });
  }

  return {
    seed,
    noise,
    ponds,
    nodes,
    tufts,
    structures: [],
    wolves: [],
    embers: [], // drifting ember particles above lit fires
    pickups: [], // floating "+1 wood" style feedback, { x, y, text, life, color }
    leaves: [], // ambient drifting leaves, spawned over time
  };
}

// Is a point walkable? Ponds block the player and the wolves; the world edge
// does too. Built shelters block a small disc as well.
export function isWalkable(world, x, y) {
  if (x < 26 || y < 26 || x > CONFIG.worldWidth - 26 || y > CONFIG.worldHeight - 26) return false;
  for (const p of world.ponds) {
    const dx = (x - p.x) / p.rx;
    const dy = (y - p.y) / p.ry;
    if (dx * dx + dy * dy < 1) return false;
  }
  for (const s of world.structures) {
    if (s.kind === 'shelter' && Math.hypot(x - s.x, y - s.y) < 34) return false;
  }
  return true;
}

// Can a structure be placed here? Flat ground, not in a pond, not on top of
// another node or structure, inside the world.
export function canPlace(world, x, y, kind) {
  if (x < 60 || y < 60 || x > CONFIG.worldWidth - 60 || y > CONFIG.worldHeight - 60) return false;
  for (const p of world.ponds) {
    const dx = (x - p.x) / (p.rx + 30);
    const dy = (y - p.y) / (p.ry + 30);
    if (dx * dx + dy * dy < 1) return false;
  }
  const gap = kind === 'shelter' ? 90 : 70;
  for (const n of world.nodes) {
    if (Math.hypot(n.x - x, n.y - y) < gap) return false;
  }
  for (const s of world.structures) {
    if (Math.hypot(s.x - x, s.y - y) < gap) return false;
  }
  return true;
}

// The nearest lit campfire to a point, or null.
export function nearestFire(world, x, y) {
  let best = null;
  let bestD = Infinity;
  for (const s of world.structures) {
    if (s.kind !== 'campfire' || !s.lit) continue;
    const d = Math.hypot(s.x - x, s.y - y);
    if (d < bestD) {
      bestD = d;
      best = s;
    }
  }
  return best === null ? null : { fire: best, dist: bestD };
}

// The nearest shelter to a point, or null.
export function nearestShelter(world, x, y) {
  let best = null;
  let bestD = Infinity;
  for (const s of world.structures) {
    if (s.kind !== 'shelter') continue;
    const d = Math.hypot(s.x - x, s.y - y);
    if (d < bestD) {
      bestD = d;
      best = s;
    }
  }
  return best === null ? null : { shelter: best, dist: bestD };
}

// Count the nodes of each kind still standing.
export function countNodes(world) {
  const counts = { pine: 0, boulder: 0, bush: 0, fiber: 0 };
  for (const n of world.nodes) counts[n.kind]++;
  return counts;
}
