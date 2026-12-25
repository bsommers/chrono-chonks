// tests/walkthrough.mjs — plays the whole game with a scripted bot in headless Chromium.
//
// It serves the repo, opens play/, then drives the real simulation (window.__game.sim) through
// every puzzle in all three rooms, asserting each trigger, a few "you must NOT be able to do
// this" gates, and the victory cutscene. Screenshots land in assets/ when --shots is passed.
//
// Usage: node tests/walkthrough.mjs [--shots] [--headed]
import { execFileSync } from 'node:child_process';
import http from 'node:http';
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SHOTS = process.argv.includes('--shots');
const HEADED = process.argv.includes('--headed');

async function loadPlaywright() {
  const require = createRequire(import.meta.url);
  const candidates = ['playwright', 'playwright-core'];
  // A globally installed @playwright/cli bundles Playwright too; ask npm where global packages live.
  try {
    const globalRoot = execFileSync('npm', ['root', '-g'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], shell: process.platform === 'win32' }).trim();
    if (globalRoot) candidates.push(path.join(globalRoot, 'playwright'), path.join(globalRoot, '@playwright', 'cli', 'node_modules', 'playwright'));
  } catch (err) { /* no npm on PATH: local packages only */ }
  for (const name of candidates) {
    try { return require(name); } catch (err) { /* try the next one */ }
  }
  throw new Error('Playwright not found. Install it with: npm install --no-save playwright');
}

const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.json': 'application/json' };
const server = http.createServer(async (req, res) => {
  try {
    let file = path.normalize(decodeURIComponent(new URL(req.url, 'http://x').pathname));
    if (file.endsWith('/')) file += 'index.html';
    const full = path.join(ROOT, file);
    if (!full.startsWith(ROOT)) throw new Error('outside root');
    const body = await readFile(full);
    res.writeHead(200, { 'content-type': TYPES[path.extname(full)] || 'application/octet-stream' });
    res.end(body);
  } catch (err) {
    res.writeHead(404);
    res.end('not found');
  }
});
await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
const base = `http://127.0.0.1:${server.address().port}`;

const { chromium } = await loadPlaywright();
let browser;
// Metal is the macOS GPU backend; other platforms keep Chromium's own default.
const launchArgs = ['--enable-gpu', '--ignore-gpu-blocklist', '--autoplay-policy=no-user-gesture-required'];
if (process.platform === 'darwin') launchArgs.unshift('--use-angle=metal');
const launchOptions = { headless: !HEADED, args: launchArgs };
try { browser = await chromium.launch(launchOptions); } catch (err) { browser = await chromium.launch({ ...launchOptions, channel: 'chrome' }); }
const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
const problems = [];
page.on('console', (m) => { if (m.type() === 'error') problems.push('console: ' + m.text()); });
page.on('pageerror', (e) => problems.push('pageerror: ' + e.message));
page.on('requestfailed', (r) => { if (!r.url().includes('fonts.g')) problems.push('request failed: ' + r.url()); });

let failures = 0;
function check(name, ok, detail = '') {
  if (!ok) failures++;
  console.log(`${ok ? '  ok ' : 'FAIL '} ${name}${detail ? '  — ' + detail : ''}`);
}
async function shot(name) {
  if (!SHOTS) return;
  await page.waitForTimeout(1400); // let the camera settle on real frames
  await page.screenshot({ path: path.join(ROOT, 'assets', name) });
  console.log('  shot ' + name);
}

await page.goto(base + '/play/');
await page.waitForFunction(() => window.__game && window.__game.level && !document.getElementById('startButton').disabled, null, { timeout: 20000 });
await shot('shot-title.png');
const audioState = () => page.evaluate(() => ({ on: window.__game.audio.isMusicOn(), mood: window.__game.audio.getMood() }));
{
  const before = await audioState();
  await page.keyboard.press('KeyA');
  const after = await audioState();
  check('title: first key press starts the title theme', !before.on && after.on && after.mood === 'title', JSON.stringify({ before, after }));
}
await page.click('#startButton');
await page.waitForFunction(() => window.__game.state === 'play');
{
  const a = await audioState();
  check('start: music switches to the room 1 theme', a.on && a.mood === 'room1', JSON.stringify(a));
}

