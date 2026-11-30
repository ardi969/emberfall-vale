// Emberfall Vale — interactive playtest (dev tool, not part of the entry).
// Loads the game in Chromium over CDP, drives it with real key events, and
// saves screenshots to /tmp so a human can verify the loop works:
// title -> start -> gather -> craft -> build-mode -> pause.
//
//   node playtest.mjs

import { spawn } from 'node:child_process';
import { writeFileSync } from 'node:fs';

const CHROME = '/home/hatch/.cache/ms-playwright/chromium-1255/chrome-linux64/chrome';
const PORT = 8092;
const CDP_PORT = 9224;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

class Cdp {
  constructor(wsUrl) {
    this.ws = new WebSocket(wsUrl);
    this.id = 0;
    this.pending = new Map();
    this.events = [];
    this.ready = new Promise((resolve, reject) => {
      this.ws.onopen = resolve;
      this.ws.onerror = reject;
    });
    this.ws.onmessage = (ev) => {
      const msg = JSON.parse(ev.data);
      if (msg.id !== undefined && this.pending.has(msg.id)) {
        const { resolve, reject } = this.pending.get(msg.id);
        this.pending.delete(msg.id);
        if (msg.error) reject(new Error(msg.error.message));
        else resolve(msg.result);
      } else if (msg.method) {
        this.events.push(msg);
      }
    };
  }
  async send(method, params = {}, sessionId) {
    await this.ready;
    const id = ++this.id;
    const result = new Promise((resolve, reject) => this.pending.set(id, { resolve, reject }));
    const envelope = { id, method, params };
    if (sessionId) envelope.sessionId = sessionId;
    this.ws.send(JSON.stringify(envelope));
    return result;
  }
  close() { this.ws.close(); }
}

async function getJson(path) {
  const res = await fetch(`http://127.0.0.1:${CDP_PORT}${path}`);
  return res.json();
}

const server = spawn('node', ['serve.ts', '--port', String(PORT)], { cwd: process.cwd(), stdio: 'pipe' });
let serverReady = false;
server.stdout.on('data', (d) => { if (String(d).includes('game/ is on')) serverReady = true; });
for (let i = 0; i < 50 && !serverReady; i++) await sleep(100);

const chrome = spawn(CHROME, [
  '--headless', '--disable-gpu', '--no-sandbox', '--disable-dev-shm-usage',
  `--remote-debugging-port=${CDP_PORT}`, '--window-size=1280,720', '--hide-scrollbars', 'about:blank',
], { stdio: 'pipe' });

let version = null;
for (let i = 0; i < 60; i++) {
  try { version = await getJson('/json/version'); break; } catch { await sleep(250); }
}

const browser = new Cdp(version.webSocketDebuggerUrl);
const results = [];
try {
  const { targetId } = await browser.send('Target.createTarget', { url: 'about:blank' });
  const { sessionId } = await browser.send('Target.attachToTarget', { targetId, flatten: true });
  const key = async (type, k, code, keyCode) => {
    await browser.send('Input.dispatchKeyEvent', {
      type, key: k, code, windowsVirtualKeyCode: keyCode, nativeVirtualKeyCode: keyCode,
    }, sessionId);
  };
  const press = async (k, code, keyCode) => {
    await key('keyDown', k, code, keyCode);
    await key('keyUp', k, code, keyCode);
  };
  const shot = async (name) => {
    const { data } = await browser.send('Page.captureScreenshot', { format: 'jpeg', quality: 80 }, sessionId);
    writeFileSync(`/tmp/emberfall-${name}.jpg`, Buffer.from(data, 'base64'));
    console.log(`playtest: saved /tmp/emberfall-${name}.jpg`);
  };
  const errors = () => browser.events.filter(
    (e) => e.sessionId === sessionId && (e.method === 'Runtime.exceptionThrown'
      || (e.method === 'Runtime.consoleAPICalled' && e.params.type === 'error')),
  );

  await browser.send('Page.enable', {}, sessionId);
  await browser.send('Runtime.enable', {}, sessionId);
  await browser.send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 720, deviceScaleFactor: 1, mobile: false }, sessionId);
  await browser.send('Page.navigate', { url: `http://127.0.0.1:${PORT}/index.html?shot=day&seed=1` }, sessionId);
  await sleep(1500);

  // 1. Title screen is skipped in shot mode; instead verify the day scene,
  // then reload without ?shot to test the real title flow.
  await shot('day-scene');

  // 2. Gather: the staged pine is one chop from falling; Space should fell it.
  await press(' ', 'Space', 32);
  await sleep(700);
  await shot('after-gather');

  // 3. Craft menu opens with C; press 1 to craft a torch (3 wood, 2 fiber).
  await press('c', 'KeyC', 67);
  await sleep(400);
  await shot('craft-menu');
  await press('1', 'Digit1', 49);
  await sleep(400);
  await shot('after-craft');

  // 4. Build mode via B, then pause with P.
  await press('b', 'KeyB', 66);
  await sleep(400);
  await shot('build-mode');
  await press('b', 'KeyB', 66);
  await press('p', 'KeyP', 80);
  await sleep(400);
  await shot('paused');

  // 5. Real title flow: reload fresh, check the title, then start with Space.
  await browser.send('Page.navigate', { url: `http://127.0.0.1:${PORT}/index.html?seed=1` }, sessionId);
  await sleep(1500);
  await shot('title');
  await press(' ', 'Space', 32);
  await sleep(1200);
  await shot('started');

  const errs = errors();
  console.log(`playtest: ${errs.length} console errors/exceptions`);
  for (const e of errs) console.log(' ', JSON.stringify(e.params).slice(0, 300));
  results.push(errs.length === 0);
  await browser.send('Target.closeTarget', { targetId });
} catch (err) {
  console.error('playtest failed:', err.message);
  results.push(false);
} finally {
  browser.close();
  chrome.kill();
  server.kill();
}
process.exit(results.every(Boolean) ? 0 : 1);
