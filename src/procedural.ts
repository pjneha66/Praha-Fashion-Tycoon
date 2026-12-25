import * as THREE from 'three';

// ---------------------------------------------------------------------------
// Deterministic noise & helpers
// ---------------------------------------------------------------------------

export function clampNum(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

export function hash2(x: number, y: number, seed = 0): number {
  const value = Math.sin(x * 127.1 + y * 311.7 + seed * 74.7) * 43758.5453123;
  return value - Math.floor(value);
}

export function hash3(x: number, y: number, z: number, seed = 0): number {
  const value = Math.sin(x * 12.9898 + y * 78.233 + z * 37.719 + seed * 91.7) * 43758.5453123;
  return value - Math.floor(value);
}

function smoothCurve(t: number): number {
  return t * t * (3 - 2 * t);
}

export function valueNoise2(x: number, y: number, seed = 0): number {
  const xi = Math.floor(x);
  const yi = Math.floor(y);
  const xf = x - xi;
  const yf = y - yi;
  const u = smoothCurve(xf);
  const v = smoothCurve(yf);
  const a = hash2(xi, yi, seed);
  const b = hash2(xi + 1, yi, seed);
  const c = hash2(xi, yi + 1, seed);
  const d = hash2(xi + 1, yi + 1, seed);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}

export function fbm2(x: number, y: number, seed = 0, octaves = 4, lacunarity = 2, gain = 0.5): number {
  let amplitude = 0.5;
  let frequency = 1;
  let sum = 0;
  let norm = 0;
  for (let i = 0; i < octaves; i++) {
    sum += amplitude * valueNoise2(x * frequency, y * frequency, seed + i * 17.3);
    norm += amplitude;
    frequency *= lacunarity;
    amplitude *= gain;
  }
  return norm > 0 ? sum / norm : 0;
}

export function ridged2(x: number, y: number, seed = 0, octaves = 4): number {
  let amplitude = 0.5;
  let frequency = 1;
  let sum = 0;
  let norm = 0;
  for (let i = 0; i < octaves; i++) {
    const n = valueNoise2(x * frequency, y * frequency, seed + i * 23.1);
    const ridge = 1 - Math.abs(2 * n - 1);
    sum += amplitude * ridge * ridge;
    norm += amplitude;
    frequency *= 2.03;
    amplitude *= 0.5;
  }
  return norm > 0 ? sum / norm : 0;
}

export interface WorleySample {
  f1: number;
  f2: number;
  cellX: number;
  cellY: number;
}

export function worley2(x: number, y: number, seed = 0): WorleySample {
  const xi = Math.floor(x);
  const yi = Math.floor(y);
  let f1 = 8;
  let f2 = 8;
  let cellX = 0;
  let cellY = 0;
  for (let oy = -1; oy <= 1; oy++) {
    for (let ox = -1; ox <= 1; ox++) {
      const cx = xi + ox;
      const cy = yi + oy;
      const px = cx + hash2(cx, cy, seed);
      const py = cy + hash2(cx, cy, seed + 5.3);
      const dx = px - x;
      const dy = py - y;
      const dist = Math.sqrt(dx * dx + dy * dy);
      if (dist < f1) {
        f2 = f1;
        f1 = dist;
        cellX = cx;
        cellY = cy;
      } else if (dist < f2) {
        f2 = dist;
      }
    }
  }
  return { f1, f2, cellX, cellY };
}

export function seededRandom(seed: number): () => number {
  let value = (Math.floor(Math.abs(seed)) + 3) * 2654435761;
  return () => {
    value = (value * 1664525 + 1013904223) >>> 0;
    return value / 0x100000000;
  };
}

// ---------------------------------------------------------------------------
// Data / canvas texture helpers
// ---------------------------------------------------------------------------

function configureTiled(texture: THREE.Texture, srgb: boolean, repeat = true): void {
  texture.wrapS = repeat ? THREE.RepeatWrapping : THREE.ClampToEdgeWrapping;
  texture.wrapT = repeat ? THREE.RepeatWrapping : THREE.ClampToEdgeWrapping;
  texture.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  texture.magFilter = THREE.LinearFilter;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.generateMipmaps = true;
  texture.needsUpdate = true;
}

function dataTexture(data: Uint8Array, width: number, height: number, srgb: boolean, repeat = true): THREE.DataTexture {
  const texture = new THREE.DataTexture(data, width, height, THREE.RGBAFormat, THREE.UnsignedByteType);
  configureTiled(texture, srgb, repeat);
  return texture;
}

function canvasTexture(canvas: HTMLCanvasElement, srgb = true): THREE.CanvasTexture {
  const texture = new THREE.CanvasTexture(canvas);
  configureTiled(texture, srgb, false);
  texture.anisotropy = 4;
  return texture;
}

function makeCanvas(width: number, height: number): { canvas: HTMLCanvasElement; ctx: CanvasRenderingContext2D } | null {
  if (typeof document === 'undefined') return null;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  return { canvas, ctx };
}

export interface PbrTextureSet {
  map: THREE.DataTexture | null;
  normalMap: THREE.Texture | null;
  roughnessMap: THREE.Texture | null;
  displacementMap: THREE.Texture | null;
}

function normalFromHeight(height: Float32Array, width: number, heightPx: number, strength: number): THREE.DataTexture {
  const data = new Uint8Array(width * heightPx * 4);
  const sample = (x: number, y: number): number => {
    const wx = ((x % width) + width) % width;
    const wy = ((y % heightPx) + heightPx) % heightPx;
    return height[wy * width + wx]!;
  };
  for (let y = 0; y < heightPx; y++) {
    for (let x = 0; x < width; x++) {
      const dx = (sample(x + 1, y) - sample(x - 1, y)) * strength;
      const dy = (sample(x, y + 1) - sample(x, y - 1)) * strength;
      let nx = -dx;
      let ny = -dy;
      let nz = 1;
      const inv = 1 / Math.sqrt(nx * nx + ny * ny + nz * nz);
      nx *= inv;
      ny *= inv;
      nz *= inv;
      const o = (y * width + x) * 4;
      data[o] = Math.round((nx * 0.5 + 0.5) * 255);
      data[o + 1] = Math.round((ny * 0.5 + 0.5) * 255);
      data[o + 2] = Math.round((nz * 0.5 + 0.5) * 255);
      data[o + 3] = 255;
    }
  }
  return dataTexture(data, width, heightPx, false);
}

function grayTexture(height: Float32Array, width: number, heightPx: number): THREE.DataTexture {
  const data = new Uint8Array(width * heightPx * 4);
  for (let i = 0; i < width * heightPx; i++) {
    const value = Math.round(clampNum(height[i] ?? 0, 0, 1) * 255);
    data[i * 4] = value;
    data[i * 4 + 1] = value;
    data[i * 4 + 2] = value;
    data[i * 4 + 3] = 255;
  }
  return dataTexture(data, width, heightPx, false);
}

// ---------------------------------------------------------------------------
// Rock / cliff textures (displacement + cracked strata + moss)
// ---------------------------------------------------------------------------

let rockCache: PbrTextureSet | null = null;

export function getRockTextureSet(): PbrTextureSet {
  if (rockCache) return rockCache;
  const size = 256;
  const albedo = new Uint8Array(size * size * 4);
  const height = new Float32Array(size * size);
  const rough = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const v = y / size;
      const strata = fbm2(u * 5.5, v * 11.0, 11, 4);
      const crag = ridged2(u * 6.0 + strata * 1.4, v * 8.0 - strata * 1.2, 37, 4);
      const cells = worley2(u * 8.5, v * 8.5, 71);
      const crack = 1 - clampNum((cells.f2 - cells.f1) * 9.0, 0, 1);
      const fine = fbm2(u * 26, v * 26, 143, 2);
      let h = crag * 0.64 + strata * 0.3 - crack * 0.28 + fine * 0.16;
      h = clampNum(h * 0.72 + 0.32, 0, 1);
      height[y * size + x] = h;
      const moss = clampNum((fbm2(u * 3.3, v * 3.3, 203, 3) - 0.5) * 2.6 + (1 - h) * 0.5 - 0.18, 0, 1);
      const tone = 0.26 + strata * 0.28 + crag * 0.22 + fine * 0.1 - crack * 0.13;
      const r = clampNum(tone * 1.02 + moss * 0.08, 0, 1);
      const g = clampNum(tone * 0.95 + moss * 0.22, 0, 1);
      const b = clampNum(tone * 0.86 + moss * 0.04, 0, 1);
      const o = (y * size + x) * 4;
      albedo[o] = Math.round(r * 255);
      albedo[o + 1] = Math.round(g * 255);
      albedo[o + 2] = Math.round(b * 255);
      albedo[o + 3] = 255;
      const roughness = clampNum(0.86 - moss * 0.16 - crag * 0.1, 0.4, 1);
      const rv = Math.round(roughness * 255);
      rough[o] = rv;
      rough[o + 1] = rv;
      rough[o + 2] = rv;
      rough[o + 3] = 255;
    }
  }
  rockCache = {
    map: dataTexture(albedo, size, size, true),
    normalMap: normalFromHeight(height, size, size, 9),
    roughnessMap: dataTexture(rough, size, size, false),
    displacementMap: grayTexture(height, size, size),
  };
  return rockCache;
}