// Real keyboard events first: movement, hop and swap must work through the actual input path.
{
  const x0 = await page.evaluate(() => window.__game.barn.x);
  await page.keyboard.down('KeyD');
  await page.waitForTimeout(700);
  await page.keyboard.up('KeyD');
  await page.keyboard.press('Space');
  await page.waitForTimeout(120);
  const hop = await page.evaluate(() => window.__game.barn.y);
  await page.keyboard.press('Tab');
  await page.waitForTimeout(100);
  const r = await page.evaluate(() => ({ x: window.__game.barn.x, active: window.__game.active }));
  await page.keyboard.press('Tab');
  await page.waitForTimeout(600);
  check('real keyboard: D moves, Space hops, Tab swaps', r.x > x0 + 0.5 && hop > 0.1 && r.active === 'jessie', JSON.stringify({ x0, ...r, hop }));
  await page.keyboard.press('KeyP');
  const paused = await page.isVisible('#pause');
  const pausedMusic = (await audioState()).on;
  await page.keyboard.press('KeyP');
  check('real keyboard: P pauses and resumes', paused && !(await page.isVisible('#pause')));
  check('pause: music stops, and restarts on resume', !pausedMusic && (await audioState()).on);
  // Run the clock out, then carry on in cozy mode. The clock is put back so the route is timed as usual.
  const heist = await page.evaluate(() => { const G = window.__game, h = G.heist; G.heist = 1e6; return h; });
  await page.waitForFunction(() => window.__game.state === 'fail');
  const failMusic = (await audioState()).on;
  await page.click('#cozyButton');
  const cozy = await page.evaluate(() => ({ state: window.__game.state, cozy: window.__game.cozy }));
  check('fail: music stops, and restarts in cozy mode', !failMusic && (await audioState()).on && cozy.state === 'play' && cozy.cozy === true, JSON.stringify({ failMusic, ...cozy }));
  await page.evaluate((h) => { const G = window.__game; G.cozy = false; G.heist = h; }, heist);
}

// Bot helpers live in the page so they can call the simulation synchronously.
await page.evaluate(() => {
  const G = window.__game;
  const H = (window.H = {});
  H.P = () => G.level.P;
  H.wait = (seconds, held = {}) => G.sim(seconds, () => held);
  H.tap = (inp) => { let first = true; G.sim(1 / 60, () => { const r = first ? inp : {}; first = false; return r; }); };
  H.swapTo = (name) => { if (G.active !== name) H.tap({ swap: true }); };
  // Walk the active cat to (tx, tz). Hops (and wall-scrambles) when blocked.
  H.nav = (tx, tz, o = {}) => {
    const tol = o.tol || 0.3, timeout = o.timeout || 9;
    let ok = false, stuck = 0;
    G.sim(timeout, () => {
      const c = G.activeCat();
      const dx = tx - c.x, dz = tz - c.z, d = Math.hypot(dx, dz);
      if (d < tol && (o.air || c.grounded)) { ok = true; return false; }
      const pace = c.name === 'barnaby' ? Math.min(1, Math.max(0.25, d / 1.6)) : Math.min(1, Math.max(0.35, d / 0.6));
      const inp = { mx: (dx / d) * pace, mz: (dz / d) * pace };
      if (o.jump !== false) {
        stuck = c.speed < 0.5 ? stuck + 1 : 0;
        if (stuck > 30) { inp.jump = c.grounded; inp.jumpHeld = true; }
      }
      return inp;
    });
    return ok;
  };
  H.pos = (c) => ({ x: +c.x.toFixed(2), y: +c.y.toFixed(2), z: +c.z.toFixed(2) });
});
const ev = (fn, arg) => page.evaluate(fn, arg);

// ------------------------------------------------------------------ ROOM 1
console.log('Room 1 — The Sunbeam Carpet Canyon');
check('cats start on the floor', await ev(() => { H.wait(0.5); return G0(); function G0() { const G = window.__game; return G.barn.grounded && G.jess.grounded && Math.abs(G.barn.y) < 0.01; } }));
await shot('shot-room1.png');

