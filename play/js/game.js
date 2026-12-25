// game.js — engine: cats, physics, input, companion AI, camera, particles, HUD, game states.
import * as THREE from 'three';
import { createAudio } from './audio.js';
import { createBarnaby, createJessie } from './cats.js';
import { dotTexture, beamTexture, makeSign } from './paint.js';
import { buildLevel, ROOMS, START } from './level.js';

const STEP = 1 / 120;          // fixed physics step
const GRAVITY = 25;
const HEIST_SECONDS = 720;     // 5:00 -> 6:00 PM takes twelve real minutes
const BASE_REWIND = 2.0;       // seconds Jessie's ghost trails behind her
const REWIND_PER_SECOND = 0.2; // extra window per Lost Second
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const $ = (id) => document.getElementById(id);

// ------------------------------------------------------------------ renderer
const canvas = $('stage');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.outputColorSpace = THREE.SRGBColorSpace;

const scene = new THREE.Scene();
scene.background = new THREE.Color('#f0c9a0');
scene.fog = new THREE.Fog('#f0c9a0', 45, 110);
const camera = new THREE.PerspectiveCamera(42, 1, 0.5, 200);

scene.add(new THREE.HemisphereLight('#fff4dc', '#c79a86', 1.25));
const sun = new THREE.DirectionalLight('#ffe0a8', 1.7);
sun.castShadow = true;
sun.shadow.mapSize.set(2048, 2048);
sun.shadow.camera.left = -24;
sun.shadow.camera.right = 24;
sun.shadow.camera.top = 18;
sun.shadow.camera.bottom = -18;
sun.shadow.camera.near = 1;
sun.shadow.camera.far = 70;
sun.shadow.bias = -0.0006;
sun.shadow.normalBias = 0.04;
scene.add(sun, sun.target);
// Cool lavender rim light from behind the dollhouse for soft storybook edges.
const rim = new THREE.DirectionalLight('#c3b2ff', 0.75);
scene.add(rim, rim.target);

// ---------------------------------------------------------------- game state
const audio = createAudio();
const G = {
  scene, audio, solids: [],
  tex: { dot: dotTexture(), beam: beamTexture() },
  state: 'title',            // title | play | pause | victory | fail
  simT: 0, heist: 0, cozy: false, room: 0,
  active: 'barnaby',
  sun: 0, sec: 0,
  shakeAmt: 0, focusT: 0,
  bot: null,
};
window.__game = G;

// ----------------------------------------------------------------- particles
const PARTICLES = 520;
const MOTES = 130;
const pPos = new Float32Array(PARTICLES * 3);
const pCol = new Float32Array(PARTICLES * 4);
const pSize = new Float32Array(PARTICLES);
const pData = [];
for (let i = 0; i < PARTICLES; i++) pData.push({ vx: 0, vy: 0, vz: 0, life: 0, max: 1, size: 0, gravity: 0, r: 1, g: 1, b: 1, seed: Math.random() * 10 });
const pGeo = new THREE.BufferGeometry();
pGeo.setAttribute('position', new THREE.BufferAttribute(pPos, 3));
pGeo.setAttribute('aColor', new THREE.BufferAttribute(pCol, 4));
pGeo.setAttribute('aSize', new THREE.BufferAttribute(pSize, 1));
const pMat = new THREE.ShaderMaterial({
  uniforms: { map: { value: G.tex.dot }, uScale: { value: 600 } },
  vertexShader: `
    attribute float aSize; attribute vec4 aColor; varying vec4 vColor; uniform float uScale;
    void main() {
      vColor = aColor;
      vec4 mv = modelViewMatrix * vec4(position, 1.0);
      gl_PointSize = aSize * uScale / max(0.1, -mv.z);
      gl_Position = projectionMatrix * mv;
    }`,
  fragmentShader: `
    uniform sampler2D map; varying vec4 vColor;
    void main() { gl_FragColor = vColor * texture2D(map, gl_PointCoord); }`,
  transparent: true, depthWrite: false,
});
const pPoints = new THREE.Points(pGeo, pMat);
pPoints.frustumCulled = false;
pPoints.renderOrder = 8;
scene.add(pPoints);
let pCursor = MOTES;
const tmpColor = new THREE.Color();

G.burst = function (x, y, z, o = {}) {
  const n = o.n || 10;
  tmpColor.set(o.color || '#ffffff');
  for (let k = 0; k < n; k++) {
    let i = pCursor;
    for (let tries = 0; tries < PARTICLES - MOTES; tries++) {
      i = MOTES + ((pCursor - MOTES + tries) % (PARTICLES - MOTES));
      if (pData[i].life <= 0) break;
    }
    pCursor = i + 1 >= PARTICLES ? MOTES : i + 1;
    const p = pData[i];
    const a = Math.random() * Math.PI * 2;
    const sp = (o.speed || 2) * (0.4 + Math.random() * 0.6);
    p.vx = Math.cos(a) * sp;
    p.vz = Math.sin(a) * sp;
    p.vy = (o.up === undefined ? 1.5 : o.up) * (0.4 + Math.random() * 0.8);
    p.life = p.max = (o.life || 0.8) * (0.6 + Math.random() * 0.6);
    p.size = (o.size || 0.3) * (0.6 + Math.random() * 0.8);
    p.gravity = o.gravity === undefined ? 4 : o.gravity;
    p.r = tmpColor.r; p.g = tmpColor.g; p.b = tmpColor.b;
    pPos[i * 3] = x + (Math.random() - 0.5) * (o.spread || 0.3);
    pPos[i * 3 + 1] = y + Math.random() * 0.2;
    pPos[i * 3 + 2] = z + (Math.random() - 0.5) * (o.spread || 0.3);
  }
};

