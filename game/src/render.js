// Emberfall Vale — everything the player sees, drawn in code on one canvas:
// the valley, its pines and ponds, the wanderer, the gloomwolves, firelight
// at night, and the HUD in the same autumn palette as the world.

import { CONFIG, RECIPES } from './config.js';

// Which part of the day is it? Returns 'dawn' | 'day' | 'dusk' | 'night'.
export function dayPhase(t) {
  if (t < CONFIG.dawnEnd) return 'dawn';
  if (t < CONFIG.dayEnd) return 'day';
  if (t < CONFIG.duskEnd) return 'dusk';
  return 'night';
}

// How dark the world is, 0 (bright day) to 1 (deep night).
export function darkness(t) {
  const phase = dayPhase(t);
  if (phase === 'day') return 0;
  if (phase === 'dawn') return 0.35 * (1 - t / CONFIG.dawnEnd);
  if (phase === 'dusk') return 0.55 * ((t - CONFIG.dayEnd) / (CONFIG.duskEnd - CONFIG.dayEnd));
  const nightT = (t - CONFIG.duskEnd) / (1 - CONFIG.duskEnd);
  return 0.5 + 0.28 * Math.min(1, nightT * 2);
}

function clamp(v, lo, hi) {
  return Math.max(lo, Math.min(hi, v));
}

function lerp(a, b, t) {
  return a + (b - a) * t;
}

// Sky tint for the time of day: warm gold at dawn, pale at noon, ember
// orange at dusk, deep blue at night.
function skyTint(t) {
  const phase = dayPhase(t);
  if (phase === 'dawn') return { r: 255, g: 196, b: 130, a: 0.14 };
  if (phase === 'day') return { r: 255, g: 244, b: 214, a: 0.05 };
  if (phase === 'dusk') return { r: 232, g: 110, b: 48, a: 0.22 };
  return { r: 16, g: 24, b: 64, a: 0.1 };
}