// ---------------------------------------------------------------------------
// Bark, wood, roof tiles, moss ground, pond pebbles
// ---------------------------------------------------------------------------

let barkCache: { map: THREE.DataTexture; normalMap: THREE.DataTexture } | null = null;

export function getBarkTextures(): { map: THREE.DataTexture; normalMap: THREE.DataTexture } {
  if (barkCache) return barkCache;
  const w = 128;
  const h = 256;
  const albedo = new Uint8Array(w * h * 4);
  const height = new Float32Array(w * h);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const u = x / w;
      const v = y / h;
      const ridges = ridged2(u * 9.0 + fbm2(u * 3, v * 2, 5, 2) * 0.8, v * 2.6, 19, 3);
      const fine = fbm2(u * 28, v * 14, 53, 2);
      const value = clampNum(ridges * 0.78 + fine * 0.22, 0, 1);
      height[y * w + x] = value;
      const o = (y * w + x) * 4;
      albedo[o] = Math.round(clampNum(0.22 + value * 0.28, 0, 1) * 255);
      albedo[o + 1] = Math.round(clampNum(0.17 + value * 0.2, 0, 1) * 255);
      albedo[o + 2] = Math.round(clampNum(0.13 + value * 0.13, 0, 1) * 255);
      albedo[o + 3] = 255;
    }
  }
  barkCache = {
    map: dataTexture(albedo, w, h, true),
    normalMap: normalFromHeight(height, w, h, 7),
  };
  return barkCache;
}

