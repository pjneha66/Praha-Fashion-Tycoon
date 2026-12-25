import * as THREE from 'three';
import {
  FABRICS,
  PATTERNS,
  designSignature,
  type FabricId,
  type GarmentDesign,
  type PatternId,
} from './fashion.ts';

const materialCache = new Map<string, THREE.MeshPhysicalMaterial>();
const logoCache = new Map<string, THREE.MeshStandardMaterial>();
const textureCache = new Map<string, THREE.Texture>();

type Ctx = CanvasRenderingContext2D;

function hasCanvas(): boolean {
  return typeof document !== 'undefined' && typeof document.createElement === 'function';
}

function parseColor(hex: string): [number, number, number] {
  const normalized = /^#[0-9a-f]{6}$/i.test(hex) ? hex.slice(1) : '888888';
  return [
    parseInt(normalized.slice(0, 2), 16),
    parseInt(normalized.slice(2, 4), 16),
    parseInt(normalized.slice(4, 6), 16),
  ];
}

function mixColor(a: string, b: string, amount: number): string {
  const [ar, ag, ab] = parseColor(a);
  const [br, bg, bb] = parseColor(b);
  const channel = (x: number, y: number): string => Math.round(x + (y - x) * amount).toString(16).padStart(2, '0');
  return `#${channel(ar, br)}${channel(ag, bg)}${channel(ab, bb)}`;
}

function lighten(hex: string, amount: number): string {
  return mixColor(hex, '#ffffff', amount);
}

function seeded(seed: number): () => number {
  let value = seed >>> 0;
  return () => {
    value = (value * 1664525 + 1013904223) >>> 0;
    return value / 0x100000000;
  };
}

