// Emberfall Vale — inventory, crafting and building. Gathering fills the
// pack; recipes spend it. Campfires and shelters are placed in build mode
// and live in the world afterwards.

import { BUILDABLES, CONFIG, RECIPES } from './config.js';
import { canPlace, makeStructure } from './world.js';

// A fresh empty pack: resources, tools and meals.
export function makeInventory() {
  return {
    wood: 0,
    stone: 0,
    berry: 0,
    fiber: 0,
    meal: 0,
    torch: false,
    spear: false,
    gathered: 0, // lifetime count, shown on the game-over screen
    crafted: 0,
    built: 0,
  };
}

export function addItem(inv, kind, n) {
  if (kind === 'wood') inv.wood += n;
  else if (kind === 'stone') inv.stone += n;
  else if (kind === 'berry') inv.berry += n;
  else if (kind === 'fiber') inv.fiber += n;
  else if (kind === 'meal') inv.meal += n;
  inv.gathered += n;
}

// Can the pack afford this recipe right now?
export function canAfford(inv, recipeId) {
  const recipe = RECIPES[recipeId];
  if (!recipe) return false;
  if (recipeId === 'torch' && inv.torch) return false;
  if (recipeId === 'spear' && inv.spear) return false;
  for (const [item, cost] of Object.entries(recipe.cost)) {
    if ((inv[item] ?? 0) < cost) return false;
  }
  return true;
}

// Spend the cost and apply the result. Returns true on success.
export function craft(inv, recipeId) {
  if (!canAfford(inv, recipeId)) return false;
  const recipe = RECIPES[recipeId];
  for (const [item, cost] of Object.entries(recipe.cost)) {
    inv[item] -= cost;
  }
  if (recipeId === 'torch') inv.torch = true;
  else if (recipeId === 'spear') inv.spear = true;
  else if (recipeId === 'meal') inv.meal += 1;
  inv.crafted += 1;
  return true;
}

// Is this recipe a structure the player places in the world?
export function isBuildable(recipeId) {
  return BUILDABLES.includes(recipeId);
}

// Place a built structure at a world point. Returns the structure, or null
// when the spot is invalid or the pack cannot afford it.
export function placeStructure(world, inv, recipeId, x, y) {
  if (!isBuildable(recipeId)) return null;
  if (!canAfford(inv, recipeId)) return null;
  if (!canPlace(world, x, y, recipeId)) return null;
  const recipe = RECIPES[recipeId];
  for (const [item, cost] of Object.entries(recipe.cost)) {
    inv[item] -= cost;
  }
  const structure = makeStructure(recipeId, x, y);
  world.structures.push(structure);
  inv.built += 1;
  return structure;
}

// Eat the best food available: a meal first, then a raw berry.
// Returns what was eaten ('meal' | 'berry' | null).
export function eatBest(inv, vitals) {
  if (inv.meal > 0) {
    inv.meal -= 1;
    vitals.hunger = Math.min(100, vitals.hunger + CONFIG.mealHunger);
    vitals.health = Math.min(100, vitals.health + CONFIG.mealHealth);
    return 'meal';
  }
  if (inv.berry > 0) {
    inv.berry -= 1;
    vitals.hunger = Math.min(100, vitals.hunger + CONFIG.berryHunger);
    vitals.health = Math.min(100, vitals.health + CONFIG.berryHealth);
    return 'berry';
  }
  return null;
}

// A compact one-line summary of the pack for the HUD.
export function packSummary(inv) {
  const parts = [];
  if (inv.wood) parts.push(`${inv.wood} wood`);
  if (inv.stone) parts.push(`${inv.stone} stone`);
  if (inv.berry) parts.push(`${inv.berry} berry`);
  if (inv.fiber) parts.push(`${inv.fiber} fiber`);
  if (inv.meal) parts.push(`${inv.meal} meal`);
  if (inv.torch) parts.push('torch');
  if (inv.spear) parts.push('spear');
  return parts.length ? parts.join(' · ') : 'empty pack';
}