check('GATE: Jessie cannot scramble the book wall', await ev(() => {
  const G = window.__game;
  H.swapTo('jessie');
  H.nav(-7, 3, { timeout: 4 });
  const blocked = G.jess.x < -9;
  H.swapTo('barnaby');
  return blocked;
}));
check('plate does nothing while the tile is intact', await ev(() => { H.nav(-12.8, 0); H.wait(0.3); return !H.P().plate1 && !H.P().tileBroken; }));
check('Tummy Slam shatters the cracked tile', await ev(() => { H.tap({ e: true }); H.wait(1.5); return H.P().tileBroken; }));
check('Barnaby on the brass plate opens the book-gate', await ev(() => {
  H.nav(-12.8, 0); H.wait(1.5);
  return H.P().plate1 && window.__game.level.debug.gate1.open === 1;
}));
check('gate closes again if he walks off (no solo sneaking through)', await ev(() => {
  const G = window.__game;
  H.nav(-7, 0, { timeout: 4, jump: false });
  const stuck = G.barn.x < -9;
  H.nav(-12.8, 0);
  return stuck;
}));
check('Barnaby stays on the plate by himself while Jessie goes through', await ev(() => {
  const G = window.__game;
  H.swapTo('jessie');
  H.nav(-10.5, 0); H.nav(-7, 0); H.nav(-6.6, -2.7);
  H.wait(3); // long enough for an unanchored Barnaby to follow her or wander off for a nap
  return !G.barn.loaf && H.P().plate1 && G.jess.x > -8;
}));
check('GATE: Jessie cannot scramble the book wall even from loafed Barnaby', await ev(() => {
  const G = window.__game;
  // Rig the shortcut directly: a loaf solid right against the wall, Jessie on top, full scramble.
  const save = { x: G.jess.x, y: G.jess.y, z: G.jess.z };
  // Best case for her: starting a full hop from Barnaby's back height (1.05), hugging the wall.
  G.jess.x = -9.3; G.jess.y = 1.06; G.jess.z = 3.2; G.jess.vx = G.jess.vz = 0; G.jess.vy = 8; G.jess.fuel = 0.4;
  let top = 0;
  G.sim(3, () => { top = Math.max(top, G.jess.y); return { mx: 1, jumpHeld: true }; });
  window.wallTop = +top.toFixed(2);
  const blocked = G.jess.x < -9 && top > 4 && top < 5.2;
  G.jess.x = save.x; G.jess.y = save.y; G.jess.z = save.z; G.jess.vx = G.jess.vy = G.jess.vz = 0;
  H.wait(0.3);
  return blocked;
}), 'peak ' + await ev(() => window.wallTop));
check('Jessie pulls the lever: gate locks open', await ev(() => { H.tap({ f: true }); return H.P().gate1Locked; }));
check('GATE: Barnaby cannot hop the plateau without the cushion', await ev(() => {
  const G = window.__game;
  H.swapTo('barnaby');
  H.nav(-10.5, 0); H.nav(-6, 0); H.nav(0.5, -3.7);
  H.nav(5, -3.7, { timeout: 4 });
  H.wait(1);
  const blocked = G.barn.y < 0.1 && G.barn.x < 3;
  return blocked && !G.barn.loaf;
}), JSON.stringify(await ev(() => [H.pos(window.__game.barn), window.__game.barn.loaf])));
check('Purr-Quake drops the cushion', await ev(() => { H.nav(0.3, -1.5); H.wait(2.4, { q: true }); H.wait(1.5); return H.P().cushionDown; }));
check('Barnaby climbs cushion then plateau', await ev(() => {
  const G = window.__game;
  H.nav(0.2, -3.7); H.nav(2.1, -3.7, { timeout: 6 }); H.nav(4.6, -3.7, { timeout: 6 });
  return Math.abs(G.barn.y - 1.4) < 0.01;
}), JSON.stringify(await ev(() => H.pos(window.__game.barn))));
check('slam with an empty spoon launches nobody', await ev(() => {
  const G = window.__game;
  H.nav(9.5, -3.2);
  H.tap({ e: true }); H.wait(1.5);
  return G.jess.y < 3;
}));
check('Jessie waits in the spoon bowl when you swap away', await ev(() => {
  const G = window.__game;
  H.swapTo('jessie');
  H.nav(0.2, -3.7); H.nav(2.1, -3.7); H.nav(4.6, -3.7); H.nav(6.55, -3.2, { tol: 0.2 });
  H.swapTo('barnaby');
  H.nav(9.5, -3.2);
  H.wait(1.0);
  return Math.abs(G.jess.x - 6.55) < 0.6 && Math.abs(G.jess.y - 1.4) < 0.01;
}), JSON.stringify(await ev(() => H.pos(window.__game.jess))));
check('spoon catapult flings Jessie onto the bookcase', await ev(() => {
  const G = window.__game;
  H.tap({ e: true }); H.wait(2.6);
  return Math.abs(G.jess.y - 6.5) < 0.01 && G.jess.grounded;
}), JSON.stringify(await ev(() => H.pos(window.__game.jess))));
check('bookcase lever powers the dumbwaiter', await ev(() => { H.swapTo('jessie'); H.nav(13.4, -3.2); H.tap({ f: true }); return H.P().lift1Powered; }));
check('dumbwaiter carries both cats to room 2', await ev(() => {
  const G = window.__game;
  H.nav(16.5, 0, { timeout: 6 });
  H.wait(7);
  return G.room === 1 && Math.abs(G.jess.y - 12) < 0.01 && Math.abs(G.barn.y - 12) < 0.01;
}), JSON.stringify(await ev(() => [H.pos(window.__game.barn), H.pos(window.__game.jess)])));

