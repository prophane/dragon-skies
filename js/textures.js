import * as THREE from '../lib/three.module.js';

// Cache module : une seule génération par palier de qualité
const LIBRARY_CACHE = new Map();

// Générateur pseudo-aléatoire déterministe (Mulberry32)
function createRng(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function createCanvas(size) {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  return canvas;
}

function configureTexture(tex, repeatX, repeatY, isColor, anisotropy) {
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeatX, repeatY);
  tex.colorSpace = isColor ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  tex.anisotropy = anisotropy;
  tex.generateMipmaps = true;
  tex.needsUpdate = true;
  return tex;
}

// Dessine une ellipse répétée aux bords pour un raccord sans couture
function fillWrappedEllipse(ctx, size, x, y, rx, ry, rot = 0) {
  for (let oy = -size; oy <= size; oy += size) {
    for (let ox = -size; ox <= size; ox += size) {
      ctx.beginPath();
      ctx.ellipse(x + ox, y + oy, rx, ry, rot, 0, Math.PI * 2);
      ctx.fill();
    }
  }
}

function createBarkTexture(size, repeatX, repeatY, anisotropy) {
  const canvas = createCanvas(size);
  const ctx = canvas.getContext('2d');
  const rng = createRng(104729);

  ctx.fillStyle = '#5c3a21';
  ctx.fillRect(0, 0, size, size);

  // Stries verticales irrégulières (claires et foncées)
  const streakCount = Math.floor(size * 1.4);
  for (let i = 0; i < streakCount; i++) {
    const x = rng() * size;
    const w = 1 + rng() * (size / 24);
    const y = rng() * size;
    const h = size * (0.25 + rng() * 0.65);
    const tone = rng();
    if (tone < 0.45) {
      ctx.fillStyle = 'rgba(42, 22, 11, 0.45)';
    } else if (tone < 0.8) {
      ctx.fillStyle = 'rgba(126, 84, 50, 0.35)';
    } else {
      ctx.fillStyle = 'rgba(150, 105, 66, 0.25)';
    }
    ctx.fillRect(x, y, w, h);
    if (y + h > size) {
      ctx.fillRect(x, y - size, w, h);
    }
  }

  // Nœuds occasionnels
  const knotCount = Math.max(2, Math.floor(size / 32));
  for (let i = 0; i < knotCount; i++) {
    const kx = rng() * size;
    const ky = rng() * size;
    const rx = size * (0.03 + rng() * 0.03);
    const ry = size * (0.06 + rng() * 0.05);
    ctx.fillStyle = 'rgba(34, 18, 9, 0.65)';
    fillWrappedEllipse(ctx, size, kx, ky, rx, ry);
    ctx.fillStyle = 'rgba(110, 72, 42, 0.45)';
    fillWrappedEllipse(ctx, size, kx, ky, rx * 0.45, ry * 0.45);
  }

  const tex = new THREE.CanvasTexture(canvas);
  return configureTexture(tex, repeatX, repeatY, true, anisotropy);
}

function createLeavesTexture(size, repeatX, repeatY, anisotropy) {
  const canvas = createCanvas(size);
  const ctx = canvas.getContext('2d');
  const rng = createRng(224737);

  // Fond lumineux pour préserver la teinte appliquée par setColorAt
  ctx.fillStyle = '#8ec77b';
  ctx.fillRect(0, 0, size, size);

  const greens = ['#a6dc8f', '#7ab868', '#c0eba4'];
  const dabCount = Math.floor(size * 3.5);
  for (let i = 0; i < dabCount; i++) {
    const x = rng() * size;
    const y = rng() * size;
    const rx = size * (0.03 + rng() * 0.045);
    const ry = size * (0.025 + rng() * 0.04);
    ctx.fillStyle = greens[Math.floor(rng() * greens.length)];
    fillWrappedEllipse(ctx, size, x, y, rx, ry, rng() * Math.PI);
  }

  // Petits trous sombres entre les feuilles
  const holeCount = Math.floor(size * 0.9);
  ctx.fillStyle = 'rgba(34, 58, 28, 0.65)';
  for (let i = 0; i < holeCount; i++) {
    const x = rng() * size;
    const y = rng() * size;
    const r = size * (0.014 + rng() * 0.022);
    fillWrappedEllipse(ctx, size, x, y, r, r);
  }

  const tex = new THREE.CanvasTexture(canvas);
  return configureTexture(tex, repeatX, repeatY, true, anisotropy);
}