let woodCache: PbrTextureSet | null = null;

export function getWoodTextureSet(): PbrTextureSet {
  if (woodCache) return woodCache;
  const size = 256;
  const albedo = new Uint8Array(size * size * 4);
  const height = new Float32Array(size * size);
  const rough = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const v = y / size;
      const warp = fbm2(u * 4.2, v * 1.8, 29, 3) * 0.5;
      const wave = Math.sin((v * 8.0 + warp * 5.0 + u * 1.5) * Math.PI) * 0.5 + 0.5;
      const streak = fbm2(u * 34, v * 5.0, 61, 2);
      const plank = Math.abs(((u * 4.0) % 1) - 0.5) < 0.012 ? 0.25 : 1;
      const value = clampNum((wave * 0.5 + streak * 0.5) * plank, 0, 1);
      height[y * size + x] = value;
      const o = (y * size + x) * 4;
      albedo[o] = Math.round(clampNum(0.3 + value * 0.32, 0, 1) * 255);
      albedo[o + 1] = Math.round(clampNum(0.2 + value * 0.22, 0, 1) * 255);
      albedo[o + 2] = Math.round(clampNum(0.12 + value * 0.13, 0, 1) * 255);
      albedo[o + 3] = 255;
      const rv = Math.round(clampNum(0.74 - value * 0.18, 0.4, 0.95) * 255);
      rough[o] = rv;
      rough[o + 1] = rv;
      rough[o + 2] = rv;
      rough[o + 3] = 255;
    }
  }
  woodCache = {
    map: dataTexture(albedo, size, size, true),
    normalMap: normalFromHeight(height, size, size, 4),
    roughnessMap: dataTexture(rough, size, size, false),
    displacementMap: null,
  };
  return woodCache;
}

let roofTileCache: PbrTextureSet | null = null;

