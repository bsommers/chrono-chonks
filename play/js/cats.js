// cats.js — procedural, animated cat models for "Chrono-Chonks & The Tardy Jessie".
//
//   createBarnaby()         -> { group, update(dt, state), setFluff(f) }
//   createJessie(opts = {}) -> { group, update(dt, state) }      opts.ghost === true -> lavender ghost
//
// Conventions: `group` has its ORIGIN AT THE FEET (centre of the body), the cat FACES +Z, Y is up.
// The root group's own position / rotation / scale are never touched here — the game owns them.
// All animation happens on child nodes.
//
// update(dt, state): state = { action, speed, t, vy }
//   action: 'idle','walk','jump','fall','slam','loaf','purr','nap','watch','eat','scramble','launched','sit'
//
// Each cat is a handful of meshes: static parts are baked into merged, vertex-coloured geometries
// (cached at module level, so extra instances such as ghost-trail Jessies are cheap).

import * as THREE from 'three';

// ---------------------------------------------------------------------------------------------
// Palette
// ---------------------------------------------------------------------------------------------

const B_BASE = 0xf29a3e;
const B_LIGHT = 0xf8b05c;
const B_STRIPE = 0xc96a1c;
const B_CREAM = 0xffe9c4;
const B_PINK = 0xf08a8a;
const B_EYE = 0xb6c95a;

const J_BASE = 0xa4b6dc;
const J_DARK = 0x7e92bd;
const J_CHEST = 0xdfe6f2;
const J_PINK = 0xf4c6d0;
const J_EYE = 0xe6ee9a;
const J_WATCH = 0xc9bdea;

const DARK = 0x2b1c16;
const WHITE = 0xfffaf0;
const GHOST_COLOR = 0xc9b3ff;
const GHOST_OPACITY = 0.35;

// ---------------------------------------------------------------------------------------------
// Shared resources (created lazily, shared by every instance)
// ---------------------------------------------------------------------------------------------

let _toonMaterial = null;
let _prims = null;
let _barnabyGeo = null;
let _jessieGeo = null;

function toonMaterial() {
  if (!_toonMaterial) {
    // 4-step ramp for soft cel banding.
    const ramp = new THREE.DataTexture(new Uint8Array([105, 170, 225, 255]), 4, 1, THREE.RedFormat);
    ramp.minFilter = THREE.NearestFilter;
    ramp.magFilter = THREE.NearestFilter;
    ramp.generateMipmaps = false;
    ramp.needsUpdate = true;
    _toonMaterial = new THREE.MeshToonMaterial({ color: 0xffffff, vertexColors: true, gradientMap: ramp });
  }
  return _toonMaterial;
}

function prims() {
  if (!_prims) {
    _prims = {
      sphere: new THREE.SphereGeometry(1, 18, 12),
      ball: new THREE.SphereGeometry(1, 10, 8),
      dome: new THREE.SphereGeometry(1, 12, 6, 0, Math.PI * 2, 0, Math.PI / 2),
      cone: new THREE.ConeGeometry(1, 1, 10),
      tuft: new THREE.ConeGeometry(1, 1, 6),
      rod: new THREE.CylinderGeometry(1, 1, 1, 4),
      ring: new THREE.TorusGeometry(1, 0.24, 5, 12),
      arc: new THREE.TorusGeometry(1, 0.035, 5, 16, Math.PI - 0.7)
    };
  }
  return _prims;
}

// ---------------------------------------------------------------------------------------------
// Geometry baking: merge transformed primitives into one vertex-coloured BufferGeometry
// ---------------------------------------------------------------------------------------------

const _m4 = new THREE.Matrix4();
const _pos = new THREE.Vector3();
const _scl = new THREE.Vector3();
const _quat = new THREE.Quaternion();
const _euler = new THREE.Euler();
const _col = new THREE.Color();
const _up = new THREE.Vector3(0, 1, 0);

