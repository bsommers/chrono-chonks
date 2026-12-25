// level.js — the three rooms, their props, and every puzzle rule.
// The engine (game.js) owns cats, physics, camera and UI; this file owns the world.
import * as THREE from 'three';
import { painted, toon, scaleBoxUVs, makeSign, beamTexture, rng } from './paint.js';

export const ROOMS = [
  { name: 'The Sunbeam Carpet Canyon', base: 0, mood: 'room1' },
  { name: 'The Countertop Archipelago', base: 12, mood: 'room2' },
  { name: 'The Grandfather Clockwork Canopy', base: 24, mood: 'room3' },
];

export const START = {
  barnaby: { x: -15.9, y: 0, z: 0.2 },
  jessie: { x: -14.9, y: 0, z: 2.6 },
};

const smooth = (k) => {
  const c = Math.min(1, Math.max(0, k));
  return c * c * (3 - 2 * c);
};

export function buildLevel(G) {
  const scene = G.scene;
  const audio = G.audio;
  const rand = rng(1234);

  const L = {
    // Puzzle progress. Everything the walkthrough test asserts on lives here.
    P: {
      tileBroken: false, plate1: false, gate1Locked: false, cushionDown: false, lift1Powered: false,
      pawDown: false, latched: false, hasKey: false, keyDropped: false, lift2Powered: false,
      gate3Open: false, heavyPlate: false, dinnerOpen: false,
    },
    interactables: [], pickups: [], signs: [], sunPatches: [], catapults: [], quakeTargets: [],
    gates: [], lifts: [], shards: [], fallers: [], spinners: [], leverArms: [],
    totals: { sun: 0, sec: 0 },
  };
  const P = L.P;

  // ------------------------------------------------------------------ helpers
  function registerSolid(x0, x1, y0, y1, z0, z1, mesh, o = {}) {
    const s = { x0, x1, y0, y1, z0, z1, mesh, enabled: true, dx: 0, dy: 0, dz: 0, only: o.only || null, safe: !!o.safe, mover: !!o.mover };
    G.solids.push(s);
    return s;
  }

  // A painted box. Solid by default; { solid:false } returns just the mesh.
  function box(x0, x1, y0, y1, z0, z1, material, o = {}) {
    const w = x1 - x0, h = y1 - y0, d = z1 - z0;
    const geometry = new THREE.BoxGeometry(w, h, d);
    if (material.userData.uvScale) scaleBoxUVs(geometry, w, h, d, material.userData.uvScale);
    const mesh = new THREE.Mesh(geometry, material);
    mesh.position.set((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2);
    mesh.castShadow = !!o.cast;
    mesh.receiveShadow = o.receive !== false;
    (o.parent || scene).add(mesh);
    if (o.solid === false) return mesh;
    return registerSolid(x0, x1, y0, y1, z0, z1, mesh, o);
  }

  function invisible(x0, x1, y0, y1, z0, z1, o = {}) {
    return registerSolid(x0, x1, y0, y1, z0, z1, null, o);
  }

  // Move a mover so its min corner is at (x0,y0,z0); records the delta so riders are carried.
  function moveSolid(s, x0, y0, z0) {
    const dx = x0 - s.x0, dy = y0 - s.y0, dz = z0 - s.z0;
    s.dx = dx; s.dy = dy; s.dz = dz;
    s.x0 += dx; s.x1 += dx; s.y0 += dy; s.y1 += dy; s.z0 += dz; s.z1 += dz;
    if (s.mesh) { s.mesh.position.x += dx; s.mesh.position.y += dy; s.mesh.position.z += dz; }
  }

  function prop(geometry, material, x, y, z, o = {}) {
    const mesh = new THREE.Mesh(geometry, material);
    mesh.position.set(x, y, z);
    mesh.castShadow = o.cast !== false;
    mesh.receiveShadow = !!o.receive;
    if (o.scale) mesh.scale.set(o.scale[0], o.scale[1], o.scale[2]);
    if (o.rot) mesh.rotation.set(o.rot[0], o.rot[1], o.rot[2]);
    (o.parent || scene).add(mesh);
    return mesh;
  }

  const inBox = (cat, z) => cat.x > z.x0 && cat.x < z.x1 && cat.z > z.z0 && cat.z < z.z1;
  const near = (cat, x, z, r) => Math.hypot(cat.x - x, cat.z - z) < r;

  function sign(text, x, y, z, when, opts) {
    const sprite = makeSign(text, opts);
    sprite.position.set(x, y, z);
    sprite.material.opacity = 0;
    scene.add(sprite);
    L.signs.push({ sprite, when: when || (() => true), x, y, z });
  }

  // ---------------------------------------------------------------- materials
  const M = {
    carpet: painted('#b9584a', { pattern: 'rug', accent: '#f3c98b', seed: 3, scale: 6 }),
    rugStack: painted('#5f8f86', { pattern: 'stripes', count: 6, seed: 5, scale: 3 }),
    wallpaper: painted('#f2d7a6', { pattern: 'stripes', count: 6, seed: 9, scale: 5, variance: 0.06 }),
    kitchenWall: painted('#cfe3dc', { pattern: 'tiles', count: 4, seed: 11, scale: 4 }),
    atticWall: painted('#8a6a73', { pattern: 'planks', count: 4, seed: 13, scale: 6 }),
    frame: painted('#7a4f3a', { seed: 15, scale: 5 }),
    wood: painted('#b57b4a', { pattern: 'planks', count: 5, seed: 17, scale: 4 }),
    darkWood: painted('#7d5237', { pattern: 'planks', count: 4, seed: 19, scale: 4 }),
    counter: painted('#f1e4cf', { seed: 21, scale: 6, variance: 0.07 }),
    steel: painted('#9fb2bd', { seed: 23, scale: 6 }),
    board: painted('#d8a565', { pattern: 'planks', count: 6, seed: 25, scale: 4 }),
    sponge: painted('#f3d34a', { seed: 27, scale: 2, variance: 0.14 }),
    soap: painted('#f3b6c8', { seed: 29, scale: 3 }),
    brass: toon('#e0a83c'),
    brassDark: toon('#a87424'),
    cream: toon('#fff3d6'),
    red: toon('#d9534f'),
    lavender: toon('#b9a6e8', { emissive: '#5b4a9c', emissiveIntensity: 0.4 }),
    leaf: toon('#5fa867'),
    leafDark: toon('#3f8457'),
    pot: toon('#c8744a'),
    rope: toon('#c9a26b'),
    tile: painted('#e8c9a8', { pattern: 'tiles', count: 2, seed: 31, scale: 2.4 }),
    cushion: painted('#e58aa0', { pattern: 'stripes', count: 5, seed: 33, scale: 2 }),
    kibble: toon('#f08a6c'),
    bowl: toon('#6fb7d6'),
    lift: painted('#c98a4b', { pattern: 'planks', count: 3, seed: 35, scale: 3 }),
  };
  const bookColors = ['#c8553d', '#3f7d8c', '#e0a83c', '#7a5c99', '#5fa867', '#d97b93', '#44608f'];
  const bookMats = bookColors.map((c) => toon(c));

  // -------------------------------------------------------------------- shell
  // The house is a three-storey dollhouse: back wall at z=-5, open toward the camera (+z).
  box(-19, 19, -1, 0, -6, 6, M.carpet, { safe: true });
  box(-19, 19, 0, 10, -6, -5, M.wallpaper);
  box(-19, 19, 12, 23, -6, -5, M.kitchenWall);
  box(-19, 19, 24, 37, -6, -5, M.atticWall);
  box(-19, -18, -1, 37, -6, 6, M.frame);
  box(18, 19, -1, 37, -6, 6, M.frame);
  box(-19, 19, 36, 37, -6, 6, M.frame);
  invisible(-19, 19, -1, 40, 5, 6); // glass fourth wall

  // Wainscot trims (decor only).
  box(-18, 18, 0, 1.1, -5.02, -4.9, M.darkWood, { solid: false });
  box(-18, 18, 24, 24.6, -5.02, -4.9, M.darkWood, { solid: false });

  function sunWindow(x, base, floorY, patchX, patchZ) {
    const wy = base + 7;
    const group = new THREE.Group();
    group.position.set(x, wy, -4.98);
    scene.add(group);
    const pane = new THREE.Mesh(new THREE.PlaneGeometry(2.6, 3.6), new THREE.MeshBasicMaterial({ color: '#fff1b8' }));
    group.add(pane);
    for (const [w, h, px, py] of [[3, 0.22, 0, 1.9], [3, 0.22, 0, -1.9], [0.22, 4, -1.4, 0], [0.22, 4, 1.4, 0], [0.14, 3.6, 0, 0], [2.6, 0.14, 0, 0.2]]) {
      const bar = new THREE.Mesh(new THREE.BoxGeometry(w, h, 0.12), M.cream);
      bar.position.set(px, py, 0.05);
      group.add(bar);
    }
    // Slanted shaft of light from the window down to a warm patch on the floor.
    const from = new THREE.Vector3(x, wy, -4.8);
    const to = new THREE.Vector3(patchX, floorY + 0.05, patchZ);
    const dir = from.clone().sub(to);
    const length = dir.length();
    const beamMat = new THREE.MeshBasicMaterial({ map: G.tex.beam, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, opacity: 0.55 });
    for (const yaw of [0.2, 1.3]) {
      const beam = new THREE.Mesh(new THREE.PlaneGeometry(3.2, length), beamMat);
      beam.position.copy(from).add(to).multiplyScalar(0.5);
      beam.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.clone().normalize());
      beam.rotateY(yaw);
      beam.renderOrder = 5;
      scene.add(beam);
    }
    const patch = new THREE.Mesh(new THREE.CircleGeometry(1.9, 28), new THREE.MeshBasicMaterial({ map: G.tex.dot, color: '#ffe08a', transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, opacity: 0.6 }));
    patch.rotation.x = -Math.PI / 2;
    patch.scale.set(1.35, 1, 1);
    patch.position.set(patchX, floorY + 0.03, patchZ);
    scene.add(patch);
    L.sunPatches.push({ x: patchX, y: floorY, z: patchZ, r: 1.5, mesh: patch });
  }

  function plant(x, y, z, s) {
    prop(new THREE.CylinderGeometry(0.7 * s, 0.5 * s, 1 * s, 12), M.pot, x, y + 0.5 * s, z);
    for (let i = 0; i < 7; i++) {
      const a = (i / 7) * Math.PI * 2 + rand();
      const tilt = 0.5 + rand() * 0.5;
      const leaf = prop(new THREE.SphereGeometry(0.5 * s, 10, 8), i % 2 ? M.leaf : M.leafDark, x + Math.cos(a) * 0.6 * s, y + (1.6 + rand() * 1.2) * s, z + Math.sin(a) * 0.4 * s, { scale: [0.45, 1.6, 0.9] });
      leaf.rotation.set(Math.sin(a) * tilt, a, Math.cos(a) * tilt);
    }
  }

  function gear(x, y, z, radius, teeth, speed, material) {
    const group = new THREE.Group();
    group.position.set(x, y, z);
    const disc = new THREE.Mesh(new THREE.CylinderGeometry(radius, radius, 0.3, 24), material);
    disc.rotation.x = Math.PI / 2;
    disc.castShadow = true;
    group.add(disc);
    const hub = new THREE.Mesh(new THREE.CylinderGeometry(radius * 0.25, radius * 0.25, 0.42, 12), M.brassDark);
    hub.rotation.x = Math.PI / 2;
    group.add(hub);
    for (let i = 0; i < teeth; i++) {
      const a = (i / teeth) * Math.PI * 2;
      const tooth = new THREE.Mesh(new THREE.BoxGeometry(radius * 0.26, radius * 0.3, 0.3), material);
      tooth.position.set(Math.cos(a) * radius * 1.06, Math.sin(a) * radius * 1.06, 0);
      tooth.rotation.z = a + Math.PI / 2;
      group.add(tooth);
    }
    scene.add(group);
    L.spinners.push({ group, speed });
    return group;
  }

  // ------------------------------------------------------------ shared pieces
  function lever(x, y, z, onPull) {
    const group = new THREE.Group();
    group.position.set(x, y, z);
    scene.add(group);
    prop(new THREE.BoxGeometry(0.7, 0.24, 0.5), M.brassDark, 0, 0.12, 0, { parent: group });
    const arm = new THREE.Group();
    arm.position.y = 0.2;
    arm.rotation.z = 0.7;
    group.add(arm);
    prop(new THREE.CylinderGeometry(0.06, 0.06, 0.8, 8), M.cream, 0, 0.4, 0, { parent: arm });
    prop(new THREE.SphereGeometry(0.17, 12, 10), M.red, 0, 0.85, 0, { parent: arm });
    const it = {
      x, y, z, r: 1.9, used: false, prompt: 'F — pull',
      enabled: () => !it.used,
      use() { it.used = true; audio.lever(); onPull(); },
    };
    L.interactables.push(it);
    L.leverArms.push({ arm, it });
    return it;
  }

  function pickup(kind, x, y, z) {
    const group = new THREE.Group();
    group.position.set(x, y, z);
    scene.add(group);
    if (kind === 'sun') {
      prop(new THREE.IcosahedronGeometry(0.26, 0), new THREE.MeshBasicMaterial({ color: '#ffd24a' }), 0, 0, 0, { parent: group, cast: false });
      const halo = new THREE.Sprite(new THREE.SpriteMaterial({ map: G.tex.dot, color: '#ffdf7a', transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }));
      halo.scale.set(1.5, 1.5, 1);
      group.add(halo);
      L.totals.sun++;
    } else if (kind === 'sec') {
      prop(new THREE.TorusGeometry(0.2, 0.05, 8, 20), new THREE.MeshBasicMaterial({ color: '#e9defd' }), 0, 0, 0, { parent: group, cast: false });
      prop(new THREE.BoxGeometry(0.04, 0.16, 0.04), new THREE.MeshBasicMaterial({ color: '#7a63c9' }), 0, 0.06, 0, { parent: group, cast: false });
      prop(new THREE.BoxGeometry(0.12, 0.04, 0.04), new THREE.MeshBasicMaterial({ color: '#7a63c9' }), 0.05, 0, 0, { parent: group, cast: false });
      const halo = new THREE.Sprite(new THREE.SpriteMaterial({ map: G.tex.dot, color: '#b9a6e8', transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }));
      halo.scale.set(1.2, 1.2, 1);
      group.add(halo);
      L.totals.sec++;
    } else {
      // The wind-up key.
      prop(new THREE.TorusGeometry(0.28, 0.08, 8, 18), M.brass, 0, 0.3, 0, { parent: group });
      prop(new THREE.CylinderGeometry(0.07, 0.07, 0.8, 8), M.brass, 0, -0.3, 0, { parent: group });
      prop(new THREE.BoxGeometry(0.3, 0.12, 0.1), M.brass, 0.15, -0.6, 0, { parent: group });
    }
    const p = { kind, x, y, z, group, taken: false, phase: rand() * 6, vy: 0, fallTo: null };
    L.pickups.push(p);
    return p;
  }

  // A wooden-spoon seesaw. Jessie sits in the bowl; Barnaby slams the handle.
  function catapult(px, py, pz, bowlSide, launch) {
    const group = new THREE.Group();
    group.position.set(px, py, pz);
    if (bowlSide > 0) group.rotation.y = Math.PI;
    scene.add(group);
    prop(new THREE.CylinderGeometry(0.28, 0.28, 1.5, 12), M.darkWood, 0, 0.26, 0, { parent: group, rot: [Math.PI / 2, 0, 0] });
    const plank = new THREE.Group();
    plank.position.y = 0.5;
    group.add(plank);
    prop(new THREE.BoxGeometry(2.6, 0.14, 0.5), M.wood, 0.5, 0, 0, { parent: plank });
    const bowl = prop(new THREE.SphereGeometry(0.75, 16, 10, 0, Math.PI * 2, Math.PI / 2, Math.PI / 2), M.wood, -1.45, 0.3, 0, { parent: plank, scale: [1, 0.45, 1] });
    bowl.material = M.wood.clone();
    bowl.material.side = THREE.DoubleSide;
    const c = {
      group, plank, tilt: 0.3, kick: 0,
      seat: { x: px + bowlSide * 1.45, z: pz },
      seatZone: { x0: px + bowlSide * 1.45 - 0.7, x1: px + bowlSide * 1.45 + 0.7, z0: pz - 0.75, z1: pz + 0.75 },
      handleZone: { x0: px - bowlSide * 1.5 - 1.0, x1: px - bowlSide * 1.5 + 1.0, z0: pz - 1.1, z1: pz + 1.1 },
      y: py, launch,
    };
    L.catapults.push(c);
    return c;
  }

  // A wall section that telescopes flat into the floor.
  function gate(x0, x1, y0, y1, z0, z1, build) {
    const group = new THREE.Group();
    group.position.set((x0 + x1) / 2, y0, (z0 + z1) / 2);
    scene.add(group);
    build(group, x1 - x0, y1 - y0, z1 - z0);
    const solid = invisible(x0, x1, y0, y1, z0, z1, { mover: true });
    const g = { group, solid, y0, fullH: y1 - y0, open: 0, target: 0, speed: 2.4 };
    L.gates.push(g);
    return g;
  }

  function lift(x0, x1, z0, z1, restTop, upTop, toRoom) {
    const s = box(x0, x1, restTop - 0.4, restTop, z0, z1, M.lift, { cast: true, mover: true });
    // Rails and a little lantern so the dumbwaiter reads as a machine.
    box(x0 + 0.1, x0 + 0.3, restTop, upTop + 3, -4.95, -4.75, M.brassDark, { solid: false });
    box(x1 - 0.3, x1 - 0.1, restTop, upTop + 3, -4.95, -4.75, M.brassDark, { solid: false });
    const lamp = prop(new THREE.SphereGeometry(0.22, 12, 10), new THREE.MeshBasicMaterial({ color: '#6b5a4a' }), (x0 + x1) / 2, restTop + 2.4, -4.7, { cast: false });
    const l = { s, x0, x1, z0, z1, restTop, upTop, toRoom, state: 'down', powered: false, wait: 0, lamp };
    L.lifts.push(l);
    return l;
  }

  function bookStack(parent, w, h, d, rows) {
    const rowH = h / rows;
    for (let i = 0; i < rows; i++) {
      const inset = rand() * 0.14;
      const book = new THREE.Mesh(new THREE.BoxGeometry(w - inset, rowH * 0.94, d - rand() * 0.2), bookMats[Math.floor(rand() * bookMats.length)]);
      book.position.set((rand() - 0.5) * 0.08, rowH * (i + 0.5), 0);
      book.castShadow = true;
      book.receiveShadow = true;
      parent.add(book);
    }
  }

  // =================================================================== ROOM 1
  // The Sunbeam Carpet Canyon — floor y=0.
  sunWindow(-12, 0, 0, -9.5 - 5.5, 2.2);
  sunWindow(-3, 0, 0, -3.5, 1.4);
  sunWindow(7, 0, 1.4, 5.6, 2.6);
  plant(-17, 0, -4, 1.3);
  plant(-5.5, 0, -4.2, 1.0);
  plant(16.6, 1.4, 3.6, 0.9);
  prop(new THREE.SphereGeometry(1.1, 20, 14), toon('#7ac0c9'), -1.5, 1.1, 3.9); // giant yarn ball
  prop(new THREE.TorusGeometry(1.1, 0.05, 6, 30), toon('#5aa3ad'), -1.5, 1.1, 3.9, { rot: [0.9, 0.4, 0] });
  prop(new THREE.TorusGeometry(1.1, 0.05, 6, 30), toon('#5aa3ad'), -1.5, 1.1, 3.9, { rot: [-0.6, 1.2, 0.3] });

  // Cracked tile hiding a brass pressure plate.
  const tile = box(-14, -11.6, 0, 0.25, -1.2, 1.2, M.tile, { cast: true });
  const cracks = new THREE.Group();
  scene.add(cracks);
  for (const [cx, cz, len, rot] of [[-12.8, 0, 1.9, 0.5], [-12.4, 0.5, 1.1, -0.9], [-13.3, -0.4, 1.2, 2.2], [-12.9, -0.6, 0.8, 1.4]]) {
    prop(new THREE.BoxGeometry(len, 0.02, 0.06), toon('#6b4636'), cx, 0.262, cz, { parent: cracks, rot: [0, rot, 0], cast: false });
  }
  const plate1 = prop(new THREE.CylinderGeometry(1.0, 1.0, 0.1, 24), M.brass, -12.8, 0.03, 0, { cast: false, receive: true });
  const plate1Zone = { x0: -14.1, x1: -11.5, z0: -1.3, z1: 1.3 };

  // The Great Wall of Overdue Library Books (5.2 tall: too high for Jessie even from Barnaby's back).
  for (const [z0, z1] of [[-5, -1.6], [1.6, 5]]) {
    invisible(-9, -8, 0, 5.2, z0, z1);
    const g = new THREE.Group();
    g.position.set(-8.5, 0, (z0 + z1) / 2);
    scene.add(g);
    bookStack(g, 1, 5.2, z1 - z0, 12);
  }
  const gate1 = gate(-9, -8, 0, 5.2, -1.6, 1.6, (g, w, h, d) => bookStack(g, w, h, d, 12));
  gate1.speed = 4;
  lever(-6.4, 0, -3.4, () => {
    P.gate1Locked = true;
    audio.success();
    G.toast(G.barn.loaf ? 'Click! The book-gate is locked open. Un-loaf Barnaby (F) and waddle through.' : 'Click! The book-gate is locked open. Bring Barnaby through.');
  });

  // A cushion teetering on a shelf; Purr-Quake brings it down as a step up to the rug plateau.
  box(-1, 3.2, 4, 4.25, -5, -4.1, M.darkWood, { solid: false, cast: true });
  const cushion = prop(new THREE.BoxGeometry(1.8, 0.7, 2.4), M.cushion, 2.1, 4.6, -3.7);
  L.quakeTargets.push({
    x: 2.1, z: -3.7, floor: 0, radius: 5.5, charge: 0, done: false, mesh: cushion, home: cushion.position.clone(),
    release() {
      L.fallers.push({
        mesh: cushion, vy: 0, toY: 0.35,
        land() {
          registerSolid(1.2, 3.0, 0, 0.7, -4.9, -2.5, null, { safe: true });
          P.cushionDown = true;
          audio.thud(0.5);
          G.burst(2.1, 0.2, -3.7, { n: 14, color: '#f6d9c0', speed: 2.2 });
        },
      });
    },
  });

  // Rug plateau (the canyon rim), spoon catapult, bookcase, lever, dumbwaiter.
  box(3, 18, 0, 1.4, -5, 5, M.rugStack, { safe: true });
  box(2.94, 3.0, 0.42, 0.5, -5, 5, M.cream, { solid: false });
  box(2.94, 3.0, 0.9, 0.98, -5, 5, M.cream, { solid: false });
  catapult(8, 1.4, -3.2, -1, { vx: 5.67, vy: 18, vz: 0 });
  const bookcase = box(11, 14.6, 1.4, 6.5, -5, -1.5, M.darkWood, { cast: true, safe: true });
  for (let shelf = 0; shelf < 3; shelf++) {
    box(11.15, 14.45, 2.0 + shelf * 1.5, 2.12 + shelf * 1.5, -1.5, -1.42, M.wood, { solid: false });
    let bx = 11.25;
    while (bx < 14.2) {
      const bw = 0.18 + rand() * 0.2;
      const bh = 0.8 + rand() * 0.45;
      box(bx, bx + bw, 2.12 + shelf * 1.5, 2.12 + shelf * 1.5 + bh, -1.5, -1.36, bookMats[Math.floor(rand() * bookMats.length)], { solid: false });
      bx += bw + 0.03;
    }
  }
  void bookcase;
  const lift1 = lift(15.1, 17.9, -1.9, 1.9, 1.6, 12, 1);
  lever(13.9, 6.5, -3.2, () => {
    P.lift1Powered = true;
    lift1.powered = true;
    audio.success();
    G.toast('The dumbwaiter hums awake! Ride it up together.');
  });

  // =================================================================== ROOM 2
  // The Countertop Archipelago — counters at y=12 either side of a sudsy sink.
  box(9, 15, 10, 12, -5, 5, M.counter, { safe: true });
  box(15, 18, 10, 12, -5, -2, M.counter);
  box(15, 18, 10, 12, 2, 5, M.counter);
  box(-18, -9, 10, 12, -5, 5, M.counter, { safe: true });
  box(-9, 9, 10, 10.5, -5, 5, M.steel);
  const water = prop(new THREE.PlaneGeometry(18, 10, 18, 10), toon('#7fd0e6', { transparent: true, opacity: 0.78 }), 0, 11.45, 0, { cast: false, rot: [-Math.PI / 2, 0, 0] });
  const foam = [];
  for (let i = 0; i < 26; i++) {
    const bubble = prop(new THREE.SphereGeometry(0.18 + rand() * 0.3, 10, 8), toon('#ffffff', { transparent: true, opacity: 0.85 }), -8.5 + rand() * 17, 11.5, -4.5 + rand() * 9, { cast: false });
    foam.push({ mesh: bubble, phase: rand() * 6 });
  }
  sunWindow(13, 12, 12, 12, 2.4);
  sunWindow(-13.5, 12, 12, -12, 2.6);

  // Islands: the cutting board (with the spoon), a sponge and a bar of soap.
  box(2.5, 8.5, 10.5, 12, -4.5, 2, M.board, { safe: true, cast: true });
  box(-1.5, 0.5, 10.5, 12, 2.5, 4.5, M.sponge, { safe: true, cast: true, only: 'jessie' }); // too squishy for Barnaby
  box(-1.5, 0.5, 11.8, 12.0, 2.5, 4.5, toon('#6fbf73'), { solid: false });
  box(-6, -4, 10.5, 12, 2.3, 4.3, M.soap, { safe: true, cast: true, only: 'jessie' }); // too slippery for Barnaby
  catapult(6, 12, -3.2, 1, { vx: -4.58, vy: 20, vz: 0 });

  // Kitchen clutter.
  prop(new THREE.SphereGeometry(1.0, 18, 14), toon('#e9785f'), 12.5, 12.9, -3.8, { scale: [1, 0.85, 1] }); // teapot
  prop(new THREE.ConeGeometry(0.22, 1.0, 10), toon('#e9785f'), 13.6, 13.1, -3.8, { rot: [0, 0, -1.1] });
  prop(new THREE.SphereGeometry(0.2, 10, 8), M.cream, 12.5, 13.85, -3.8);
  for (const [mx, mz, color] of [[10.6, -4, '#7ac0c9'], [16.6, -3.9, '#f3d34a'], [-16.8, -4, '#d97b93']]) {
    prop(new THREE.CylinderGeometry(0.42, 0.36, 0.9, 14), toon(color), mx, 12.45, mz);
  }

  // Spice shelf high above the board, with the paw button.
  box(-0.5, 3.5, 18.2, 18.5, -5, -1.8, M.wood, { cast: true });
  for (let i = 0; i < 5; i++) {
    prop(new THREE.CylinderGeometry(0.22, 0.22, 0.6, 10), toon(bookColors[i]), 1.2 + i * 0.5, 18.8, -4.6);
    prop(new THREE.CylinderGeometry(0.16, 0.16, 0.12, 10), M.cream, 1.2 + i * 0.5, 19.16, -4.6);
  }
  const PAW = { x: 0.4, y: 18.5, z: -3.4 };
  const pawPad = prop(new THREE.CylinderGeometry(0.55, 0.6, 0.1, 20), toon('#b9a6e8'), PAW.x, PAW.y + 0.05, PAW.z, { cast: false });
  pawPad.material.emissive = new THREE.Color('#7a63c9');

  // The chandelier: a pot-rack on a rope that swings west when its cord is pulled.
  const CH = { px: -2.2, py: 22.5, pz: -3.4, len: 7.7, max: Math.asin(4 / 7.7), theta: 0, phase: 'rest', t: 0, willLatch: false };
  const chandGroup = new THREE.Group();
  chandGroup.position.set(CH.px, CH.py, CH.pz);
  scene.add(chandGroup);
  prop(new THREE.CylinderGeometry(0.05, 0.05, CH.len - 0.3, 6), M.rope, 0, -(CH.len - 0.3) / 2, 0, { parent: chandGroup });
  const chandDisc = new THREE.Group();
  chandDisc.position.y = -CH.len;
  chandGroup.add(chandDisc);
  prop(new THREE.CylinderGeometry(1.75, 1.6, 0.3, 24), M.brass, 0, -0.15, 0, { parent: chandDisc, receive: true });
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2;
    prop(new THREE.CylinderGeometry(0.07, 0.07, 0.4, 6), M.cream, Math.cos(a) * 1.5, 0.2, Math.sin(a) * 1.25, { parent: chandDisc });
    prop(new THREE.SphereGeometry(0.1, 8, 6), new THREE.MeshBasicMaterial({ color: '#ffd97a' }), Math.cos(a) * 1.5, 0.48, Math.sin(a) * 1.25, { parent: chandDisc, cast: false });
  }
  const cordMesh = prop(new THREE.CylinderGeometry(0.035, 0.035, 0.9, 6), M.red, 0, 0.75, 0.5, { parent: chandDisc });
  prop(new THREE.SphereGeometry(0.12, 10, 8), M.red, 0, 0.3, 0.5, { parent: chandDisc });
  const chandSolid = invisible(CH.px - 1.6, CH.px + 1.6, CH.py - CH.len - 0.3, CH.py - CH.len, CH.pz - 1.4, CH.pz + 1.4, { mover: true });
  const cord = {
    x: CH.px, y: CH.py - CH.len, z: CH.pz, r: 1.5, prompt: 'F — pull the cord',
    enabled: () => CH.phase === 'rest',
    use() {
      CH.phase = 'out';
      CH.t = 0;
      CH.willLatch = false;
      audio.lever();
      G.toast('Wheee! Now Tardy Rewind (E) when your lavender ghost is standing on the paw button!');
    },
  };
  L.interactables.push(cord);

  // The dish-rack bridge that rises out of the suds once the chandelier is latched.
  const bridge = box(-9, 2.5, 10.4, 10.9, -1.4, 1.4, M.wood, { cast: true, mover: true });
  for (let i = 0; i < 8; i++) {
    box(-8.6 + i * 1.45, -8.3 + i * 1.45, 10.9, 10.96, -1.4, 1.4, M.darkWood, { solid: false, parent: bridge.mesh }).position.set(-3.25 - 5.2 + i * 1.45 + 3.25, 0.28, 0);
  }

  // The wind-up key on a high shelf (Purr-Quake it down, or hop over from the latched chandelier).
  box(-13.5, -10.5, 16, 16.25, -5, -2.8, M.wood, { cast: true, safe: true });
  prop(new THREE.CylinderGeometry(0.55, 0.5, 1.0, 14), toon('#f6d9a0'), -13, 16.75, -4.2); // cookie jar
  prop(new THREE.SphereGeometry(0.2, 10, 8), M.red, -13, 17.35, -4.2);
  const key = pickup('key', -11.6, 16.95, -3.9);
  L.quakeTargets.push({
    x: -11.6, z: -3.9, floor: 12, radius: 5.5, charge: 0, done: false, mesh: key.group, home: key.group.position.clone(),
    release() {
      if (key.taken) return;
      key.z = -2.2;
      key.fallTo = 12.9;
      P.keyDropped = true;
    },
  });
  const lift2 = lift(-17.9, -15.1, -1.9, 1.9, 12.2, 24, 2);

  // =================================================================== ROOM 3
  // The Grandfather Clockwork Canopy — floor y=24.
  box(-15, 18, 23, 24, -5, 5, M.wood, { safe: true });
  box(-18, -15, 23, 24, -5, -2, M.wood);
  box(-18, -15, 23, 24, 2, 5, M.wood);
  sunWindow(-12.5, 24, 24, -12, 2.4);
  sunWindow(15, 24, 24, 14.6, 2.6);
  gear(-14, 31.5, -4.7, 1.6, 10, 0.5, M.brass);
  gear(-11.4, 33.1, -4.7, 1.1, 8, -0.73, M.brassDark);
  gear(8.6, 32.6, -4.7, 1.9, 12, -0.35, M.brassDark);
  gear(11.2, 30.6, -4.7, 1.2, 8, 0.55, M.brass);
  gear(-3.6, 33.4, -4.7, 1.3, 9, 0.6, M.brass);

  // The Grandfather Clock of Dinner itself.
  const clockFace = new THREE.Group();
  clockFace.position.set(2.5, 31, -4.85);
  scene.add(clockFace);
  prop(new THREE.CylinderGeometry(3.3, 3.3, 0.2, 40), M.darkWood, 0, 0, 0, { parent: clockFace, rot: [Math.PI / 2, 0, 0] });
  prop(new THREE.CylinderGeometry(2.9, 2.9, 0.24, 40), M.cream, 0, 0, 0.02, { parent: clockFace, rot: [Math.PI / 2, 0, 0], cast: false });
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2;
    const big = i % 3 === 0;
    prop(new THREE.BoxGeometry(big ? 0.16 : 0.08, big ? 0.55 : 0.3, 0.05), i === 6 ? M.red : M.brassDark, Math.sin(a) * 2.45, Math.cos(a) * 2.45, 0.16, { parent: clockFace, rot: [0, 0, -a], cast: false });
  }
  const hourHand = new THREE.Group();
  const minuteHand = new THREE.Group();
  hourHand.position.z = 0.2;
  minuteHand.position.z = 0.24;
  clockFace.add(hourHand, minuteHand);
  prop(new THREE.BoxGeometry(0.2, 1.5, 0.05), toon('#4a2f3a'), 0, 0.65, 0, { parent: hourHand, cast: false });
  prop(new THREE.BoxGeometry(0.12, 2.3, 0.05), toon('#4a2f3a'), 0, 1.05, 0, { parent: minuteHand, cast: false });
  prop(new THREE.SphereGeometry(0.18, 12, 10), M.brass, 0, 0, 0.28, { parent: clockFace, cast: false });
  const pendulum = new THREE.Group();
  pendulum.position.set(2.5, 27.9, -4.6);
  scene.add(pendulum);
  prop(new THREE.BoxGeometry(0.12, 2.6, 0.08), M.brassDark, 0, -1.3, 0, { parent: pendulum });
  prop(new THREE.CylinderGeometry(0.6, 0.6, 0.14, 24), M.brass, 0, -2.7, 0, { parent: pendulum, rot: [Math.PI / 2, 0, 0] });

  // Brass ledge: Jessie needs Loaf-Barnaby as a step to scramble up to its lever.
  box(-9, -5.5, 24, 28, -5, -1.6, M.darkWood, { cast: true, safe: true });
  box(-9, -5.5, 24, 28, 1.6, 5, M.darkWood, { cast: true, safe: true });
  for (const z of [-3.3, 3.3]) box(-9.04, -5.46, 27.7, 28.02, z - 1.74, z + 1.74, M.brass, { solid: false });
  const gate3 = gate(-9, -5.5, 24, 28, -1.6, 1.6, (g, w, h, d) => {
    const m = new THREE.Mesh(new THREE.BoxGeometry(w - 0.06, h, d), M.brassDark);
    m.position.y = h / 2;
    m.castShadow = true;
    g.add(m);
    for (let i = 0; i < 4; i++) {
      const band = new THREE.Mesh(new THREE.BoxGeometry(w, 0.14, d + 0.04), M.brass);
      band.position.y = 0.5 + i * 0.98;
      g.add(band);
    }
  });
  lever(-7.2, 28, -3.4, () => {
    P.gate3Open = true;
    gate3.target = 1;
    audio.success();
    G.toast('The brass piston sinks away. Barnaby can waddle through!');
  });

  // Heavy plate + twin chimes + the Dinner Gate.
  const HP = { x0: -4, x1: -1.8, z0: -1.1, z1: 1.1 };
  const heavyPlate = prop(new THREE.CylinderGeometry(1.05, 1.05, 0.12, 24), M.brass, -2.9, 24.06, 0, { cast: false, receive: true });
  heavyPlate.material = M.brass.clone();
  const chimes = [{ x: 1.5, z: -3.2 }, { x: 9.2, z: 3.2 }].map((c, i) => {
    const pad = prop(new THREE.CylinderGeometry(0.6, 0.66, 0.1, 20), toon('#8f87a8'), c.x, 24.05, c.z, { cast: false });
    pad.material.emissive = new THREE.Color('#ffd76a');
    pad.material.emissiveIntensity = 0;
    const bz = c.z + (i ? 1.0 : -1.0);
    prop(new THREE.TorusGeometry(0.7, 0.07, 8, 16, Math.PI), M.darkWood, c.x, 24.0 + 1.0, bz, { scale: [1, 1.6, 1] });
    const bell = prop(new THREE.ConeGeometry(0.38, 0.6, 14, 1, true), M.brass, c.x, 25.55, bz);
    bell.material = M.brass.clone();
    bell.material.side = THREE.DoubleSide;
    return { x: c.x, z: c.z, lit: 0, pad, bell, ring: 0 };
  });
  box(11, 11.8, 24, 36, -5, -2, M.darkWood, { cast: true });
  box(11, 11.8, 24, 36, 2, 5, M.darkWood, { cast: true });
  box(11, 11.8, 29, 36, -2, 2, M.darkWood);
  const dinnerGate = gate(11, 11.8, 24, 29, -2, 2, (g, w, h, d) => {
    const m = new THREE.Mesh(new THREE.BoxGeometry(w - 0.1, h, d), M.cream);
    m.position.y = h / 2;
    m.castShadow = true;
    g.add(m);
    const fish = new THREE.Mesh(new THREE.SphereGeometry(0.8, 14, 10), M.kibble);
    fish.scale.set(0.2, 0.55, 1.4);
    fish.position.set(-w / 2 - 0.05, h * 0.55, 0);
    g.add(fish);
    const tail = new THREE.Mesh(new THREE.ConeGeometry(0.5, 0.7, 4), M.kibble);
    tail.scale.set(0.2, 1, 1);
    tail.rotation.x = -Math.PI / 2;
    tail.position.set(-w / 2 - 0.05, h * 0.55, 1.3);
    g.add(tail);
  });
  dinnerGate.speed = 0.7;

  // The giant bowl of salmon kibble.
  const BOWL = { x: 14.6, y: 24, z: 0 };
  invisible(13.4, 15.8, 24, 24.7, -1.2, 1.2);
  prop(new THREE.CylinderGeometry(1.7, 1.25, 0.85, 28, 1, true), M.bowl, BOWL.x, 24.43, 0).material.side = THREE.DoubleSide;
  prop(new THREE.CylinderGeometry(1.25, 1.25, 0.08, 24), M.bowl, BOWL.x, 24.05, 0);
  prop(new THREE.TorusGeometry(1.7, 0.09, 8, 28), toon('#5aa3c4'), BOWL.x, 24.85, 0, { rot: [Math.PI / 2, 0, 0] });
  const kibble = new THREE.InstancedMesh(new THREE.SphereGeometry(0.15, 7, 5), M.kibble, 150);
  const dummy = new THREE.Object3D();
  for (let i = 0; i < 150; i++) {
    const a = rand() * Math.PI * 2;
    const r = Math.sqrt(rand()) * 1.45;
    dummy.position.set(BOWL.x + Math.cos(a) * r, 24.5 + (1 - r / 1.45) * 0.55 + rand() * 0.1, Math.sin(a) * r);
    dummy.scale.setScalar(0.8 + rand() * 0.6);
    dummy.updateMatrix();
    kibble.setMatrixAt(i, dummy.matrix);
  }
  kibble.castShadow = true;
  scene.add(kibble);
  plant(17, 24, -3.8, 1.1);
  L.bowl = BOWL;

  // -------------------------------------------------------------- collectibles
  for (const [x, y, z] of [[-16.5, 0.8, 3.6], [-3.5, 0.8, 1.4], [5.6, 2.2, 2.6], [16.4, 2.2, -3.6], [12, 12.8, 2.4], [5, 12.8, 0.6], [-12, 12.8, 2.6], [-12.5, 24.8, 2.4], [4, 24.8, 0], [8, 24.8, -3]]) pickup('sun', x, y, z);
  for (const [x, y, z] of [[-6.6, 0.6, 3.6], [0.6, 0.6, 3.4], [11.8, 7.0, -2.3], [-0.5, 12.6, 3.5], [-5, 12.6, 3.3], [2.6, 19.0, -3.4], [-7.2, 28.6, 3.2], [5, 24.6, 2.4]]) pickup('sec', x, y, z);

  // ------------------------------------------------------- floating hint signs
  sign('WASD to move · Space to hop\nTab swaps cats', -15.5, 3.3, -2.5, () => !P.tileBroken);
  sign('Barnaby: press E to Tummy Slam\nthe cracked tile', -12.8, 2.3, 1.6, () => !P.tileBroken);
  sign('Park Barnaby on the brass plate:\nit holds the book-gate open.\nThen Tab to Jessie and run through!', -12.8, 2.4, 1.6, () => P.tileBroken && !P.gate1Locked);
  sign('Jessie: F pulls levers', -6.4, 1.9, -3.4, () => !P.gate1Locked);
  sign('Barnaby: hold Q to Purr-Quake\nthat cushion off its shelf', 0.2, 2.6, -1.5, () => !P.cushionDown);
  sign('Jessie sits in the spoon bowl.\nBarnaby slams the handle (E)!', 8, 4.4, -3.2, () => !P.lift1Powered);
  sign('Dumbwaiter: both cats aboard', 16.5, 4.3, 0, () => P.lift1Powered && lift1.state === 'down');
  sign('Spoon launch to the spice shelf!', 6, 14.9, -3.2, () => !P.latched);
  sign('Jessie: stand on the paw button,\ndrop to the chandelier, pull its cord (F),\nthen press E when your ghost is on the button!', 2.2, 21.2, -3.4, () => !P.latched, { fontSize: 30 });
  sign('Something shiny up there…\nBarnaby: hold Q', -11.6, 14.4, -1.5, () => !P.hasKey && !P.keyDropped);
  sign('Dumbwaiter: needs the wind-up key', -16.5, 15, 0, () => !P.hasKey);
  sign('Barnaby: Loaf (F) beside the ledge.\nJessie hops on his back, then holds\nSpace against the wall to scramble up', -11.2, 27.2, 1.5, () => !P.gate3Open, { fontSize: 30 });
  sign('A heavy plate wakes the chimes', -2.9, 26.2, 0, () => P.gate3Open && !P.dinnerOpen);
  sign('Both chimes must ring together.\nRing one, dash, ring the other…\nthen Rewind (E) while your ghost is on the first!', 5.4, 27, 0, () => P.gate3Open && !P.dinnerOpen, { fontSize: 30 });

  // ================================================================== logic
  function shatterTile() {
    P.tileBroken = true;
    tile.enabled = false;
    tile.mesh.visible = false;
    cracks.visible = false;
    audio.shatter();
    G.shake(0.5);
    for (let i = 0; i < 16; i++) {
      const s = 0.2 + rand() * 0.4;
      const shard = prop(new THREE.BoxGeometry(s, 0.12, s * 0.8), M.tile, -12.8 + (rand() - 0.5) * 2, 0.3, (rand() - 0.5) * 2);
      L.shards.push({ mesh: shard, vx: (rand() - 0.5) * 7, vy: 3 + rand() * 5, vz: (rand() - 0.5) * 7, spin: rand() * 8, life: 1.6 });
    }
    G.toast('CRUNCH. A brass plate! Leave Barnaby sitting on it, then Tab to Jessie.');
  }

  L.onSlam = function (barn) {
    if (!P.tileBroken && barn.x > tile.x0 - 0.9 && barn.x < tile.x1 + 0.9 && barn.z > tile.z0 - 0.9 && barn.z < tile.z1 + 0.9 && barn.y < 1) shatterTile();
    for (const c of L.catapults) {
      if (Math.abs(barn.y - c.y) > 0.6 || !inBox(barn, c.handleZone)) continue;
      c.kick = 1;
      audio.boing();
      const jess = G.jess;
      if (jess.grounded && Math.abs(jess.y - c.y) < 0.6 && inBox(jess, c.seatZone)) {
        jess.x = c.seat.x;
        jess.z = c.seat.z;
        jess.y += 0.06;
        jess.vx = c.launch.vx;
        jess.vy = c.launch.vy;
        jess.vz = c.launch.vz;
        jess.grounded = false;
        jess.ground = null;
        jess.launchT = 1.6;
        audio.mew(1.3);
        G.focusJessie(1.8);
      } else {
        G.toast('TWANG! …nobody was in the spoon bowl. Park Jessie there first.');
      }
    }
  };

  L.wantsStay = function (jess) {
    if (jess.ground === chandSolid) return true;
    if (near(jess, PAW.x, PAW.z, 0.9) && Math.abs(jess.y - PAW.y) < 0.3) return true;
    for (const c of L.catapults) if (Math.abs(jess.y - c.y) < 0.6 && inBox(jess, c.seatZone)) return true;
    return false;
  };

  // Barnaby knows a plate when he is sitting on one: left alone on a plate that is still needed, he
  // stays put instead of following Jessie or wandering off to nap.
  L.barnWantsStay = function (barn) {
    if (P.plate1 && !P.gate1Locked) return true;
    if (P.heavyPlate && !P.dinnerOpen) return true;
    return false;
  };

  L.nearestInteractable = function (cat) {
    let best = null, bestD = 1e9;
    for (const it of L.interactables) {
      if (!it.enabled()) continue;
      const d = Math.hypot(cat.x - it.x, cat.z - it.z);
      if (d < it.r && Math.abs(cat.y - it.y) < 1.2 && d < bestD) { best = it; bestD = d; }
    }
    return best;
  };

  L.objective = function (room) {
    if (room === 0) {
      if (!P.tileBroken) return 'Barnaby: Tummy Slam (E) the cracked tile';
      if (!P.gate1Locked) return 'Leave Barnaby on the brass plate, Tab to Jessie, run through the book-gate and pull its lever (F)';
      if (!P.cushionDown) return 'Barnaby: hold Q under the shelf to Purr-Quake the cushion down';
      if (!P.lift1Powered) return 'Seat Jessie in the spoon bowl, then slam the handle with Barnaby to fling her up to the bookcase lever';
      return 'Ride the dumbwaiter up together';
    }
    if (room === 1) {
      if (!P.latched) return 'Fling Jessie to the spice shelf: paw button → chandelier → pull the cord → Tardy Rewind back onto the button';
      if (!P.hasKey) return 'Cross the dish-rack bridge and shake down the wind-up key (Barnaby: hold Q)';
      return 'Wind up the west dumbwaiter and ride it to the clock';
    }
    if (!P.gate3Open) return 'Loaf Barnaby beside the brass ledge so Jessie can scramble up to the lever';
    if (!P.dinnerOpen) return 'Park Barnaby on the heavy plate, then ring both chimes at once with Jessie’s rewind';
    return 'SALMON. GO. GO. GO.';
  };

  // Fixed-step update: movers first (so riders are carried), then triggers.
  L.tickMovers = function (dt) {
    for (const s of G.solids) if (s.mover) { s.dx = 0; s.dy = 0; s.dz = 0; }
    const barn = G.barn, jess = G.jess;

    // Gates telescope toward their target.
    gate1.target = P.gate1Locked || P.plate1 ? 1 : 0;
    dinnerGate.target = P.dinnerOpen ? 1 : 0;
    for (const g of L.gates) {
      if (g.open !== g.target) {
        const step = g.speed * dt;
        g.open = g.open < g.target ? Math.min(g.target, g.open + step) : Math.max(g.target, g.open - step);
      }
      g.solid.y1 = g.y0 + g.fullH * (1 - g.open);
      g.solid.enabled = g.open < 0.97;
    }

    // Dumbwaiters.
    for (const l of L.lifts) {
      if (l.state === 'down' && l.powered) {
        const a = G.activeCat(), c = G.otherCat();
        const onA = a.grounded && a.ground === l.s;
        const onC = c.grounded && c.ground === l.s;
        if (onA) {
          l.wait += dt;
          if (onC || l.wait > 1.4) {
            if (!onC) G.teleport(c, (l.x0 + l.x1) / 2 + (c === barn ? 0.5 : -0.8), l.s.y1, c === barn ? 0.6 : -1.0);
            l.state = 'rising';
            audio.liftStart();
          }
        } else {
          l.wait = 0;
        }
      } else if (l.state === 'rising') {
        const top = Math.min(l.upTop, l.s.y1 + 3.2 * dt);
        moveSolid(l.s, l.s.x0, top - 0.4, l.s.z0);
        for (const cat of [barn, jess]) {
          // Keep paws inside the cage while it moves.
          cat.x = Math.min(l.x1 - cat.r - 0.05, Math.max(l.x0 + cat.r + 0.05, cat.x));
          cat.z = Math.min(l.z1 - cat.r - 0.05, Math.max(l.z0 + cat.r + 0.05, cat.z));
        }
        if (top >= l.upTop) {
          l.state = 'up';
          audio.liftStop();
          G.enterRoom(l.toRoom);
        }
      }
    }

    // Chandelier pendulum.
    if (CH.phase === 'out') {
      CH.t += dt;
      CH.theta = smooth(CH.t / 1.6) * CH.max;
      if (P.pawDown && CH.t > 0.3) CH.willLatch = true;
      if (CH.t >= 1.6) { CH.phase = 'hold'; CH.t = 0; }
    } else if (CH.phase === 'hold') {
      CH.t += dt;
      CH.theta = CH.max;
      if (P.pawDown || CH.willLatch) {
        CH.phase = 'latched';
        P.latched = true;
        audio.success();
        G.shake(0.25);
        G.toast('CLUNK! Chandelier latched — and a dish-rack bridge rises from the suds!');
      } else if (CH.t >= 2.8) { CH.phase = 'back'; CH.t = 0; }
    } else if (CH.phase === 'back') {
      CH.t += dt;
      CH.theta = (1 - smooth(CH.t / 1.6)) * CH.max;
      if (CH.t >= 1.6) { CH.phase = 'rest'; CH.theta = 0; }
    }
    const cx = CH.px - CH.len * Math.sin(CH.theta);
    const top = CH.py - CH.len * Math.cos(CH.theta);
    moveSolid(chandSolid, cx - 1.6, top - 0.3, chandSolid.z0);
    cord.x = cx;
    cord.y = top;

    // Bridge rises once latched.
    if (P.latched && bridge.y1 < 12) moveSolid(bridge, bridge.x0, Math.min(11.5, bridge.y0 + 0.9 * dt), bridge.z0);

    // Falling props.
    for (let i = L.fallers.length - 1; i >= 0; i--) {
      const f = L.fallers[i];
      f.vy -= 22 * dt;
      f.mesh.position.y += f.vy * dt;
      f.mesh.rotation.z = Math.sin(f.mesh.position.y * 3) * 0.12;
      if (f.mesh.position.y <= f.toY) {
        f.mesh.position.y = f.toY;
        f.mesh.rotation.z = 0;
        f.land();
        L.fallers.splice(i, 1);
      }
    }
  };

  L.tickLogic = function (dt) {
    const barn = G.barn, jess = G.jess;

    // Room 1: plate under the broken tile.
    const wasOnPlate = P.plate1;
    P.plate1 = P.tileBroken && barn.grounded && barn.y < 0.2 && inBox(barn, plate1Zone);
    // The gate is not meant to be outrun: say so the moment a player-driven Barnaby tries.
    if (wasOnPlate && !P.plate1 && !P.gate1Locked && G.active === 'barnaby' && G.state === 'play') {
      G.toast('The gate shuts the moment Barnaby leaves the plate. He can\'t outrun it! Leave him on the plate, press Tab, and send Jessie through to the lever.', 7);
    }

    // Purr-Quake.
    for (const q of L.quakeTargets) {
      if (q.done) continue;
      const shaking = barn.purring && Math.abs(barn.y - q.floor) < 1.6 && near(barn, q.x, q.z, q.radius);
      // A fluffier, heavier Barnaby quakes harder.
      q.charge = shaking ? q.charge + dt * (1 + 0.6 * G.fluff()) : Math.max(0, q.charge - dt * 0.5);
      if (q.charge > 0) q.mesh.position.set(q.home.x + (rand() - 0.5) * 0.1 * q.charge, q.home.y, q.home.z + (rand() - 0.5) * 0.1 * q.charge);
      if (q.charge >= 1.3) { q.done = true; q.release(); }
    }

    // Room 2: paw button, water, key, lift power.
    P.pawDown = jess.grounded && Math.abs(jess.y - PAW.y) < 0.2 && near(jess, PAW.x, PAW.z, 0.75);
    if (P.pawDown && !L.pawWas && CH.phase === 'rest' && !P.latched) G.toast('Click. The latch only catches while the chandelier is swung out…');
    L.pawWas = P.pawDown;
    for (const cat of [barn, jess]) {
      if (cat.y < 11.2 && cat.y > 9 && Math.abs(cat.x) < 9) {
        audio.splash();
        G.burst(cat.x, 11.5, cat.z, { n: 18, color: '#c9f0fa', speed: 4, up: 4 });
        G.respawn(cat);
      } else if (cat.y < -6) {
        G.respawn(cat);
      }
    }
    if (P.hasKey && !lift2.powered) { lift2.powered = true; P.lift2Powered = true; }

    // Pickups.
    for (const p of L.pickups) {
      if (p.taken) continue;
      if (p.fallTo !== null && p.y > p.fallTo) {
        p.vy -= 22 * dt;
        p.y = Math.max(p.fallTo, p.y + p.vy * dt);
        if (p.y === p.fallTo) { audio.chime(3); G.burst(p.x, p.y, p.z, { n: 10, color: '#ffe08a', speed: 2 }); }
      }
      for (const cat of [barn, jess]) {
        if (p.kind === 'sun' && cat !== barn) continue;
        if (p.kind === 'sec' && cat !== jess) continue;
        const dy = cat.y + cat.h / 2 - p.y;
        if (Math.hypot(cat.x - p.x, cat.z - p.z) < cat.r + 0.7 && Math.abs(dy) < cat.h / 2 + 0.75) {
          p.taken = true;
          p.group.visible = false;
          if (p.kind === 'key') {
            P.hasKey = true;
            audio.success();
            G.toast('The wind-up key! The west dumbwaiter can run now.');
          }
          G.collect(p.kind, p);
          break;
        }
      }
    }

    // Room 3: heavy plate and the twin chimes.
    P.heavyPlate = barn.grounded && Math.abs(barn.y - 24) < 0.2 && inBox(barn, HP);
    for (let i = 0; i < chimes.length; i++) {
      const c = chimes[i];
      c.lit = Math.max(0, c.lit - dt);
      if (!P.dinnerOpen && P.heavyPlate && jess.grounded && Math.abs(jess.y - 24) < 0.2 && near(jess, c.x, c.z, 0.8)) {
        if (c.lit <= 0) { audio.chime(i ? 2 : 0); c.ring = 1; }
        c.lit = 0.9;
      }
    }
    if (!P.dinnerOpen && chimes[0].lit > 0 && chimes[1].lit > 0) {
      P.dinnerOpen = true;
      audio.success();
      audio.gong();
      G.shake(0.4);
      G.toast('DING-DONG! The Dinner Gate grinds open. To the salmon!');
    }
    if (P.dinnerOpen && dinnerGate.open > 0.9 && G.activeCat().x > 12.3 && G.activeCat().y > 23) G.victory();
  };

  // Per-frame cosmetics.
  L.visual = function (dt, t, focus) {
    for (const g of L.gates) {
      g.group.scale.y = Math.max(0.001, 1 - g.open);
      g.group.visible = g.open < 0.995;
    }
    for (const sp of L.spinners) sp.group.rotation.z += sp.speed * dt;
    pendulum.rotation.z = Math.sin(t * 2.2) * 0.42;
    const frac = G.clockFrac();
    minuteHand.rotation.z = -frac * Math.PI * 2;
    hourHand.rotation.z = -((5 + frac) / 12) * Math.PI * 2;

    for (const la of L.leverArms) {
      const target = la.it.used ? -0.7 : 0.7;
      la.arm.rotation.z += (target - la.arm.rotation.z) * Math.min(1, dt * 12);
    }
    for (const c of L.catapults) {
      c.kick = Math.max(0, c.kick - dt * 1.2);
      const target = c.kick > 0.55 ? -0.34 : 0.2;
      c.tilt += (target - c.tilt) * Math.min(1, dt * (c.kick > 0.55 ? 30 : 4));
      c.plank.rotation.z = c.tilt;
    }
    chandGroup.rotation.z = -CH.theta;
    chandDisc.rotation.z = CH.theta;
    cordMesh.visible = CH.phase === 'rest';

    const pos = water.geometry.attributes.position;
    for (let i = 0; i < pos.count; i++) pos.setZ(i, Math.sin(pos.getX(i) * 0.9 + t * 1.6) * 0.05 + Math.cos(pos.getY(i) * 1.1 + t * 1.2) * 0.05);
    pos.needsUpdate = true;
    for (const f of foam) f.mesh.position.y = 11.5 + Math.sin(t * 1.5 + f.phase) * 0.06;

    for (const p of L.pickups) {
      if (p.taken) continue;
      p.group.position.set(p.x, p.y + Math.sin(t * 2.4 + p.phase) * 0.12, p.z);
      p.group.rotation.y = t * 1.8 + p.phase;
    }
    for (let i = L.shards.length - 1; i >= 0; i--) {
      const s = L.shards[i];
      s.life -= dt;
      s.vy -= 22 * dt;
      s.mesh.position.x += s.vx * dt;
      s.mesh.position.y = Math.max(0.06, s.mesh.position.y + s.vy * dt);
      s.mesh.position.z += s.vz * dt;
      s.mesh.rotation.x += s.spin * dt;
      s.mesh.rotation.z += s.spin * 0.7 * dt;
      if (s.mesh.position.y <= 0.06) { s.vx *= 0.9; s.vz *= 0.9; s.spin *= 0.9; }
      if (s.life < 0.4) s.mesh.scale.setScalar(Math.max(0.01, s.life / 0.4));
      if (s.life <= 0) { scene.remove(s.mesh); L.shards.splice(i, 1); }
    }

    plate1.position.y = P.plate1 ? -0.01 : 0.03;
    pawPad.material.emissiveIntensity = P.pawDown || P.latched ? 1 : 0.25 + Math.sin(t * 3) * 0.1;
    pawPad.position.y = PAW.y + (P.pawDown ? 0.01 : 0.05);
    heavyPlate.position.y = P.heavyPlate ? 24.02 : 24.06;
    heavyPlate.material.emissive.set(P.heavyPlate ? '#7a4a00' : '#000000');
    for (const c of chimes) {
      const awake = P.heavyPlate || P.dinnerOpen;
      c.pad.material.emissiveIntensity = P.dinnerOpen ? 1 : c.lit > 0 ? 1.2 : awake ? 0.3 + Math.sin(t * 4) * 0.1 : 0;
      c.ring = Math.max(0, c.ring - dt * 1.5);
      c.bell.rotation.z = Math.sin(t * 22) * 0.35 * c.ring;
    }
    for (const l of L.lifts) l.lamp.material.color.set(l.powered ? '#8cf58a' : '#6b5a4a');

    // Signs fade in near whichever cat you are driving.
    for (const s of L.signs) {
      const d = Math.hypot(focus.x - s.x, (focus.y - s.y) * 1.4);
      const want = G.state !== 'title' && G.state !== 'victory' && s.when() && d < 9 ? 1 : 0;
      const m = s.sprite.material;
      m.opacity += (want - m.opacity) * Math.min(1, dt * 5);
      s.sprite.visible = m.opacity > 0.02;
      s.sprite.position.y = s.y + Math.sin(t * 1.3 + s.x) * 0.08;
    }
  };

  // Hooks the walkthrough test uses to aim at things.
  L.debug = { CH, PAW, chimes, HP, lift1, lift2, gate1, gate3, dinnerGate, bridge, chandSolid, plate1Zone, tile };
  void beamTexture;
  return L;
}
