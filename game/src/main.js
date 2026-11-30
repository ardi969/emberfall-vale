// Emberfall Vale — the game itself: loop, state, gathering, combat, wolves,
// the day-night rhythm and the vitals it drains. The valley is generated
// from a seed; everything else is the player's doing.

import { CONFIG } from './config.js';
import { canPlace, generateWorld, isWalkable, nearestFire, nearestShelter } from './world.js';
import { makeAudio } from './audio.js';
import { makeInput, moveVector } from './input.js';
import { addItem, canAfford, craft, eatBest, isBuildable, makeInventory, placeStructure } from './craft.js';
import { dayPhase, makeRenderer } from './render.js';
import { applyShot } from './shots.js';

const canvas = document.getElementById('game');
const renderer = makeRenderer(canvas);
const input = makeInput(canvas);
const audio = makeAudio();

const params = new URLSearchParams(window.location.search);
const seedParam = Number(params.get('seed') || '1');
const shotParam = params.get('shot');

// ---- state ----

function freshState(seed) {
  return {
    phase: 'title', // 'title' | 'play' | 'pause' | 'over'
    day: 1,
    timeOfDay: 0.06, // fraction of the day: 0 is midnight, dawn starts the day
    world: generateWorld(seed),
    player: {
      x: CONFIG.worldWidth / 2,
      y: CONFIG.worldHeight / 2,
      hp: 100,
      hunger: 100,
      warmth: 100,
      faceX: 1,
      faceY: 0,
      moving: false,
      swingTimer: 0,
      swingAngle: 0,
      flash: 0,
    },
    camera: { x: 0, y: 0 },
    inv: makeInventory(),
    stats: { wolvesSlain: 0, nightsSurvived: 0 },
    messages: [],
    objective: 'Gather wood, stone, berries and fiber before dusk.',
    craftOpen: false,
    craftSelected: 0,
    afford: {},
    buildMode: false,
    buildChoice: 'campfire',
    ghostOk: false,
    attackCooldown: 0,
    spawnQueue: 0,
    spawnTimer: 0,
    freezeWolves: false, // screenshot autopilot holds wolves still
    autoSwing: false, // screenshot autopilot keeps the gather swing visible
    titleBlink: 0,
    overTimer: 0,
    muted: false,
    elapsed: 0,
    lastPhase: 'dawn',
    leafTimer: 0,
  };
}

let state = freshState(seedParam);

function say(text, color) {
  state.messages.unshift({ text, color: color || '#f2e6c8', life: 3.2 });
  if (state.messages.length > 4) state.messages.pop();
}

function pickupFx(x, y, text, color) {
  state.world.pickups.push({ x, y, text, color: color || '#f2e6c8', life: 1.2 });
}

// ---- gathering & combat ----

function nearestNode(maxDist) {
  const p = state.player;
  let best = null;
  let bestD = Infinity;
  for (const n of state.world.nodes) {
    const d = Math.hypot(n.x - p.x, n.y - p.y);
    if (d < bestD && d <= maxDist) {
      bestD = d;
      best = n;
    }
  }
  return best === null ? null : { node: best, dist: bestD };
}

function gatherOrAttack() {
  const p = state.player;
  if (state.attackCooldown > 0) return;
  state.attackCooldown = CONFIG.attackCooldownSec;
  p.swingTimer = CONFIG.attackCooldownSec;

  // Aim: towards the mouse, or the direction the player faces.
  const aimX = input.mouseWorldX - p.x;
  const aimY = input.mouseWorldY - p.y;
  const aimLen = Math.hypot(aimX, aimY);
  const ax = aimLen > 4 ? aimX / aimLen : p.faceX;
  const ay = aimLen > 4 ? aimY / aimLen : p.faceY;
  p.swingAngle = Math.atan2(ay, ax);
  audio.swing();

  // Wolves first: a spear or a fist answers the threat.
  const range = CONFIG.attackRange + (state.inv.spear ? CONFIG.spearRangeBonus : 0);
  const damage = state.inv.spear ? CONFIG.spearDamage : CONFIG.handDamage;
  let hitWolf = false;
  for (const w of state.world.wolves) {
    if (w.state === 'dead') continue;
    const d = Math.hypot(w.x - p.x, w.y - p.y);
    if (d > range) continue;
    const ang = Math.atan2(w.y - p.y, w.x - p.x);
    let diff = Math.abs(ang - p.swingAngle);
    if (diff > Math.PI) diff = Math.PI * 2 - diff;
    if (diff > CONFIG.attackArc) continue;
    w.hp -= damage;
    w.flash = 0.5;
    const kb = 90;
    w.x += Math.cos(ang) * kb * 0.2;
    w.y += Math.sin(ang) * kb * 0.2;
    hitWolf = true;
    audio.hitWolf();
    if (w.hp <= 0) {
      w.state = 'dead';
      state.stats.wolvesSlain += 1;
      say('A gloomwolf is driven off!', '#f2c14e');
      pickupFx(w.x, w.y, 'wolf driven off', '#f2c14e');
    }
  }
  if (hitWolf) return;

  // Otherwise gather from the nearest node in range.
  const found = nearestNode(CONFIG.gatherRange);
  if (!found) return;
  const n = found.node;
  n.hits -= 1;
  const yields = { pine: 'wood', boulder: 'stone', bush: 'berry', fiber: 'fiber' };
  const kind = yields[n.kind];
  addItem(state.inv, kind, 1);
  pickupFx(n.x, n.y - 20, `+1 ${kind}`, '#a8d878');
  if (n.kind === 'pine') audio.chop();
  else if (n.kind === 'boulder') audio.mine();
  else if (n.kind === 'bush') audio.pick();
  else audio.gatherFiber();
  if (n.hits <= 0) {
    state.world.nodes.splice(state.world.nodes.indexOf(n), 1);
    if (n.kind === 'pine') say('The pine comes down. +3 wood in all.');
    else if (n.kind === 'boulder') say('The boulder breaks apart.');
    else if (n.kind === 'bush') say('Berries picked clean.');
  }
  refreshAfford();
  updateObjective();
}