// part: { g, c, p:[x,y,z], s:[x,y,z]|number, r:[x,y,z] (euler) | q: Quaternion }
function bake(parts) {
  const positions = [];
  const normals = [];
  const colors = [];
  for (const part of parts) {
    const p = part.p || [0, 0, 0];
    const s = part.s === undefined ? [1, 1, 1] : (typeof part.s === 'number' ? [part.s, part.s, part.s] : part.s);
    _pos.set(p[0], p[1], p[2]);
    _scl.set(s[0], s[1], s[2]);
    if (part.q) {
      _quat.copy(part.q);
    } else {
      const r = part.r || [0, 0, 0];
      _quat.setFromEuler(_euler.set(r[0], r[1], r[2]));
    }
    _m4.compose(_pos, _quat, _scl);
    const g = part.g.index ? part.g.toNonIndexed() : part.g.clone();
    g.applyMatrix4(_m4);
    const pa = g.attributes.position.array;
    const na = g.attributes.normal.array;
    _col.set(part.c);
    for (let i = 0; i < pa.length; i += 3) {
      positions.push(pa[i], pa[i + 1], pa[i + 2]);
      normals.push(na[i], na[i + 1], na[i + 2]);
      colors.push(_col.r, _col.g, _col.b);
    }
    g.dispose();
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  out.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  out.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  out.computeBoundingSphere();
  out.computeBoundingBox();
  return out;
}

// A fluff tuft poking out of an ellipsoid (semi-axes a,b,c, centred on the origin) along the
// surface normal at direction n. `geo` is a cone (pointy cheek fur) or a ball (soft body puff);
// `sweep` leans the tuft backwards/downwards so it reads as combed fur rather than a spike.
function tuftPart(P, n, a, b, c, height, radius, color, geo, sweep) {
  const len = Math.hypot(n[0], n[1], n[2]) || 1;
  const nx = n[0] / len;
  const ny = n[1] / len;
  const nz = n[2] / len;
  const dir = new THREE.Vector3(nx / a, ny / b, nz / c).normalize();
  const lean = dir.clone();
  if (sweep) lean.add(new THREE.Vector3(0, -0.45 * sweep, -0.6 * sweep)).normalize();
  const q = new THREE.Quaternion().setFromUnitVectors(_up, lean);
  const off = geo === P.tuft ? height * 0.2 : 0;
  return {
    g: geo,
    c: color,
    p: [a * nx + dir.x * off, b * ny + dir.y * off, c * nz + dir.z * off],
    s: [radius, height, radius],
    q
  };
}

// ---------------------------------------------------------------------------------------------
// Barnaby geometry
// ---------------------------------------------------------------------------------------------

const BARNABY_BODY = { a: 0.6, b: 0.42, c: 0.72, centre: [0, 0.42, -0.05] }; // relative to girth pivot
const BARNABY_HEAD = { a: 0.3, b: 0.255, c: 0.255 };

function barnabyGeometry() {
  if (_barnabyGeo) return _barnabyGeo;
  const P = prims();
  const { a, b, c, centre } = BARNABY_BODY;
  const cy = centre[1];
  const cz = centre[2];

  // --- body (relative to the girth pivot, which sits at the bottom of the belly) ---
  const body = [
    { g: P.sphere, c: B_BASE, p: [0, cy, cz], s: [a, b, c] },
    // cream belly + chest, poking out underneath and in front
    { g: P.sphere, c: B_CREAM, p: [0, 0.27, 0.02], s: [0.505, 0.29, 0.635] },
    // haunches and shoulders: extra chonk
    { g: P.sphere, c: B_BASE, p: [0.33, 0.22, -0.42], s: [0.23, 0.25, 0.29] },
    { g: P.sphere, c: B_BASE, p: [-0.33, 0.22, -0.42], s: [0.23, 0.25, 0.29] },
    { g: P.sphere, c: B_BASE, p: [0.32, 0.24, 0.3], s: [0.2, 0.22, 0.24] },
    { g: P.sphere, c: B_BASE, p: [-0.32, 0.24, 0.3], s: [0.2, 0.22, 0.24] }
  ];
  // tabby stripes: flattened torus arcs draped over the back
  for (const dz of [-0.47, -0.24, 0.0, 0.24]) {
    const f = Math.sqrt(1 - (dz / c) * (dz / c));
    body.push({
      g: P.arc,
      c: B_STRIPE,
      p: [0, cy, cz + dz],
      s: [a * f * 0.98, b * f * 0.98, 1.7],
      r: [0, 0, 0.35]
    });
  }

  // --- body fluff tufts (relative to the body centre; revealed by setFluff) ---
  const bodyTufts = [];
  const tuftDirs = [
    [1, 0.1, 0.3, B_LIGHT], [-1, 0.1, 0.3, B_LIGHT],
    [1, 0.35, -0.2, B_LIGHT], [-1, 0.35, -0.2, B_LIGHT],
    [0.95, -0.1, -0.55, B_LIGHT], [-0.95, -0.1, -0.55, B_LIGHT],
    [0.85, 0.55, 0.15, B_LIGHT], [-0.85, 0.55, 0.15, B_LIGHT],
    [0.35, 0.3, -1, B_LIGHT], [-0.35, 0.3, -1, B_LIGHT], [0, 0.6, -0.9, B_LIGHT],
    [0.3, -0.25, 1, B_CREAM], [-0.3, -0.25, 1, B_CREAM], [0, -0.05, 1, B_CREAM],
    [0, 1, -0.3, B_LIGHT], [0.4, 0.9, 0.25, B_LIGHT], [-0.4, 0.9, 0.25, B_LIGHT]
  ];
  for (const d of tuftDirs) {
    bodyTufts.push(tuftPart(P, d, a, b, c, 0.1, 0.07, d[3], P.ball, 1));
  }

  // --- head (relative to the head centre) ---
  const H = BARNABY_HEAD;
  const head = [
    { g: P.sphere, c: B_BASE, s: [H.a, H.b, H.c] },
    // chubby cheeks
    { g: P.sphere, c: B_LIGHT, p: [0.17, -0.075, 0.09], s: [0.15, 0.125, 0.14] },
    { g: P.sphere, c: B_LIGHT, p: [-0.17, -0.075, 0.09], s: [0.15, 0.125, 0.14] },
    // cream muzzle + chin
    { g: P.ball, c: B_CREAM, p: [0.055, -0.085, 0.2], s: [0.075, 0.06, 0.07] },
    { g: P.ball, c: B_CREAM, p: [-0.055, -0.085, 0.2], s: [0.075, 0.06, 0.07] },
    { g: P.ball, c: B_CREAM, p: [0, -0.135, 0.17], s: [0.06, 0.04, 0.05] },
    // pink nose
    { g: P.ball, c: B_PINK, p: [0, -0.048, 0.262], s: [0.032, 0.022, 0.02] },
    // eyes (the half-lidded look comes from the animated lids)
    { g: P.ball, c: B_EYE, p: [0.105, 0.035, 0.2], s: 0.05 },
    { g: P.ball, c: B_EYE, p: [-0.105, 0.035, 0.2], s: 0.05 },
    { g: P.ball, c: DARK, p: [0.105, 0.03, 0.224], s: [0.03, 0.036, 0.026] },
    { g: P.ball, c: DARK, p: [-0.105, 0.03, 0.224], s: [0.03, 0.036, 0.026] },
    // forehead "M"
    { g: P.ball, c: B_STRIPE, p: [0, 0.2, 0.155], s: [0.016, 0.06, 0.02], r: [-0.9, 0, 0] },
    { g: P.ball, c: B_STRIPE, p: [0.075, 0.185, 0.155], s: [0.016, 0.055, 0.02], r: [-0.9, 0, -0.4] },
    { g: P.ball, c: B_STRIPE, p: [-0.075, 0.185, 0.155], s: [0.016, 0.055, 0.02], r: [-0.9, 0, 0.4] },
    // cheek stripes
    { g: P.ball, c: B_STRIPE, p: [0.265, 0.02, 0.07], s: [0.05, 0.014, 0.03], r: [0, -0.5, 0.25] },
    { g: P.ball, c: B_STRIPE, p: [-0.265, 0.02, 0.07], s: [0.05, 0.014, 0.03], r: [0, 0.5, -0.25] }
  ];
  // whiskers
  for (const side of [1, -1]) {
    for (const tilt of [0.12, -0.14]) {
      head.push({
        g: P.rod,
        c: WHITE,
        p: [side * 0.22, -0.085 + tilt * 0.12, 0.17],
        s: [0.004, 0.24, 0.004],
        r: [0, side * -0.3, Math.PI / 2 + side * tilt]
      });
    }
  }

  // --- cheek / crown tufts (relative to head centre; revealed by setFluff) ---
  const headTufts = [];
  const headTuftDirs = [
    [1, -0.25, 0.15], [-1, -0.25, 0.15],
    [0.85, -0.55, 0.1], [-0.85, -0.55, 0.1],
    [1, 0.1, 0], [-1, 0.1, 0],
    [0, 1, 0.15], [0.2, 1, 0], [-0.2, 1, 0]
  ];
  for (const d of headTuftDirs) {
    headTufts.push(tuftPart(P, d, 0.33, H.b, H.c, 0.12, 0.05, B_LIGHT, P.tuft, 0));
  }

  // --- ears (relative to the ear root) ---
  const ear = [
    { g: P.cone, c: B_BASE, p: [0, 0.07, 0], s: [0.1, 0.17, 0.07] },
    { g: P.cone, c: B_PINK, p: [0, 0.062, 0.026], s: [0.065, 0.12, 0.04] }
  ];

  // --- eyelid: a dome that rotates down over the eye ---
  const lid = [{ g: P.dome, c: B_BASE, s: 0.058 }];

  // --- legs (relative to the hip; the foot bottom is 0.22 below) ---
  const cap = new THREE.CapsuleGeometry(0.11, 0.1, 4, 10);
  const leg = [
    { g: cap, c: B_BASE, p: [0, -0.06, 0] },
    { g: P.ball, c: B_CREAM, p: [0, -0.166, 0.05], s: [0.12, 0.054, 0.15] }
  ];

  // --- tail segments (relative to the segment root, pointing +Y) ---
  const tailLen = 0.12;
  const tcap = new THREE.CapsuleGeometry(0.095, tailLen, 4, 10);
  const tailSeg = [
    { g: tcap, c: B_BASE, p: [0, tailLen / 2, 0] },
    { g: P.ring, c: B_STRIPE, p: [0, tailLen / 2, 0], s: 0.088, r: [Math.PI / 2, 0, 0] }
  ];
  const tailTip = [{ g: tcap, c: B_STRIPE, p: [0, tailLen / 2, 0], s: [0.92, 1, 0.92] }];

  const legGeo = bake(leg);
  const segGeo = bake(tailSeg);
  const tipGeo = bake(tailTip);
  cap.dispose();
  tcap.dispose();

  _barnabyGeo = {
    body: bake(body),
    bodyTufts: bake(bodyTufts),
    head: bake(head),
    headTufts: bake(headTufts),
    ear: bake(ear),
    lid: bake(lid),
    legs: [legGeo, legGeo, legGeo, legGeo],
    tail: [segGeo, segGeo, segGeo, segGeo, tipGeo]
  };
  return _barnabyGeo;
}

// ---------------------------------------------------------------------------------------------
// Jessie geometry
// ---------------------------------------------------------------------------------------------

function jessieGeometry() {
  if (_jessieGeo) return _jessieGeo;
  const P = prims();

  // --- body (relative to the girth pivot at the bottom of the body) ---
  const body = [
    { g: P.sphere, c: J_BASE, p: [0, 0.1, -0.02], s: [0.105, 0.1, 0.2] },
    // darker saddle along the back
    { g: P.sphere, c: J_DARK, p: [0, 0.132, -0.04], s: [0.078, 0.075, 0.17] },
    // pale chest
    { g: P.sphere, c: J_CHEST, p: [0, 0.085, 0.1], s: [0.082, 0.085, 0.1] }
  ];

  // --- head (relative to the head centre) ---
  const head = [
    { g: P.sphere, c: J_BASE, s: [0.14, 0.123, 0.125] },
    { g: P.ball, c: J_BASE, p: [0.085, -0.045, 0.05], s: [0.07, 0.055, 0.07] },
    { g: P.ball, c: J_BASE, p: [-0.085, -0.045, 0.05], s: [0.07, 0.055, 0.07] },
    // pale muzzle
    { g: P.ball, c: J_CHEST, p: [0, -0.052, 0.1], s: [0.05, 0.034, 0.04] },
    // tiny pale-pink nose
    { g: P.ball, c: J_PINK, p: [0, -0.036, 0.137], s: [0.012, 0.009, 0.008] },
    // darker forehead blaze
    { g: P.ball, c: J_DARK, p: [0, 0.095, 0.07], s: [0.03, 0.035, 0.02], r: [-0.8, 0, 0] },
    // huge anxious eyes: pale iris, pupil, highlight
    { g: P.sphere, c: J_EYE, p: [0.06, 0.012, 0.085], s: 0.043 },
    { g: P.sphere, c: J_EYE, p: [-0.06, 0.012, 0.085], s: 0.043 },
    { g: P.ball, c: DARK, p: [0.06, 0.01, 0.105], s: [0.024, 0.029, 0.025] },
    { g: P.ball, c: DARK, p: [-0.06, 0.01, 0.105], s: [0.024, 0.029, 0.025] },
    { g: P.ball, c: WHITE, p: [0.071, 0.025, 0.122], s: 0.009 },
    { g: P.ball, c: WHITE, p: [-0.049, 0.025, 0.122], s: 0.009 }
  ];
  for (const side of [1, -1]) {
    for (const tilt of [0.14, -0.16]) {
      head.push({
        g: P.rod,
        c: WHITE,
        p: [side * 0.125, -0.048 + tilt * 0.07, 0.075],
        s: [0.002, 0.17, 0.002],
        r: [0, side * -0.3, Math.PI / 2 + side * tilt]
      });
    }
  }

  // --- big ears ---
  const ear = [
    { g: P.cone, c: J_DARK, p: [0, 0.05, 0], s: [0.058, 0.115, 0.035] },
    { g: P.cone, c: J_PINK, p: [0, 0.046, 0.014], s: [0.038, 0.085, 0.02] }
  ];

  const lid = [{ g: P.dome, c: J_BASE, s: 0.0475 }];

  // --- legs (relative to the hip; foot bottom is 0.16 below) ---
  const cap = new THREE.CapsuleGeometry(0.026, 0.09, 3, 8);
  const leg = [
    { g: cap, c: J_BASE, p: [0, -0.075, 0] },
    { g: P.ball, c: J_CHEST, p: [0, -0.143, 0.012], s: [0.032, 0.017, 0.042] }
  ];
  // front-left leg wears the (imaginary, faint) wristwatch
  const watchLeg = leg.concat([
    { g: P.ring, c: J_WATCH, p: [0, -0.105, 0], s: 0.029, r: [Math.PI / 2, 0, 0] },
    { g: P.ball, c: 0xf1ebff, p: [0.012, -0.105, 0.03], s: [0.017, 0.017, 0.008], r: [0, 0.4, 0] }
  ]);

  // --- thin whippy tail ---
  const tailLen = 0.07;
  const tcap = new THREE.CapsuleGeometry(0.018, tailLen, 3, 7);
  const tailSeg = [{ g: tcap, c: J_BASE, p: [0, tailLen / 2, 0] }];
  const tailThin = [{ g: tcap, c: J_BASE, p: [0, tailLen / 2, 0], s: [0.82, 1, 0.82] }];
  const tailTip = [{ g: tcap, c: J_DARK, p: [0, tailLen / 2, 0], s: [0.66, 1, 0.66] }];

  const legGeo = bake(leg);
  const watchGeo = bake(watchLeg);
  const segGeo = bake(tailSeg);
  const thinGeo = bake(tailThin);
  const tipGeo = bake(tailTip);
  cap.dispose();
  tcap.dispose();

  _jessieGeo = {
    body: bake(body),
    head: bake(head),
    ear: bake(ear),
    lid: bake(lid),
    legs: [watchGeo, legGeo, legGeo, legGeo], // FL (+X) carries the watch
    tail: [segGeo, segGeo, segGeo, thinGeo, thinGeo, tipGeo]
  };
  return _jessieGeo;
}

// ---------------------------------------------------------------------------------------------
// Rig assembly (shared by both cats)
// ---------------------------------------------------------------------------------------------
//
// group                      root: never animated here
//  └ rig                     pivot at body centre: bob, pitch, roll, purr jitter
//     └ core                 offset back down so children are authored in feet-origin space
//        ├ girth             pivot at belly bottom: breathing, belly jiggle, fluff
//        │   ├ body mesh
//        │   └ body tufts
//        ├ head              pivot at neck
//        │   ├ head mesh, head tufts, ears[2], lids[2]
//        ├ legs[4]           pivots at hips, order FL, FR, BL, BR  (cat's left is +X)
//        └ tailBase → seg → seg → ...

function assemble(layout, geo, material, castShadow) {
  const group = new THREE.Group();
  const rig = new THREE.Group();
  const core = new THREE.Group();
  rig.position.y = layout.cy;
  core.position.y = -layout.cy;
  group.add(rig);
  rig.add(core);

  function mesh(geometry, parent) {
    const m = new THREE.Mesh(geometry, material);
    m.castShadow = castShadow;
    m.receiveShadow = false;
    parent.add(m);
    return m;
  }

  // body
  const girth = new THREE.Group();
  girth.position.y = layout.girthY;
  core.add(girth);
  mesh(geo.body, girth);
  let bodyTufts = null;
  if (geo.bodyTufts) {
    bodyTufts = mesh(geo.bodyTufts, girth);
    bodyTufts.position.fromArray(layout.bodyCentre);
    bodyTufts.visible = false;
  }

  // head
  const head = new THREE.Group();
  head.position.fromArray(layout.neck);
  core.add(head);
  const skull = new THREE.Group();
  skull.position.fromArray(layout.headOffset);
  head.add(skull);
  mesh(geo.head, skull);
  let headTufts = null;
  if (geo.headTufts) {
    headTufts = mesh(geo.headTufts, skull);
    headTufts.visible = false;
  }
  const ears = [];
  const lids = [];
  for (const side of [1, -1]) {
    const ear = mesh(geo.ear, skull);
    ear.position.set(side * layout.ear[0], layout.ear[1], layout.ear[2]);
    ears.push(ear);
    const lid = mesh(geo.lid, skull);
    lid.position.set(side * layout.eye[0], layout.eye[1], layout.eye[2]);
    lids.push(lid);
  }

  // legs: FL, FR, BL, BR
  const legs = [];
  for (let i = 0; i < 4; i++) {
    const hip = i < 2 ? layout.frontHip : layout.backHip;
    const side = i % 2 === 0 ? 1 : -1;
    const leg = mesh(geo.legs[i], core);
    leg.position.set(side * hip[0], hip[1], hip[2]);
    legs.push(leg);
  }

  // tail chain
  const tailBase = new THREE.Group();
  tailBase.position.fromArray(layout.tail);
  core.add(tailBase);
  const tail = [];
  let parent = tailBase;
  for (let i = 0; i < geo.tail.length; i++) {
    const seg = mesh(geo.tail[i], parent);
    if (i > 0) seg.position.y = layout.tailLen;
    tail.push(seg);
    parent = seg;
  }

  return { group, rig, core, girth, bodyTufts, head, skull, headTufts, ears, lids, legs, tailBase, tail };
}

// ---------------------------------------------------------------------------------------------
// Animation
// ---------------------------------------------------------------------------------------------
//
// Every action is a "pose": a flat set of numeric channels. Each frame the current channel values
// ease toward the active pose (so actions blend, never snap) and the procedural oscillators
// (walk cycle, breathing, tail sway, purr jitter ...) are layered on top, weighted by channels.

const CHANNELS = [
  'rigY', 'pitch', 'roll',                       // body: offset, pitch UP (rad), roll
  'headPitch', 'headYaw', 'headRoll', 'headY', 'headZ', // head: pitch DOWN, yaw toward cat's left
  'fSwing', 'bSwing', 'fSplay', 'bSplay', 'fLen', 'bLen', // legs: forward swing, outward splay, length
  'tailBase', 'tailCurl', 'tailSide', 'swayAmp', 'swaySpd',
  'eye',                                         // 0 wide open .. 1 shut
  'earBack',
  'breath', 'breathSpd',
  'walk', 'air', 'jit', 'flail', 'paddle', 'eat', 'watch'
];

function makePoses(base, table) {
  const poses = {};
  const full = {};
  for (const ch of CHANNELS) full[ch] = 0;
  Object.assign(full, base);
  for (const name of Object.keys(table)) {
    poses[name] = Object.assign({}, full, table[name]);
  }
  poses.idle = poses.idle || Object.assign({}, full);
  return poses;
}

function clamp(v, lo, hi) {
  return v < lo ? lo : (v > hi ? hi : v);
}

function smoothstep(a, b, x) {
  const u = clamp((x - a) / (b - a), 0, 1);
  return u * u * (3 - 2 * u);
}

function finite(v, fallback) {
  return typeof v === 'number' && isFinite(v) ? v : fallback;
}

// A short 0..1..0 pulse of length `len` every `period` seconds.
function pulse(t, period, len, offset) {
  let p = (t + offset) % period;
  if (p < 0) p += period;
  return p < len ? Math.sin((p / len) * Math.PI) : 0;
}

function makeAnimator(nodes, layout, poses, tune, ghostMaterial) {
  const P = Object.assign({}, poses.idle); // current, smoothed channel values
  const neck = layout.neck;
  let speed = 0;
  let walkPhase = 0;
  let breathPhase = 0;
  let swayPhase = 0;
  let clock = 0;
  let fluff = 0;
  let fluffTarget = 0;
  let started = false;

  function applyFluff() {
    const f = fluff;
    if (nodes.bodyTufts) {
      nodes.bodyTufts.visible = f > 0.02;
      nodes.bodyTufts.scale.setScalar(0.78 + 0.22 * f);
    }
    if (nodes.headTufts) {
      nodes.headTufts.visible = f > 0.02;
      nodes.headTufts.scale.setScalar(0.8 + 0.2 * f);
    }
  }

  function update(dt, state) {
    dt = clamp(finite(dt, 0), 0, 0.1);
    const s = state || {};
    const target = poses[s.action] || poses.idle;
    clock += dt;
    const t = finite(s.t, clock);
    const vy = finite(s.vy, 0);
    const k = 1 - Math.exp(-tune.rate * dt);

    for (let i = 0; i < CHANNELS.length; i++) {
      const ch = CHANNELS[i];
      P[ch] += (target[ch] - P[ch]) * k;
    }
    speed += (clamp(finite(s.speed, 0), 0, 1) - speed) * k;
    if (!started || Math.abs(fluffTarget - fluff) > 0.0005) {
      fluff = started ? fluff + (fluffTarget - fluff) * (1 - Math.exp(-4 * dt)) : fluffTarget;
      applyFluff();
    }
    started = true;

    walkPhase += dt * (tune.stepBase + tune.stepSpeed * speed);
    breathPhase += dt * P.breathSpd;
    swayPhase += dt * P.swaySpd;
    if (walkPhase > 1e4) walkPhase -= Math.PI * 2 * 1000;

    const walkW = P.walk * speed;
    const sinW = Math.sin(walkPhase);
    const lift = P.watch * smoothWatch(t);
    const jit = P.jit;

    // ---- body rig ----
    const rig = nodes.rig;
    rig.position.x = jit * 0.012 * Math.sin(t * 83);
    rig.position.y = layout.cy + P.rigY +
      walkW * tune.bob * Math.abs(sinW) +
      jit * 0.008 * Math.sin(t * 97 + 1.3);
    rig.position.z = jit * 0.008 * Math.sin(t * 71 + 0.4);
    const airPitch = clamp(vy * tune.vyPitch, -0.25, 0.25) * P.air;
    rig.rotation.x = -(P.pitch + airPitch) + P.eat * 0.03 * Math.sin(t * 10);
    rig.rotation.y = walkW * tune.waddleYaw * Math.cos(walkPhase);
    rig.rotation.z = P.roll +
      walkW * tune.waddle * sinW +
      jit * 0.022 * Math.sin(t * 67) +
      P.flail * 0.3 * Math.sin(t * 9);

    // ---- girth: breathing, belly jiggle, fluff ----
    const br = P.breath * tune.breathAmp * Math.sin(breathPhase);
    const jig = walkW * tune.jiggle * Math.sin(walkPhase * 2 + 0.6) + jit * 0.012 * Math.sin(t * 59);
    nodes.girth.scale.set(
      (1 + 0.22 * fluff) * (1 + br + jig),
      (1 + 0.16 * fluff) * (1 + br * 0.6 - jig),
      (1 + 0.07 * fluff) * (1 + br * 0.4)
    );

    // ---- head ----
    const head = nodes.head;
    const eatBob = P.eat * Math.sin(t * 10);
    head.position.set(
      neck[0],
      neck[1] + P.headY + 0.05 * fluff * tune.fluffHead +
        walkW * tune.headBob * Math.sin(walkPhase * 2 + 1) + eatBob * tune.eatBob + br * tune.headBreath,
      neck[2] + P.headZ + 0.03 * fluff * tune.fluffHead
    );
    head.rotation.x = P.headPitch + eatBob * 0.22 + lift * (0.5 + 0.07 * Math.sin(t * 11));
    head.rotation.y = P.headYaw + lift * 0.42 +
      (1 - P.eye) * P.breath * 0.07 * Math.sin(t * 0.43 + 1) +
      walkW * tune.headSway * Math.cos(walkPhase);
    head.rotation.z = P.headRoll - lift * 0.12 + P.flail * 0.2 * Math.sin(t * 13);

    // ---- eyes ----
    const blink = pulse(t, tune.blinkEvery, 0.14, 0.7);
    const close = Math.max(P.eye, blink);
    const lidRot = -1.0 + close * 2.5;
    nodes.lids[0].rotation.x = lidRot;
    nodes.lids[1].rotation.x = lidRot;

    // ---- ears (index 0 = cat's left, +X) ----
    const flickL = pulse(t, 4.7, 0.22, 1.3);
    const flickR = pulse(t, 6.3, 0.22, 3.1);
    const earJit = jit * 0.05 * Math.sin(t * 61);
    nodes.ears[0].rotation.set(-P.earBack * 0.7 - flickL * 0.25, 0, -tune.earTilt - P.earBack * 0.35 - flickL * 0.35 + earJit);
    nodes.ears[1].rotation.set(-P.earBack * 0.7 - flickR * 0.25, 0, tune.earTilt + P.earBack * 0.35 + flickR * 0.35 + earJit);

    // ---- legs: FL, FR, BL, BR ----
    for (let i = 0; i < 4; i++) {
      const front = i < 2;
      const side = i % 2 === 0 ? 1 : -1;
      const diag = (i === 0 || i === 3) ? 0 : Math.PI;
      let swing = front ? P.fSwing : P.bSwing;
      let splay = front ? P.fSplay : P.bSplay;
      let len = front ? P.fLen : P.bLen;

      // walk cycle (diagonal pairs)
      swing += walkW * tune.stride * Math.sin(walkPhase + diag);
      len *= 1 - walkW * tune.stepLift * Math.max(0, Math.cos(walkPhase + diag));
      // wall-scramble paddling
      const pad = t * 24 + diag;
      swing += P.paddle * 0.9 * Math.sin(pad);
      len *= 1 - P.paddle * 0.22 * Math.max(0, Math.cos(pad));
      // mid-air flailing: every limb circles on its own
      const fl = t * 15 + i * 1.7;
      swing += P.flail * 0.6 * Math.sin(fl);
      splay += P.flail * 0.35 * Math.cos(fl);
      // checking the wristwatch (front-left paw)
      if (i === 0) {
        swing += lift * 1.45;
        splay -= lift * 0.3;
      }

      const leg = nodes.legs[i];
      leg.rotation.x = -swing;
      leg.rotation.z = side * splay;
      leg.scale.y = Math.max(0.05, len);
    }

    // ---- tail ----
    nodes.tailBase.rotation.x = P.tailBase + jit * 0.04 * Math.sin(t * 53);
    nodes.tailBase.rotation.z = P.swayAmp * tune.swayBase * Math.sin(swayPhase);
    const tail = nodes.tail;
    for (let i = 0; i < tail.length; i++) {
      tail[i].rotation.x = i === 0 ? 0 : P.tailCurl;
      tail[i].rotation.z = P.tailSide +
        P.swayAmp * tune.swaySeg * Math.sin(swayPhase - (i + 1) * 0.7) +
        P.flail * 0.3 * Math.sin(t * 17 + i);
    }

    // ---- ghost shimmer ----
    if (ghostMaterial) {
      ghostMaterial.opacity = GHOST_OPACITY + 0.07 * Math.sin(t * 6.5) + 0.03 * Math.sin(t * 17.3);
    }
  }

  // Paw comes up, hovers while she stares at the watch, drops again. Repeats.
  function smoothWatch(t) {
    const period = 2.3;
    let u = (t % period) / period;
    if (u < 0) u += 1;
    return smoothstep(0.04, 0.2, u) * (1 - smoothstep(0.66, 0.82, u));
  }

  function setFluff(f) {
    fluffTarget = clamp(finite(f, 0), 0, 1);
    if (!started) {
      fluff = fluffTarget;
      applyFluff();
      nodes.girth.scale.set(1 + 0.22 * fluff, 1 + 0.16 * fluff, 1 + 0.07 * fluff);
    }
  }

  return { update, setFluff };
}

// ---------------------------------------------------------------------------------------------
// Barnaby
// ---------------------------------------------------------------------------------------------

const BARNABY_LAYOUT = {
  cy: 0.45,
  girthY: 0.08,
  bodyCentre: BARNABY_BODY.centre,
  neck: [0, 0.62, 0.55],
  headOffset: [0, 0.08, 0.13],
  ear: [0.165, 0.185, 0],
  eye: [0.105, 0.035, 0.2],
  frontHip: [0.33, 0.22, 0.38],
  backHip: [0.35, 0.22, -0.45],
  tail: [0, 0.45, -0.72],
  tailLen: 0.12
};

const BARNABY_TUNE = {
  rate: 10,
  stepBase: 4.5, stepSpeed: 6.5,
  stride: 0.6, stepLift: 0.22,
  bob: 0.06, waddle: 0.11, waddleYaw: 0.06,
  jiggle: 0.035, breathAmp: 0.014,
  headBob: 0.012, headSway: 0.05, headBreath: 0.25, eatBob: 0.035,
  vyPitch: 0.03,
  swayBase: 0.12, swaySeg: 0.16,
  earTilt: 0.3, blinkEvery: 5.3,
  fluffHead: 1
};

const BARNABY_BASE = {
  fLen: 1, bLen: 1,
  tailBase: -0.8, tailCurl: 0.3, swayAmp: 0.6, swaySpd: 1.3,
  eye: 0.4, breath: 1, breathSpd: 2
};

const BARNABY_POSES = makePoses(BARNABY_BASE, {
  idle: {},
  watch: {},
  walk: { walk: 1, tailBase: -0.6, tailCurl: 0.2, swayAmp: 0.8, swaySpd: 3.2 },
  scramble: { walk: 1, pitch: 0.25, rigY: 0.06, tailBase: -0.6, tailCurl: 0.2, swaySpd: 5, eye: 0.15 },
  jump: {
    fSwing: 0.7, bSwing: -0.7, pitch: 0.2, air: 1,
    tailBase: -0.3, tailCurl: 0.1, eye: 0.2, earBack: 0.4, breath: 0
  },
  fall: {
    fSwing: 0.4, bSwing: -0.4, fSplay: 0.35, bSplay: 0.35, pitch: -0.1, air: 1,
    tailBase: -0.2, tailCurl: 0.05, eye: 0.1, earBack: 0.8, breath: 0
  },
  launched: {
    fSwing: 0.4, bSwing: -0.4, fSplay: 0.7, bSplay: 0.7, air: 1, flail: 0.6,
    tailBase: -0.3, tailCurl: 0.05, swayAmp: 1.5, swaySpd: 14, eye: 0.02, earBack: 1, breath: 0
  },
  slam: {
    fSwing: 1.2, bSwing: -1.2, fSplay: 0.9, bSplay: 0.9, rigY: -0.02, pitch: -0.05,
    tailBase: -0.1, tailCurl: 0, swayAmp: 0.2, eye: 0.03, earBack: 1, breath: 0
  },
  loaf: {
    rigY: -0.05, fLen: 0.35, bLen: 0.35, fSwing: 0.3, bSwing: 0.3,
    headY: -0.05, headZ: -0.06,
    tailBase: -2.2, tailCurl: 0, tailSide: 0.55, swayAmp: 0,
    eye: 1, breath: 1.5, breathSpd: 1.5
  },
  purr: {
    rigY: 0.012, jit: 1, eye: 1, earBack: 0.2,
    tailBase: -0.5, tailCurl: 0.15, swayAmp: 0.3, swaySpd: 2, breath: 1.4, breathSpd: 6
  },
  nap: {
    rigY: -0.005, roll: 0.14, fLen: 0.2, bLen: 0.2, fSwing: 0.3, bSwing: 0.3,
    headPitch: 0.55, headYaw: 0.5, headRoll: 0.12, headY: -0.1, headZ: -0.04,
    tailBase: -2.2, tailCurl: 0, tailSide: 0.55, swayAmp: 0,
    eye: 1, breath: 2.2, breathSpd: 1.2
  },
  eat: {
    pitch: -0.1, fLen: 0.8, headPitch: 0.6, headY: -0.08, eat: 1,
    tailBase: -0.25, tailCurl: 0.1, swayAmp: 1.4, swaySpd: 5, eye: 0.7
  },
  sit: {
    pitch: 0.18, rigY: 0.03, fSwing: -0.18, fLen: 1.45, bSwing: 1.0, bLen: 0.8,
    headPitch: 0.15, tailBase: -1.4, tailCurl: 0, tailSide: 0.4, swayAmp: 0.4
  }
});

export function createBarnaby() {
  const nodes = assemble(BARNABY_LAYOUT, barnabyGeometry(), toonMaterial(), true);
  nodes.group.name = 'Barnaby';
  const anim = makeAnimator(nodes, BARNABY_LAYOUT, BARNABY_POSES, BARNABY_TUNE, null);
  anim.update(0, { action: 'idle', speed: 0, t: 0, vy: 0 });
  return { group: nodes.group, update: anim.update, setFluff: anim.setFluff };
}

// ---------------------------------------------------------------------------------------------
// Jessie
// ---------------------------------------------------------------------------------------------

const JESSIE_LAYOUT = {
  cy: 0.22,
  girthY: 0.12,
  bodyCentre: [0, 0.1, -0.02],
  neck: [0, 0.3, 0.15],
  headOffset: [0, 0.07, 0.05],
  ear: [0.078, 0.082, -0.005],
  eye: [0.06, 0.012, 0.085],
  frontHip: [0.065, 0.16, 0.11],
  backHip: [0.065, 0.16, -0.15],
  tail: [0, 0.27, -0.2],
  tailLen: 0.07
};

const JESSIE_TUNE = {
  rate: 16,
  stepBase: 11, stepSpeed: 11,
  stride: 0.85, stepLift: 0.3,
  bob: 0.02, waddle: 0.03, waddleYaw: 0.04,
  jiggle: 0.0, breathAmp: 0.02,
  headBob: 0.014, headSway: 0.06, headBreath: 0.1, eatBob: 0.015,
  vyPitch: 0.04,
  swayBase: 0.1, swaySeg: 0.2,
  earTilt: 0.32, blinkEvery: 3.1,
  fluffHead: 0
};

const JESSIE_BASE = {
  fLen: 1, bLen: 1,
  tailBase: -1.15, tailCurl: 0.13, swayAmp: 0.6, swaySpd: 2.2,
  eye: 0.05, breath: 1, breathSpd: 3.2
};

const JESSIE_SIT = {
  pitch: 0.6, rigY: -0.04, fSwing: -0.6, fLen: 1.2, bSwing: 0.7, bLen: 0.5,
  headPitch: 0.5, tailBase: -0.9, tailCurl: 0, tailSide: 0.35, swayAmp: 0.4
};

const JESSIE_FALL = {
  fSwing: 0.5, bSwing: -0.5, fSplay: 0.3, bSplay: 0.3, pitch: -0.2, air: 1,
  tailBase: -0.1, tailCurl: 0.03, eye: 0, earBack: 1, breath: 0
};

const JESSIE_POSES = makePoses(JESSIE_BASE, {
  idle: {},
  walk: { walk: 1, tailBase: -0.9, tailCurl: 0.12, swayAmp: 0.5, swaySpd: 9 },
  jump: {
    fSwing: 0.9, bSwing: -0.9, pitch: 0.3, air: 1,
    tailBase: -0.2, tailCurl: 0.04, eye: 0, earBack: 0.5, breath: 0
  },
  fall: JESSIE_FALL,
  slam: JESSIE_FALL,
  launched: {
    fSwing: 0.4, bSwing: -0.4, fSplay: 1.0, bSplay: 1.0, air: 1, flail: 1,
    tailBase: -1.3, tailCurl: 0, swayAmp: 1.6, swaySpd: 20, eye: 0, earBack: 1, breath: 0
  },
  sit: JESSIE_SIT,
  loaf: JESSIE_SIT,
  watch: Object.assign({}, JESSIE_SIT, { watch: 1, tailSide: 0, swayAmp: 1.5, swaySpd: 10 }),
  purr: { jit: 0.35, eye: 1, breath: 1.3, breathSpd: 7 },
  nap: {
    rigY: -0.083, roll: 0.2, fLen: 0.4, bLen: 0.4, fSwing: 0.3, bSwing: 0.3,
    headPitch: 0.5, headYaw: 0.7, headY: -0.05, headZ: -0.02,
    tailBase: -1.5, tailCurl: 0, tailSide: 0.5, swayAmp: 0,
    eye: 1, breath: 2, breathSpd: 1.6
  },
  eat: {
    pitch: -0.15, fLen: 0.85, headPitch: 0.6, headY: -0.03, eat: 1,
    tailBase: -0.15, tailCurl: 0.04, swayAmp: 1.2, swaySpd: 7, eye: 0.5
  },
  scramble: {
    pitch: 1.22, rigY: 0.06, paddle: 1, headPitch: 0.95,
    tailBase: -0.4, tailCurl: 0, swayAmp: 1, swaySpd: 12, eye: 0, earBack: 0.3, breath: 0
  }
});

export function createJessie(opts = {}) {
  const ghost = !!(opts && opts.ghost);
  let material;
  if (ghost) {
    material = new THREE.MeshBasicMaterial({
      color: GHOST_COLOR,
      transparent: true,
      opacity: GHOST_OPACITY,
      depthWrite: false
    });
  } else {
    material = toonMaterial();
  }
  const nodes = assemble(JESSIE_LAYOUT, jessieGeometry(), material, !ghost);
  nodes.group.name = ghost ? 'JessieGhost' : 'Jessie';
  const anim = makeAnimator(nodes, JESSIE_LAYOUT, JESSIE_POSES, JESSIE_TUNE, ghost ? material : null);
  anim.update(0, { action: 'idle', speed: 0, t: 0, vy: 0 });
  return { group: nodes.group, update: anim.update };
}