function updateParticles(dt, t, cx, cy) {
  for (let i = 0; i < PARTICLES; i++) {
    const p = pData[i];
    if (i < MOTES) {
      // Dust motes drift forever in a box that follows the camera.
      let x = pPos[i * 3], y = pPos[i * 3 + 1], z = pPos[i * 3 + 2];
      x += Math.sin(t * 0.3 + p.seed * 7) * 0.12 * dt + 0.05 * dt;
      y += Math.cos(t * 0.25 + p.seed * 5) * 0.1 * dt - 0.03 * dt;
      z += Math.sin(t * 0.2 + p.seed * 3) * 0.08 * dt;
      if (x > cx + 17) x -= 34; else if (x < cx - 17) x += 34;
      if (y > cy + 7) y -= 14; else if (y < cy - 7) y += 14;
      if (z > 5) z -= 10; else if (z < -5) z += 10;
      pPos[i * 3] = x; pPos[i * 3 + 1] = y; pPos[i * 3 + 2] = z;
      pCol[i * 4] = 1; pCol[i * 4 + 1] = 0.93; pCol[i * 4 + 2] = 0.7;
      pCol[i * 4 + 3] = 0.22 + 0.2 * Math.sin(t * 1.3 + p.seed * 9);
      pSize[i] = 0.09 + 0.07 * (p.seed % 1);
      continue;
    }
    if (p.life <= 0) { pSize[i] = 0; continue; }
    p.life -= dt;
    p.vy -= p.gravity * dt;
    pPos[i * 3] += p.vx * dt;
    pPos[i * 3 + 1] += p.vy * dt;
    pPos[i * 3 + 2] += p.vz * dt;
    const k = Math.max(0, p.life / p.max);
    pCol[i * 4] = p.r; pCol[i * 4 + 1] = p.g; pCol[i * 4 + 2] = p.b; pCol[i * 4 + 3] = k;
    pSize[i] = p.size * (0.5 + 0.5 * k);
  }
  pGeo.attributes.position.needsUpdate = true;
  pGeo.attributes.aColor.needsUpdate = true;
  pGeo.attributes.aSize.needsUpdate = true;
}
for (let i = 0; i < MOTES; i++) {
  pPos[i * 3] = (Math.random() - 0.5) * 34;
  pPos[i * 3 + 1] = Math.random() * 14 - 3;
  pPos[i * 3 + 2] = (Math.random() - 0.5) * 10;
}

// ---------------------------------------------------------------------- cats
function makeCat(name, model, cfg, start) {
  const wrap = new THREE.Group();
  wrap.add(model.group);
  scene.add(wrap);
  return {
    name, model, wrap, ...cfg,
    x: start.x, y: start.y, z: start.z, vx: 0, vy: 0, vz: 0,
    grounded: false, wasGrounded: false, ground: null,
    heading: Math.PI / 2, squash: 0, squashV: 0, speed: 0, action: 'idle',
    loaf: false, slam: 0, purring: false, napping: false, watching: false, scrambling: false,
    coyote: 0, jumpBuf: 0, fuel: 0, wallT: 0, launchT: 0,
    safe: { x: start.x, y: start.y, z: start.z },
    ai: { idle: 0, stuck: 0, giveUp: 0, mewT: 3, bubbleT: 0 },
  };
}

let barn, jess, ghost, L;
let loafSolid;
const jessHist = [];   // Jessie's recent positions: the lavender ghost replays these
const barnHist = [];   // Barnaby's recent positions: AI Jessie follows 1.5 s behind him
let rewindCooldown = 0;
let rewindFlash = 0;

G.activeCat = () => (G.active === 'barnaby' ? barn : jess);
G.otherCat = () => (G.active === 'barnaby' ? jess : barn);
G.rewindWindow = () => BASE_REWIND + REWIND_PER_SECOND * G.sec;
G.ghostSample = () => ghostSample();
G.fluff = () => fluff();
G.clockFrac = () => clamp(G.heist / HEIST_SECONDS, 0, 1);

function roomOf(cat) { return cat.y >= 23.4 ? 2 : cat.y >= 11.4 ? 1 : 0; }

// ------------------------------------------------------------------- physics
function usable(cat, s) { return s.enabled && (!s.only || s.only === cat.name); }
function overlaps(cat, s) {
  return cat.x + cat.r > s.x0 && cat.x - cat.r < s.x1 && cat.z + cat.r > s.z0 && cat.z - cat.r < s.z1 && cat.y + cat.h > s.y0 && cat.y < s.y1;
}

function resolveHorizontal(cat, axis, v, dt) {
  for (const s of G.solids) {
    if (!usable(cat, s) || !overlaps(cat, s)) continue;
    const rise = s.y1 - cat.y;
    if (rise > 0 && rise <= (cat.wasGrounded ? cat.stepH : 0.1)) { cat.y = s.y1; continue; } // step up small lips
    if (v === 0) continue; // a mover ran into us; depenetration sorts it out
    // Only block if we came from outside on that side; otherwise we are already wedged in
    // (a mover or loafing Barnaby appeared on top of us) and must not be shoved out the far face.
    const pen = axis === 'x' ? (v > 0 ? cat.x + cat.r - s.x0 : s.x1 - (cat.x - cat.r)) : (v > 0 ? cat.z + cat.r - s.z0 : s.z1 - (cat.z - cat.r));
    if (pen > Math.abs(v) * dt + 0.06) continue;
    if (axis === 'x') { cat.x = v > 0 ? s.x0 - cat.r - 1e-4 : s.x1 + cat.r + 1e-4; cat.vx = 0; }
    else { cat.z = v > 0 ? s.z0 - cat.r - 1e-4 : s.z1 + cat.r + 1e-4; cat.vz = 0; }
    cat.wallT = 0.12;
  }
}