export function getRoofTileTextureSet(): PbrTextureSet {
  if (roofTileCache) return roofTileCache;
  const size = 256;
  const albedo = new Uint8Array(size * size * 4);
  const height = new Float32Array(size * size);
  const rough = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const v = y / size;
      // Barrel tiles running down the slope (v), rows overlapping every 1/4.
      const channel = Math.abs(Math.sin(u * Math.PI * 8.0));
      const rowPhase = (v * 4.0) % 1;
      const overlap = rowPhase < 0.08 ? 0.35 : 1;
      const glazed = fbm2(u * 9.0, v * 7.0, 83, 3);
      const h = clampNum((channel * 0.75 + (1 - rowPhase) * 0.25) * overlap, 0, 1);
      height[y * size + x] = h;
      const o = (y * size + x) * 4;
      const base = 0.22 + glazed * 0.18 + (1 - rowPhase) * 0.1;
      albedo[o] = Math.round(clampNum(base * 0.62, 0, 1) * 255);
      albedo[o + 1] = Math.round(clampNum(base * 1.18 + channel * 0.08, 0, 1) * 255);
      albedo[o + 2] = Math.round(clampNum(base * 1.12 + channel * 0.06, 0, 1) * 255);
      albedo[o + 3] = 255;
      const rv = Math.round(clampNum(0.22 + glazed * 0.28 + (1 - channel) * 0.25, 0.12, 0.8) * 255);
      rough[o] = rv;
      rough[o + 1] = rv;
      rough[o + 2] = rv;
      rough[o + 3] = 255;
    }
  }
  roofTileCache = {
    map: dataTexture(albedo, size, size, true),
    normalMap: normalFromHeight(height, size, size, 5),
    roughnessMap: dataTexture(rough, size, size, false),
    displacementMap: null,
  };
  return roofTileCache;
}

let mossGroundCache: PbrTextureSet | null = null;

export function getMossGroundTextureSet(): PbrTextureSet {
  if (mossGroundCache) return mossGroundCache;
  const size = 256;
  const albedo = new Uint8Array(size * size * 4);
  const height = new Float32Array(size * size);
  const rough = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const v = y / size;
      const moss = fbm2(u * 7.0, v * 7.0, 97, 4);
      const clover = fbm2(u * 22, v * 22, 131, 2);
      const earth = fbm2(u * 4.0, v * 5.0, 151, 2);
      const green = clampNum(moss * 0.75 + clover * 0.25 - earth * 0.2, 0, 1);
      height[y * size + x] = clampNum(clover * 0.6 + moss * 0.4, 0, 1);
      const o = (y * size + x) * 4;
      albedo[o] = Math.round(clampNum(0.14 + earth * 0.16 + green * 0.04, 0, 1) * 255);
      albedo[o + 1] = Math.round(clampNum(0.22 + green * 0.3, 0, 1) * 255);
      albedo[o + 2] = Math.round(clampNum(0.1 + green * 0.12, 0, 1) * 255);
      albedo[o + 3] = 255;
      const rv = Math.round(clampNum(0.92 - green * 0.12, 0.7, 1) * 255);
      rough[o] = rv;
      rough[o + 1] = rv;
      rough[o + 2] = rv;
      rough[o + 3] = 255;
    }
  }
  mossGroundCache = {
    map: dataTexture(albedo, size, size, true),
    normalMap: normalFromHeight(height, size, size, 3),
    roughnessMap: dataTexture(rough, size, size, false),
    displacementMap: null,
  };
  return mossGroundCache;
}

let pebbleCache: PbrTextureSet | null = null;

export function getPondPebbleTextureSet(): PbrTextureSet {
  if (pebbleCache) return pebbleCache;
  const size = 256;
  const albedo = new Uint8Array(size * size * 4);
  const height = new Float32Array(size * size);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const v = y / size;
      const cells = worley2(u * 10.0, v * 10.0, 211);
      const edge = clampNum((cells.f2 - cells.f1) * 6.0, 0, 1);
      const dome = clampNum(1 - cells.f1 * 1.5, 0, 1);
      const grain = fbm2(u * 30, v * 30, 17, 2);
      const tone = 0.38 + dome * 0.36 + grain * 0.12 - (1 - edge) * 0.35;
      height[y * size + x] = clampNum(edge * 0.4 + dome * 0.6, 0, 1);
      const cellTone = hash2(cells.cellX, cells.cellY, 43);
      const o = (y * size + x) * 4;
      albedo[o] = Math.round(clampNum(tone * (0.78 + cellTone * 0.22), 0, 1) * 255);
      albedo[o + 1] = Math.round(clampNum(tone * (0.8 + cellTone * 0.16), 0, 1) * 255);
      albedo[o + 2] = Math.round(clampNum(tone * (0.74 + cellTone * 0.2) * 0.94, 0, 1) * 255);
      albedo[o + 3] = 255;
    }
  }
  pebbleCache = {
    map: dataTexture(albedo, size, size, true),
    normalMap: normalFromHeight(height, size, size, 4),
    roughnessMap: null,
    displacementMap: null,
  };
  return pebbleCache;
}

