// Emberfall Vale — screenshot runner (dev tool, not part of the entry).
// Serves game/ locally, drives the Playwright-cached Chromium over CDP,
// stages each shot from shots.json, and saves real renders as JPEGs.
// Also reports console errors and any non-local network request.
//
//   node shot.mjs

import { spawn } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = fileURLToPath(new URL('.', import.meta.url));
const CHROME = '/home/hatch/.cache/ms-playwright/chromium-1255/chrome-linux64/chrome';
const PORT = 8091;
const CDP_PORT = 9223;
const shots = (await import('./shots.json', { with: { type: 'json' } })).default;

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// ---- CDP client over Node's built-in WebSocket (flat mode: session
// messages go on the browser socket with a sessionId field) ----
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
  close() {
    this.ws.close();
  }
}

async function getJson(path) {
  const res = await fetch(`http://127.0.0.1:${CDP_PORT}${path}`);
  return res.json();
}

// ---- start the static server ----
const server = spawn('node', ['serve.ts', '--port', String(PORT)], { cwd: here, stdio: 'pipe' });
let serverReady = false;
server.stdout.on('data', (d) => {
  if (String(d).includes('game/ is on')) serverReady = true;
});
for (let i = 0; i < 50 && !serverReady; i++) await sleep(100);
if (!serverReady) {
  console.error('shot.mjs: serve.ts did not start');
  server.kill();
  process.exit(1);
}

// ---- launch Chromium ----
const chrome = spawn(CHROME, [
  '--headless',
  '--disable-gpu',
  '--no-sandbox',
  '--disable-dev-shm-usage',
  `--remote-debugging-port=${CDP_PORT}`,
  '--window-size=1280,720',
  '--hide-scrollbars',
  'about:blank',
], { stdio: 'pipe' });

let version = null;
for (let i = 0; i < 60; i++) {
  try {
    version = await getJson('/json/version');
    break;
  } catch {
    await sleep(250);
  }
}
if (!version) {
  console.error('shot.mjs: Chromium did not expose CDP');
  chrome.kill();
  server.kill();
  process.exit(1);
}

const browser = new Cdp(version.webSocketDebuggerUrl);
const report = [];

try {
  for (const shot of shots) {
    const { targetId } = await browser.send('Target.createTarget', { url: 'about:blank' });
    const { sessionId } = await browser.send('Target.attachToTarget', { targetId, flatten: true });
    const mark = browser.events.length;
    await browser.send('Page.enable', {}, sessionId);
    await browser.send('Runtime.enable', {}, sessionId);
    await browser.send('Network.enable', {}, sessionId);
    await browser.send('Emulation.setDeviceMetricsOverride', {
      width: 1280, height: 720, deviceScaleFactor: 1, mobile: false,
    }, sessionId);
    await browser.send('Page.navigate', { url: `http://127.0.0.1:${PORT}/index.html${shot.query}` }, sessionId);
    await sleep(2600);
    const { data } = await browser.send('Page.captureScreenshot', { format: 'jpeg', quality: 82 }, sessionId);
    const events = browser.events.slice(mark).filter((e) => e.sessionId === sessionId);
    const errors = events
      .filter((e) => e.method === 'Runtime.exceptionThrown')
      .map((e) => e.params.exceptionDetails?.exception?.description || e.params.exceptionDetails?.text || 'exception');
    const consoleErrors = events
      .filter((e) => e.method === 'Runtime.consoleAPICalled' && e.params.type === 'error')
      .map((e) => e.params.args.map((a) => a.value ?? a.description ?? '').join(' '));
    const requests = events
      .filter((e) => e.method === 'Network.requestWillBeSent')
      .map((e) => e.params.request.url);
    const external = requests.filter((u) => !u.startsWith('http://127.0.0.1') && !u.startsWith('data:') && !u.startsWith('http://localhost'));
    const buf = Buffer.from(data, 'base64');
    const outPath = join(here, 'screenshots', shot.name);
    writeFileSync(outPath, buf);
    console.log(`shot ${shot.name}: ${buf.length} bytes, errors=${errors.length + consoleErrors.length}, external=${external.length}, requests=${requests.length}`);
    if (errors.length) console.log('  exceptions:', errors);
    if (consoleErrors.length) console.log('  console errors:', consoleErrors);
    if (external.length) console.log('  external requests:', external);
    report.push({ name: shot.name, ok: true, bytes: buf.length, errors: [...errors, ...consoleErrors], external });
    await browser.send('Target.closeTarget', { targetId });
  }
} catch (err) {
  console.error('shot.mjs failed:', err.message);
  report.push({ name: 'run', ok: false });
} finally {
  browser.close();
  chrome.kill();
  server.kill();
}

const bad = report.filter((r) => !r.ok || (r.errors && r.errors.length) || (r.external && r.external.length));
console.log(bad.length === 0 ? 'shot.mjs: all shots clean' : `shot.mjs: ${bad.length} shot(s) with problems`);
process.exit(bad.length ? 1 : 0);