function physics(cat, dt) {
  cat.wasGrounded = cat.grounded;
  const g = cat.ground;
  if (cat.grounded && g && g.mover) { cat.x += g.dx; cat.y += g.dy; cat.z += g.dz; }
  cat.vy = Math.max(-22, cat.vy - GRAVITY * dt);

  cat.x += cat.vx * dt;
  resolveHorizontal(cat, 'x', cat.vx, dt);
  cat.z += cat.vz * dt;
  resolveHorizontal(cat, 'z', cat.vz, dt);

  const fallSpeed = -cat.vy;
  const prevY = cat.y;
  cat.y += cat.vy * dt;
  cat.grounded = false;
  cat.ground = null;
  for (const s of G.solids) {
    if (!usable(cat, s) || !overlaps(cat, s)) continue;
    if (cat.vy <= 0 && prevY >= s.y1 - 0.03 - Math.abs(s.dy)) {
      cat.y = s.y1; cat.vy = 0; cat.grounded = true; cat.ground = s;
    } else if (cat.vy > 0 && prevY + cat.h <= s.y0 + 0.03) {
      cat.y = s.y0 - cat.h; cat.vy = 0;
    }
  }
  // Depenetration: anything still overlapping (a mover closed on us) pushes out along its shallowest axis.
  for (const s of G.solids) {
    if (!usable(cat, s) || !overlaps(cat, s)) continue;
    const up = s.y1 - cat.y, down = cat.y + cat.h - s.y0;
    const left = cat.x + cat.r - s.x0, right = s.x1 - (cat.x - cat.r);
    const back = cat.z + cat.r - s.z0, front = s.z1 - (cat.z - cat.r);
    const m = Math.min(up, down, left, right, back, front);
    // Loafing Barnaby always pops Jessie up onto his back.
    if (m === up || s === loafSolid) { cat.y = s.y1; cat.vy = Math.max(0, cat.vy); cat.grounded = true; cat.ground = s; }
    else if (m === down) { cat.y = s.y0 - cat.h; cat.vy = Math.min(0, cat.vy); }
    else if (m === left) cat.x = s.x0 - cat.r - 1e-4;
    else if (m === right) cat.x = s.x1 + cat.r + 1e-4;
    else if (m === back) cat.z = s.z0 - cat.r - 1e-4;
    else cat.z = s.z1 + cat.r + 1e-4;
  }

  if (cat.grounded) {
    cat.fuel = 0.4;
    if (!cat.wasGrounded && fallSpeed > 2) onLand(cat, fallSpeed);
    else if (cat.slam === 2) onLand(cat, 18);
    const s = cat.ground;
    if (s && s.safe) {
      cat.safe.x = clamp(cat.x, s.x0 + cat.r + 0.3, s.x1 - cat.r - 0.3);
      cat.safe.z = clamp(cat.z, s.z0 + cat.r + 0.3, s.z1 - cat.r - 0.3);
      cat.safe.y = s.y1;
    }
  }
  cat.speed = Math.hypot(cat.vx, cat.vz);

  // Squash-and-stretch spring.
  const k = cat === barn ? 150 : 420, c = cat === barn ? 9 : 30;
  cat.squashV += (-k * cat.squash - c * cat.squashV) * dt;
  cat.squash = clamp(cat.squash + cat.squashV * dt, -0.5, 0.4);
}

function onLand(cat, impact) {
  if (cat === barn) {
    audio.thud(clamp(impact / 16, 0.15, 1));
    cat.squashV -= impact * 0.45;
    G.burst(cat.x, cat.y + 0.1, cat.z, { n: 6 + Math.floor(impact), color: '#f4e3c8', speed: 2 + impact * 0.15, up: 0.8, size: 0.45 });
    if (cat.slam === 2) {
      G.shake(0.55 + 0.25 * fluff());
      G.burst(cat.x, cat.y + 0.1, cat.z, { n: 22, color: '#ffe9b8', speed: 5, up: 1.2, size: 0.5 });
      cat.slam = 0;
      L.onSlam(cat);
    }
    cat.slam = 0;
  } else {
    if (cat.launchT > 0) { cat.vx = 0; cat.vz = 0; cat.launchT = 0; }
    cat.squashV -= impact * 0.25;
    if (impact > 9) audio.click();
  }
}

function fluff() { return L.totals.sun ? G.sun / L.totals.sun : 0; }

// ------------------------------------------------------------------- control
function control(cat, inp, dt) {
  let mx = inp.mx, mz = inp.mz;
  const len = Math.hypot(mx, mz);
  if (len > 1) { mx /= len; mz /= len; }

  if (cat === barn) {
    if (inp.f && cat.grounded && cat.slam === 0) {
      cat.loaf = !cat.loaf;
      cat.napping = false;
      audio.meowLow();
      cat.squashV -= 2;
    }
    if (cat.loaf) { cat.vx = 0; cat.vz = 0; cat.purring = false; return; }
    cat.purring = !!inp.q && cat.grounded && cat.slam === 0;
    if (cat.purring) { mx = 0; mz = 0; }
    if (inp.e && cat.slam === 0) {
      if (cat.grounded) { cat.vy = cat.jumpV * 1.08; cat.grounded = false; cat.slam = 1; cat.squashV += 3; }
      else { cat.slam = 2; cat.vy = -18; }
    }
    if (cat.slam === 1 && cat.vy <= 0.5) { cat.slam = 2; cat.vy = -18; }
    if (cat.slam === 2) { cat.vx *= 0.9; cat.vz *= 0.9; mx = 0; mz = 0; }
  } else {
    if (cat.launchT > 0) { cat.launchT -= dt; return; } // mid-fling: no steering
    if (inp.e) rewind();
    if (inp.f) { const it = L.nearestInteractable(cat); if (it) it.use(); }
    if (inp.qEdge) { audio.mew(1); showBubble(cat, 'mew', 0.9); }
  }

  const grip = cat.grounded ? 1 : cat.air;
  const tx = mx * cat.maxSpeed, tz = mz * cat.maxSpeed;
  const rate = (mx || mz ? cat.accel : cat.decel) * grip * dt;
  const dx = tx - cat.vx, dz = tz - cat.vz;
  const d = Math.hypot(dx, dz);
  if (d <= rate) { cat.vx = tx; cat.vz = tz; } else { cat.vx += (dx / d) * rate; cat.vz += (dz / d) * rate; }

  cat.jumpBuf = inp.jump ? 0.12 : cat.jumpBuf - dt;
  cat.coyote = cat.grounded ? 0.1 : cat.coyote - dt;
  if (cat.jumpBuf > 0 && cat.coyote > 0 && cat.slam === 0) {
    cat.vy = cat.jumpV; cat.grounded = false; cat.coyote = 0; cat.jumpBuf = 0; cat.squashV += 3;
  }

  // Jessie's wall-scramble: hold jump while pressed against a wall.
  const wasScrambling = cat.scrambling;
  cat.scrambling = false;
  cat.scrambleOn = false;
  cat.wallT -= dt;
  if (cat === jess && !cat.grounded && cat.wallT > 0 && inp.jumpHeld && cat.fuel > 0 && (cat.vy < 1 || wasScrambling)) {
    cat.vy = 4.5; cat.fuel -= dt; cat.scrambling = true; cat.scrambleOn = true;
  }
}