// ---------------------------------------------------------------------------
// Alpha cards & sprites (canvas)
// ---------------------------------------------------------------------------

let blossomCache: THREE.CanvasTexture | null = null;

export function getBlossomCardTexture(): THREE.CanvasTexture | null {
  if (blossomCache) return blossomCache;
  const made = makeCanvas(256, 256);
  if (!made) return null;
  const { canvas, ctx } = made;
  const random = seededRandom(77);
  // A dark twig with several five-petal blossoms and buds.
  ctx.strokeStyle = '#5c3a38';
  ctx.lineWidth = 5;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(30, 214);
  ctx.quadraticCurveTo(112, 176, 168, 94);
  ctx.quadraticCurveTo(196, 58, 230, 44);
  ctx.stroke();
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(118, 168);
  ctx.quadraticCurveTo(150, 168, 186, 148);
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(86, 182);
  ctx.quadraticCurveTo(70, 140, 68, 104);
  ctx.stroke();
  const blossom = (cx: number, cy: number, radius: number, rotation: number, tint: number): void => {
    for (let i = 0; i < 5; i++) {
      const angle = rotation + (i / 5) * Math.PI * 2;
      const px = cx + Math.cos(angle) * radius * 0.62;
      const py = cy + Math.sin(angle) * radius * 0.62;
      const gradient = ctx.createRadialGradient(px, py, radius * 0.05, px, py, radius * 0.62);
      const r = Math.round(248 - tint * 16);
      const g = Math.round(178 + tint * 26);
      const b = Math.round(198 + tint * 22);
      gradient.addColorStop(0, `rgba(${r}, ${g}, ${b}, 1)`);
      gradient.addColorStop(0.65, `rgba(${r}, ${g - 16}, ${b - 6}, 0.96)`);
      gradient.addColorStop(1, 'rgba(255, 226, 232, 0.0)');
      ctx.fillStyle = gradient;
      ctx.beginPath();
      ctx.ellipse(px, py, radius * 0.46, radius * 0.34, angle, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.fillStyle = '#ffe9a8';
    ctx.beginPath();
    ctx.arc(cx, cy, radius * 0.13, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = 'rgba(214, 124, 150, 0.9)';
    ctx.beginPath();
    ctx.arc(cx, cy, radius * 0.06, 0, Math.PI * 2);
    ctx.fill();
  };
  const centers: Array<[number, number, number]> = [
    [78, 176, 26], [132, 152, 30], [168, 96, 28], [212, 64, 24], [196, 152, 22],
    [64, 110, 22], [118, 106, 24], [86, 62, 20], [52, 168, 16], [220, 116, 16],
  ];
  for (const [cx, cy, radius] of centers) blossom(cx, cy, radius, random() * Math.PI * 2, random());
  for (let i = 0; i < 7; i++) {
    const bx = 40 + random() * 190;
    const by = 40 + random() * 180;
    ctx.fillStyle = 'rgba(240, 150, 176, 0.95)';
    ctx.beginPath();
    ctx.ellipse(bx, by, 6, 8, random() * 3, 0, Math.PI * 2);
    ctx.fill();
  }
  blossomCache = canvasTexture(canvas, true);
  return blossomCache;
}

let grassCardCache: { map: THREE.CanvasTexture; alphaMap: THREE.CanvasTexture } | null = null;

function grayscaleFromCanvas(canvas: HTMLCanvasElement): THREE.CanvasTexture {
  const copy = document.createElement('canvas');
  copy.width = canvas.width;
  copy.height = canvas.height;
  const ctx = copy.getContext('2d');
  if (ctx) {
    ctx.drawImage(canvas, 0, 0);
    ctx.globalCompositeOperation = 'source-in';
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, copy.width, copy.height);
  }
  const out = new THREE.CanvasTexture(copy);
  configureTiled(out, false, false);
  return out;
}

export function getGrassCardTexture(): { map: THREE.CanvasTexture; alphaMap: THREE.CanvasTexture } | null {
  if (grassCardCache) return grassCardCache;
  const made = makeCanvas(128, 256);
  if (!made) return null;
  const { canvas, ctx } = made;
  const random = seededRandom(9);
  ctx.clearRect(0, 0, 128, 256);
  for (let i = 0; i < 26; i++) {
    const baseX = 18 + random() * 92;
    const height = 96 + random() * 150;
    const lean = (random() - 0.5) * 70;
    const width = 3.5 + random() * 3.5;
    const gradient = ctx.createLinearGradient(baseX, 256, baseX + lean, 256 - height);
    const dark = 46 + Math.round(random() * 30);
    gradient.addColorStop(0, `rgb(${dark - 12}, ${dark + 34}, ${dark - 20})`);
    gradient.addColorStop(0.6, `rgb(${dark + 16}, ${dark + 74}, ${dark - 8})`);
    gradient.addColorStop(1, `rgb(${dark + 42}, ${dark + 104}, ${dark + 16})`);
    ctx.fillStyle = gradient;
    ctx.beginPath();
    ctx.moveTo(baseX - width, 256);
    ctx.quadraticCurveTo(baseX + lean * 0.25 - width * 0.3, 256 - height * 0.55, baseX + lean, 256 - height);
    ctx.quadraticCurveTo(baseX + lean * 0.3 + width * 0.5, 256 - height * 0.5, baseX + width, 256);
    ctx.closePath();
    ctx.fill();
  }
  const map = canvasTexture(canvas, true);
  const alphaMap = grayscaleFromCanvas(canvas);
  grassCardCache = { map, alphaMap };
  return grassCardCache;
}

let ivyCache: { map: THREE.CanvasTexture; alphaMap: THREE.CanvasTexture } | null = null;

export function getIvyCardTexture(): { map: THREE.CanvasTexture; alphaMap: THREE.CanvasTexture } | null {
  if (ivyCache) return ivyCache;
  const made = makeCanvas(128, 256);
  if (!made) return null;
  const { canvas, ctx } = made;
  const random = seededRandom(31);
  ctx.clearRect(0, 0, 128, 256);
  for (let strand = 0; strand < 3; strand++) {
    const startX = 28 + strand * 36 + random() * 8;
    let x = startX;
    ctx.strokeStyle = '#2f4a22';
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.moveTo(x, 0);
    for (let y = 0; y <= 250; y += 12) {
      x += (random() - 0.5) * 9;
      ctx.lineTo(x, y);
    }
    ctx.stroke();
    let leafY = 10 + random() * 14;
    while (leafY < 246) {
      const lx = startX + Math.sin(leafY * 0.12 + strand) * 8 + (random() - 0.5) * 14;
      const size = 7 + random() * 7;
      const tone = random();
      ctx.fillStyle = `rgb(${44 + Math.round(tone * 26)}, ${88 + Math.round(tone * 42)}, ${34 + Math.round(tone * 16)})`;
      ctx.save();
      ctx.translate(lx, leafY);
      ctx.rotate((random() - 0.5) * 1.8);
      ctx.beginPath();
      ctx.ellipse(0, 0, size * 0.62, size, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
      leafY += 11 + random() * 8;
    }
  }
  const map = canvasTexture(canvas, true);
  const alphaMap = grayscaleFromCanvas(canvas);
  ivyCache = { map, alphaMap };
  return ivyCache;
}

let petalCache: THREE.CanvasTexture | null = null;

export function getPetalTexture(): THREE.CanvasTexture | null {
  if (petalCache) return petalCache;
  const made = makeCanvas(64, 64);
  if (!made) return null;
  const { canvas, ctx } = made;
  const gradient = ctx.createRadialGradient(32, 30, 2, 32, 32, 30);
  gradient.addColorStop(0, 'rgba(255, 240, 244, 1)');
  gradient.addColorStop(0.55, 'rgba(255, 196, 212, 0.95)');
  gradient.addColorStop(1, 'rgba(255, 176, 198, 0)');
  ctx.fillStyle = gradient;
  ctx.beginPath();
  ctx.moveTo(32, 6);
  ctx.bezierCurveTo(58, 14, 58, 46, 32, 58);
  ctx.bezierCurveTo(6, 46, 6, 14, 32, 6);
  ctx.fill();
  petalCache = canvasTexture(canvas, true);
  return petalCache;
}

let mistCache: THREE.CanvasTexture | null = null;

export function getMistTexture(): THREE.CanvasTexture | null {
  if (mistCache) return mistCache;
  const made = makeCanvas(128, 128);
  if (!made) return null;
  const { canvas, ctx } = made;
  const image = ctx.createImageData(128, 128);
  for (let y = 0; y < 128; y++) {
    for (let x = 0; x < 128; x++) {
      const dx = (x - 63.5) / 64;
      const dy = (y - 63.5) / 64;
      const r = Math.sqrt(dx * dx + dy * dy);
      const falloff = Math.max(0, 1 - r);
      const cloud = fbm2(x * 0.055, y * 0.055, 7, 3);
      const alpha = clampNum(falloff * falloff * (0.55 + cloud * 0.65), 0, 1);
      const o = (y * 128 + x) * 4;
      image.data[o] = 255;
      image.data[o + 1] = 255;
      image.data[o + 2] = 255;
      image.data[o + 3] = Math.round(alpha * 255);
    }
  }
  ctx.putImageData(image, 0, 0);
  mistCache = canvasTexture(canvas, true);
  mistCache.wrapS = THREE.ClampToEdgeWrapping;
  mistCache.wrapT = THREE.ClampToEdgeWrapping;
  return mistCache;
}

let paperCache: { map: THREE.CanvasTexture; emissiveMap: THREE.CanvasTexture } | null = null;

export function getLanternPaperTextures(): { map: THREE.CanvasTexture; emissiveMap: THREE.CanvasTexture } | null {
  if (paperCache) return paperCache;
  const made = makeCanvas(256, 256);
  if (!made) return null;
  const { canvas, ctx } = made;
  const gradient = ctx.createLinearGradient(0, 0, 0, 256);
  gradient.addColorStop(0, '#ffdba6');
  gradient.addColorStop(0.5, '#fff0cf');
  gradient.addColorStop(1, '#f6c286');
  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, 256, 256);
  ctx.fillStyle = 'rgba(212, 110, 74, 0.55)';
  ctx.fillRect(0, 0, 256, 16);
  ctx.fillRect(0, 240, 256, 16);
  ctx.strokeStyle = 'rgba(126, 66, 40, 0.42)';
  ctx.lineWidth = 3;
  for (let i = 1; i < 8; i++) {
    ctx.beginPath();
    ctx.moveTo(i * 32, 0);
    ctx.lineTo(i * 32, 256);
    ctx.stroke();
  }
  ctx.strokeStyle = 'rgba(186, 88, 52, 0.38)';
  ctx.lineWidth = 2;
  for (let y = 40; y < 256; y += 44) {
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(256, y);
    ctx.stroke();
  }
  // Stylised blossom crest
  ctx.fillStyle = 'rgba(196, 72, 84, 0.55)';
  for (let i = 0; i < 5; i++) {
    const angle = (i / 5) * Math.PI * 2 - Math.PI / 2;
    ctx.beginPath();
    ctx.ellipse(128 + Math.cos(angle) * 26, 128 + Math.sin(angle) * 26, 16, 10, angle, 0, Math.PI * 2);
    ctx.fill();
  }
  const map = canvasTexture(canvas, true);
  map.wrapS = THREE.RepeatWrapping;
  map.wrapT = THREE.ClampToEdgeWrapping;
  const emissive = canvasTexture(canvas, true);
  emissive.wrapS = THREE.RepeatWrapping;
  emissive.wrapT = THREE.ClampToEdgeWrapping;
  paperCache = { map, emissiveMap: emissive };
  return paperCache;
}

let bannerCache: THREE.CanvasTexture | null = null;

export function getBannerTexture(): THREE.CanvasTexture | null {
  if (bannerCache) return bannerCache;
  const made = makeCanvas(128, 384);
  if (!made) return null;
  const { canvas, ctx } = made;
  const gradient = ctx.createLinearGradient(0, 0, 0, 384);
  gradient.addColorStop(0, '#7e2130');
  gradient.addColorStop(0.55, '#97283a');
  gradient.addColorStop(1, '#5f1724');
  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, 128, 384);
  ctx.strokeStyle = '#e0b468';
  ctx.lineWidth = 6;
  ctx.strokeRect(8, 8, 112, 368);
  ctx.lineWidth = 2;
  ctx.strokeRect(18, 18, 92, 348);
  ctx.fillStyle = '#e9c37e';
  // Diamond crest + chevrons
  ctx.beginPath();
  ctx.moveTo(64, 86);
  ctx.lineTo(92, 132);
  ctx.lineTo(64, 178);
  ctx.lineTo(36, 132);
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = '#7e2130';
  ctx.beginPath();
  ctx.moveTo(64, 106);
  ctx.lineTo(78, 132);
  ctx.lineTo(64, 158);
  ctx.lineTo(50, 132);
  ctx.closePath();
  ctx.fill();
  for (let i = 0; i < 4; i++) {
    ctx.strokeStyle = `rgba(233, 195, 126, ${0.8 - i * 0.16})`;
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(34, 226 + i * 28);
    ctx.lineTo(64, 246 + i * 28);
    ctx.lineTo(94, 226 + i * 28);
    ctx.stroke();
  }
  ctx.fillStyle = 'rgba(233, 195, 126, 0.85)';
  ctx.fillRect(40, 330, 48, 5);
  bannerCache = canvasTexture(canvas, true);
  return bannerCache;
}

const koiTextureCache: Array<THREE.CanvasTexture | null> = [];

export function getKoiTexture(variant = 0): THREE.CanvasTexture | null {
  const slot = ((variant % 4) + 4) % 4;
  if (koiTextureCache[slot]) return koiTextureCache[slot]!;
  const made = makeCanvas(128, 64);
  if (!made) return null;
  const { canvas, ctx } = made;
  ctx.fillStyle = '#f6efe2';
  ctx.fillRect(0, 0, 128, 64);
  const random = seededRandom(300 + variant * 41);
  const palettes = [
    ['#ff7a2f', '#ff9c45', '#221a16'],
    ['#f4f1ea', '#ff5f2c', '#1c1714'],
    ['#ffb04a', '#ffe3b3', '#20201f'],
    ['#2a2522', '#f8f2e6', '#ff7f36'],
  ];
  const palette = palettes[variant % palettes.length]!;
  for (let i = 0; i < 7; i++) {
    ctx.fillStyle = palette[i % palette.length]!;
    const cx = 14 + random() * 100;
    const cy = 8 + random() * 48;
    const rx = 10 + random() * 20;
    const ry = 8 + random() * 14;
    ctx.beginPath();
    ctx.ellipse(cx, cy, rx, ry, random() * Math.PI, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.globalAlpha = 0.35;
  ctx.fillStyle = 'rgba(255,255,255,0.4)';
  for (let i = 0; i < 18; i++) {
    ctx.beginPath();
    ctx.arc(random() * 128, random() * 64, 1 + random() * 2.4, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.globalAlpha = 1;
  const texture = canvasTexture(canvas, true);
  texture.wrapS = THREE.ClampToEdgeWrapping;
  texture.wrapT = THREE.ClampToEdgeWrapping;
  koiTextureCache[slot] = texture;
  return texture;
}

// ---------------------------------------------------------------------------
// Flow map textures: RG direction (0.5 neutral), B speed
// ---------------------------------------------------------------------------

export function createFlowMapTexture(dx: number, dy: number, speed: number): THREE.DataTexture {
  const size = 32;
  const data = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const wobble = (fbm2(x * 0.18, y * 0.18, 53, 2) - 0.5) * 0.12;
      const o = (y * size + x) * 4;
      data[o] = Math.round(clampNum(0.5 + dx * 0.5 + wobble, 0, 1) * 255);
      data[o + 1] = Math.round(clampNum(0.5 + dy * 0.5 - wobble, 0, 1) * 255);
      data[o + 2] = Math.round(clampNum(speed, 0, 1) * 255);
      data[o + 3] = 255;
    }
  }
  const texture = dataTexture(data, size, size, false);
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  return texture;
}
