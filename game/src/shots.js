// Emberfall Vale — screenshot autopilot. ?shot=<name> stages a scene from the
// game's own state (time of day, inventory, built structures, wolves) so a
// screenshot is a real render of the game, deterministic for a given seed.
// The game still runs underneath: leaves drift, flames flicker, wolves hold
// their ground while the shot is taken.

import { CONFIG } from './config.js';
import { makeStructure } from './world.js';

// Move the player beside the nearest pine and leave that pine one chop
// from falling, so the shot shows gathering in progress.
function stageGathering(state) {
  const p = state.player;
  let best = null;
  let bestD = Infinity;
  for (const n of state.world.nodes) {
    if (n.kind !== 'pine') continue;
    const d = Math.hypot(n.x - p.x, n.y - p.y);
    if (d < bestD) {
      bestD = d;
      best = n;
    }
  }
  if (!best) return;
  p.x = best.x - 52;
  p.y = best.y + 18;
  p.faceX = 1;
  p.faceY = 0;
  best.hits = 1;
  p.swingTimer = 0.22;
  p.swingAngle = Math.atan2(best.y - p.y, best.x - p.x);
}

// Raise a campfire and a lean-to near the player, both freshly built.
function stageHomestead(state) {
  const p = state.player;
  const fire = makeStructure('campfire', p.x - 130, p.y - 60);
  const shelter = makeStructure('shelter', p.x + 150, p.y - 90);
  state.world.structures.push(fire, shelter);
}

// Place wolves around the player at a readable distance, holding still.
function stageWolves(state, count, dist, baseAngle) {
  const p = state.player;
  for (let i = 0; i < count; i++) {
    const angle = (i / count) * Math.PI * 2 + (baseAngle ?? 0.6);
    state.world.wolves.push({
      x: p.x + Math.cos(angle) * dist,
      y: p.y + Math.sin(angle) * dist * 0.7,
      hp: CONFIG.wolfHealth,
      state: 'stalk',
      attackTimer: 0,
      howlTimer: 9,
      seed: 100 + i * 137,
      flash: 0,
      vx: -1,
      vy: 0,
    });
  }
  state.freezeWolves = true;
}

// Give the pack a day's worth of gathering.
function stockPack(state, wood, stone, berry, fiber, meal, torch, spear) {
  const inv = state.inv;
  inv.wood = wood;
  inv.stone = stone;
  inv.berry = berry;
  inv.fiber = fiber;
  inv.meal = meal;
  inv.torch = torch;
  inv.spear = spear;
  inv.gathered = wood + stone + berry + fiber;
  inv.crafted = (torch ? 1 : 0) + (spear ? 1 : 0) + meal;
  inv.built = state.world.structures.length;
}

// Stage one named scene. Unknown names leave the game as it started.
export function applyShot(state, name) {
  const p = state.player;
  if (name === 'cover') {
    // Day, homestead built, pack stocked, one wolf prowling at the tree line.
    state.timeOfDay = 0.3;
    state.day = 2;
    p.hp = 100;
    p.hunger = 78;
    p.warmth = 92;
    stageHomestead(state);
    stockPack(state, 6, 4, 5, 3, 1, true, true);
    stageWolves(state, 1, 300, 3.4);
    state.messages = [];
  } else if (name === 'day') {
    // Midday gathering: axe mid-swing at a pine, pack filling up.
    state.timeOfDay = 0.32;
    state.day = 1;
    p.hp = 100;
    p.hunger = 86;
    p.warmth = 96;
    stockPack(state, 3, 1, 2, 2, 0, false, false);
    stageGathering(state);
    state.autoSwing = true;
    state.messages = [];
  } else if (name === 'night') {
    // Deep night: fire lit, torch in hand, wolves circling the light.
    state.timeOfDay = 0.82;
    state.day = 1;
    p.hp = 64;
    p.hunger = 58;
    p.warmth = 44;
    stageHomestead(state);
    stockPack(state, 2, 1, 4, 1, 1, true, true);
    stageWolves(state, 3, 235);
    state.messages = [];
  } else if (name === 'build') {
    // Late afternoon: homestead built, build mode open for the next piece.
    state.timeOfDay = 0.48;
    state.day = 2;
    p.hp = 88;
    p.hunger = 71;
    p.warmth = 90;
    stageHomestead(state);
    stockPack(state, 8, 5, 3, 4, 0, true, true);
    state.buildMode = true;
    state.buildChoice = 'shelter';
    state.messages = [];
  }
}
