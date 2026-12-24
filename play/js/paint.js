// paint.js — hand-painted storybook look: procedural textures, toon materials, signs.
import * as THREE from 'three';

// Small deterministic RNG so the painted world looks the same every run.
export function rng(seed) {
  let a = seed >>> 0;
  return function () {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

let gradient = null;
export function gradientMap() {
  if (!gradient) {
    const data = new Uint8Array([110, 170, 220, 255]);
    gradient = new THREE.DataTexture(data, 4, 1, THREE.RedFormat);
    gradient.minFilter = gradient.magFilter = THREE.NearestFilter;
    gradient.needsUpdate = true;
  }
  return gradient;
}

function shade(hex, amount) {
  const c = new THREE.Color(hex);
  const hsl = {};
  c.getHSL(hsl);
  c.setHSL(hsl.h, hsl.s, Math.min(1, Math.max(0, hsl.l + amount)));
  return '#' + c.getHexString();
}

// A canvas of soft overlapping brush dabs over a base colour, plus an optional pattern.
export function paintTexture(base, opts = {}) {
  const size = opts.size || 256;
  const rand = rng(opts.seed || 7);
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const g = canvas.getContext('2d');
  g.fillStyle = base;
  g.fillRect(0, 0, size, size);

  const pattern = opts.pattern;
  if (pattern === 'stripes') {
    const n = opts.count || 8;
    for (let i = 0; i < n; i++) {
      g.fillStyle = i % 2 ? shade(base, 0.05) : shade(base, -0.04);
      g.fillRect((i * size) / n, 0, size / n + 1, size);
    }
  } else if (pattern === 'planks') {
    const n = opts.count || 5;
    for (let i = 0; i < n; i++) {
      g.fillStyle = shade(base, (rand() - 0.5) * 0.1);
      g.fillRect(0, (i * size) / n, size, size / n);
      g.fillStyle = shade(base, -0.18);
      g.fillRect(0, (i * size) / n, size, 3);
      const cut = rand() * size;
      g.fillRect(cut, (i * size) / n, 3, size / n);
    }
  } else if (pattern === 'tiles') {
    const n = opts.count || 4;
    const cell = size / n;
    for (let i = 0; i < n; i++) {
      for (let j = 0; j < n; j++) {
        g.fillStyle = shade(base, (rand() - 0.5) * 0.09);
        g.fillRect(i * cell + 3, j * cell + 3, cell - 6, cell - 6);
      }
    }
    g.fillStyle = shade(base, -0.22);
    for (let i = 0; i <= n; i++) {
      g.fillRect(i * cell - 2, 0, 4, size);
      g.fillRect(0, i * cell - 2, size, 4);
    }
  } else if (pattern === 'rug') {
    const accent = opts.accent || '#f6d9a0';
    g.strokeStyle = accent;
    g.lineWidth = 10;
    g.strokeRect(18, 18, size - 36, size - 36);
    g.lineWidth = 4;
    g.strokeRect(38, 38, size - 76, size - 76);
    g.fillStyle = accent;
    for (let i = 0; i < 4; i++) {
      for (let j = 0; j < 4; j++) {
        g.save();
        g.translate(64 + i * 43, 64 + j * 43);
        g.rotate(Math.PI / 4);
        g.fillRect(-7, -7, 14, 14);
        g.restore();
      }
    }
  }

  // Watercolour dabs.
  const blots = opts.blots === undefined ? 70 : opts.blots;
  const variance = opts.variance || 0.1;
  for (let i = 0; i < blots; i++) {
    const x = rand() * size;
    const y = rand() * size;
    const rx = 10 + rand() * 46;
    const ry = 6 + rand() * 24;
    g.fillStyle = shade(base, (rand() - 0.5) * 2 * variance);
    g.globalAlpha = 0.1 + rand() * 0.16;
    // Draw wrapped so the texture tiles without seams.
    for (const ox of [-size, 0, size]) {
      for (const oy of [-size, 0, size]) {
        g.beginPath();
        g.ellipse(x + ox, y + oy, rx, ry, rand() * Math.PI, 0, Math.PI * 2);
        g.fill();
      }
    }
  }
  g.globalAlpha = 1;

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

export function toon(color, opts = {}) {
  return new THREE.MeshToonMaterial({
    color: opts.map ? '#ffffff' : color,
    map: opts.map || null,
    gradientMap: gradientMap(),
    emissive: opts.emissive || '#000000',
    emissiveIntensity: opts.emissiveIntensity === undefined ? 1 : opts.emissiveIntensity,
    transparent: !!opts.transparent,
    opacity: opts.opacity === undefined ? 1 : opts.opacity,
    side: opts.side || THREE.FrontSide,
  });
}

// Painted material: base colour + dabs (+ pattern). `scale` = world units per texture repeat.
export function painted(color, opts = {}) {
  const material = toon(color, { map: paintTexture(color, opts) });
  material.userData.uvScale = opts.scale || 4;
  return material;
}

// Rescale a BoxGeometry's UVs so textures keep a constant world size on every face.
export function scaleBoxUVs(geometry, w, h, d, unit) {
  const uv = geometry.attributes.uv;
  const dims = [
    [d, h], [d, h], // +x, -x
    [w, d], [w, d], // +y, -y
    [w, h], [w, h], // +z, -z
  ];
  for (let face = 0; face < 6; face++) {
    for (let i = 0; i < 4; i++) {
      const k = face * 4 + i;
      uv.setXY(k, (uv.getX(k) * dims[face][0]) / unit, (uv.getY(k) * dims[face][1]) / unit);
    }
  }
  uv.needsUpdate = true;
}

// Soft round dot, used for particles, dust motes and glows.
export function dotTexture() {
  const size = 64;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const g = canvas.getContext('2d');
  const grad = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  grad.addColorStop(0, 'rgba(255,255,255,1)');
  grad.addColorStop(0.35, 'rgba(255,255,255,0.75)');
  grad.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = grad;
  g.fillRect(0, 0, size, size);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

// Vertical fade used by sunbeam shafts.
export function beamTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = 64;
  canvas.height = 256;
  const g = canvas.getContext('2d');
  const grad = g.createLinearGradient(0, 0, 0, 256);
  grad.addColorStop(0, 'rgba(255,236,170,0.55)');
  grad.addColorStop(1, 'rgba(255,236,170,0)');
  g.fillStyle = grad;
  g.fillRect(0, 0, 64, 256);
  const side = g.createLinearGradient(0, 0, 64, 0);
  side.addColorStop(0, 'rgba(0,0,0,1)');
  side.addColorStop(0.25, 'rgba(0,0,0,0)');
  side.addColorStop(0.75, 'rgba(0,0,0,0)');
  side.addColorStop(1, 'rgba(0,0,0,1)');
  g.globalCompositeOperation = 'destination-out';
  g.fillStyle = side;
  g.fillRect(0, 0, 64, 256);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

const LABEL_FONT = '"Baloo 2", "Trebuchet MS", "Comic Sans MS", sans-serif';

function wrapLines(g, text, maxWidth) {
  const lines = [];
  for (const paragraph of text.split('\n')) {
    let line = '';
    for (const word of paragraph.split(' ')) {
      const attempt = line ? line + ' ' + word : word;
      if (g.measureText(attempt).width > maxWidth && line) {
        lines.push(line);
        line = word;
      } else {
        line = attempt;
      }
    }
    lines.push(line);
  }
  return lines;
}

// A parchment sign that floats in the world (a Sprite, so it always faces the camera).
export function makeSign(text, opts = {}) {
  const fontSize = opts.fontSize || 34;
  const pad = 22;
  const maxWidth = opts.maxWidth || 520;
  const canvas = document.createElement('canvas');
  let g = canvas.getContext('2d');
  g.font = `700 ${fontSize}px ${LABEL_FONT}`;
  const lines = wrapLines(g, text, maxWidth);
  const width = Math.ceil(Math.max(...lines.map((l) => g.measureText(l).width))) + pad * 2;
  const height = Math.ceil(lines.length * fontSize * 1.2) + pad * 2;
  canvas.width = width;
  canvas.height = height;
  g = canvas.getContext('2d');
  const radius = 20;
  g.beginPath();
  g.roundRect(3, 3, width - 6, height - 6, radius);
  g.fillStyle = opts.background || 'rgba(255,246,222,0.94)';
  g.fill();
  g.lineWidth = 5;
  g.strokeStyle = opts.border || '#c98a4b';
  g.stroke();
  g.font = `700 ${fontSize}px ${LABEL_FONT}`;
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillStyle = opts.color || '#4a2f3a';
  lines.forEach((line, i) => {
    g.fillText(line, width / 2, pad + fontSize * 0.6 + i * fontSize * 1.2);
  });
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  const material = new THREE.SpriteMaterial({ map: tex, transparent: true, depthWrite: false, depthTest: opts.depthTest !== false });
  const sprite = new THREE.Sprite(material);
  const worldHeight = (opts.scale || 0.011) * height;
  sprite.scale.set((worldHeight * width) / height, worldHeight, 1);
  sprite.renderOrder = 10;
  return sprite;
}