export function makeRenderer(canvas) {
  const ctx = canvas.getContext('2d');
  const lightCanvas = document.createElement('canvas');
  lightCanvas.width = CONFIG.viewWidth;
  lightCanvas.height = CONFIG.viewHeight;
  const lctx = lightCanvas.getContext('2d');

  const api = {
    // Draw one frame of the game world (no menus).
    drawWorld(state, nowSec) {
      const { world, player, camera } = state;
      const W = CONFIG.viewWidth;
      const H = CONFIG.viewHeight;
      const camX = camera.x;
      const camY = camera.y;

      // Ground: autumn grass, tinted by the noise field in soft patches.
      ctx.fillStyle = '#5d7038';
      ctx.fillRect(0, 0, W, H);
      const x0 = Math.max(0, Math.floor(camX / 130) * 130);
      const y0 = Math.max(0, Math.floor(camY / 130) * 130);
      for (let gx = x0; gx < camX + W + 130; gx += 130) {
        for (let gy = y0; gy < camY + H + 130; gy += 130) {
          const n = world.noise(gx, gy);
          if (n <= 0.55) continue;
          const warm = n > 0.68;
          const cx = gx + 65 - camX;
          const cy = gy + 65 - camY;
          const g = ctx.createRadialGradient(cx, cy, 10, cx, cy, 115);
          g.addColorStop(0, warm ? 'rgba(122, 96, 44, 0.20)' : 'rgba(74, 102, 46, 0.24)');
          g.addColorStop(1, 'rgba(0, 0, 0, 0)');
          ctx.fillStyle = g;
          ctx.beginPath();
          ctx.arc(cx, cy, 115, 0, Math.PI * 2);
          ctx.fill();
        }
      }

      // Ponds.
      for (const p of world.ponds) {
        const sx = p.x - camX;
        const sy = p.y - camY;
        if (sx < -p.rx - 40 || sx > W + p.rx + 40 || sy < -p.ry - 40 || sy > H + p.ry + 40) continue;
        ctx.fillStyle = '#2e5d6e';
        ctx.beginPath();
        ctx.ellipse(sx, sy, p.rx, p.ry, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#3f7d92';
        ctx.beginPath();
        ctx.ellipse(sx, sy - 6, p.rx * 0.88, p.ry * 0.82, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = 'rgba(220, 240, 244, 0.35)';
        ctx.lineWidth = 2;
        const shimmer = Math.sin(nowSec * 1.3 + p.x) * 8;
        ctx.beginPath();
        ctx.ellipse(sx + shimmer * 0.3, sy, p.rx * 0.55, p.ry * 0.4, 0, 0.2, Math.PI - 0.4);
        ctx.stroke();
      }

      // Ground tufts and flowers, only those on screen.
      for (const tuft of world.tufts) {
        const sx = tuft.x - camX;
        const sy = tuft.y - camY;
        if (sx < -10 || sx > W + 10 || sy < -10 || sy > H + 10) continue;
        if (tuft.kind === 'flower') {
          ctx.fillStyle = ['#d96a8b', '#e8c85a', '#c96a3a'][tuft.hue];
          ctx.beginPath();
          ctx.arc(sx, sy, 3, 0, Math.PI * 2);
          ctx.fill();
        } else {
          ctx.strokeStyle = 'rgba(52, 84, 32, 0.7)';
          ctx.lineWidth = 1.5;
          ctx.beginPath();
          ctx.moveTo(sx - 4, sy);
          ctx.lineTo(sx - 6, sy - 7);
          ctx.moveTo(sx, sy);
          ctx.lineTo(sx, sy - 8);
          ctx.moveTo(sx + 4, sy);
          ctx.lineTo(sx + 6, sy - 7);
          ctx.stroke();
        }
      }

      // Gatherable nodes, sorted with the player and wolves by y so nearer
      // things draw over farther ones.
      const drawables = [];
      for (const n of world.nodes) drawables.push({ y: n.y, draw: () => this.drawNode(n, camX, camY, nowSec) });
      for (const s of world.structures) drawables.push({ y: s.y + 10, draw: () => this.drawStructure(s, camX, camY, nowSec) });
      for (const w of world.wolves) {
        if (w.state === 'dead') continue;
        drawables.push({ y: w.y, draw: () => this.drawWolf(w, camX, camY, nowSec, state) });
      }
      drawables.push({ y: player.y, draw: () => this.drawPlayer(state, nowSec) });
      drawables.sort((a, b) => a.y - b.y);
      for (const d of drawables) d.draw();

      // Floating pickup feedback.
      ctx.textAlign = 'center';
      ctx.font = 'bold 15px Georgia, serif';
      for (const p of world.pickups) {
        ctx.globalAlpha = clamp(p.life, 0, 1);
        ctx.fillStyle = p.color;
        ctx.fillText(p.text, p.x - camX, p.y - camY - (1 - p.life) * 26);
      }
      ctx.globalAlpha = 1;

      // Drifting leaves.
      ctx.fillStyle = 'rgba(214, 132, 58, 0.75)';
      for (const leaf of world.leaves) {
        const sx = leaf.x - camX;
        const sy = leaf.y - camY;
        if (sx < -8 || sx > W + 8 || sy < -8 || sy > H + 8) continue;
        ctx.save();
        ctx.translate(sx, sy);
        ctx.rotate(leaf.rot);
        ctx.fillRect(-3, -1.5, 6, 3);
        ctx.restore();
      }

      // Sky tint and night darkness, with holes of warm light.
      const tint = skyTint(state.timeOfDay);
      ctx.fillStyle = `rgba(${tint.r}, ${tint.g}, ${tint.b}, ${tint.a})`;
      ctx.fillRect(0, 0, W, H);

      const dark = darkness(state.timeOfDay);
      if (dark > 0.02) {
        lctx.clearRect(0, 0, W, H);
        lctx.globalCompositeOperation = 'source-over';
        lctx.fillStyle = `rgba(8, 12, 34, ${dark})`;
        lctx.fillRect(0, 0, W, H);
        lctx.globalCompositeOperation = 'destination-out';
        const hole = (x, y, r, strength) => {
          const g = lctx.createRadialGradient(x, y, 0, x, y, r);
          g.addColorStop(0, `rgba(0,0,0,${strength})`);
          g.addColorStop(1, 'rgba(0,0,0,0)');
          lctx.fillStyle = g;
          lctx.beginPath();
          lctx.arc(x, y, r, 0, Math.PI * 2);
          lctx.fill();
        };
        for (const s of world.structures) {
          if (s.kind === 'campfire' && s.lit) {
            const flicker = 150 + Math.sin(nowSec * 7 + s.x) * 14 + Math.sin(nowSec * 13) * 8;
            hole(s.x - camX, s.y - camY, flicker, 0.95);
          }
        }
        if (state.inv.torch && state.timeOfDay >= CONFIG.duskEnd - 0.06) {
          hole(player.x - camX, player.y - camY, 120, 0.8);
        }
        hole(player.x - camX, player.y - camY, 46, 0.5);
        ctx.drawImage(lightCanvas, 0, 0);
        lctx.globalCompositeOperation = 'source-over';
      }

      // After the dark: gloomwolf eyes glow through the night, so the threat
      // always reads on screen even far from the firelight.
      if (state.timeOfDay >= CONFIG.duskEnd) {
        for (const w of world.wolves) {
          if (w.state === 'dead') continue;
          const sx = w.x - camX;
          const sy = w.y - camY;
          const dir = w.vx >= 0 ? 1 : -1;
          for (const [ex, ey, r] of [[sx + dir * 22, sy - 8, 3.2], [sx + dir * 16, sy - 9, 2.6]]) {
            const glow = ctx.createRadialGradient(ex, ey, 0, ex, ey, 10);
            glow.addColorStop(0, 'rgba(255, 210, 74, 0.9)');
            glow.addColorStop(1, 'rgba(255, 210, 74, 0)');
            ctx.fillStyle = glow;
            ctx.beginPath();
            ctx.arc(ex, ey, 10, 0, Math.PI * 2);
            ctx.fill();
            ctx.fillStyle = '#ffd24a';
            ctx.beginPath();
            ctx.arc(ex, ey, r, 0, Math.PI * 2);
            ctx.fill();
          }
        }
      }

      // Vignette.
      const vg = ctx.createRadialGradient(W / 2, H / 2, H * 0.45, W / 2, H / 2, H * 0.95);
      vg.addColorStop(0, 'rgba(0,0,0,0)');
      vg.addColorStop(1, 'rgba(0,0,0,0.28)');
      ctx.fillStyle = vg;
      ctx.fillRect(0, 0, W, H);
    },

    drawNode(n, camX, camY, nowSec) {
      const sx = n.x - camX;
      const sy = n.y - camY;
      const sway = Math.sin(nowSec * 0.9 + n.phase) * 0.02;
      const worn = n.hits / n.maxHits;
      if (n.kind === 'pine') {
        ctx.fillStyle = '#4a3220';
        ctx.fillRect(sx - 4, sy - 6, 8, 22);
        ctx.save();
        ctx.translate(sx, sy - 6);
        ctx.rotate(sway);
        const greens = ['#2e5230', '#38663a', '#2a4a2c'];
        const widths = [52, 42, 30];
        const tops = [-58, -42, -26];
        for (let i = 0; i < 3; i++) {
          ctx.fillStyle = greens[i];
          ctx.beginPath();
          ctx.moveTo(-widths[i] / 2, tops[i] + 16);
          ctx.lineTo(0, tops[i]);
          ctx.lineTo(widths[i] / 2, tops[i] + 16);
          ctx.closePath();
          ctx.fill();
        }
        // Ember-orange tips: the vale's namesake.
        ctx.fillStyle = 'rgba(224, 120, 48, 0.85)';
        ctx.beginPath();
        ctx.moveTo(-5, -52);
        ctx.lineTo(0, -60);
        ctx.lineTo(5, -52);
        ctx.closePath();
        ctx.fill();
        ctx.restore();
        if (worn < 1) {
          ctx.fillStyle = '#e8e0c8';
          ctx.font = 'bold 12px Georgia, serif';
          ctx.textAlign = 'center';
          ctx.fillText('✕'.repeat(n.maxHits - n.hits), sx, sy - 64);
        }
      } else if (n.kind === 'boulder') {
        ctx.fillStyle = '#6f6f68';
        ctx.beginPath();
        ctx.moveTo(sx - 26, sy + 8);
        ctx.lineTo(sx - 18, sy - 16);
        ctx.lineTo(sx + 6, sy - 22);
        ctx.lineTo(sx + 24, sy - 8);
        ctx.lineTo(sx + 20, sy + 10);
        ctx.closePath();
        ctx.fill();
        ctx.fillStyle = '#8a8a80';
        ctx.beginPath();
        ctx.moveTo(sx - 18, sy - 16);
        ctx.lineTo(sx + 6, sy - 22);
        ctx.lineTo(sx + 2, sy - 6);
        ctx.lineTo(sx - 14, sy - 2);
        ctx.closePath();
        ctx.fill();
        ctx.fillStyle = '#9a9a8e';
        ctx.beginPath();
        ctx.arc(sx + 4, sy - 12, 4, 0, Math.PI * 2);
        ctx.arc(sx - 8, sy - 4, 3, 0, Math.PI * 2);
        ctx.fill();
      } else if (n.kind === 'bush') {
        ctx.fillStyle = '#2f5a2e';
        ctx.beginPath();
        ctx.arc(sx - 12, sy - 4, 13, 0, Math.PI * 2);
        ctx.arc(sx + 10, sy - 6, 14, 0, Math.PI * 2);
        ctx.arc(sx, sy - 14, 13, 0, Math.PI * 2);
        ctx.fill();
        const berries = n.hits > 0 ? 6 : 0;
        ctx.fillStyle = '#c93a4a';
        for (let i = 0; i < berries; i++) {
          const bx = sx - 16 + (i % 3) * 14 + Math.sin(i * 7) * 3;
          const by = sy - 16 + Math.floor(i / 3) * 10;
          ctx.beginPath();
          ctx.arc(bx, by, 3, 0, Math.PI * 2);
          ctx.fill();
        }
      } else if (n.kind === 'fiber') {
        ctx.strokeStyle = '#c9a44a';
        ctx.lineWidth = 2;
        for (let i = -2; i <= 2; i++) {
          const lean = Math.sin(nowSec * 1.4 + n.phase + i) * 3;
          ctx.beginPath();
          ctx.moveTo(sx + i * 6, sy + 4);
          ctx.quadraticCurveTo(sx + i * 6 + lean, sy - 8, sx + i * 6 + lean * 1.6, sy - 18);
          ctx.stroke();
        }
      }
    },

    drawStructure(s, camX, camY, nowSec) {
      const sx = s.x - camX;
      const sy = s.y - camY;
      if (s.kind === 'campfire') {
        ctx.fillStyle = '#7a7a72';
        for (let i = 0; i < 7; i++) {
          const a = (i / 7) * Math.PI * 2;
          ctx.beginPath();
          ctx.arc(sx + Math.cos(a) * 20, sy + Math.sin(a) * 12, 5, 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.strokeStyle = '#5a3a22';
        ctx.lineWidth = 4;
        ctx.beginPath();
        ctx.moveTo(sx - 12, sy + 4);
        ctx.lineTo(sx + 12, sy - 2);
        ctx.moveTo(sx - 12, sy - 2);
        ctx.lineTo(sx + 12, sy + 4);
        ctx.stroke();
        if (s.lit) {
          const f1 = Math.sin(nowSec * 9 + s.x) * 3;
          const f2 = Math.sin(nowSec * 13 + s.y) * 2;
          ctx.fillStyle = '#e07830';
          ctx.beginPath();
          ctx.moveTo(sx - 12, sy);
          ctx.quadraticCurveTo(sx - 6 + f1, sy - 26, sx, sy - 34 + f2);
          ctx.quadraticCurveTo(sx + 6 + f1, sy - 26, sx + 12, sy);
          ctx.closePath();
          ctx.fill();
          ctx.fillStyle = '#f2c14e';
          ctx.beginPath();
          ctx.moveTo(sx - 6, sy);
          ctx.quadraticCurveTo(sx - 3, sy - 16, sx, sy - 22 + f2);
          ctx.quadraticCurveTo(sx + 3, sy - 16, sx + 6, sy);
          ctx.closePath();
          ctx.fill();
        }
      } else {
        // Lean-to shelter: slanted planks over a bed of dry grass.
        ctx.fillStyle = '#8a6a3a';
        ctx.beginPath();
        ctx.moveTo(sx - 34, sy + 12);
        ctx.lineTo(sx - 6, sy - 34);
        ctx.lineTo(sx + 30, sy + 12);
        ctx.closePath();
        ctx.fill();
        ctx.strokeStyle = '#5f4626';
        ctx.lineWidth = 2;
        for (let i = 0; i < 4; i++) {
          const t = i / 3;
          ctx.beginPath();
          ctx.moveTo(lerp(sx - 34, sx - 6, t), lerp(sy + 12, sy - 34, t));
          ctx.lineTo(lerp(sx - 34, sx + 30, t), sy + 12);
          ctx.stroke();
        }
        ctx.fillStyle = '#c9a44a';
        ctx.fillRect(sx - 26, sy + 8, 44, 5);
        ctx.fillStyle = '#4a3220';
        ctx.fillRect(sx - 6, sy - 34, 4, 46);
      }
    },

    drawPlayer(state, nowSec) {
      const { player, camera } = state;
      const sx = player.x - camera.x;
      const sy = player.y - camera.y;
      const bob = player.moving ? Math.sin(nowSec * 11) * 2.5 : Math.sin(nowSec * 2) * 1;
      const dir = player.faceX >= 0 ? 1 : -1;

      // Shadow.
      ctx.fillStyle = 'rgba(0,0,0,0.3)';
      ctx.beginPath();
      ctx.ellipse(sx, sy + 14, 14, 5, 0, 0, Math.PI * 2);
      ctx.fill();

      // Cloak.
      ctx.fillStyle = '#7a4a2a';
      ctx.beginPath();
      ctx.moveTo(sx, sy - 26 + bob * 0.4);
      ctx.quadraticCurveTo(sx - 15, sy + 12, sx - 11, sy + 14);
      ctx.lineTo(sx + 11, sy + 14);
      ctx.quadraticCurveTo(sx + 15, sy + 12, sx, sy - 26 + bob * 0.4);
      ctx.fill();
      // Hood and face.
      ctx.fillStyle = '#8a5632';
      ctx.beginPath();
      ctx.arc(sx, sy - 24 + bob * 0.4, 10, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#e8c9a0';
      ctx.beginPath();
      ctx.arc(sx + dir * 3, sy - 23 + bob * 0.4, 5.5, 0, Math.PI * 2);
      ctx.fill();
      // Torch flame in hand at dusk and night.
      if (state.inv.torch) {
        const tx = sx + dir * 14;
        const ty = sy - 8 + bob * 0.4;
        ctx.strokeStyle = '#5a3a22';
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.moveTo(tx, ty + 10);
        ctx.lineTo(tx, ty - 2);
        ctx.stroke();
        const fl = Math.sin(nowSec * 11 + player.x) * 2;
        ctx.fillStyle = '#e07830';
        ctx.beginPath();
        ctx.moveTo(tx - 5, ty - 2);
        ctx.quadraticCurveTo(tx + fl, ty - 16, tx, ty - 20);
        ctx.quadraticCurveTo(tx - fl, ty - 16, tx + 5, ty - 2);
        ctx.closePath();
        ctx.fill();
        ctx.fillStyle = '#f2c14e';
        ctx.beginPath();
        ctx.arc(tx, ty - 6, 3, 0, Math.PI * 2);
        ctx.fill();
      }

      // Swing arc when attacking / gathering.
      if (player.swingTimer > 0) {
        const prog = 1 - player.swingTimer / CONFIG.attackCooldownSec;
        const a0 = player.swingAngle - 1.1 + prog * 2.2;
        ctx.strokeStyle = 'rgba(232, 224, 200, 0.85)';
        ctx.lineWidth = 5;
        ctx.beginPath();
        ctx.arc(sx, sy - 8, state.inv.spear ? 62 : 46, a0, a0 + 0.7);
        ctx.stroke();
      }

      // Hurt flash.
      if (player.flash > 0) {
        ctx.fillStyle = `rgba(200, 40, 40, ${clamp(player.flash, 0, 0.5)})`;
        ctx.beginPath();
        ctx.arc(sx, sy - 10, 20, 0, Math.PI * 2);
        ctx.fill();
      }
    },

    drawWolf(w, camX, camY, nowSec, state) {
      const sx = w.x - camX;
      const sy = w.y - camY;
      const run = w.state === 'chase' ? Math.sin(nowSec * 14 + w.seed) * 4 : Math.sin(nowSec * 5 + w.seed) * 1.5;
      const dir = w.vx >= 0 ? 1 : -1;

      ctx.fillStyle = 'rgba(0,0,0,0.3)';
      ctx.beginPath();
      ctx.ellipse(sx, sy + 10, 16, 5, 0, 0, Math.PI * 2);
      ctx.fill();

      // Body, head, ears, tail, legs.
      ctx.fillStyle = w.state === 'flee' ? '#5a5a66' : '#3c3c46';
      ctx.beginPath();
      ctx.ellipse(sx, sy, 20, 11, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.beginPath();
      ctx.arc(sx + dir * 20, sy - 6, 9, 0, Math.PI * 2);
      ctx.fill();
      ctx.beginPath();
      ctx.moveTo(sx + dir * 16, sy - 12);
      ctx.lineTo(sx + dir * 14, sy - 20);
      ctx.lineTo(sx + dir * 20, sy - 13);
      ctx.closePath();
      ctx.fill();
      ctx.beginPath();
      ctx.moveTo(sx + dir * 24, sy - 12);
      ctx.lineTo(sx + dir * 23, sy - 20);
      ctx.lineTo(sx + dir * 28, sy - 13);
      ctx.closePath();
      ctx.fill();
      ctx.strokeStyle = '#3c3c46';
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.moveTo(sx - dir * 18, sy - 2);
      ctx.quadraticCurveTo(sx - dir * 30, sy - 8 - run, sx - dir * 32, sy - 16);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(sx - 10, sy + 8);
      ctx.lineTo(sx - 10 + run * 0.5, sy + 14);
      ctx.moveTo(sx + 10, sy + 8);
      ctx.lineTo(sx + 10 - run * 0.5, sy + 14);
      ctx.stroke();
      // Snout.
      ctx.fillStyle = '#2a2a32';
      ctx.beginPath();
      ctx.arc(sx + dir * 28, sy - 4, 4, 0, Math.PI * 2);
      ctx.fill();
      // Eyes: they glow at night, and that is how you spot the threat.
      const night = state.timeOfDay >= CONFIG.duskEnd;
      if (night) {
        // A faint moonlit outline so the wolf reads against the dark.
        ctx.strokeStyle = 'rgba(190, 200, 235, 0.45)';
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.ellipse(sx, sy, 20, 11, 0, 0, Math.PI * 2);
        ctx.stroke();
        const glow = ctx.createRadialGradient(sx + dir * 22, sy - 8, 0, sx + dir * 22, sy - 8, 12);
        glow.addColorStop(0, 'rgba(255, 210, 74, 0.55)');
        glow.addColorStop(1, 'rgba(255, 210, 74, 0)');
        ctx.fillStyle = glow;
        ctx.beginPath();
        ctx.arc(sx + dir * 22, sy - 8, 12, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.fillStyle = night ? '#ffd24a' : '#e8b13a';
      ctx.beginPath();
      ctx.arc(sx + dir * 22, sy - 8, night ? 3 : 2.2, 0, Math.PI * 2);
      ctx.fill();
      ctx.beginPath();
      ctx.arc(sx + dir * 16, sy - 9, night ? 2.4 : 1.8, 0, Math.PI * 2);
      ctx.fill();
      if (w.flash > 0) {
        ctx.fillStyle = `rgba(255, 220, 120, ${clamp(w.flash, 0, 0.7)})`;
        ctx.beginPath();
        ctx.ellipse(sx, sy, 22, 13, 0, 0, Math.PI * 2);
        ctx.fill();
      }
    },

    // ---- HUD and screens ----

    drawHud(state) {
      const W = CONFIG.viewWidth;
      const { player, inv } = state;
      ctx.textAlign = 'left';
      ctx.textBaseline = 'alphabetic';

      // Top-left panel: day, time bar, vitals.
      ctx.fillStyle = 'rgba(12, 18, 10, 0.72)';
      roundRect(12, 12, 300, 118, 10);
      ctx.fill();

      const phase = dayPhase(state.timeOfDay);
      const phaseLabel = { dawn: 'Dawn', day: 'Day', dusk: 'Dusk', night: 'Night' }[phase];
      ctx.fillStyle = '#f2e6c8';
      ctx.font = 'bold 18px Georgia, serif';
      ctx.fillText(`Day ${state.day} — ${phaseLabel}`, 26, 38);

      // Day progress bar with a sun/moon marker.
      ctx.fillStyle = 'rgba(255,255,255,0.18)';
      roundRect(26, 48, 272, 8, 4);
      ctx.fill();
      ctx.fillStyle = phase === 'night' ? '#c9d4f2' : '#f2c14e';
      roundRect(26, 48, 272 * state.timeOfDay, 8, 4);
      ctx.fill();
      ctx.fillStyle = '#fff';
      ctx.beginPath();
      ctx.arc(26 + 272 * state.timeOfDay, 52, 6, 0, Math.PI * 2);
      ctx.fill();

      const bar = (y, label, value, color) => {
        ctx.fillStyle = '#e8e0c8';
        ctx.font = 'bold 12px Georgia, serif';
        ctx.fillText(label, 26, y + 11);
        ctx.fillStyle = 'rgba(255,255,255,0.18)';
        roundRect(96, y, 190, 10, 5);
        ctx.fill();
        ctx.fillStyle = color;
        roundRect(96, y, 190 * clamp(value / 100, 0, 1), 10, 5);
        ctx.fill();
        ctx.fillStyle = '#f2e6c8';
        ctx.font = '12px Georgia, serif';
        ctx.fillText(String(Math.round(value)), 292, y + 11);
      };
      bar(66, 'Health', player.hp, player.hp < 30 ? '#c93a3a' : '#7ab648');
      bar(84, 'Hunger', player.hunger, player.hunger < 30 ? '#c9763a' : '#e8a13a');
      bar(102, 'Warmth', player.warmth, player.warmth < 30 ? '#3a7ac9' : '#e07830');

      // Top-right: inventory chips.
      const chips = [];
      if (inv.wood) chips.push(`${inv.wood} wood`);
      if (inv.stone) chips.push(`${inv.stone} stone`);
      if (inv.berry) chips.push(`${inv.berry} berry`);
      if (inv.fiber) chips.push(`${inv.fiber} fiber`);
      if (inv.meal) chips.push(`${inv.meal} meal`);
      if (inv.torch) chips.push('torch');
      if (inv.spear) chips.push('spear');
      const chipText = chips.length ? chips.join('   ·   ') : 'Pack empty — gather something!';
      ctx.font = '14px Georgia, serif';
      const tw = ctx.measureText(chipText).width;
      ctx.fillStyle = 'rgba(12, 18, 10, 0.72)';
      roundRect(W - tw - 36, 12, tw + 24, 34, 10);
      ctx.fill();
      ctx.fillStyle = '#f2e6c8';
      ctx.fillText(chipText, W - tw - 24, 35);

      // Objective line, bottom-left.
      ctx.font = '14px Georgia, serif';
      ctx.fillStyle = 'rgba(242, 230, 200, 0.9)';
      const objective = state.objective || '';
      if (objective) ctx.fillText(objective, 26, CONFIG.viewHeight - 22);

      // Messages feed, centre-top.
      ctx.textAlign = 'center';
      ctx.font = 'bold 15px Georgia, serif';
      state.messages.forEach((m, i) => {
        ctx.globalAlpha = clamp(m.life, 0, 1);
        ctx.fillStyle = m.color || '#f2e6c8';
        ctx.fillText(m.text, W / 2, 150 + i * 22);
      });
      ctx.globalAlpha = 1;
      ctx.textAlign = 'left';

      // Build-mode ghost hint.
      if (state.buildMode) {
        ctx.fillStyle = 'rgba(12, 18, 10, 0.72)';
        roundRect(W / 2 - 220, CONFIG.viewHeight - 58, 440, 30, 8);
        ctx.fill();
        ctx.fillStyle = '#f2c14e';
        ctx.font = 'bold 14px Georgia, serif';
        ctx.textAlign = 'center';
        ctx.fillText(`Placing ${RECIPES[state.buildChoice].name} — click the ground · B to cancel`, W / 2, CONFIG.viewHeight - 38);
        ctx.textAlign = 'left';
      }
    },

    drawBuildGhost(state, input) {
      if (!state.buildMode) return;
      const wx = input.mouseWorldX - state.camera.x;
      const wy = input.mouseWorldY - state.camera.y;
      const ok = state.ghostOk;
      ctx.save();
      ctx.globalAlpha = 0.65;
      if (state.buildChoice === 'campfire') {
        ctx.fillStyle = ok ? '#e07830' : '#c93a3a';
        ctx.beginPath();
        ctx.arc(wx, wy, 20, 0, Math.PI * 2);
        ctx.fill();
      } else {
        ctx.fillStyle = ok ? '#8a6a3a' : '#c93a3a';
        ctx.beginPath();
        ctx.moveTo(wx - 34, wy + 12);
        ctx.lineTo(wx - 6, wy - 34);
        ctx.lineTo(wx + 30, wy + 12);
        ctx.closePath();
        ctx.fill();
      }
      ctx.restore();
      ctx.strokeStyle = ok ? '#f2c14e' : '#c93a3a';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(wx, wy, 30, 0, Math.PI * 2);
      ctx.stroke();
    },

    drawCraftMenu(state) {
      const W = CONFIG.viewWidth;
      const H = CONFIG.viewHeight;
      ctx.fillStyle = 'rgba(8, 12, 8, 0.78)';
      ctx.fillRect(0, 0, W, H);
      const pw = 520;
      const ph = 380;
      const px = (W - pw) / 2;
      const py = (H - ph) / 2;
      ctx.fillStyle = '#1d2b1a';
      roundRect(px, py, pw, ph, 12);
      ctx.fill();
      ctx.strokeStyle = '#8a6a3a';
      ctx.lineWidth = 2;
      roundRect(px, py, pw, ph, 12);
      ctx.stroke();
      ctx.fillStyle = '#f2c14e';
      ctx.font = 'bold 24px Georgia, serif';
      ctx.textAlign = 'center';
      ctx.fillText('Craft', W / 2, py + 42);
      ctx.textAlign = 'left';
      const ids = ['torch', 'spear', 'meal', 'campfire', 'shelter'];
      ids.forEach((id, i) => {
        const y = py + 70 + i * 56;
        const r = RECIPES[id];
        const affordable = state.afford[id];
        const owned = (id === 'torch' && state.inv.torch) || (id === 'spear' && state.inv.spear);
        ctx.fillStyle = i === state.craftSelected ? 'rgba(242, 193, 78, 0.16)' : 'rgba(255,255,255,0.04)';
        roundRect(px + 16, y, pw - 32, 48, 8);
        ctx.fill();
        ctx.fillStyle = owned ? '#9a9a8a' : affordable ? '#f2e6c8' : '#8a8070';
        ctx.font = 'bold 16px Georgia, serif';
        ctx.fillText(`${i + 1}. ${r.name}${owned ? ' — owned' : ''}`, px + 30, y + 21);
        ctx.font = '13px Georgia, serif';
        ctx.fillStyle = '#c9b896';
        ctx.fillText(r.desc, px + 30, y + 39);
        const cost = Object.entries(r.cost).map(([k, v]) => `${v} ${k}`).join(' + ');
        ctx.fillStyle = affordable ? '#a8d878' : '#c9763a';
        ctx.font = 'bold 14px Georgia, serif';
        ctx.textAlign = 'right';
        ctx.fillText(cost, px + pw - 30, y + 28);
        ctx.textAlign = 'left';
      });
      ctx.fillStyle = '#c9b896';
      ctx.font = '13px Georgia, serif';
      ctx.textAlign = 'center';
      ctx.fillText('Press 1–5 to craft · campfire and shelter open build mode · C or Esc to close', W / 2, py + ph - 18);
      ctx.textAlign = 'left';
    },

    drawTitle(state) {
      const W = CONFIG.viewWidth;
      const H = CONFIG.viewHeight;
      ctx.fillStyle = 'rgba(10, 16, 10, 0.55)';
      ctx.fillRect(0, 0, W, H);
      ctx.textAlign = 'center';
      ctx.fillStyle = '#f2c14e';
      ctx.font = 'bold 64px Georgia, serif';
      ctx.fillText('Emberfall Vale', W / 2, 210);
      ctx.fillStyle = '#f2e6c8';
      ctx.font = 'italic 21px Georgia, serif';
      ctx.fillText('Gather by day. Build before dusk. Survive the gloomwolves.', W / 2, 252);
      ctx.font = '16px Georgia, serif';
      ctx.fillStyle = '#d8cba8';
      const lines = [
        'WASD / arrows — move      Click or Space — gather & fight',
        'E — eat      C — craft      B — build      P — pause      M — mute',
        '',
        'Chop pines for wood, mine boulders for stone, pick berries and fiber.',
        'Craft a torch and a spear. Raise a campfire and a lean-to before night.',
        'Wolves hunt after dark — they keep their distance from lit fire.',
      ];
      lines.forEach((line, i) => ctx.fillText(line, W / 2, 320 + i * 28));
      const blink = Math.sin(state.titleBlink * 4) > -0.2;
      if (blink) {
        ctx.fillStyle = '#f2c14e';
        ctx.font = 'bold 22px Georgia, serif';
        ctx.fillText('Press Space or click to begin', W / 2, 560);
      }
      ctx.fillStyle = '#8a8070';
      ctx.font = '13px Georgia, serif';
      ctx.fillText('An original game · all art drawn in code · all sound synthesized · no network', W / 2, 660);
      ctx.textAlign = 'left';
    },

    drawPause() {
      const W = CONFIG.viewWidth;
      const H = CONFIG.viewHeight;
      ctx.fillStyle = 'rgba(8, 12, 8, 0.6)';
      ctx.fillRect(0, 0, W, H);
      ctx.textAlign = 'center';
      ctx.fillStyle = '#f2e6c8';
      ctx.font = 'bold 40px Georgia, serif';
      ctx.fillText('Paused', W / 2, H / 2 - 10);
      ctx.font = '16px Georgia, serif';
      ctx.fillText('P or Esc to carry on', W / 2, H / 2 + 30);
      ctx.textAlign = 'left';
    },

    drawGameOver(state) {
      const W = CONFIG.viewWidth;
      const H = CONFIG.viewHeight;
      ctx.fillStyle = 'rgba(8, 10, 14, 0.72)';
      ctx.fillRect(0, 0, W, H);
      ctx.textAlign = 'center';
      ctx.fillStyle = '#e07830';
      ctx.font = 'bold 52px Georgia, serif';
      ctx.fillText('The vale claims another', W / 2, 250);
      ctx.fillStyle = '#f2e6c8';
      ctx.font = '20px Georgia, serif';
      ctx.fillText(`Ash survived ${state.day} ${state.day === 1 ? 'day' : 'days'} in Emberfall Vale`, W / 2, 300);
      ctx.font = '16px Georgia, serif';
      ctx.fillStyle = '#d8cba8';
      ctx.fillText(
        `Gathered ${state.inv.gathered} · crafted ${state.inv.crafted} · built ${state.inv.built} · wolves driven off ${state.stats.wolvesSlain}`,
        W / 2, 340,
      );
      ctx.fillStyle = '#f2c14e';
      ctx.font = 'bold 20px Georgia, serif';
      ctx.fillText('Press R to wander again', W / 2, 420);
      ctx.textAlign = 'left';
    },
  };

  function roundRect(x, y, w, h, r) {
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
  }

  return api;
}