function ghostSample() {
  const target = G.simT - G.rewindWindow();
  for (let i = 0; i < jessHist.length; i++) if (jessHist[i].t >= target) return jessHist[i];
  return null;
}

function rewind() {
  const g = ghostSample();
  if (rewindCooldown > 0 || !g || jessHist.length < 12) return;
  // Shimmer along the path she is un-walking.
  for (let i = 0; i < jessHist.length; i += 6) G.burst(jessHist[i].x, jessHist[i].y + 0.25, jessHist[i].z, { n: 1, color: '#c9b8ff', speed: 0.4, up: 0.6, gravity: -0.5, life: 0.9, size: 0.4 });
  G.burst(jess.x, jess.y + 0.3, jess.z, { n: 12, color: '#e4dbff', speed: 2.5, up: 1 });
  jess.x = g.x; jess.y = g.y; jess.z = g.z;
  jess.vx = 0; jess.vy = 0; jess.vz = 0;
  jess.grounded = false; jess.ground = null; jess.launchT = 0;
  jess.squashV += 5;
  jessHist.length = 0;
  rewindCooldown = 0.6;
  rewindFlash = 1;
  audio.rewind();
  G.burst(g.x, g.y + 0.3, g.z, { n: 16, color: '#b9a6e8', speed: 3, up: 1.4 });
}

// -------------------------------------------------------------- companion AI
function hasGround(cat, x, z) {
  for (const s of G.solids) {
    if (!usable(cat, s)) continue;
    if (x > s.x0 && x < s.x1 && z > s.z0 && z < s.z1 && s.y1 <= cat.y + 0.8 && s.y1 >= cat.y - 1.0) {
      if (s.y1 < 11.4 && s.y1 > 9 && Math.abs(x) < 9) continue; // sink floor is not a path
      return true;
    }
  }
  return false;
}

function steer(cat, tx, tz, inp, dt, pace) {
  const ai = cat.ai;
  const dx = tx - cat.x, dz = tz - cat.z;
  const d = Math.hypot(dx, dz);
  if (d < 0.25 || ai.giveUp > 0) return;
  const ux = dx / d, uz = dz / d;
  if (cat.grounded && !hasGround(cat, cat.x + ux * (cat.r + 0.55), cat.z + uz * (cat.r + 0.55))) { ai.giveUp = 1.2; return; }
  inp.mx = ux * pace; inp.mz = uz * pace;
  if (cat.speed < 0.5) {
    ai.stuck += dt;
    if (ai.stuck > 0.35 && cat.grounded) inp.jump = true; // a hop, never a wall-scramble: climbing is the player's job
    if (ai.stuck > 1.8) { ai.giveUp = 3; ai.stuck = 0; }
  } else {
    ai.stuck = 0;
  }
}

function aiInput(cat, leader, dt) {
  const inp = { mx: 0, mz: 0, jump: false, jumpHeld: false, e: false, q: false, f: false, qEdge: false };
  const ai = cat.ai;
  ai.giveUp -= dt;
  const d = Math.hypot(leader.x - cat.x, leader.z - cat.z);
  const sameLevel = Math.abs(leader.y - cat.y) < 1.0;

  if (cat === barn) {
    if (cat.loaf) return inp;
    if (L.barnWantsStay(cat)) { cat.napping = false; return inp; }
    if (cat.napping) {
      if (d > 9 && sameLevel) cat.napping = false; else return inp;
    }
    if (d > 3.6 && sameLevel) {
      ai.idle = 0;
      steer(cat, leader.x, leader.z, inp, dt, 0.9);
    } else {
      // The one braincell is off duty: find a sunbeam and nap in it.
      ai.idle += dt;
      if (ai.idle > 2.2) {
        let best = null, bestD = 7;
        for (const p of L.sunPatches) {
          const pd = Math.hypot(p.x - cat.x, p.z - cat.z);
          if (Math.abs(p.y - cat.y) < 0.3 && pd < bestD) { best = p; bestD = pd; }
        }
        if (best) {
          if (bestD > 0.5) steer(cat, best.x, best.z, inp, dt, 0.6);
          else if (cat.grounded) cat.napping = true;
        }
      }
    }
    return inp;
  }

  // Jessie: perpetually 1.5 seconds late.
  cat.watching = false;
  const stay = L.wantsStay(cat);
  if (!stay && d > 2.4 && Math.abs(leader.y - cat.y) < 1.2) {
    ai.idle = 0;
    const late = barnHist.length ? barnHist[0] : leader;
    const ld = Math.hypot(late.x - cat.x, late.z - cat.z);
    if (ld > 1.2) steer(cat, late.x, late.z, inp, dt, 0.85);
  } else {
    ai.idle += dt;
    if (ai.idle > 1.2 && cat.grounded) {
      cat.watching = true;
      ai.mewT -= dt;
      if (ai.mewT <= 0) {
        ai.mewT = 6 + Math.random() * 6;
        audio.mew(0.9 + Math.random() * 0.3);
        showBubble(cat, 'late', 1.6);
      }
    }
  }
  return inp;
}

// --------------------------------------------------------------- speech bits
const bubbles = {};
function showBubble(cat, kind, seconds) {
  cat.ai.bubble = kind;
  cat.ai.bubbleT = seconds;
}
let promptSprite = null;
const promptCache = {};

// --------------------------------------------------------------------- hooks
G.shake = (a) => { G.shakeAmt = Math.max(G.shakeAmt, a); };
G.focusJessie = (seconds) => { G.focusT = seconds; };

let toastTimer = 0;
G.toast = function (text, seconds = 4.5) {
  const el = $('toast');
  el.textContent = text;
  el.classList.remove('hidden');
  toastTimer = seconds;
};

function banner(text) {
  const el = $('banner');
  el.textContent = text;
  el.classList.remove('hidden');
  el.style.animation = 'none';
  void el.offsetWidth;
  el.style.animation = '';
}