// ------------------------------------------------------------------ ROOM 2
console.log('Room 2 — The Countertop Archipelago');
check('falling in the sink respawns on dry land', await ev(() => {
  const G = window.__game;
  H.swapTo('jessie');
  H.nav(10, 3.5);
  G.sim(1.2, () => ({ mx: -1 }));
  H.wait(0.5);
  return G.jess.y >= 12 && G.jess.x > 8;
}), JSON.stringify(await ev(() => H.pos(window.__game.jess))));
check('Barnaby reaches the cutting-board island', await ev(() => {
  const G = window.__game;
  H.swapTo('barnaby');
  H.nav(11, -1); H.nav(7.5, -1); H.nav(4.5, -3.2);
  return Math.abs(G.barn.y - 12) < 0.01 && G.barn.x < 6;
}));
await shot('shot-room2.png');
check('GATE: Barnaby cannot island-hop the sponge (it only holds a tiny cat)', await ev(() => {
  const G = window.__game;
  H.nav(3.4, 1.2);
  G.sim(2.5, () => ({ mx: -0.9, mz: 0.6, jump: G.barn.grounded && G.barn.x < 3.3 }));
  H.wait(0.6);
  const back = G.barn.x > 2.5 && Math.abs(G.barn.y - 12) < 0.01;
  H.nav(4.5, -3.2);
  return back;
}), JSON.stringify(await ev(() => H.pos(window.__game.barn))));
check('second catapult flings Jessie to the spice shelf', await ev(() => {
  const G = window.__game;
  H.swapTo('jessie');
  H.nav(10, -3.2); H.nav(7.45, -3.2, { tol: 0.2 });
  H.swapTo('barnaby');
  H.nav(4.5, -3.2);
  H.tap({ e: true }); H.wait(2.8);
  return Math.abs(G.jess.y - 18.5) < 0.01 && G.jess.grounded;
}), JSON.stringify(await ev(() => H.pos(window.__game.jess))));
check('GATE: cord without rewind does not latch (chandelier swings back)', await ev(() => {
  const G = window.__game, D = G.level.debug;
  H.swapTo('jessie');
  H.nav(0.4, -3.4, { tol: 0.15 });
  G.sim(3, () => (G.jess.x > -1.5 ? { mx: -1 } : false));
  H.wait(0.8);
  const onChandelier = G.jess.ground === D.chandSolid;
  H.nav(D.CH.px, -3.4, { tol: 0.5, timeout: 2 });
  H.tap({ f: true });
  const swung = D.CH.phase === 'out';
  H.wait(7);
  return onChandelier && swung && !H.P().latched && D.CH.phase === 'rest' && G.jess.ground === D.chandSolid;
}), JSON.stringify(await ev(() => H.pos(window.__game.jess))));
check('GATE: a sink dunk after the cord does not respawn Jessie on the paw button', await ev(() => {
  const G = window.__game, D = G.level.debug;
  H.tap({ f: true });
  G.sim(2, () => ({ mz: 1 }));
  H.wait(6.5);
  const ok = !H.P().latched && G.jess.y < 13;
  // Put her back on the resting chandelier for the next check.
  G.teleport(G.jess, D.CH.px, D.CH.py - D.CH.len, D.CH.pz);
  H.wait(0.5);
  return ok && D.CH.phase === 'rest';
}), JSON.stringify(await ev(() => H.pos(window.__game.jess))));
check('GATE: Jessie cannot climb back to the shelf from the chandelier', await ev(() => {
  const G = window.__game;
  G.sim(2.5, () => ({ mx: 1, jump: G.jess.grounded, jumpHeld: true }));
  H.wait(1.5);
  return G.jess.y < 18;
}));
check('relaunch, then paw button → chandelier → cord → Tardy Rewind latches it', await ev(() => {
  const G = window.__game, D = G.level.debug;
  // Jessie fell in the sink or onto the board; fetch her back to the spoon.
  H.wait(1);
  H.nav(7.45, -3.2, { tol: 0.2, timeout: 12 });
  H.swapTo('barnaby');
  H.nav(4.5, -3.2);
  H.tap({ e: true }); H.wait(2.8);
  H.swapTo('jessie');
  H.nav(0.4, -3.4, { tol: 0.15 });
  H.wait(0.7);
  G.sim(3, () => (G.jess.x > -1.5 ? { mx: -1 } : false));
  G.sim(2, () => (G.jess.grounded ? false : {}));
  H.nav(D.CH.px, -3.4, { tol: 0.6, timeout: 2 });
  H.tap({ f: true });
  // Watch the lavender ghost: rewind the moment it is standing on the paw button.
  G.sim(3, () => { const g = G.ghostSample(); return g && Math.hypot(g.x - D.PAW.x, g.z - D.PAW.z) < 0.5 && Math.abs(g.y - D.PAW.y) < 0.05 ? false : {}; });
  H.tap({ e: true });
  window.afterRewind = H.pos(G.jess);
  H.wait(4);
  return H.P().latched;
}), JSON.stringify(await ev(() => window.afterRewind)));
check('dish-rack bridge rises and Barnaby crosses the sink', await ev(() => {
  const G = window.__game;
  H.wait(2);
  H.swapTo('barnaby');
  H.nav(3.5, 0); H.nav(-10.5, 0, { timeout: 14 });
  return G.barn.x < -9.5 && Math.abs(G.barn.y - 12) < 0.01;
}), JSON.stringify(await ev(() => H.pos(window.__game.barn))));
check('lift 2 stays off without the wind-up key', await ev(() => !H.P().lift2Powered));
check('Purr-Quake drops the key; Barnaby grabs it', await ev(() => {
  H.nav(-11.6, -0.8); H.wait(2.4, { q: true }); H.wait(1.5);
  const dropped = H.P().keyDropped;
  H.nav(-11.6, -2.2, { timeout: 4 });
  return dropped && H.P().hasKey && H.P().lift2Powered;
}));
check('west dumbwaiter carries both cats to room 3', await ev(() => {
  const G = window.__game;
  H.nav(-16.5, 0);
  H.wait(8);
  return G.room === 2 && Math.abs(G.jess.y - 24) < 0.01 && Math.abs(G.barn.y - 24) < 0.01;
}), JSON.stringify(await ev(() => [H.pos(window.__game.barn), H.pos(window.__game.jess)])));

