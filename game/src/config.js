// Emberfall Vale — tuning constants. One place for every number that shapes
// how the valley plays: world size, day length, drain rates, costs, damage.

export const CONFIG = {
  // World
  worldWidth: 2600,
  worldHeight: 1900,
  viewWidth: 1280,
  viewHeight: 720,

  // Time: one full day is 200 seconds of play.
  dayLengthSec: 200,
  dawnEnd: 0.12, // fraction of the day
  dayEnd: 0.55,
  duskEnd: 0.68, // after this it is night until the day wraps
  nightWolfStart: 0.70,

  // Player
  playerSpeed: 235, // px per second
  playerRadius: 16,
  gatherRange: 74,
  attackRange: 86,
  attackArc: 1.9, // radians, centred on aim
  attackCooldownSec: 0.34,
  gatherHits: { pine: 3, boulder: 4, bush: 1, fiber: 1 },

  // Vitals drain per second
  hungerDrainDay: 0.55,
  hungerDrainNight: 0.8,
  warmthDrainDay: 0.12,
  warmthDrainNight: 0.85,
  warmthDrainNightFarFromFire: 1.5,
  warmthRestoreNearFire: 6,
  healthDrainStarving: 2.2,
  healthDrainFreezing: 2.6,
  healthRestoreSheltered: 1.4,
  healthRestoreFed: 0.5,

  // Food
  berryHunger: 12,
  berryHealth: 2,
  mealHunger: 38,
  mealHealth: 8,

  // Wolves
  wolfSpeed: 148,
  wolfSpeedEnraged: 178,
  wolfHealth: 30,
  wolfDamage: 9,
  wolfAttackCooldownSec: 1.1,
  wolfFireKeepOut: 150, // wolves will not step inside a lit fire's glow
  wolfTorchKeepOut: 74,
  wolvesPerNight: 5,
  maxWolvesAlive: 7,

  // Tools
  spearDamage: 18,
  handDamage: 7,
  spearRangeBonus: 26,

  // World counts
  pineCount: 64,
  boulderCount: 30,
  bushCount: 34,
  fiberCount: 42,
  pondCount: 2,
};

export const RECIPES = {
  torch: { name: 'Ember Torch', cost: { wood: 1, fiber: 1 }, desc: 'Light that wolves will not cross' },
  spear: { name: 'Stone Spear', cost: { wood: 1, stone: 2 }, desc: 'Long reach, heavy hits' },
  meal: { name: 'Berry Meal', cost: { berry: 3 }, desc: 'A warm meal: +38 hunger, +8 health' },
  campfire: { name: 'Campfire', cost: { wood: 3, stone: 2 }, desc: 'Warmth and light through the night' },
  shelter: { name: 'Lean-to Shelter', cost: { wood: 5, fiber: 3 }, desc: 'Rest here to mend wounds' },
};

export const BUILDABLES = ['campfire', 'shelter'];