G.teleport = function (cat, x, y, z) {
  G.burst(cat.x, cat.y + cat.h / 2, cat.z, { n: 12, color: '#fff6de', speed: 2.5 });
  cat.x = x; cat.y = y + 0.02; cat.z = z;
  cat.vx = 0; cat.vy = 0; cat.vz = 0;
  cat.loaf = false; cat.napping = false; cat.slam = 0; cat.launchT = 0; cat.grounded = false; cat.ground = null;
  if (cat === jess) jessHist.length = 0;
  G.burst(x, y + cat.h / 2, z, { n: 12, color: '#fff6de', speed: 2.5 });
  audio.poof();
};

G.respawn = function (cat) {
  G.teleport(cat, cat.safe.x, cat.safe.y, cat.safe.z);
  if (cat === G.activeCat()) G.toast(cat === barn ? 'Barnaby does not do water (sponges and soap are for tiny cats). Back on dry land.' : 'Jessie is now late AND damp.', 3);
};

G.enterRoom = function (i) {
  G.room = i;
  banner(ROOMS[i].name);
  audio.setMood(ROOMS[i].mood);
};

G.collect = function (kind, p) {
  if (kind === 'sun') {
    G.sun++;
    audio.collect('sunbeam');
    barn.model.setFluff(fluff());
    G.burst(p.x, p.y, p.z, { n: 16, color: '#ffd76a', speed: 3 });
    if (G.sun === 1) G.toast('A Golden Sunbeam! Barnaby grows fluffier and heavier.');
  } else if (kind === 'sec') {
    G.sec++;
    audio.collect('second');
    G.burst(p.x, p.y, p.z, { n: 16, color: '#c9b8ff', speed: 3 });
    if (G.sec === 1) G.toast('A Lost Second! Jessie’s rewind reaches further back.');
  }
  updateCounters();
};

G.victory = function () {
  if (G.state !== 'play') return;
  G.state = 'victory';
  G.victoryT = 0;
  const b = L.bowl;
  for (const [cat, ox, oz] of [[barn, 2.5, 0.5], [jess, -1.95, 0.7]]) { // either side of the bowl, in profile
    cat.x = b.x + ox; cat.y = b.y + 0.02; cat.z = b.z + oz;
    cat.vx = cat.vy = cat.vz = 0;
    cat.loaf = cat.napping = cat.purring = false; cat.slam = 0; cat.launchT = 0;
  }
  jessHist.length = 0;
  audio.purrStop(); audio.quakeRumble(false);
  audio.setMood('victory');
  audio.victoryFanfare();
  $('hud').classList.add('hidden');
  const mins = Math.floor(G.clockFrac() * 60);
  const when = G.cozy ? 'fashionably, unmeasurably late' : `at 5:${String(mins).padStart(2, '0')} PM, with ${60 - mins} minute${60 - mins === 1 ? '' : 's'} to spare`;
  $('victoryText').textContent = `Barnaby and Jessie reached the bowl ${when}. Golden Sunbeams: ${G.sun}/${L.totals.sun}. Lost Seconds: ${G.sec}/${L.totals.sec}.`;
  setTimeout(() => $('victory').classList.remove('hidden'), 2600);
};