function refreshAfford() {
  for (const id of ['torch', 'spear', 'meal', 'campfire', 'shelter']) {
    state.afford[id] = canAfford(state.inv, id);
  }
}

function updateObjective() {
  const hasFire = state.world.structures.some((s) => s.kind === 'campfire');
  const hasShelter = state.world.structures.some((s) => s.kind === 'shelter');
  const phase = dayPhase(state.timeOfDay);
  if (phase === 'night') {
    state.objective = hasFire
      ? 'Night: stay near the fire. Wolves keep their distance from its light.'
      : 'Night! No fire lit — find shelter or fight in the dark.';
  } else if (!hasFire) {
    state.objective = 'Gather wood and stone — raise a campfire before dusk.';
  } else if (!hasShelter) {
    state.objective = 'Fire is lit. A lean-to (wood + fiber) will mend wounds.';
  } else if (!state.inv.spear) {
    state.objective = 'Shelter raised. Craft a stone spear for the night hunt.';
  } else {
    state.objective = 'The vale is yours for now. Gather, craft, and see the dawn.';
  }
}

// ---- wolves ----

function spawnWolf() {
  const p = state.player;
  const angle = Math.random() * Math.PI * 2;
  const dist = 560 + Math.random() * 260;
  const x = p.x + Math.cos(angle) * dist;
  const y = p.y + Math.sin(angle) * dist;
  const cx = Math.max(40, Math.min(CONFIG.worldWidth - 40, x));
  const cy = Math.max(40, Math.min(CONFIG.worldHeight - 40, y));
  const wolf = {
    x: cx, y: cy, hp: CONFIG.wolfHealth, state: 'stalk',
    attackTimer: 0, howlTimer: 2 + Math.random() * 4, seed: Math.random() * 1000,
    flash: 0, vx: 0, vy: 0,
  };
  state.world.wolves.push(wolf);
  if (Math.random() < 0.5) audio.howl();
}