function createRockTextures(size, repeatX, repeatY, anisotropy) {
  const canvas = createCanvas(size);
  const ctx = canvas.getContext('2d');
  const imgData = ctx.createImageData(size, size);
  const pixels = imgData.data;
  const rng = createRng(350377);

  // Grille de hauteur périodique pour la roche et sa normal map
  const heights = new Float32Array(size * size);
  for (let y = 0; y < size; y++) {
    const v = (y / size) * Math.PI * 2;
    for (let x = 0; x < size; x++) {
      const u = (x / size) * Math.PI * 2;
      const baseWave =
        0.5 +
        0.2 * Math.sin(u * 3 + v * 2) +
        0.15 * Math.cos(u * 5 - v * 4);
      const grain = (rng() - 0.5) * 0.55;
      const speckle = rng() < 0.14 ? (rng() < 0.5 ? -0.35 : 0.35) : 0;
      const h = Math.max(0, Math.min(1, baseWave + grain + speckle));
      heights[y * size + x] = h;

      // Moucheture granitée gris / blanc / noir (luminosité moyenne haute)
      const lum = Math.round(95 + h * 135);
      const idx = (y * size + x) * 4;
      pixels[idx] = lum;
      pixels[idx + 1] = lum;
      pixels[idx + 2] = Math.min(255, lum + 3);
      pixels[idx + 3] = 255;
    }
  }
  ctx.putImageData(imgData, 0, 0);

  const rockTex = configureTexture(
    new THREE.CanvasTexture(canvas),
    repeatX,
    repeatY,
    true,
    anisotropy
  );

  // Normal map simple dérivée du champ de hauteur
  const normalData = new Uint8Array(size * size * 4);
  const strength = 1.6;
  for (let y = 0; y < size; y++) {
    const yPrev = (y - 1 + size) % size;
    const yNext = (y + 1) % size;
    for (let x = 0; x < size; x++) {
      const xPrev = (x - 1 + size) % size;
      const xNext = (x + 1) % size;

      const dhdx = (heights[y * size + xNext] - heights[y * size + xPrev]) * strength;
      const dhdy = (heights[yNext * size + x] - heights[yPrev * size + x]) * strength;

      let nx = -dhdx;
      let ny = -dhdy;
      let nz = 1.0;
      const invLen = 1 / Math.hypot(nx, ny, nz);
      nx *= invLen;
      ny *= invLen;
      nz *= invLen;

      const idx = (y * size + x) * 4;
      normalData[idx] = Math.round((nx * 0.5 + 0.5) * 255);
      normalData[idx + 1] = Math.round((ny * 0.5 + 0.5) * 255);
      normalData[idx + 2] = Math.round((nz * 0.5 + 0.5) * 255);
      normalData[idx + 3] = 255;
    }
  }

  const rockNormalTex = configureTexture(
    new THREE.DataTexture(normalData, size, size, THREE.RGBAFormat),
    repeatX,
    repeatY,
    false,
    anisotropy
  );

  return { rock: rockTex, rockNormal: rockNormalTex };
}