// ------------------------------------------------------------------ ROOM 3
console.log('Room 3 — The Grandfather Clockwork Canopy');
check('GATE: Jessie cannot scramble the brass ledge alone', await ev(() => {
  const G = window.__game;
  H.swapTo('jessie');
  H.nav(-11.5, 3.2);
  G.sim(3, () => ({ mx: 1, jump: G.jess.grounded, jumpHeld: true }));
  H.wait(1);
  window.dbg = [H.pos(G.jess), H.pos(G.barn), G.barn.loaf];
  return G.jess.y < 25 && G.jess.x < -9;
}), JSON.stringify(await ev(() => window.dbg)));
check('Loaf-Barnaby is a step: Jessie scrambles up to the lever', await ev(() => {
  const G = window.__game;
  H.swapTo('barnaby');
  H.nav(-9.85, 3.2, { tol: 0.15 });
  H.tap({ f: true });
  H.swapTo('jessie');
  H.nav(-12, 3.2);
  window.dbg2 = [H.pos(G.jess), H.pos(G.barn), G.barn.loaf];
  H.nav(-7.5, 3.2, { timeout: 8 });
  window.dbg2.push(H.pos(G.jess));
  const up = Math.abs(G.jess.y - 28) < 0.01;
  H.nav(-7.2, -2.6);
  H.tap({ f: true });
  return up && H.P().gate3Open;
}), JSON.stringify(await ev(() => window.dbg2)));
await shot('shot-room3.png');
check('Barnaby waddles through and anchors the heavy plate', await ev(() => {
  const G = window.__game;
  H.wait(2);
  H.swapTo('barnaby');
  H.tap({ f: true });
  H.nav(-10.5, 0); H.nav(-2.9, 0, { tol: 0.25, timeout: 12 });
  H.tap({ f: true });
  H.wait(0.3);
  return H.P().heavyPlate && G.barn.loaf;
}), JSON.stringify(await ev(() => H.pos(window.__game.barn))));
check('GATE: chimes cannot be rung together on foot', await ev(() => {
  H.swapTo('jessie');
  H.nav(-4.5, -3.2); H.nav(1.5, -3.2, { tol: 0.2 }); H.wait(0.5);
  H.nav(9.2, 3.2, { tol: 0.2 });
  H.wait(1.5);
  return !H.P().dinnerOpen;
}));
check('ring one, dash, ring the other, Tardy Rewind: Dinner Gate opens', await ev(() => {
  const G = window.__game;
  H.nav(1.5, -3.2, { tol: 0.2 }); H.wait(0.8);
  H.nav(9.2, 3.2, { tol: 0.3 });
  G.sim(2, () => { const g = G.ghostSample(); return g && Math.hypot(g.x - 1.5, g.z + 3.2) < 0.5 ? false : {}; });
  H.tap({ e: true });
  H.wait(0.3);
  return H.P().dinnerOpen;
}));
check('victory: both cats at the salmon kibble', await ev(() => {
  const G = window.__game;
  H.wait(8);
  H.nav(10, 0); H.nav(13, 0, { timeout: 6, tol: 0.6 });
  H.wait(0.2);
  return G.state === 'victory';
}), JSON.stringify(await ev(() => ({ state: window.__game.state, jess: H.pos(window.__game.jess) }))));
await page.waitForTimeout(3200);
check('victory panel is shown', await page.isVisible('#victory'));
if (SHOTS) { await page.screenshot({ path: path.join(ROOT, 'assets', 'shot-victory.png') }); }

const stats = await ev(() => ({ fps: Math.round(window.__game.fps), sun: window.__game.sun, sec: window.__game.sec, clock: window.__game.heist.toFixed(0) }));
console.log(`\nbot finished in ${stats.clock}s of heist time · sunbeams ${stats.sun} · seconds ${stats.sec} · renderer ~${stats.fps} fps`);
check('no console errors or failed requests', problems.length === 0, problems.slice(0, 5).join(' | '));

await browser.close();
server.close();
console.log(failures ? `\n${failures} check(s) FAILED` : '\nAll checks passed');
process.exit(failures ? 1 : 0);