function updateWolves(dt) {
  if (state.freezeWolves) return; // staged screenshot: wolves hold their ground
  const p = state.player;
  const fire = nearestFire(state.world, p.x, p.y);
  const torchOut = state.inv.torch ? CONFIG.wolfTorchKeepOut : 0;

  for (const w of state.world.wolves) {
    if (w.state === 'dead') continue;
    w.flash = Math.max(0, w.flash - dt * 2);
    w.attackTimer = Math.max(0, w.attackTimer - dt);
    w.howlTimer -= dt;
    if (w.howlTimer <= 0) {
      w.howlTimer = 6 + Math.random() * 8;
      if (dayPhase(state.timeOfDay) === 'night' && Math.random() < 0.5) audio.howl();
    }

    const dx = p.x - w.x;
    const dy = p.y - w.y;
    const dist = Math.hypot(dx, dy) || 1;
    const fireDist = fire ? Math.hypot(w.x - fire.fire.x, w.y - fire.fire.y) : Infinity;

    // A lit fire holds them off; a torch keeps them at arm's length.
    const heldOff = fireDist < CONFIG.wolfFireKeepOut || dist < torchOut;
    if (w.state === 'flee') {
      const fx = -dx / dist;
      const fy = -dy / dist;
      w.x += fx * CONFIG.wolfSpeed * dt;
      w.y += fy * CONFIG.wolfSpeed * dt;
      w.vx = fx;
      w.vy = fy;
      if (dist > 520) w.state = 'dead';
      continue;
    }
    if (heldOff) {
      // Circle the firelight, snarling, waiting for it to die.
      const tangX = -dy / dist;
      const tangY = dx / dist;
      const dir = w.seed > 500 ? 1 : -1;
      w.x += tangX * dir * 60 * dt;
      w.y += tangY * dir * 60 * dt;
      w.vx = tangX * dir;
      w.vy = tangY * dir;
      continue;
    }
    // Chase the wanderer.
    const speed = p.hp < 35 ? CONFIG.wolfSpeedEnraged : CONFIG.wolfSpeed;
    const mx = dx / dist;
    const my = dy / dist;
    const nx = w.x + mx * speed * dt;
    const ny = w.y + my * speed * dt;
    if (isWalkable(state.world, nx, w.y)) w.x = nx;
    if (isWalkable(state.world, w.x, ny)) w.y = ny;
    w.vx = mx;
    w.vy = my;
    w.state = dist < 320 ? 'chase' : 'stalk';
    if (dist < 34 && w.attackTimer <= 0) {
      w.attackTimer = CONFIG.wolfAttackCooldownSec;
      p.hp -= CONFIG.wolfDamage;
      p.flash = 0.8;
      audio.hurt();
      say('A gloomwolf bites!', '#c93a3a');
      if (p.hp <= 0) endGame();
    }
  }
  state.world.wolves = state.world.wolves.filter((w) => w.state !== 'dead');
}

// ---- vitals & time ----

function updateVitals(dt) {
  const p = state.player;
  const phase = dayPhase(state.timeOfDay);
  const night = phase === 'night' || phase === 'dusk';
  p.hunger -= (night ? CONFIG.hungerDrainNight : CONFIG.hungerDrainDay) * dt;
  const fire = nearestFire(state.world, p.x, p.y);
  const nearFire = fire && fire.dist < 170;
  const shelter = nearestShelter(state.world, p.x, p.y);
  const nearShelter = shelter && shelter.dist < 130;

  if (nearFire) {
    p.warmth += CONFIG.warmthRestoreNearFire * dt;
  } else if (night) {
    p.warmth -= (fire ? CONFIG.warmthDrainNight : CONFIG.warmthDrainNightFarFromFire) * dt;
  } else {
    p.warmth -= CONFIG.warmthDrainDay * dt;
  }
  p.warmth = Math.max(0, Math.min(100, p.warmth));
  p.hunger = Math.max(0, p.hunger);

  if (p.hunger <= 0) p.hp -= CONFIG.healthDrainStarving * dt;
  if (p.warmth <= 0) p.hp -= CONFIG.healthDrainFreezing * dt;
  if (nearShelter && p.hunger > 0 && p.warmth > 0) p.hp += CONFIG.healthRestoreSheltered * dt;
  else if (p.hunger > 40 && p.warmth > 40) p.hp += CONFIG.healthRestoreFed * dt;
  p.hp = Math.max(0, Math.min(100, p.hp));
  if (p.hp <= 0) endGame();
}

function advanceTime(dt) {
  state.timeOfDay += dt / CONFIG.dayLengthSec;
  if (state.timeOfDay >= 1) {
    state.timeOfDay -= 1;
    state.day += 1;
    state.stats.nightsSurvived += 1;
    say(`Dawn of day ${state.day} — you survived the night.`, '#f2c14e');
    audio.dawn();
  }
  const phase = dayPhase(state.timeOfDay);
  if (phase !== state.lastPhase) {
    state.lastPhase = phase;
    if (phase === 'dusk') say('Dusk falls. The wolves will come soon.', '#e07830');
    if (phase === 'night') {
      say('Night. Stay near the fire.', '#c9d4f2');
      state.spawnQueue = CONFIG.wolvesPerNight;
      state.spawnTimer = 1;
    }
    updateObjective();
  }
  if (state.spawnQueue > 0) {
    state.spawnTimer -= dt;
    const alive = state.world.wolves.length;
    if (state.spawnTimer <= 0 && alive < CONFIG.maxWolvesAlive) {
      spawnWolf();
      state.spawnQueue -= 1;
      state.spawnTimer = 3 + Math.random() * 3;
    }
  }
}

function endGame() {
  if (state.phase === 'over') return;
  state.phase = 'over';
  state.overTimer = 0;
  audio.gameOver();
}

// ---- per-frame update ----