function createGrassTexture(size, repeatX, repeatY, anisotropy) {
  const canvas = createCanvas(size);
  const ctx = canvas.getContext('2d');
  const rng = createRng(479001);

  // Teinte claire neutre-herbeuse pour moduler proprement les vertexColors
  ctx.fillStyle = '#d4dfc2';
  ctx.fillRect(0, 0, size, size);

  // Mottes et taches d'herbe / terre
  const patches = ['#c2d1ab', '#e2e9d2', '#b7c29e', '#c9bfa3'];
  const patchCount = Math.floor(size * 1.6);
  for (let i = 0; i < patchCount; i++) {
    const x = rng() * size;
    const y = rng() * size;
    const rx = size * (0.03 + rng() * 0.06);
    const ry = size * (0.025 + rng() * 0.05);
    ctx.fillStyle = patches[Math.floor(rng() * patches.length)];
    fillWrappedEllipse(ctx, size, x, y, rx, ry, rng() * Math.PI);
  }

  // Fins brins / grains de sol
  const grainCount = Math.floor(size * 2.4);
  for (let i = 0; i < grainCount; i++) {
    const x = rng() * size;
    const y = rng() * size;
    const r = size * (0.006 + rng() * 0.01);
    ctx.fillStyle = rng() < 0.5 ? 'rgba(130, 148, 108, 0.35)' : 'rgba(245, 248, 236, 0.35)';
    fillWrappedEllipse(ctx, size, x, y, r, r * 1.4);
  }

  const tex = new THREE.CanvasTexture(canvas);
  return configureTexture(tex, repeatX, repeatY, true, anisotropy);
}

function createDragonScaleTexture(size, repeatX, repeatY, anisotropy) {
  const canvas = createCanvas(size);
  const ctx = canvas.getContext('2d');

  // Base neutre blanc-gris pour être teintée par material.color sous ACES
  ctx.fillStyle = '#efefef';
  ctx.fillRect(0, 0, size, size);

  const cols = 8;
  const rows = 8;
  const cellW = size / cols;
  const cellH = size / rows;
  const radius = cellW * 0.58;

  ctx.lineWidth = Math.max(1.2, size / 64);

  for (let r = -1; r <= rows + 1; r++) {
    const offsetX = (r & 1) === 1 ? cellW * 0.5 : 0;
    const cy = r * cellH;
    for (let c = -1; c <= cols + 1; c++) {
      const cx = c * cellW + offsetX;

      // Léger dégradé intérieur d'écaille
      const grad = ctx.createRadialGradient(cx, cy - radius * 0.2, radius * 0.1, cx, cy, radius);
      grad.addColorStop(0, '#ffffff');
      grad.addColorStop(0.75, '#e0e0e0');
      grad.addColorStop(1, '#c2c2c2');

      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.arc(cx, cy, radius, 0, Math.PI);
      ctx.closePath();
      ctx.fill();

      // Contour en arc de cercle
      ctx.strokeStyle = '#9e9e9e';
      ctx.beginPath();
      ctx.arc(cx, cy, radius, 0.08 * Math.PI, 0.92 * Math.PI);
      ctx.stroke();
    }
  }

  const tex = new THREE.CanvasTexture(canvas);
  return configureTexture(tex, repeatX, repeatY, true, anisotropy);
}

/**
 * Retourne la bibliothèque de textures procédurales mise en cache pour une qualité donnée.
 */
export function createTextureLibrary(qualityKey = 'medium', renderer = null) {
  const key = qualityKey === 'low' || qualityKey === 'high' ? qualityKey : 'medium';
  if (LIBRARY_CACHE.has(key)) {
    return LIBRARY_CACHE.get(key);
  }

  const isLow = key === 'low';
  const baseSize = isLow ? 64 : 128;
  const grassSize = isLow ? 64 : 256;

  const maxAniso = renderer?.capabilities?.getMaxAnisotropy
    ? renderer.capabilities.getMaxAnisotropy()
    : 1;
  const anisotropy = Math.min(4, Math.max(1, maxAniso));

  const bark = createBarkTexture(baseSize, isLow ? 1 : 2, isLow ? 3 : 6, anisotropy);
  const leaves = createLeavesTexture(baseSize, isLow ? 2 : 3, isLow ? 2 : 3, anisotropy);
  const { rock, rockNormal } = createRockTextures(
    baseSize,
    isLow ? 1 : 2,
    isLow ? 1 : 2,
    anisotropy
  );
  const grass = createGrassTexture(grassSize, isLow ? 12 : 24, isLow ? 12 : 24, anisotropy);
  const dragonScale = createDragonScaleTexture(
    baseSize,
    isLow ? 2 : 4,
    isLow ? 2 : 4,
    anisotropy
  );

  const library = { bark, leaves, rock, rockNormal, grass, dragonScale };
  LIBRARY_CACHE.set(key, library);
  return library;
}