// --------------------------------------------------------------------- input
const keys = {};
const edge = { jump: false, e: false, f: false, swap: false, qEdge: false };
const MOVE_KEYS = ['KeyW', 'KeyA', 'KeyS', 'KeyD', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space', 'Tab', 'KeyE', 'KeyQ', 'KeyF'];

window.addEventListener('keydown', (ev) => {
  if (MOVE_KEYS.includes(ev.code)) ev.preventDefault();
  if (ev.repeat) return;
  keys[ev.code] = true;
  if (G.state === 'title' && (ev.code === 'Enter' || ev.code === 'Space')) { startGame(); return; }
  if (G.state === 'title') titleMusic();
  if (ev.code === 'KeyM') toggleMute();
  if (ev.code === 'KeyP' || ev.code === 'Escape') togglePause();
  if (G.state !== 'play') return;
  if (ev.code === 'Space') edge.jump = true;
  if (ev.code === 'KeyE') edge.e = true;
  if (ev.code === 'KeyF') edge.f = true;
  if (ev.code === 'KeyQ') edge.qEdge = true;
  if (ev.code === 'Tab') edge.swap = true;
});
window.addEventListener('keyup', (ev) => { keys[ev.code] = false; });
window.addEventListener('blur', () => { for (const k in keys) keys[k] = false; });

function playerInput() {
  return {
    mx: (keys.KeyD || keys.ArrowRight ? 1 : 0) - (keys.KeyA || keys.ArrowLeft ? 1 : 0),
    mz: (keys.KeyS || keys.ArrowDown ? 1 : 0) - (keys.KeyW || keys.ArrowUp ? 1 : 0),
    jump: edge.jump, jumpHeld: !!keys.Space,
    e: edge.e, f: edge.f, q: !!keys.KeyQ, qEdge: edge.qEdge, swap: edge.swap,
  };
}

function swapCats() {
  G.active = G.active === 'barnaby' ? 'jessie' : 'barnaby';
  const a = G.activeCat();
  a.napping = false; a.watching = false; a.ai.idle = 0; a.ai.stuck = 0; a.ai.giveUp = 0;
  barn.purring = false;
  audio.swap(G.active);
  G.burst(a.x, a.y + a.h + 0.3, a.z, { n: 8, color: a === barn ? '#ffc46a' : '#c9d4f0', speed: 1.5, up: 2 });
  updateCatCard();
}

// ---------------------------------------------------------------------- tick
function tick(dt, inp) {
  G.simT += dt;
  if (inp.swap) swapCats();
  L.tickMovers(dt);

  const active = G.activeCat();
  // Barnaby always moves first so Jessie can ride his loafed back.
  control(barn, active === barn ? inp : aiInput(barn, jess, dt), dt);
  const bx = barn.x, by = barn.y, bz = barn.z;
  physics(barn, dt);
  loafSolid.enabled = barn.loaf;
  loafSolid.dx = barn.x - bx; loafSolid.dy = barn.y - by; loafSolid.dz = barn.z - bz;
  loafSolid.x0 = barn.x - barn.r; loafSolid.x1 = barn.x + barn.r;
  loafSolid.z0 = barn.z - barn.r; loafSolid.z1 = barn.z + barn.r;
  loafSolid.y0 = barn.y; loafSolid.y1 = barn.y + barn.h;

  control(jess, active === jess ? inp : aiInput(jess, barn, dt), dt);
  physics(jess, dt);

  L.tickLogic(dt);

  jessHist.push({ t: G.simT, x: jess.x, y: jess.y, z: jess.z });
  const keep = G.simT - G.rewindWindow() - 0.05;
  while (jessHist.length && jessHist[0].t < keep) jessHist.shift();
  barnHist.push({ t: G.simT, x: barn.x, y: barn.y, z: barn.z });
  while (barnHist.length && barnHist[0].t < G.simT - 1.5) barnHist.shift();
  rewindCooldown -= dt;

  if (barn.purring) G.shakeAmt = Math.max(G.shakeAmt, 0.07);

  if (!G.cozy && G.state === 'play') {
    G.heist += dt;
    if (G.heist >= HEIST_SECONDS) failHeist();
  }
}

// Fast-forward the simulation with a scripted input function (used by tests/walkthrough).
G.sim = function (seconds, bot) {
  const steps = Math.round(seconds / STEP);
  for (let i = 0; i < steps && G.state === 'play'; i++) {
    const scripted = bot ? bot(G, i * STEP) : null;
    if (scripted === false) break; // the bot is done early
    tick(STEP, Object.assign({ mx: 0, mz: 0, jump: false, jumpHeld: false, e: false, f: false, q: false, qEdge: false, swap: false }, scripted));
  }
};

// ----------------------------------------------------------------------- HUD
function updateCatCard() {
  const card = $('catCard');
  card.className = 'card ' + G.active;
  $('catName').textContent = G.active === 'barnaby' ? 'Barnaby' : 'Jessie';
  $('catKeys').innerHTML = G.active === 'barnaby'
    ? '<kbd>E</kbd> Tummy Slam<br><kbd>Q</kbd> hold: Purr-Quake<br><kbd>F</kbd> Loaf Mode'
    : '<kbd>E</kbd> Tardy Rewind<br><kbd>F</kbd> pull levers &amp; cords<br><kbd>Space</kbd> hold on walls: scramble';
}

function updateCounters() {
  $('sunCount').textContent = G.sun;
  $('secCount').textContent = G.sec;
  $('sunTotal').textContent = L.totals.sun;
  $('secTotal').textContent = L.totals.sec;
  $('rewindWindow').textContent = `Rewind ${G.rewindWindow().toFixed(1)}s`;
}

let lastClockText = '', lastObjective = '', lastSecond = -1;
function updateHud(dt) {
  const frac = G.clockFrac();
  const mins = Math.min(59, Math.floor(frac * 60));
  const text = G.cozy ? 'Cozy time' : `5:${String(mins).padStart(2, '0')} PM`;
  if (text !== lastClockText) {
    lastClockText = text;
    $('clockText').textContent = text;
  }
  const ma = frac * 360, ha = ((5 + frac) / 12) * 360;
  $('clockMinute').setAttribute('transform', `rotate(${ma} 30 30)`);
  $('clockHour').setAttribute('transform', `rotate(${ha} 30 30)`);
  $('clockCard').classList.toggle('urgent', !G.cozy && frac > 0.85);

  const second = Math.floor(G.heist);
  if (second !== lastSecond) {
    lastSecond = second;
    audio.setUrgency(G.cozy ? 0 : frac);
    if (!G.cozy && frac > 0.9 && G.state === 'play') audio.tick();
  }

  const objective = L.objective(roomOf(G.activeCat()));
  if (objective !== lastObjective) { lastObjective = objective; $('objective').textContent = objective; }

  if (toastTimer > 0) {
    toastTimer -= dt;
    if (toastTimer <= 0) $('toast').classList.add('hidden');
  }
}

function toggleMute() {
  audio.setMuted(!audio.isMuted());
  $('muteButton').classList.toggle('muted', audio.isMuted());
}

function togglePause() {
  if (G.state === 'play') {
    G.state = 'pause';
    $('pause').classList.remove('hidden');
    audio.purrStop(); audio.quakeRumble(false);
    audio.stopMusic();
    purrOn = false;
  } else if (G.state === 'pause') {
    G.state = 'play';
    $('pause').classList.add('hidden');
    audio.startMusic();
  }
}

function failHeist() {
  G.state = 'fail';
  audio.gong();
  audio.purrStop(); audio.quakeRumble(false);
  audio.stopMusic();
  purrOn = false;
  $('fail').classList.remove('hidden');
}

// Browsers keep audio locked until a gesture, so the title theme starts on the first key or
// pointer press on the title screen (anything other than the press that starts the game).
function titleMusic() {
  if (G.state !== 'title' || audio.isMusicOn()) return;
  audio.init();
  audio.setMood('title');
  audio.startMusic();
}
window.addEventListener('pointerdown', (ev) => {
  if (ev.target.closest && ev.target.closest('#startButton')) return;
  titleMusic();
});

function startGame() {
  if (G.state !== 'title' || !L) return;
  audio.init();
  // Stop first so the room theme starts at once instead of waiting for the title theme's bar line.
  audio.stopMusic();
  audio.setMood('room1');
  audio.startMusic();
  G.state = 'play';
  $('title').classList.add('hidden');
  $('hud').classList.remove('hidden');
  banner(ROOMS[0].name);
  updateCatCard();
  updateCounters();
}

$('startButton').addEventListener('click', startGame);
$('resumeButton').addEventListener('click', togglePause);
$('muteButton').addEventListener('click', toggleMute);
$('retryButton').addEventListener('click', () => location.reload());
$('againButton').addEventListener('click', () => location.reload());
$('cozyButton').addEventListener('click', () => {
  G.cozy = true;
  G.state = 'play';
  $('fail').classList.add('hidden');
  audio.startMusic();
});

// -------------------------------------------------------------------- camera
const camTarget = new THREE.Vector3(-12, 3, 0);
let camDist = 16;

function updateCamera(dt, t) {
  const a = G.activeCat(), o = G.otherCat();
  let fx = a.x, fy = a.y, sep = 0;
  let wantDist;
  if (G.state === 'title') {
    fx = -9 + Math.sin(t * 0.18) * 5; fy = 1.5; wantDist = 17;
  } else if (G.state === 'victory') {
    fx = L.bowl.x + Math.sin(t * 0.4) * 0.5; fy = L.bowl.y - 1.5; wantDist = 9;
  } else {
    if (G.focusT > 0) { fx = jess.x; fy = jess.y; }
    const dx = o.x - fx, dy = o.y - fy;
    const d = Math.hypot(dx, dy);
    if (d < 22) { fx += dx * 0.32; fy += dy * 0.32; sep = d; }
    wantDist = clamp(11.5 + sep * 0.62, 12.5, 25);
  }
  const aspect = camera.aspect;
  wantDist *= Math.max(1, 1.45 / aspect);
  const riding = L.lifts.some((l) => l.state === 'rising');
  let ty = fy + 2.1;
  if (!riding && G.state !== 'victory') {
    const base = ROOMS[roomOf(G.focusT > 0 ? jess : a)].base;
    ty = clamp(ty, base + 2.8, base + 9.5);
  }
  // Keep the dollhouse walls roughly inside the frame.
  const halfW = wantDist * Math.tan((camera.fov * Math.PI) / 360) * aspect;
  const limit = Math.max(0, 20.5 - halfW);
  const tx = clamp(fx, -limit, limit);

  const k = 1 - Math.exp(-dt * 3.2);
  camTarget.x += (tx - camTarget.x) * k;
  camTarget.y += (ty - camTarget.y) * k;
  camDist += (wantDist - camDist) * k;

  G.shakeAmt = Math.max(0, G.shakeAmt - dt * 1.6);
  const sx = (Math.random() - 0.5) * G.shakeAmt * 0.6, sy = (Math.random() - 0.5) * G.shakeAmt * 0.6;
  camera.position.set(camTarget.x + sx, camTarget.y + 1.4 + camDist * 0.13 + sy, camDist);
  camera.lookAt(camTarget.x + sx, camTarget.y + sy, 0);

  sun.position.set(camTarget.x - 8, camTarget.y + 17, 11);
  sun.target.position.set(camTarget.x, camTarget.y - 1, 0);
  rim.position.set(camTarget.x + 6, camTarget.y + 7, -14);
  rim.target.position.copy(camTarget);
}

function resize() {
  const w = window.innerWidth, h = window.innerHeight;
  renderer.setSize(w, h, false);
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
  pMat.uniforms.uScale.value = h * 0.9;
}
window.addEventListener('resize', resize);

// ------------------------------------------------------------------- visuals
let trail, purrOn = false;

function turnToward(cat, angle, dt, rate) {
  let d = angle - cat.heading;
  while (d > Math.PI) d -= Math.PI * 2;
  while (d < -Math.PI) d += Math.PI * 2;
  cat.heading += d * Math.min(1, dt * rate);
}

function catAction(cat) {
  if (G.state === 'victory') return 'eat';
  if (cat === barn) {
    if (cat.loaf) return 'loaf';
    if (cat.napping) return 'nap';
    if (cat.purring) return 'purr';
    if (cat.slam) return 'slam';
  } else {
    if (cat.launchT > 0) return 'launched';
    if (cat.scrambling) return 'scramble';
  }
  if (!cat.grounded) return cat.vy > 0 ? 'jump' : 'fall';
  if (cat.speed > 0.4) return 'walk';
  if (cat === jess && cat.watching && G.active !== 'jessie') return 'watch';
  return 'idle';
}

function updateVisuals(dt, t) {
  for (const cat of [barn, jess]) {
    if (G.state === 'victory') turnToward(cat, Math.atan2(L.bowl.x - cat.x, L.bowl.z - cat.z), dt, 8);
    else if (cat.speed > 0.4) turnToward(cat, Math.atan2(cat.vx, cat.vz), dt, cat === barn ? 7 : 16);
    cat.action = catAction(cat);
    const grow = cat === barn ? 1 + 0.14 * fluff() : 1;
    const s = cat.squash;
    cat.wrap.position.set(cat.x, cat.y, cat.z);
    cat.wrap.rotation.y = cat.heading;
    cat.wrap.scale.set(grow * (1 - s * 0.6), grow * (1 + s), grow * (1 - s * 0.6));
    cat.model.update(dt, { action: cat.action, speed: clamp(cat.speed / cat.maxSpeed, 0, 1), t, vy: cat.vy });

    // Speech bubble above the cat.
    const ai = cat.ai;
    ai.bubbleT -= dt;
    let kind = ai.bubbleT > 0 ? ai.bubble : null;
    if (cat === barn && cat.napping) kind = 'zzz';
    for (const name of Object.keys(bubbles[cat.name])) {
      const sprite = bubbles[cat.name][name];
      sprite.visible = name === kind;
      if (sprite.visible) sprite.position.set(cat.x + 0.3, cat.y + cat.h * grow + 0.7 + Math.sin(t * 2) * 0.08, cat.z);
    }
  }

  // The lavender ghost: where Jessie was one rewind-window ago.
  const g = ghostSample();
  const lag = g ? Math.hypot(g.x - jess.x, g.y - jess.y, g.z - jess.z) : 0;
  ghost.wrap.visible = !!g && lag > 0.35 && G.state === 'play';
  if (g) {
    ghost.wrap.position.set(g.x, g.y, g.z);
    ghost.wrap.rotation.y = jess.heading;
    ghost.model.update(dt, { action: 'idle', speed: 0, t, vy: 0 });
  }
  const tp = trail.geometry.attributes.position;
  let n = 0;
  if (ghost.wrap.visible) {
    for (let i = 0; i < jessHist.length && n < tp.count; i += 5) {
      const h = jessHist[i];
      tp.setXYZ(n++, h.x, h.y + 0.28 + Math.sin(t * 6 + i) * 0.04, h.z);
    }
  }
  trail.geometry.setDrawRange(0, n);
  tp.needsUpdate = true;
  trail.material.opacity = 0.5 + Math.sin(t * 5) * 0.2;

  // "F" prompt over the nearest lever or cord when driving Jessie.
  const it = G.state === 'play' && G.active === 'jessie' ? L.nearestInteractable(jess) : null;
  if (promptSprite) promptSprite.visible = false;
  if (it) {
    if (!promptCache[it.prompt]) {
      promptCache[it.prompt] = makeSign(it.prompt, { fontSize: 30, background: 'rgba(233,222,253,0.96)', border: '#7a63c9', depthTest: false });
      scene.add(promptCache[it.prompt]);
    }
    promptSprite = promptCache[it.prompt];
    promptSprite.visible = true;
    promptSprite.position.set(it.x, it.y + 1.7 + Math.sin(t * 4) * 0.06, it.z);
  }

  if (G.state === 'victory') {
    G.victoryT += dt;
    if (Math.random() < dt * 5) G.burst(L.bowl.x + (Math.random() - 0.5) * 3, L.bowl.y + 1.4, L.bowl.z + 0.8, { n: 1, color: Math.random() < 0.5 ? '#ff8fa8' : '#ffd76a', speed: 0.5, up: 2, gravity: -0.6, life: 1.6, size: 0.55 });
  }

  const shouldPurr = G.state === 'play' && (barn.purring || (barn.napping && G.active === 'jessie' && Math.hypot(barn.x - jess.x, barn.y - jess.y) < 6)) || G.state === 'victory';
  if (shouldPurr !== purrOn) {
    purrOn = shouldPurr;
    if (purrOn) audio.purrStart(); else audio.purrStop();
  }
  audio.quakeRumble(G.state === 'play' && barn.purring);
  if (barn.purring && Math.random() < dt * 14) G.burst(barn.x, barn.y + 0.1, barn.z, { n: 1, color: '#ffe9b8', speed: 3, up: 0.6, size: 0.35, life: 0.5 });

  rewindFlash = Math.max(0, rewindFlash - dt * 2.5);
  $('vignette').style.boxShadow = rewindFlash > 0 ? `inset 0 0 ${160 * rewindFlash}px rgba(185,166,232,${0.8 * rewindFlash})` : '';

  if (G.focusT > 0) G.focusT -= dt;
  L.visual(dt, t, G.activeCat());
  updateParticles(dt, t, camTarget.x, camTarget.y);
}

// ---------------------------------------------------------------------- loop
let last = performance.now(), acc = 0, wallT = 0;
G.fps = 60;
function frame(now) {
  requestAnimationFrame(frame);
  const dt = Math.min(0.1, (now - last) / 1000);
  last = now;
  wallT += dt;
  G.fps += (1 / Math.max(dt, 1e-4) - G.fps) * 0.05;

  if (G.state === 'play') {
    acc += dt;
    let steps = 0;
    while (acc >= STEP && steps < 12 && G.state === 'play') {
      tick(STEP, G.bot ? Object.assign(playerInput(), G.bot(G, STEP)) : playerInput());
      edge.jump = edge.e = edge.f = edge.swap = edge.qEdge = false;
      acc -= STEP;
      steps++;
    }
    if (steps === 12) acc = 0;
    updateHud(dt);
  }
  updateVisuals(dt, wallT);
  updateCamera(dt, wallT);
  renderer.render(scene, camera);
}

// ---------------------------------------------------------------------- boot
async function boot() {
  // Signs are drawn to canvas, so wait (briefly) for the storybook font.
  try {
    await Promise.race([
      document.fonts.load('700 34px "Baloo 2"'),
      new Promise((resolve) => setTimeout(resolve, 1500)),
    ]);
  } catch (err) { /* fall back to system fonts */ }

  L = buildLevel(G);
  G.level = L;

  barn = makeCat('barnaby', createBarnaby(), { r: 0.62, h: 1.05, maxSpeed: 4.6, accel: 13, decel: 7, air: 0.4, jumpV: 6.9, stepH: 0.3 }, START.barnaby);
  jess = makeCat('jessie', createJessie(), { r: 0.26, h: 0.5, maxSpeed: 7.2, accel: 60, decel: 55, air: 0.7, jumpV: 8, stepH: 0.3 }, START.jessie);
  G.barn = barn;
  G.jess = jess;
  ghost = { model: createJessie({ ghost: true }), wrap: new THREE.Group() };
  ghost.wrap.add(ghost.model.group);
  ghost.wrap.visible = false;
  scene.add(ghost.wrap);

  // Loaf Mode turns Barnaby into a solid step that only Jessie collides with.
  loafSolid = { x0: 0, x1: 0, y0: 0, y1: 0, z0: 0, z1: 0, mesh: null, enabled: false, dx: 0, dy: 0, dz: 0, only: 'jessie', safe: false, mover: true };
  G.solids.push(loafSolid);

  const trailGeo = new THREE.BufferGeometry();
  trailGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(120 * 3), 3));
  trail = new THREE.Points(trailGeo, new THREE.PointsMaterial({ map: G.tex.dot, color: '#c9b8ff', size: 0.3, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
  trail.frustumCulled = false;
  scene.add(trail);

  const bubbleStyle = { fontSize: 30, scale: 0.012 };
  bubbles.barnaby = { zzz: makeSign('Zzz…', bubbleStyle) };
  bubbles.jessie = {
    late: makeSign('so late!!', { ...bubbleStyle, background: 'rgba(233,222,253,0.96)', border: '#7a63c9' }),
    mew: makeSign('mew!', { ...bubbleStyle, background: 'rgba(233,222,253,0.96)', border: '#7a63c9' }),
  };
  for (const set of Object.values(bubbles)) for (const sprite of Object.values(set)) { sprite.visible = false; scene.add(sprite); }

  resize();
  // Settle both cats onto the floor before the first frame.
  for (let i = 0; i < 30; i++) { physics(barn, STEP); physics(jess, STEP); }
  $('loadingText').textContent = 'Press Enter or click to begin';
  $('startButton').disabled = false;
  requestAnimationFrame(frame);
}

$('startButton').disabled = true;
boot().catch((err) => {
  console.error(err);
  $('loadingText').textContent = 'Something went wrong starting the game: ' + err.message;
});