function update(dt) {
  state.elapsed += dt;
  state.titleBlink += dt;
  for (const m of state.messages) m.life -= dt;
  state.messages = state.messages.filter((m) => m.life > 0);
  for (const p of state.world.pickups) p.life -= dt * 1.1;
  state.world.pickups = state.world.pickups.filter((p) => p.life > 0);

  // Ambient leaves drift across the valley.
  state.leafTimer -= dt;
  if (state.leafTimer <= 0) {
    state.leafTimer = 0.4;
    const cam = state.camera;
    state.world.leaves.push({
      x: cam.x + Math.random() * CONFIG.viewWidth,
      y: cam.y - 10,
      vy: 26 + Math.random() * 22,
      vx: -12 + Math.random() * 24,
      rot: Math.random() * Math.PI,
    });
  }
  for (const leaf of state.world.leaves) {
    leaf.y += leaf.vy * dt;
    leaf.x += leaf.vx * dt;
    leaf.rot += dt * 1.5;
  }
  state.world.leaves = state.world.leaves.filter((l) => l.y < state.camera.y + CONFIG.viewHeight + 20);

  // Embers above lit campfires.
  for (const s of state.world.structures) {
    if (s.kind !== 'campfire' || !s.lit) continue;
    if (Math.random() < dt * 8) {
      state.world.embers.push({ x: s.x + (Math.random() - 0.5) * 16, y: s.y - 10, vy: -34 - Math.random() * 20, life: 1 });
    }
  }

  if (state.phase === 'title') {
    if (input.justPressed(' ', 'Enter') || input.clicked) {
      audio.ensure();
      state.phase = 'play';
      refreshAfford();
      say('Gather wood, stone, berries and fiber — then build before dusk.');
    }
    return;
  }
  if (state.phase === 'over') {
    state.overTimer += dt;
    if (state.overTimer > 0.6 && input.justPressed('r')) {
      state = freshState(seedParam);
      state.phase = 'play';
      refreshAfford();
    }
    return;
  }
  if (state.phase === 'pause') {
    if (input.justPressed('p', 'Escape')) state.phase = 'play';
    return;
  }

  // --- playing ---
  const p = state.player;
  p.flash = Math.max(0, p.flash - dt * 2);
  p.swingTimer = Math.max(0, p.swingTimer - dt);
  state.attackCooldown = Math.max(0, state.attackCooldown - dt);

  // Mouse position in world space (camera-relative).
  input.mouseWorldX = input.mouseX + state.camera.x;
  input.mouseWorldY = input.mouseY + state.camera.y;

  if (input.justPressed('p', 'Escape')) {
    if (state.craftOpen) state.craftOpen = false;
    else if (state.buildMode) state.buildMode = false;
    else state.phase = 'pause';
  }
  if (input.justPressed('m')) {
    state.muted = !state.muted;
    audio.setMuted(state.muted);
    say(state.muted ? 'Sound muted.' : 'Sound on.');
  }

  // Craft menu.
  if (input.justPressed('c')) {
    state.craftOpen = !state.craftOpen;
    state.buildMode = false;
    if (state.craftOpen) refreshAfford();
  }
  if (state.craftOpen) {
    const ids = ['torch', 'spear', 'meal', 'campfire', 'shelter'];
    for (let i = 0; i < ids.length; i++) {
      if (input.justPressed(String(i + 1))) {
        const id = ids[i];
        if (isBuildable(id)) {
          if (canAfford(state.inv, id)) {
            state.craftOpen = false;
            state.buildMode = true;
            state.buildChoice = id;
            say(`Placing ${id === 'campfire' ? 'a campfire' : 'a lean-to'} — click the ground.`);
          } else {
            audio.denied();
            say(`Not enough for ${id}.`, '#c9763a');
          }
        } else if (craft(state.inv, id)) {
          audio.craft();
          say(`Crafted ${id === 'meal' ? 'a berry meal' : id === 'torch' ? 'an ember torch' : 'a stone spear'}!`, '#a8d878');
          refreshAfford();
        } else {
          audio.denied();
          say(`Cannot craft ${id} yet.`, '#c9763a');
        }
      }
    }
  }

  // Build mode: ghost follows the mouse; click places.
  let clickHandled = false;
  if (state.buildMode) {
    state.ghostOk = canPlace(state.world, input.mouseWorldX, input.mouseWorldY, state.buildChoice);
    if (input.justPressed('b')) {
      state.buildMode = false;
    } else if (input.clicked) {
      clickHandled = true;
      const placed = placeStructure(state.world, state.inv, state.buildChoice, input.mouseWorldX, input.mouseWorldY);
      if (placed) {
        audio.build();
        if (placed.kind === 'campfire') {
          audio.fireLit();
          say('The campfire catches. Its light will hold the wolves back.', '#f2c14e');
        } else {
          say('Lean-to raised. Rest near it to mend wounds.', '#a8d878');
        }
        state.buildMode = false;
        refreshAfford();
        updateObjective();
      } else {
        audio.denied();
        say('Cannot build there.', '#c9763a');
      }
    }
  } else if (input.justPressed('b')) {
    // Quick build: campfire if affordable, else shelter, else a hint.
    if (canAfford(state.inv, 'campfire')) {
      state.buildMode = true;
      state.buildChoice = 'campfire';
    } else if (canAfford(state.inv, 'shelter')) {
      state.buildMode = true;
      state.buildChoice = 'shelter';
    } else {
      say('Need 3 wood + 2 stone for a campfire. Press C to craft.', '#c9763a');
    }
  }

  // Eat.
  if (input.justPressed('e')) {
    const eaten = eatBest(state.inv, p);
    if (eaten === 'meal') {
      audio.eat();
      say('A warm berry meal. +38 hunger, +8 health.', '#a8d878');
    } else if (eaten === 'berry') {
      audio.eat();
      say('A tart berry. +12 hunger.', '#a8d878');
    } else {
      audio.denied();
      say('Nothing to eat — pick berries first.', '#c9763a');
    }
  }

  // Movement.
  const mv = moveVector(input);
  p.moving = mv.x !== 0 || mv.y !== 0;
  if (p.moving) {
    p.faceX = mv.x !== 0 ? mv.x : p.faceX;
    p.faceY = mv.y !== 0 ? mv.y : p.faceY;
    const nx = p.x + mv.x * CONFIG.playerSpeed * dt;
    const ny = p.y + mv.y * CONFIG.playerSpeed * dt;
    if (isWalkable(state.world, nx, p.y)) p.x = nx;
    if (isWalkable(state.world, p.x, ny)) p.y = ny;
  }

  // Gather / fight: Space or a click (unless the click just placed a build).
  if ((input.justPressed(' ') || input.clicked) && !clickHandled) {
    if (!state.craftOpen && !state.buildMode) gatherOrAttack();
  }

  // Staged screenshot: keep the gather swing cycling so the shot catches it.
  // Visual only: it never touches the attack cooldown, so real input still
  // gathers and fights in the staged scene.
  if (state.autoSwing && p.swingTimer <= 0) {
    p.swingTimer = CONFIG.attackCooldownSec;
  }

  advanceTime(dt);
  updateVitals(dt);
  updateWolves(dt);

  // Camera follows the player, clamped to the world.
  const cam = state.camera;
  cam.x = Math.max(0, Math.min(CONFIG.worldWidth - CONFIG.viewWidth, p.x - CONFIG.viewWidth / 2));
  cam.y = Math.max(0, Math.min(CONFIG.worldHeight - CONFIG.viewHeight, p.y - CONFIG.viewHeight / 2));
}

