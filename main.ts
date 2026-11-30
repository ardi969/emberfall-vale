// Emberfall Vale — entry program (Node 22, standard library only).
// Hands the game in: copies game/ and screenshots/ from beside this file
// into /output (or $MAKEFUN_OUTPUT_DIR outside the grader) and writes
// /output/dossier.json with buildDossier from vendor/makefun-game.ts.
//
//   mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts

import { cpSync, existsSync, mkdirSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildDossier, DossierError } from './vendor/makefun-game.ts';

const here = fileURLToPath(new URL('.', import.meta.url));
const out = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';

// The scorer's caps for this bounty: the dossier text budget, the screenshot
// limits, and the game tree limits. buildDossier enforces them; this file
// reports every breach at once instead of stopping at the first.
const CAPS = {
  text_max_bytes: 163840,
  screenshots: { max: 4, max_bytes: 262144 },
  game_max_files: 993,
  game_max_bytes: 50331648,
  game_path_max_bytes: 1000,
};

function listTree(dir, rel = '') {
  const entries = [];
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const path = rel ? `${rel}/${e.name}` : e.name;
    const full = join(dir, e.name);
    const st = statSync(full);
    entries.push({ path, bytes: st.size, dir: st.isDirectory() });
    if (st.isDirectory()) entries.push(...listTree(full, path));
  }
  return entries;
}

function preflight() {
  const problems = [];
  const gameDir = join(here, 'game');
  if (!existsSync(join(gameDir, 'index.html'))) {
    problems.push('game/index.html is missing');
  }
  if (existsSync(gameDir)) {
    const entries = listTree(gameDir);
    const files = entries.filter((e) => !e.dir);
    if (entries.length > CAPS.game_max_files) {
      problems.push(`game/ has ${entries.length} entries (max ${CAPS.game_max_files})`);
    }
    const bytes = files.reduce((s, f) => s + f.bytes, 0);
    if (bytes > CAPS.game_max_bytes) {
      problems.push(`game/ is ${bytes} bytes (max ${CAPS.game_max_bytes})`);
    }
    for (const f of entries) {
      if (Buffer.byteLength(f.path) > CAPS.game_path_max_bytes) {
        problems.push(`game/${f.path} is over ${CAPS.game_path_max_bytes} bytes as a path`);
      }
    }
  }
  const shotsDir = join(here, 'screenshots');
  if (!existsSync(shotsDir)) {
    problems.push('screenshots/ is missing');
  } else {
    const shots = readdirSync(shotsDir).filter((n) => !n.startsWith('.')).sort();
    if (shots.length < 3 || shots.length > CAPS.screenshots.max) {
      problems.push(`screenshots/ holds ${shots.length} images (need 3 or 4)`);
    }
    for (const name of shots) {
      const bytes = statSync(join(shotsDir, name)).size;
      if (bytes > CAPS.screenshots.max_bytes) {
        problems.push(`screenshots/${name} is ${bytes} bytes (max ${CAPS.screenshots.max_bytes})`);
      }
    }
  }
  return problems;
}

const problems = preflight();
if (problems.length > 0) {
  for (const p of problems) console.error(`main.ts: ${p}`);
  process.exitCode = 1;
} else {
  mkdirSync(out, { recursive: true });
  cpSync(join(here, 'game'), join(out, 'game'), { recursive: true });
  mkdirSync(join(out, 'screenshots'), { recursive: true });
  if (existsSync(join(here, 'screenshots'))) {
    cpSync(join(here, 'screenshots'), join(out, 'screenshots'), { recursive: true });
  }
  try {
    writeFileSync(join(out, 'dossier.json'), buildDossier(out, CAPS));
    const dossierBytes = statSync(join(out, 'dossier.json')).size;
    console.log(`main.ts: wrote ${out}/dossier.json (${dossierBytes} bytes)`);
  } catch (err) {
    if (err instanceof DossierError) {
      console.error(`main.ts: no dossier.json written: ${err.message}`);
      process.exitCode = 1;
    } else {
      throw err;
    }
  }
}