function drawPattern(ctx: Ctx, size: number, design: GarmentDesign): void {
  const id = design.pattern;
  const scale = design.patternScale;
  const spacing = design.patternSpacing;
  const cells = Math.max(2, Math.round(4 / Math.max(0.5, spacing)));
  const cell = size / cells;
  const base = design.color;
  const accent = design.patternColor;
  const detail = design.patternAccent;
  ctx.save();
  ctx.fillStyle = base;
  ctx.fillRect(0, 0, size, size);
  ctx.globalAlpha = 1;

  if (id === 'solid') {
    ctx.restore();
    return;
  }

  if (id === 'stripes') {
    const width = cell * Math.min(0.58, 0.22 + scale * 0.15);
    ctx.fillStyle = accent;
    for (let x = cell * 0.22; x < size + cell; x += cell) {
      ctx.fillRect(x, 0, width, size);
      ctx.fillStyle = detail;
      ctx.fillRect(x + width + cell * 0.14, 0, Math.max(1, cell * 0.035), size);
      ctx.fillStyle = accent;
    }
    ctx.restore();
    return;
  }

  if (id === 'checks') {
    ctx.globalAlpha = 0.74;
    ctx.fillStyle = accent;
    for (let y = 0; y < cells; y++) {
      for (let x = 0; x < cells; x++) {
        if ((x + y) % 2 === 0) ctx.fillRect(x * cell, y * cell, cell, cell);
        if ((x + y) % 4 === 0) {
          ctx.fillStyle = detail;
          ctx.fillRect(x * cell, y * cell, cell, Math.max(1, cell * 0.05));
          ctx.fillStyle = accent;
        }
      }
    }
    ctx.globalAlpha = 0.6;
    ctx.strokeStyle = detail;
    ctx.lineWidth = Math.max(1, size * 0.006);
    for (let i = 0; i <= cells; i++) {
      ctx.beginPath();
      ctx.moveTo(i * cell, 0);
      ctx.lineTo(i * cell, size);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(0, i * cell);
      ctx.lineTo(size, i * cell);
      ctx.stroke();
    }
    ctx.restore();
    return;
  }

  if (id === 'polka') {
    ctx.fillStyle = accent;
    const radius = cell * Math.min(0.3, 0.13 + scale * 0.095);
    for (let y = 0; y < cells; y++) {
      for (let x = 0; x < cells; x++) {
        const cx = x * cell + ((y % 2) * cell) / 2 + cell * 0.25;
        const cy = y * cell + cell * 0.5;
        ctx.beginPath();
        ctx.arc(cx % (size + cell), cy, radius, 0, Math.PI * 2);
        ctx.fill();
        if (design.patternScale > 1.1) {
          ctx.fillStyle = detail;
          ctx.beginPath();
          ctx.arc(cx % (size + cell), cy, radius * 0.32, 0, Math.PI * 2);
          ctx.fill();
          ctx.fillStyle = accent;
        }
      }
    }
    ctx.restore();
    return;
  }

  if (id === 'floral') {
    const petal = cell * Math.min(0.26, 0.13 + scale * 0.07);
    const random = seeded(17);
    for (let y = 0; y < cells; y++) {
      for (let x = 0; x < cells; x++) {
        const cx = x * cell + cell * (0.3 + random() * 0.4);
        const cy = y * cell + cell * (0.3 + random() * 0.4);
        const petalColor = (x + y) % 3 === 0 ? detail : accent;
        for (let p = 0; p < 5; p++) {
          const angle = (p / 5) * Math.PI * 2 + (x + y) * 0.4;
          ctx.fillStyle = petalColor;
          ctx.beginPath();
          ctx.ellipse(cx + Math.cos(angle) * petal, cy + Math.sin(angle) * petal, petal * 0.75, petal * 0.42, angle, 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.fillStyle = lighten(detail, 0.35);
        ctx.beginPath();
        ctx.arc(cx, cy, petal * 0.36, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = design.patternAccent;
        ctx.lineWidth = Math.max(1, size * 0.004);
        ctx.beginPath();
        ctx.moveTo(cx + petal * 1.2, cy + petal * 0.8);
        ctx.quadraticCurveTo(cx + petal * 2.1, cy + petal * 1.8, cx + petal * 2.6, cy + petal * 1.2);
        ctx.stroke();
      }
    }
    ctx.restore();
    return;
  }

  if (id === 'paisley') {
    const r = cell * Math.min(0.34, 0.2 + scale * 0.07);
    for (let y = 0; y < cells; y++) {
      for (let x = 0; x < cells; x++) {
        const cx = x * cell + cell * 0.5 + ((y % 2) * cell) / 2;
        const cy = y * cell + cell * 0.5;
        ctx.save();
        ctx.translate(cx % (size + cell), cy);
        ctx.rotate((y % 2 ? -1 : 1) * 0.35);
        ctx.fillStyle = accent;
        ctx.beginPath();
        ctx.moveTo(0, -r);
        ctx.bezierCurveTo(r * 0.95, -r * 0.45, r * 0.8, r * 0.55, 0, r);
        ctx.bezierCurveTo(-r * 0.65, r * 0.45, -r * 0.55, -r * 0.4, 0, -r);
        ctx.fill();
        ctx.strokeStyle = detail;
        ctx.lineWidth = Math.max(1, cell * 0.035);
        ctx.stroke();
        ctx.fillStyle = detail;
        ctx.beginPath();
        ctx.arc(r * 0.16, 0, r * 0.2, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }
    }
    ctx.restore();
    return;
  }

  if (id === 'geometric') {
    const sizeFactor = Math.min(0.98, 0.62 + scale * 0.12);
    for (let y = 0; y < cells; y++) {
      for (let x = 0; x < cells; x++) {
        const cx = x * cell + cell * 0.5;
        const cy = y * cell + cell * 0.5;
        const half = (cell * sizeFactor) / 2;
        ctx.fillStyle = (x + y) % 2 === 0 ? accent : detail;
        ctx.beginPath();
        if ((x + y) % 3 === 0) {
          ctx.moveTo(cx, cy - half);
          ctx.lineTo(cx + half, cy + half);
          ctx.lineTo(cx - half, cy + half);
        } else {
          ctx.moveTo(cx, cy - half);
          ctx.lineTo(cx + half, cy);
          ctx.lineTo(cx, cy + half);
          ctx.lineTo(cx - half, cy);
        }
        ctx.closePath();
        ctx.fill();
      }
    }
    ctx.restore();
    return;
  }

  if (id === 'abstract') {
    const random = seeded(91 + Math.round(scale * 10));
    ctx.lineCap = 'round';
    for (let i = 0; i < cells * 4; i++) {
      ctx.strokeStyle = i % 2 === 0 ? accent : detail;
      ctx.globalAlpha = 0.72;
      ctx.lineWidth = cell * (0.08 + random() * 0.14);
      const x = random() * size;
      const y = random() * size;
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.bezierCurveTo(
        x + (random() - 0.5) * cell * 2, y + (random() - 0.5) * cell * 2,
        x + (random() - 0.5) * cell * 2.5, y + (random() - 0.5) * cell * 2.5,
        x + (random() - 0.5) * cell * 2, y + (random() - 0.5) * cell * 2,
      );
      ctx.stroke();
    }
    ctx.restore();
    return;
  }

  if (id === 'camouflage') {
    const random = seeded(43);
    const palette = [base, accent, detail, mixColor(accent, detail, 0.5)];
    for (let y = 0; y < cells; y++) {
      for (let x = 0; x < cells; x++) {
        for (let blob = 0; blob < 3; blob++) {
          ctx.fillStyle = palette[(x + y + blob) % palette.length]!;
          ctx.beginPath();
          const cx = x * cell + random() * cell;
          const cy = y * cell + random() * cell;
          ctx.ellipse(cx, cy, cell * (0.28 + random() * 0.3), cell * (0.16 + random() * 0.24), random() * Math.PI, 0, Math.PI * 2);
          ctx.fill();
        }
      }
    }
    ctx.restore();
    return;
  }

  if (id === 'traditional') {
    ctx.fillStyle = accent;
    const dotRadius = Math.max(1.2, cell * 0.045 * Math.min(1.5, scale));
    for (let y = 0; y < size; y += Math.max(6, cell * 0.25)) {
      for (let x = 0; x < size; x += Math.max(6, cell * 0.25)) {
        const offset = ((Math.round(y / Math.max(6, cell * 0.25))) % 2) * cell * 0.12;
        ctx.beginPath();
        ctx.arc((x + offset) % size, y, dotRadius, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    for (let y = 0; y < cells; y++) {
      for (let x = 0; x < cells; x++) {
        const cx = x * cell + cell * 0.5;
        const cy = y * cell + cell * 0.5;
        const r = cell * 0.22 * Math.min(1.6, 0.8 + scale * 0.25);
        ctx.strokeStyle = detail;
        ctx.lineWidth = Math.max(1.2, cell * 0.045);
        ctx.fillStyle = mixColor(accent, '#f2c879', 0.35);
        ctx.beginPath();
        ctx.moveTo(cx, cy - r);
        ctx.quadraticCurveTo(cx + r, cy - r * 0.2, cx, cy + r);
        ctx.quadraticCurveTo(cx - r, cy - r * 0.2, cx, cy - r);
        ctx.fill();
        ctx.stroke();
        ctx.beginPath();
        ctx.arc(cx, cy, r * 0.24, 0, Math.PI * 2);
        ctx.fillStyle = design.patternAccent;
        ctx.fill();
        ctx.strokeStyle = lighten(detail, 0.35);
        ctx.beginPath();
        ctx.arc(cx, cy, r * 1.28, 0, Math.PI * 2);
        ctx.stroke();
      }
    }
    ctx.restore();
    return;
  }

  ctx.restore();
}

export function patternSwatchDataUrl(design: GarmentDesign, size = 148): string {
  if (!hasCanvas()) return '';
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) return '';
  drawPattern(ctx, size, design);
  return canvas.toDataURL('image/png');
}

export function fabricSwatchDataUrl(design: GarmentDesign, size = 148): string {
  return patternSwatchDataUrl(design, size);
}

function textureKey(name: string, parts: Array<string | number>): string {
  return name + ':' + parts.join(':');
}

function drawWeaveOverlay(ctx: Ctx, size: number, fabric: FabricId): void {
  const random = seeded(fabric.length * 131 + 17);
  ctx.save();
  ctx.globalCompositeOperation = 'source-over';
  if (fabric === 'denim') {
    ctx.strokeStyle = 'rgba(255,255,255,0.075)';
    ctx.lineWidth = Math.max(1, size * 0.0022);
    for (let i = -size; i < size * 2; i += Math.max(4, size * 0.012)) {
      ctx.beginPath();
      ctx.moveTo(i, 0);
      ctx.lineTo(i + size * 0.45, size);
      ctx.stroke();
    }
    ctx.strokeStyle = 'rgba(0,0,0,0.055)';
    for (let i = 0; i < size; i += Math.max(5, size * 0.017)) {
      ctx.beginPath();
      ctx.moveTo(0, i);
      ctx.lineTo(size, i + 1.5);
      ctx.stroke();
    }
  } else if (fabric === 'linen') {
    for (let i = 0; i < 180; i++) {
      const x = random() * size;
      const y = random() * size;
      const len = size * (0.02 + random() * 0.11);
      const horizontal = random() > 0.4;
      ctx.strokeStyle = random() > 0.5 ? 'rgba(255,255,255,0.13)' : 'rgba(0,0,0,0.085)';
      ctx.lineWidth = Math.max(0.8, size * 0.0012);
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.lineTo(x + (horizontal ? len : 0), y + (horizontal ? 0 : len));
      ctx.stroke();
    }
  } else if (fabric === 'wool' || fabric === 'knit') {
    for (let i = 0; i < 420; i++) {
      const x = random() * size;
      const y = random() * size;
      ctx.fillStyle = random() > 0.45 ? 'rgba(255,255,255,0.075)' : 'rgba(0,0,0,0.07)';
      ctx.beginPath();
      if (fabric === 'knit') ctx.arc(x, y, Math.max(1, size * 0.0038), 0, Math.PI * 2);
      else ctx.rect(x, y, maxSize(size), maxSize(size));
      ctx.fill();
    }
  } else if (fabric === 'velvet') {
    const gradient = ctx.createLinearGradient(0, 0, size, size);
    gradient.addColorStop(0, 'rgba(255,255,255,0.09)');
    gradient.addColorStop(0.45, 'rgba(0,0,0,0.08)');
    gradient.addColorStop(1, 'rgba(255,255,255,0.05)');
    ctx.fillStyle = gradient;
    ctx.fillRect(0, 0, size, size);
  } else if (fabric === 'silk' || fabric === 'satin') {
    const gradient = ctx.createLinearGradient(0, 0, size * 0.65, size);
    gradient.addColorStop(0, 'rgba(255,255,255,0.07)');
    gradient.addColorStop(0.35, 'rgba(255,255,255,0)');
    gradient.addColorStop(0.62, 'rgba(0,0,0,0.045)');
    gradient.addColorStop(1, 'rgba(255,255,255,0.05)');
    ctx.fillStyle = gradient;
    ctx.fillRect(0, 0, size, size);
    ctx.strokeStyle = 'rgba(255,255,255,0.035)';
    ctx.lineWidth = 1;
    for (let i = 0; i < size; i += 5) {
      ctx.beginPath();
      ctx.moveTo(0, i);
      ctx.lineTo(size, i);
      ctx.stroke();
    }
  } else if (fabric === 'leather') {
    for (let i = 0; i < 600; i++) {
      const x = random() * size;
      const y = random() * size;
      const r = size * (0.002 + random() * 0.006);
      ctx.fillStyle = random() > 0.5 ? 'rgba(255,255,255,0.04)' : 'rgba(0,0,0,0.05)';
      ctx.beginPath();
      ctx.ellipse(x, y, r * 1.4, r, random() * Math.PI, 0, Math.PI * 2);
      ctx.fill();
    }
  } else if (fabric === 'cotton' || fabric === 'polyester') {
    for (let i = 0; i < size; i += Math.max(4, size * 0.022)) {
      ctx.fillStyle = i % 2 === 0 ? 'rgba(255,255,255,0.022)' : 'rgba(0,0,0,0.018)';
      ctx.fillRect(0, i, size, 1);
    }
  } else if (fabric === 'lace') {
    ctx.strokeStyle = 'rgba(255,255,255,0.14)';
    ctx.lineWidth = Math.max(1, size * 0.003);
    for (let y = 0; y < size; y += size / 16) {
      for (let x = 0; x < size; x += size / 16) {
        ctx.beginPath();
        ctx.arc(x + size / 32, y + size / 32, size * 0.018, 0, Math.PI * 2);
        ctx.stroke();
      }
    }
  } else {
    for (let i = 0; i < 260; i++) {
      const x = random() * size;
      const y = random() * size;
      ctx.fillStyle = random() > 0.5 ? 'rgba(255,255,255,0.04)' : 'rgba(0,0,0,0.035)';
      ctx.fillRect(x, y, size * 0.02, maxSize(size));
    }
  }
  ctx.restore();
}

function maxSize(size: number): number {
  return Math.max(1, size * 0.0018);
}

function createPatternTexture(design: GarmentDesign): THREE.CanvasTexture | null {
  if (!hasCanvas()) return null;
  const patternActive = design.pattern !== 'solid';
  const key = textureKey('surface', [
    design.fabric, design.color, design.pattern, design.patternColor, design.patternAccent,
    design.patternScale, design.patternRotation, design.patternSpacing, patternActive ? 1 : 0,
  ]);
  const cached = textureCache.get(key);
  if (cached) return cached as THREE.CanvasTexture;
  const canvas = document.createElement('canvas');
  const size = 512;
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  if (patternActive) {
    drawPattern(ctx, size, design);
  } else {
    ctx.fillStyle = design.color;
    ctx.fillRect(0, 0, size, size);
  }
  drawWeaveOverlay(ctx, size, design.fabric);
  const texture = new THREE.CanvasTexture(canvas);
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.center.set(0.5, 0.5);
  texture.rotation = (design.patternRotation * Math.PI) / 180;
  const repeat = patternActive ? Math.max(1, Math.min(4, Math.round(1.5 * design.patternScale))) : Math.max(2, Math.min(5, Math.round(design.thickness * 2.4)));
  texture.repeat.set(repeat, repeat);
  texture.anisotropy = 4;
  texture.needsUpdate = true;
  textureCache.set(key, texture);
  return texture;
}

function heightAt(fabric: FabricId, x: number, y: number, size: number): number {
  const u = x / size;
  const v = y / size;
  const sin = Math.sin;
  const cos = Math.cos;
  switch (fabric) {
    case 'cotton':
      return 0.5 + 0.12 * sin(u * Math.PI * 48) * sin(v * Math.PI * 48) + 0.08 * sin((u + v) * 90);
    case 'silk':
      return 0.5 + 0.12 * sin(v * Math.PI * 36) + 0.05 * sin(u * Math.PI * 80);
    case 'denim':
      return 0.5 + 0.24 * sin((u + v) * Math.PI * 54) + 0.09 * sin(u * Math.PI * 90);
    case 'wool':
      return 0.5 + 0.16 * sin(u * 173 + cos(v * 91) * 2.6) * cos(v * 139 + sin(u * 57) * 2.2) + 0.1 * sin((u * 3 + v * 7) * 44);
    case 'leather':
      return 0.5 + 0.2 * sin(u * 88 + sin(v * 55) * 1.8) * sin(v * 81 + cos(u * 63) * 1.5);
    case 'linen':
      return 0.5 + 0.14 * sin(u * Math.PI * 28) * sin(v * Math.PI * 28) + 0.12 * sin(v * Math.PI * 60 + sin(u * 23));
    case 'polyester':
      return 0.5 + 0.08 * sin(u * Math.PI * 64) * sin(v * Math.PI * 64);
    case 'velvet':
      return 0.5 + 0.2 * sin(u * 211 + v * 97) * sin(v * 183 - u * 71);
    case 'satin':
      return 0.5 + 0.14 * sin(v * Math.PI * 60);
    case 'chiffon':
      return 0.5 + 0.12 * sin((u - v) * Math.PI * 66) + 0.05 * sin((u + v) * 41);
    case 'georgette':
      return 0.5 + 0.16 * sin(u * 131 + cos(v * 113) * 1.4) * sin(v * 127 + sin(u * 97) * 1.4);
    case 'knit':
      return 0.5 + 0.24 * sin(u * Math.PI * 42) * (0.6 + 0.4 * sin(v * Math.PI * 16 + Math.abs(sin(u * Math.PI * 21)) * 1.8));
    case 'lace':
      return 0.5 + 0.34 * (Math.sin(u * Math.PI * 32) * Math.sin(v * Math.PI * 32) > 0.18 ? 1 : -0.6) * Math.abs(sin(u * 71) * cos(v * 67));
  }
}

function createNormalTexture(fabric: FabricId): THREE.CanvasTexture | null {
  if (!hasCanvas()) return null;
  const key = textureKey('normal', [fabric]);
  const cached = textureCache.get(key);
  if (cached) return cached as THREE.CanvasTexture;
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  const image = ctx.createImageData(size, size);
  const strength = fabric === 'leather' || fabric === 'denim' || fabric === 'knit' ? 2.6 : 1.5;
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const left = heightAt(fabric, (x - 1 + size) % size, y, size);
      const right = heightAt(fabric, (x + 1) % size, y, size);
      const up = heightAt(fabric, x, (y - 1 + size) % size, size);
      const down = heightAt(fabric, x, (y + 1) % size, size);
      const dx = (right - left) * strength;
      const dy = (down - up) * strength;
      const length = Math.hypot(dx, dy, 1);
      const index = (y * size + x) * 4;
      image.data[index] = Math.round(((-dx / length) * 0.5 + 0.5) * 255);
      image.data[index + 1] = Math.round(((-dy / length) * 0.5 + 0.5) * 255);
      image.data[index + 2] = Math.round(((1 / length) * 0.5 + 0.5) * 255);
      image.data[index + 3] = 255;
    }
  }
  ctx.putImageData(image, 0, 0);
  const texture = new THREE.CanvasTexture(canvas);
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  texture.repeat.set(4, 4);
  texture.needsUpdate = true;
  textureCache.set(key, texture);
  return texture;
}

export function fabricMaterial(design: GarmentDesign, usePattern = true): THREE.MeshPhysicalMaterial {
  const fabric = FABRICS[design.fabric];
  const patternActive = usePattern && design.pattern !== 'solid';
  const key = [
    'fabric', design.fabric, design.color,
    patternActive ? designSignature(design) : 'solid',
    design.thickness, fabric.texture,
  ].join('|');
  const cached = materialCache.get(key);
  if (cached) return cached;

  const normalMap = hasCanvas() ? createNormalTexture(design.fabric) : null;
  const map = createPatternTexture(patternActive ? design : { ...design, pattern: 'solid' });
  const sheenColor = new THREE.Color(lighten(design.color, fabric.id === 'velvet' ? 0.34 : 0.42));
  const normalStrength = clampNumber(design.thickness * (fabric.id === 'lace' ? 0.8 : fabric.id === 'denim' || fabric.id === 'knit' ? 0.55 : 0.36), 0.2, 0.9);
  const material = new THREE.MeshPhysicalMaterial({
    color: map ? '#ffffff' : design.color,
    ...(map ? { map } : {}),
    ...(normalMap ? { normalMap } : {}),
    normalScale: new THREE.Vector2(normalStrength, normalStrength),
    roughness: clamp(design.thickness > 1.4 ? fabric.roughness + 0.06 : fabric.roughness, 0.05, 1),
    metalness: fabric.id === 'leather' ? 0.03 : fabric.id === 'satin' ? 0.02 : 0,
    sheen: fabric.sheen,
    sheenRoughness: clamp(1.05 - fabric.roughness, 0.12, 0.9),
    sheenColor,
    clearcoat: fabric.id === 'leather' ? 0.3 : fabric.id === 'satin' ? 0.1 : fabric.id === 'silk' ? 0.12 : fabric.id === 'velvet' ? 0.01 : 0.02,
    clearcoatRoughness: clamp(fabric.roughness * 0.7, 0.1, 0.85),
    anisotropy: fabric.id === 'silk' || fabric.id === 'satin' ? 0.45 : fabric.id === 'velvet' ? 0.25 : 0,
    anisotropyRotation: 0,
    envMapIntensity: 0.72 + fabric.perceivedQuality * 0.22,
    side: THREE.DoubleSide,
    transparent: fabric.id === 'chiffon',
    opacity: fabric.id === 'chiffon' ? 0.88 : 1,
  });
  material.name = `fabric-${design.fabric}-${patternActive ? design.pattern : 'solid'}`;
  material.userData.fabric = fabric.id;
  material.userData.appearance = PATTERNS[design.pattern].label;
  materialCache.set(key, material);
  return material;
}

export function logoMaterial(text: string, color: string): THREE.MeshStandardMaterial {
  const safeText = text.trim().slice(0, 12);
  const key = ['logo', safeText, color].join('|');
  const cached = logoCache.get(key);
  if (cached) return cached;
  let map: THREE.CanvasTexture | undefined;
  if (hasCanvas() && safeText) {
    const canvas = document.createElement('canvas');
    canvas.width = 512;
    canvas.height = 192;
    const ctx = canvas.getContext('2d');
    if (ctx) {
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      ctx.fillStyle = color;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.font = '700 88px Georgia, serif';
      ctx.fillText(safeText.toUpperCase(), 256, 86);
      ctx.fillRect(160, 146, 192, 5);
      ctx.beginPath();
      ctx.arc(256, 150, 5, 0, Math.PI * 2);
      ctx.fill();
      map = new THREE.CanvasTexture(canvas);
      map.colorSpace = THREE.SRGBColorSpace;
      textureCache.set(textureKey('logo', [safeText, color]), map);
    }
  }
  const material = new THREE.MeshStandardMaterial({
    color: map ? '#ffffff' : color,
    ...(map ? { map } : {}),
    transparent: true,
    alphaTest: 0.08,
    roughness: 0.55,
    metalness: 0.05,
    side: THREE.DoubleSide,
  });
  material.name = `logo-${safeText || 'none'}`;
  logoCache.set(key, material);
  return material;
}

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

function clampNumber(value: number, min: number, max: number): number {
  return clamp(value, min, max);
}

export function disposeFabricCaches(): void {
  for (const material of materialCache.values()) material.dispose();
  for (const material of logoCache.values()) material.dispose();
  for (const texture of textureCache.values()) texture.dispose();
  materialCache.clear();
  logoCache.clear();
  textureCache.clear();
}