// ---- render & loop ----

function draw() {
  renderer.drawWorld(state, state.elapsed);
  if (state.buildMode) renderer.drawBuildGhost(state, input);
  if (state.phase !== 'title') renderer.drawHud(state);
  if (state.craftOpen) renderer.drawCraftMenu(state);
  if (state.phase === 'title') renderer.drawTitle(state);
  if (state.phase === 'pause') renderer.drawPause();
  if (state.phase === 'over') renderer.drawGameOver(state);
}

let last = performance.now();
function frame(now) {
  const dt = Math.min(0.05, (now - last) / 1000);
  last = now;
  update(dt);
  draw();
  input.endFrame();
  requestAnimationFrame(frame);
}

// ---- screenshot autopilot ----
// ?shot=<name>&seed=1 starts the game in a staged scene so screenshots are
// real renders of the game's own code, deterministic per seed.
if (shotParam) {
  audio.ensure = () => {};
  state.phase = 'play';
  applyShot(state, shotParam);
  refreshAfford();
  updateObjective();
  // Park the mouse near the player so build-mode ghosts stage well.
  input.mouseX = 700;
  input.mouseY = 320;
  // Centre the camera on the player for the shot.
  state.camera.x = Math.max(0, Math.min(CONFIG.worldWidth - CONFIG.viewWidth, state.player.x - CONFIG.viewWidth / 2));
  state.camera.y = Math.max(0, Math.min(CONFIG.worldHeight - CONFIG.viewHeight, state.player.y - CONFIG.viewHeight / 2));
}

refreshAfford();
requestAnimationFrame(frame);
