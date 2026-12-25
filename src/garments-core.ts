import * as THREE from 'three';
import {
  GARMENTS,
  PATTERNS,
  designSignature,
  normalizeDesign,
  type CollarId,
  type GarmentDesign,
  type GarmentId,
  type NecklineId,
  type PlacementId,
  type SleeveId,
} from './fashion.ts';
import {
  bodyFrame,
  normalizeAppearance,
  type AnchorId,
  type BodyFrame,
  type CharacterAppearance,
} from './body.ts';
import { fabricMaterial, logoMaterial } from './fabrics.ts';
import {
  countGeometry,
  deformNeckline,
  ellipsePoints,
  frontSurfaceZ,
  gridGeometry,
  limbGeometry,
  loftGeometry,
  polylineGeometry,
  ribbonGeometry,
  rippleShell,
  transformGeometry,
  type LoftRing,
} from './garment-geometry.ts';

export type GarmentPartKind =
  | 'body' | 'sleeve' | 'leg' | 'skirt' | 'trim' | 'detail' | 'hardware'
  | 'embroidery' | 'logo' | 'drape' | 'collar' | 'lining';

export interface GarmentPart {
  anchor: AnchorId;
  object: THREE.Object3D;
  kind: GarmentPartKind;
}

export interface BuildContext {
  design: GarmentDesign;
  appearance: CharacterAppearance;
  frame: BodyFrame;
  ease: number;
  parts: GarmentPart[];
  ownedGeometries: Set<THREE.BufferGeometry>;
  baseMat: THREE.MeshPhysicalMaterial;
  patternMat: THREE.MeshPhysicalMaterial;
}

const hardwareCache = new Map<string, THREE.MeshStandardMaterial | THREE.MeshPhysicalMaterial>();
const sharedGeometryCache = new Map<string, THREE.BufferGeometry>();

export function createBuildContext(
  designInput: GarmentDesign,
  appearanceInput: CharacterAppearance,
): BuildContext {
  const design = normalizeDesign(designInput);
  const appearance = normalizeAppearance(appearanceInput);
  const frame = bodyFrame(appearance);
  const fitEase = design.fit === 'slim' ? 0.008 : design.fit === 'relaxed' ? 0.032 : 0.016;
  const ease = fitEase + (design.thickness - 1) * 0.002;
  return {
    design,
    appearance,
    frame,
    ease,
    parts: [],
    ownedGeometries: new Set(),
    baseMat: fabricMaterial(design, false),
    patternMat: fabricMaterial(design, true),
  };
}

export function disposeBuildContext(ctx: BuildContext): void {
  for (const geometry of ctx.ownedGeometries) geometry.dispose();
  ctx.ownedGeometries.clear();
  ctx.parts.length = 0;
}

export function garmentSignature(ctx: BuildContext): string {
  return `${ctx.design.garment}:${designSignature(ctx.design)}:${ctx.appearance.gender}:${ctx.appearance.height.toFixed(2)}:${ctx.appearance.shoulders.toFixed(2)}:${ctx.appearance.bust.toFixed(2)}:${ctx.appearance.waist.toFixed(2)}:${ctx.appearance.hips.toFixed(2)}:${ctx.parts.length}`;
}

export function hardwareMaterial(kind: string): THREE.MeshStandardMaterial | THREE.MeshPhysicalMaterial {
  const cached = hardwareCache.get(kind);
  if (cached) return cached;
  const configs: Record<string, { color: string; metalness: number; roughness: number; coat?: number }> = {
    gold: { color: '#c8a35d', metalness: 0.85, roughness: 0.26 },
    silver: { color: '#b7c0c7', metalness: 0.9, roughness: 0.22 },
    dark: { color: '#2f2b28', metalness: 0.2, roughness: 0.42 },
    button: { color: '#4a3c31', metalness: 0.08, roughness: 0.34 },
    horn: { color: '#443a31', metalness: 0.04, roughness: 0.3, coat: 0.22 },
    pearl: { color: '#ece4d6', metalness: 0.14, roughness: 0.24 },
    belt: { color: '#3d2d24', metalness: 0.04, roughness: 0.56 },
    shirt: { color: '#f1ece2', metalness: 0, roughness: 0.82 },
    lining: { color: '#cabfae', metalness: 0, roughness: 0.9 },
    sole: { color: '#272523', metalness: 0.02, roughness: 0.74 },
    rubber: { color: '#efeae1', metalness: 0, roughness: 0.84 },
    lens: { color: '#152129', metalness: 0.65, roughness: 0.08 },
    zipper: { color: '#b5b8b6', metalness: 0.86, roughness: 0.24 },
    thread: { color: '#d9cdb9', metalness: 0, roughness: 0.72 },
  };
  const config = configs[kind] ?? configs.dark!;
  const material = new THREE.MeshPhysicalMaterial({
    color: config.color,
    metalness: config.metalness,
    roughness: config.roughness,
    clearcoat: config.coat ?? 0.08,
    clearcoatRoughness: 0.45,
  });
  material.name = `hardware-${kind}`;
  hardwareCache.set(kind, material);
  return material;
}

export function threadMaterial(color: string): THREE.MeshStandardMaterial {
  const key = 'thread:' + color;
  const cached = hardwareCache.get(key);
  if (cached) return cached as THREE.MeshStandardMaterial;
  const material = new THREE.MeshStandardMaterial({ color, roughness: 0.64, metalness: 0.02 });
  material.name = 'thread-' + color;
  hardwareCache.set(key, material);
  return material;
}

export function veilMaterial(color: string): THREE.MeshPhysicalMaterial {
  const key = 'veil:' + color;
  const cached = hardwareCache.get(key);
  if (cached) return cached as THREE.MeshPhysicalMaterial;
  const material = new THREE.MeshPhysicalMaterial({
    color,
    roughness: 0.48,
    metalness: 0,
    transparent: true,
    opacity: 0.42,
    side: THREE.DoubleSide,
    depthWrite: false,
    sheen: 0.8,
    sheenColor: new THREE.Color('#fff4e2'),
  });
  material.name = 'veil';
  hardwareCache.set(key, material);
  return material;
}

export function hexMix(a: string, b: string, amount: number): string {
  const pa = /^#[0-9a-f]{6}$/i.test(a) ? a.slice(1) : '888888';
  const pb = /^#[0-9a-f]{6}$/i.test(b) ? b.slice(1) : '888888';
  const channel = (index: number): string => {
    const av = parseInt(pa.slice(index, index + 2), 16);
    const bv = parseInt(pb.slice(index, index + 2), 16);
    return Math.round(av + (bv - av) * amount).toString(16).padStart(2, '0');
  };
  return `#${channel(0)}${channel(2)}${channel(4)}`;
}

export function sharedGeometry(key: string, factory: () => THREE.BufferGeometry): THREE.BufferGeometry {
  const cached = sharedGeometryCache.get(key);
  if (cached) return cached;
  const geometry = factory();
  sharedGeometryCache.set(key, geometry);
  return geometry;
}

export function disposeSharedGarmentCaches(): void {
  for (const geometry of sharedGeometryCache.values()) geometry.dispose();
  for (const material of hardwareCache.values()) material.dispose();
  sharedGeometryCache.clear();
  hardwareCache.clear();
}

export function addPart(
  ctx: BuildContext,
  anchor: AnchorId,
  geometry: THREE.BufferGeometry,
  material: THREE.Material,
  kind: GarmentPartKind,
): THREE.Mesh {
  const mesh = new THREE.Mesh(geometry, material);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  mesh.frustumCulled = true;
  mesh.userData.garmentPart = kind;
  ctx.ownedGeometries.add(geometry);
  ctx.parts.push({ anchor, object: mesh, kind });
  return mesh;
}

export function addSharedTransformedPart(
  ctx: BuildContext,
  anchor: AnchorId,
  shared: THREE.BufferGeometry,
  position: [number, number, number],
  rotation: [number, number, number],
  material: THREE.Material,
  kind: GarmentPartKind,
  scale: [number, number, number] = [1, 1, 1],
): THREE.Mesh {
  const clone = shared.clone();
  transformGeometry(clone, position, rotation, scale);
  return addPart(ctx, anchor, clone, material, kind);
}

export function addCurvePart(
  ctx: BuildContext,
  anchor: AnchorId,
  points: THREE.Vector3[],
  radius: number,
  material: THREE.Material,
  kind: GarmentPartKind,
  closed = false,
): THREE.Mesh | null {
  if (points.length < 2) return null;
  return addPart(ctx, anchor, polylineGeometry(points, radius, closed), material, kind);
}

export function addInstancedBeads(
  ctx: BuildContext,
  anchor: AnchorId,
  geometryKey: string,
  baseGeometry: THREE.BufferGeometry,
  material: THREE.Material,
  positions: THREE.Vector3[],
  kind: GarmentPartKind,
  scale = 1,
): THREE.InstancedMesh | null {
  if (!positions.length) return null;
  const geometry = sharedGeometry(geometryKey, () => baseGeometry);
  const mesh = new THREE.InstancedMesh(geometry, material, positions.length);
  const matrix = new THREE.Matrix4();
  const quaternion = new THREE.Quaternion();
  const scaleVector = new THREE.Vector3(scale, scale, scale);
  positions.forEach((position, index) => {
    matrix.compose(position, quaternion, scaleVector);
    mesh.setMatrixAt(index, matrix);
  });
  mesh.instanceMatrix.needsUpdate = true;
  mesh.castShadow = false;
  mesh.receiveShadow = true;
  mesh.computeBoundingSphere();
  mesh.userData.garmentPart = kind;
  ctx.parts.push({ anchor, object: mesh, kind });
  return mesh;
}

const smooth = (value: number, min: number, max: number): number => {
  if (max <= min) return value >= max ? 1 : 0;
  const t = Math.max(0, Math.min(1, (value - min) / (max - min)));
  return t * t * (3 - 2 * t);
};

export function torsoRadiusAt(
  frame: BodyFrame,
  y: number,
  ease = 0,
  flareBelowHip = 0,
): { rx: number; rz: number } {
  let rx: number;
  let rz: number;
  if (y <= frame.pelvisY) {
    rx = frame.hipHalfX;
    rz = frame.hipZ;
    if (y < frame.pelvisY - 0.02) {
      const down = Math.min(1, (frame.pelvisY - 0.02 - y) / 0.16);
      rx = THREE.MathUtils.lerp(rx, frame.hipHalfX * 0.9, down);
      rz = THREE.MathUtils.lerp(rz, frame.hipZ * 0.9, down);
    }
    if (flareBelowHip) {
      const factor = 1 + flareBelowHip * Math.max(0, Math.min(1, (frame.pelvisY - y) / 0.48));
      rx *= factor;
      rz *= factor;
    }
  } else if (y <= frame.waistY) {
    const t = smooth(y, frame.pelvisY, frame.waistY);
    rx = THREE.MathUtils.lerp(frame.hipHalfX, frame.waistHalfX, t);
    rz = THREE.MathUtils.lerp(frame.hipZ, frame.waistZ, t);
  } else if (y <= frame.chestY) {
    const t = smooth(y, frame.waistY, frame.chestY);
    rx = THREE.MathUtils.lerp(frame.waistHalfX, frame.chestHalfX, t);
    rz = THREE.MathUtils.lerp(frame.waistZ, frame.chestZ, t);
  } else if (y <= frame.shoulderY - 0.018) {
    const t = smooth(y, frame.chestY, frame.shoulderY - 0.018);
    rx = THREE.MathUtils.lerp(frame.chestHalfX, frame.shoulderHalf * 0.88, t);
    rz = THREE.MathUtils.lerp(frame.chestZ, frame.chestZ * 0.84, t);
  } else {
    const t = smooth(y, frame.shoulderY - 0.018, frame.shoulderY + 0.04);
    rx = THREE.MathUtils.lerp(frame.shoulderHalf * 0.88, 0.048, t);
    rz = THREE.MathUtils.lerp(frame.chestZ * 0.84, 0.046, t);
  }
  return { rx: Math.max(0.02, rx + ease), rz: Math.max(0.02, rz + ease) };
}

export function frontZAt(frame: BodyFrame, y: number, x: number, ease: number, flare = 0): number {
  const radius = torsoRadiusAt(frame, y, ease, flare);
  return frontSurfaceZ(radius.rx, radius.rz, x);
}

export function surfacePoint(
  frame: BodyFrame,
  theta: number,
  y: number,
  ease: number,
  offset = 0,
  flare = 0,
): THREE.Vector3 {
  const radius = torsoRadiusAt(frame, y, ease + offset, flare);
  return new THREE.Vector3(Math.sin(theta) * radius.rx, y, Math.cos(theta) * radius.rz);
}

export interface TorsoInfo {
  anchor: AnchorId;
  bottomY: number;
  topY: number;
  ease: number;
  flare: number;
  neckRx: number;
  neckRz: number;
  neckline: NecklineId;
  collar: CollarId;
  topMode: 'normal' | 'off-shoulder' | 'halter';
  material: THREE.Material;
  radiusAt(y: number): { rx: number; rz: number };
  frontZAt(y: number, x: number): number;
  backZAt(y: number, x: number): number;
}

export interface TorsoOptions {
  bottomY: number;
  anchor?: AnchorId;
  extraEase?: number;
  flareBelowHip?: number;
  neckline?: NecklineId;
  collar?: CollarId;
  skipNeckline?: boolean;
  cropAtChest?: boolean;
  material?: THREE.Material;
  maxWidth?: number;
}

export function addTorso(ctx: BuildContext, options: TorsoOptions): TorsoInfo {
  const { frame, design } = ctx;
  const anchor = options.anchor ?? 'chest';
  const neckline = options.neckline ?? design.neckline;
  const collar = options.collar ?? design.collar;
  const ease = ctx.ease + (options.extraEase ?? 0) + (design.fit === 'relaxed' ? 0.006 : 0);
  const flare = options.flareBelowHip ?? 0;
  const sleevelessTaper = design.sleeve === 'sleeveless' && design.neckline !== 'off-shoulder' && design.neckline !== 'halter';
  const radiusAt = (y: number): { rx: number; rz: number } => {
    const radius = torsoRadiusAt(frame, y, ease, flare);
    if (sleevelessTaper && y > frame.chestY + 0.012) {
      const t = smooth(y, frame.chestY + 0.012, frame.shoulderY + 0.03);
      return { rx: radius.rx * (1 - 0.25 * t), rz: radius.rz * (1 - 0.08 * t) };
    }
    return radius;
  };
  const frontZ = (y: number, x: number): number => frontSurfaceZ(radiusAt(y).rx, radiusAt(y).rz, x);
  const backZ = (y: number, x: number): number => -frontSurfaceZ(radiusAt(y).rx, radiusAt(y).rz, x);

  const topMode: TorsoInfo['topMode'] = neckline === 'off-shoulder'
    ? 'off-shoulder'
    : neckline === 'halter' ? 'halter' : 'normal';

  let topY = frame.shoulderY + 0.03;
  let neckRx = 0.066 + ease * 0.35;
  let neckRz = 0.062 + ease * 0.35;
  const structuredCollar = collar === 'classic' || collar === 'mandarin' || collar === 'lapel' || collar === 'shawl' || collar === 'turtleneck';
  if (neckline !== 'collared' && !structuredCollar) {
    // Broader shoulder straps / neckline rim for dresses, tees and blouses so the bodice
    // covers the shoulders cleanly instead of reading as strapless
    neckRx = 0.084 + ease * 0.35;
    neckRz = 0.074 + ease * 0.35;
  }
  if (neckline === 'boat') {
    neckRx = 0.125 + ease;
    neckRz = 0.061 + ease * 0.4;
  }
  if (neckline === 'scoop') neckRx = 0.078 + ease * 0.35;
  if (topMode === 'off-shoulder') {
    topY = frame.shoulderY - 0.04;
    const radius = radiusAt(topY);
    neckRx = radius.rx + 0.002;
    neckRz = radius.rz + 0.002;
  } else if (topMode === 'halter') {
    topY = frame.chestY + 0.08;
    const radius = radiusAt(topY);
    neckRx = radius.rx;
    neckRz = radius.rz;
  }
  if (options.cropAtChest) {
    topY = Math.min(topY, frame.chestY + 0.015);
    const radius = radiusAt(topY);
    neckRx = radius.rx;
    neckRz = radius.rz;
  }

  const bottomY = Math.min(options.bottomY, topY - 0.09);
  const keyLevels = [
    bottomY,
    frame.pelvisY - 0.055,
    frame.pelvisY,
    frame.pelvisY + 0.055,
    frame.waistY - 0.045,
    frame.waistY,
    frame.waistY + 0.045,
    frame.chestY - 0.06,
    frame.chestY,
    frame.chestY + 0.055,
    frame.shoulderY - 0.07,
    frame.shoulderY - 0.025,
    frame.shoulderY + 0.012,
    topY,
  ];
  const levels: number[] = [bottomY];
  for (const y of keyLevels.sort((a, b) => a - b)) {
    if (y > bottomY + 0.014 && y < topY - 0.014 && y - levels[levels.length - 1]! > 0.02) levels.push(y);
  }
  if (topY - levels[levels.length - 1]! < 0.016 && levels.length > 1) levels[levels.length - 1] = topY;
  else levels.push(topY);

  const rings: LoftRing[] = levels.map((y) => {
    if (topMode === 'normal' && !options.cropAtChest && Math.abs(y - topY) < 1e-5) {
      return { y, rx: neckRx, rz: neckRz };
    }
    const radius = radiusAt(y);
    return { y, rx: Math.min(options.maxWidth ?? 0.34, radius.rx), rz: radius.rz };
  });
  const geometry = loftGeometry(rings, { segments: 40 });
  if (topMode === 'normal' && !options.cropAtChest && neckline !== 'collared') {
    deformNeckline(geometry, neckline, frame.shoulderY, topY, neckRx, neckRz, radiusAt);
  }
  if (design.fit === 'relaxed') {
    rippleShell(geometry, 0.0032, {
      frequencyY: 34, frequencyTheta: 9, phase: 0.7,
      mask: (point) => 0.25 + 0.75 * smooth(Math.abs(point.y - frame.waistY) + 0.18, 0.02, 0.36),
    });
  } else {
    rippleShell(geometry, 0.0011, { frequencyY: 38, frequencyTheta: 7, phase: 1.1 });
  }

  const torsoMat = options.material ?? (design.pattern !== 'solid' && design.patternPlacement === 'all'
    ? ctx.patternMat
    : ctx.baseMat);
  addPart(ctx, anchor, geometry, torsoMat, 'body');

  const seamMat = threadMaterial(hexMix(design.color, '#1f1915', 0.42));
  const hemRadius = radiusAt(bottomY);
  const hemBand = loftGeometry([
    { y: bottomY - 0.002, rx: hemRadius.rx + 0.002, rz: hemRadius.rz + 0.002 },
    { y: bottomY + 0.017, rx: hemRadius.rx + 0.001, rz: hemRadius.rz + 0.001 },
  ], { segments: 40 });
  addPart(ctx, anchor, hemBand, torsoMat, 'trim');
  addCurvePart(ctx, anchor, ellipsePoints(hemRadius.rx + 0.003, hemRadius.rz + 0.003, bottomY + 0.021, 0, Math.PI * 2, 40), 0.0014, seamMat, 'trim', true);
  addCurvePart(ctx, anchor, ellipsePoints(hemRadius.rx + 0.002, hemRadius.rz + 0.002, bottomY + 0.01, 0, Math.PI * 2, 40), 0.0009, seamMat, 'trim', true);

  for (const side of [-1, 1]) {
    for (const fraction of [0.62, 0.94]) {
      const seamPoints: THREE.Vector3[] = [];
      for (let i = 0; i <= 8; i++) {
        const y = bottomY + 0.02 + (Math.min(topY - 0.04, frame.shoulderY - 0.02) - bottomY - 0.02) * (i / 8);
        if (y <= bottomY + 0.01 || y >= topY - 0.01) continue;
        const radius = radiusAt(y);
        const x = Math.sin(Math.PI * fraction) * radius.rx * side * 0.99;
        const z = Math.cos(Math.PI * fraction) * radius.rz;
        seamPoints.push(new THREE.Vector3(x + side * 0.002, y, z));
      }
      if (seamPoints.length >= 2) addCurvePart(ctx, anchor, seamPoints, 0.0012, seamMat, 'trim');
    }
  }

  const info: TorsoInfo = {
    anchor, bottomY, topY, ease, flare, neckRx, neckRz, neckline, collar, topMode, material: torsoMat,
    radiusAt, frontZAt: frontZ, backZAt: backZ,
  };
  if (!options.skipNeckline) addNecklineAndCollar(ctx, info);
  return info;
}

function necklineDrop(neckline: NecklineId, theta: number, y: number, startBlend: number, topY: number): number {
  if (Math.abs(topY - startBlend) < 1e-5) return 0;
  const heightWeight = smooth(y, startBlend, topY);
  const front = Math.max(0, Math.cos(theta));
  const back = Math.max(0, -Math.cos(theta));
  if (neckline === 'v-neck') return 0.078 * Math.pow(front, 2.7) * heightWeight + 0.03 * Math.pow(back, 1.8) * heightWeight;
  if (neckline === 'scoop') return 0.048 * Math.pow(front, 1.12) * heightWeight + 0.03 * Math.pow(back, 1.2) * heightWeight;
  if (neckline === 'sweetheart') {
    const lobes = 0.5 + 0.5 * Math.cos(theta * 2.7);
    return (0.03 + 0.014 * lobes) * Math.pow(front, 1.35) * heightWeight + 0.02 * back * heightWeight;
  }
  if (neckline === 'boat') return 0.016 * (front + back) * heightWeight;
  if (neckline === 'crew' || neckline === 'collared') return 0.012 * Math.pow(front, 2) * heightWeight;
  return 0;
}

function necklineTrimPath(info: TorsoInfo, frame: BodyFrame, count = 44): THREE.Vector3[] {
  const points: THREE.Vector3[] = [];
  const startBlend = frame.shoulderY - 0.075;
  for (let i = 0; i <= count; i++) {
    const theta = (i / count) * Math.PI * 2;
    const drop = info.topMode === 'normal' && info.neckline !== 'collared' && info.neckline !== 'off-shoulder'
      ? necklineDrop(info.neckline, theta, info.topY, startBlend, info.topY)
      : 0;
    const y = info.topY - drop + 0.002;
    let rx = info.neckRx;
    let rz = info.neckRz;
    if (info.topMode !== 'normal') {
      const r = info.radiusAt(info.topY);
      rx = r.rx;
      rz = r.rz;
    } else if (drop > 0) {
      const target = info.radiusAt(y);
      const blend = smooth(drop, 0, 0.03);
      rx = THREE.MathUtils.lerp(info.neckRx, target.rx, blend);
      rz = THREE.MathUtils.lerp(info.neckRz, target.rz, blend);
    }
    points.push(new THREE.Vector3(
      Math.sin(theta) * (rx + 0.002),
      y,
      Math.cos(theta) * (rz + 0.002),
    ));
  }
  return points;
}

export function addNecklineAndCollar(ctx: BuildContext, info: TorsoInfo): void {
  if (info.topMode === 'off-shoulder') {
    const radius = info.radiusAt(info.topY);
    const band = loftGeometry([
      { y: info.topY - 0.024, rx: radius.rx + 0.002, rz: radius.rz + 0.002 },
      { y: info.topY + 0.014, rx: radius.rx + 0.005, rz: radius.rz + 0.005 },
    ], { segments: 40 });
    addPart(ctx, info.anchor, band, ctx.baseMat, 'trim');
    const trim = threadMaterial(hexMix(ctx.design.color, '#fff1dc', 0.25));
    addCurvePart(ctx, info.anchor, ellipsePoints(radius.rx + 0.007, radius.rz + 0.007, info.topY + 0.016, 0, Math.PI * 2, 40), 0.0013, trim, 'trim', true);
    return;
  }
  if (info.topMode === 'halter') {
    const radius = info.radiusAt(info.topY);
    addCurvePart(ctx, info.anchor, ellipsePoints(radius.rx + 0.002, radius.rz + 0.002, info.topY + 0.003, 0, Math.PI * 2, 36), 0.0014, threadMaterial(hexMix(ctx.design.color, '#fff1dc', 0.25)), 'trim', true);
    return;
  }
  const collarStyle = ctx.design.collar === 'none' && info.collar !== 'none' ? info.collar : ctx.design.collar;
  const hasCollar = collarStyle !== 'none' && collarStyle !== 'hood' && collarStyle !== 'turtleneck';
  if (info.neckline !== 'collared' && !hasCollar) {
    const trim = threadMaterial(hexMix(ctx.design.color, '#fff2df', 0.22));
    const path = necklineTrimPath(info, ctx.frame, 44);
    addCurvePart(ctx, info.anchor, path, 0.0026, trim, 'trim', false);
    const ry = info.topY;
    const rx = info.neckRx;
    const rz = info.neckRz;
    const rib = loftGeometry([
      { y: ry - 0.022, rx: rx + 0.001, rz: rz + 0.001 },
      { y: ry + 0.002, rx: rx + 0.004, rz: rz + 0.004 },
      { y: ry + 0.011, rx: rx + 0.002, rz: rz + 0.002 },
    ], { segments: 36 });
    deformNeckline(rib, info.neckline, ctx.frame.shoulderY, info.topY + 0.011, rx, rz, info.radiusAt);
    addPart(ctx, info.anchor, rib, ctx.baseMat, 'trim');
  }
  if (collarStyle === 'classic') addShirtCollar(ctx, info);
  else if (collarStyle === 'mandarin') addMandarinCollar(ctx, info);
  else if (collarStyle === 'lapel' || collarStyle === 'shawl') addLapels(ctx, info, collarStyle);
  else if (collarStyle === 'hood') addHood(ctx, info);
  else if (collarStyle === 'turtleneck') addTurtleneck(ctx, info);
}

function addShirtCollar(ctx: BuildContext, info: TorsoInfo): void {
  const { frame, design } = ctx;
  const collarMat = ctx.baseMat;
  const standY = info.topY;
  const standRx = info.neckRx + 0.004;
  const standRz = info.neckRz + 0.004;
  const stand = loftGeometry([
    { y: frame.shoulderY - 0.008, rx: info.radiusAt(frame.shoulderY - 0.008).rx * 0.84, rz: info.radiusAt(frame.shoulderY - 0.008).rz * 0.84 },
    { y: standY - 0.005, rx: standRx + 0.006, rz: standRz + 0.006 },
    { y: standY + 0.036, rx: standRx, rz: standRz },
  ], { segments: 36, startAngle: Math.PI * 0.12, endAngle: Math.PI * 1.88 });
  addPart(ctx, info.anchor, stand, collarMat, 'collar');
  const seam = threadMaterial(hexMix(design.color, '#231d19', 0.45));
  addCurvePart(ctx, info.anchor, ellipsePoints(standRx + 0.002, standRz + 0.002, standY + 0.034, Math.PI * 1.88, Math.PI * 0.12 + Math.PI * 2, 30), 0.0012, seam, 'trim');
  for (const side of [-1, 1]) {
    const rows: THREE.Vector3[][] = [];
    const rowCount = 4;
    const colCount = 7;
    for (let r = 0; r < rowCount; r++) {
      const row: THREE.Vector3[] = [];
      const t = r / (rowCount - 1);
      for (let c = 0; c < colCount; c++) {
        const u = c / (colCount - 1);
        const angle = side * (0.28 + u * 0.78);
        const xBase = Math.sin(angle) * (standRx + 0.015 + t * 0.036);
        const zBase = Math.cos(angle) * (standRz + 0.012 + t * 0.02);
        const tipDrop = (1 - u) * 0.055 + t * 0.03;
        row.push(new THREE.Vector3(
          xBase + side * t * 0.012,
          frame.shoulderY + 0.028 - tipDrop * 0.72 - t * 0.045 + (c === colCount - 1 ? -0.012 : 0),
          Math.max(0.045, zBase + t * 0.03),
        ));
      }
      rows.push(row);
    }
    addPart(ctx, info.anchor, gridGeometry(rows, { flip: side < 0 }), collarMat, 'collar');
  }
}

function addMandarinCollar(ctx: BuildContext, info: TorsoInfo): void {
  const { frame, design } = ctx;
  const rx = info.neckRx + 0.005;
  const rz = info.neckRz + 0.005;
  const band = loftGeometry([
    { y: frame.shoulderY - 0.004, rx: rx + 0.012, rz: rz + 0.01 },
    { y: frame.shoulderY + 0.02, rx, rz },
    { y: frame.shoulderY + 0.048, rx: rx - 0.002, rz: rz - 0.002 },
  ], { segments: 34, startAngle: Math.PI * 0.03, endAngle: Math.PI * 1.97 });
  addPart(ctx, info.anchor, band, ctx.baseMat, 'collar');
  const trimMat = threadMaterial(hexMix(design.color, '#d6b16e', 0.55));
  addCurvePart(ctx, info.anchor, ellipsePoints(rx + 0.002, rz + 0.002, frame.shoulderY + 0.046, Math.PI * 1.97, Math.PI * 0.03 + Math.PI * 2, 30), 0.0017, trimMat, 'trim');
  if (design.buttons) {
    const buttonGeo = sharedGeometry('button-collar', () => new THREE.CylinderGeometry(0.008, 0.008, 0.003, 12));
    const buttons: THREE.Vector3[] = [];
    for (let i = 0; i < 3; i++) {
      const angle = 0.04 + i * 0.08;
      buttons.push(new THREE.Vector3(Math.sin(angle) * (rx + 0.004), frame.shoulderY + 0.028, Math.cos(angle) * (rz + 0.004)));
    }
    addInstancedBeads(ctx, info.anchor, 'button-collar', buttonGeo, hardwareMaterial('gold'), buttons, 'hardware', 1);
  }
}

function addTurtleneck(ctx: BuildContext, info: TorsoInfo): void {
  const { frame } = ctx;
  const rx = info.neckRx - 0.01;
  const rz = info.neckRz - 0.01;
  const neck = loftGeometry([
    { y: frame.shoulderY - 0.005, rx: rx + 0.012, rz: rz + 0.012 },
    { y: frame.shoulderY + 0.03, rx: rx + 0.002, rz: rz + 0.002 },
    { y: frame.shoulderY + 0.075, rx, rz },
    { y: frame.shoulderY + 0.082, rx: rx - 0.003, rz: rz - 0.003 },
  ], { segments: 34 });
  addPart(ctx, info.anchor, neck, ctx.baseMat, 'collar');
  const ribMat = threadMaterial(hexMix(ctx.design.color, '#1f1a17', 0.3));
  for (let i = 0; i < 6; i++) {
    const y = frame.shoulderY + 0.018 + i * 0.011;
    const path = ellipsePoints(rx + 0.001, rz + 0.001, y, 0, Math.PI * 2, 30);
    addCurvePart(ctx, info.anchor, path, 0.0009, ribMat, 'trim', true);
  }
}

function addHood(ctx: BuildContext, info: TorsoInfo): void {
  const { frame, design } = ctx;
  const hoodMat = design.pattern !== 'solid' && design.patternPlacement === 'all' ? ctx.patternMat : ctx.baseMat;
  const rings: LoftRing[] = [
    { y: frame.shoulderY + 0.005, rx: 0.128, rz: 0.095, cz: -0.05 },
    { y: frame.neckY + 0.065, rx: 0.136, rz: 0.108, cz: -0.045 },
    { y: frame.headY + 0.055, rx: 0.132, rz: 0.108, cz: -0.035 },
    { y: frame.topY + 0.025, rx: 0.095, rz: 0.078, cz: -0.015 },
  ];
  const hood = loftGeometry(rings, { segments: 28, startAngle: Math.PI * 0.46, endAngle: Math.PI * 1.54 });
  addPart(ctx, info.anchor, hood, hoodMat, 'collar');
  const inner = loftGeometry(rings.map((ring) => ({
    y: ring.y - 0.004,
    rx: (ring.rx ?? 0.12) * 0.9,
    rz: (ring.rz ?? 0.1) * 0.9,
    cz: ring.cz ?? 0,
    cx: 0,
  })), { segments: 24, startAngle: Math.PI * 0.5, endAngle: Math.PI * 1.5 });
  addPart(ctx, info.anchor, inner, hardwareMaterial('lining'), 'lining');
  const rimMat = threadMaterial(hexMix(design.color, '#1b1512', 0.32));
  const rimPoints = ellipsePoints(0.126, 0.102, frame.headY + 0.02, Math.PI * 0.7, Math.PI * 1.3, 20, 0, -0.05);
  addCurvePart(ctx, info.anchor, rimPoints, 0.0055, rimMat, 'collar');
  if (design.fit !== 'slim') {
    const drawMat = threadMaterial('#efe5d3');
    for (const side of [-1, 1]) {
      const points: THREE.Vector3[] = [];
      for (let i = 0; i <= 6; i++) {
        const t = i / 6;
        const y = frame.shoulderY - 0.015 - t * 0.2;
        const radius = info.radiusAt(y);
        const x = side * (0.03 + t * 0.008);
        points.push(new THREE.Vector3(x, y, frontSurfaceZ(radius.rx, radius.rz, x) + 0.019));
      }
      addCurvePart(ctx, info.anchor, points, 0.0026, drawMat, 'trim');
      addSharedTransformedPart(ctx, info.anchor, sharedGeometry('aglet', () => new THREE.CylinderGeometry(0.004, 0.004, 0.02, 8)), [side * 0.038, frame.shoulderY - 0.225, info.frontZAt(frame.shoulderY - 0.225, side * 0.038) + 0.02], [0, 0, 0], hardwareMaterial('silver'), 'hardware');
    }
  }
}

function addLapels(ctx: BuildContext, info: TorsoInfo, style: 'lapel' | 'shawl'): void {
  const { frame, design } = ctx;
  const mat = ctx.baseMat;
  const seam = threadMaterial(hexMix(design.color, '#1b1613', 0.42));
  const pack = [0.04, 0.1, 0.17, 0.24, 0.31, 0.38, 0.45, 0.52, 0.59, 0.66, 0.73].map((t) => ({
    t,
    y: frame.shoulderY + 0.018 - t * 0.34,
  }));
  for (const side of [-1, 1]) {
    if (style === 'shawl') {
      const rows: THREE.Vector3[][] = [];
      for (const entry of pack) {
        const radius = info.radiusAt(entry.y);
        const row: THREE.Vector3[] = [];
        for (let c = 0; c < 5; c++) {
          const u = c / 4;
          const xFront = side * (0.03 + entry.t * 0.075 + u * 0.085);
          const angle = Math.atan2(xFront, radius.rz + 0.02);
          const rx = radius.rx + 0.018 + u * 0.012;
          const rz = radius.rz + 0.018 + u * 0.008;
          row.push(new THREE.Vector3(
            Math.sin(angle) * rx,
            entry.y - u * 0.02,
            Math.cos(angle) * rz + (u > 0.7 ? 0.008 : 0),
          ));
        }
        rows.push(row);
      }
      addPart(ctx, info.anchor, gridGeometry(rows, { flip: side < 0 }), mat, 'collar');
    } else {
      const rows: THREE.Vector3[][] = [];
      for (const entry of pack) {
        const radius = info.radiusAt(entry.y);
        const fold = smooth(entry.t, 0.15, 0.9);
        const row: THREE.Vector3[] = [];
        for (let c = 0; c < 4; c++) {
          const u = c / 3;
          const x = side * (0.025 + entry.t * 0.085 + u * (0.09 + fold * 0.035));
          const angle = Math.atan2(x, radius.rz + 0.02);
          const rx = radius.rx + 0.02 + (u === 0 ? 0.004 : 0.015);
          const rz = radius.rz + 0.018 + (u === 0 ? 0.002 : 0.012);
          row.push(new THREE.Vector3(
            Math.sin(angle) * rx + side * u * 0.014,
            entry.y - u * 0.014,
            Math.cos(angle) * rz + (1 - u) * 0.01,
          ));
        }
        rows.push(row);
      }
      addPart(ctx, info.anchor, gridGeometry(rows, { flip: side < 0 }), mat, 'collar');
    }
    const seamPoints: THREE.Vector3[] = [];
    for (const entry of pack.slice(0, 8)) {
      const radius = info.radiusAt(entry.y);
      const x = side * (0.03 + entry.t * 0.09);
      seamPoints.push(new THREE.Vector3(x, entry.y + 0.003, frontSurfaceZ(radius.rx, radius.rz, x) + 0.031));
    }
    addCurvePart(ctx, info.anchor, seamPoints, 0.0012, seam, 'trim');
  }
}

export interface SleeveOptions {
  sleeve?: SleeveId;
  material?: THREE.Material;
  foldOverride?: number;
  startOffset?: number;
  wristEnd?: number;
}

export function addSleeves(ctx: BuildContext, options: SleeveOptions = {}): void {
  const { frame, design } = ctx;
  const sleeve = options.sleeve ?? design.sleeve;
  if (sleeve === 'sleeveless') return;
  const material = options.material ?? (design.pattern !== 'solid' && design.patternPlacement === 'all' ? ctx.patternMat : ctx.baseMat);
  const seamMat = threadMaterial(hexMix(design.color, '#1f1915', 0.42));
  const ease = ctx.ease;
  const fold = options.foldOverride ?? (design.fit === 'relaxed' ? 0.055 : design.fit === 'slim' ? 0.018 : 0.032);
  const startShift = (options.startOffset ?? 0) + (design.neckline === 'off-shoulder' ? 0.04 : 0);

  for (const side of ['L', 'R'] as const) {
    const shoulderPoint = frame.anchor[`shoulder${side}`];
    const elbowPoint = frame.anchor[`elbow${side}`];
    const wristPoint = frame.anchor[`wrist${side}`];
    const shoulder = new THREE.Vector3(shoulderPoint.x, shoulderPoint.y, shoulderPoint.z);
    const elbow = new THREE.Vector3(elbowPoint.x, elbowPoint.y, elbowPoint.z);
    const wrist = new THREE.Vector3(wristPoint.x, wristPoint.y, wristPoint.z);
    const upperVec = elbow.clone().sub(shoulder);
    const lowerVec = wrist.clone().sub(elbow);
    const upperLen = upperVec.length();
    const lowerLen = lowerVec.length();
    const upperDir = upperVec.clone().normalize();
    const lowerDir = lowerVec.clone().normalize();
    const sign = side === 'L' ? -1 : 1;
    const start = shoulder.clone().addScaledVector(upperDir, startShift).add(new THREE.Vector3(-sign * 0.012, 0.004, 0));
    const rShoulder = frame.upperArmRadius + ease + 0.016;
    const rElbow = frame.upperArmRadius * 0.78 + ease + 0.014;
    const rWrist = frame.lowerArmRadius * 0.68 + ease + 0.01;

    // Two shoulder caps: one anchored to the chest to bridge torso and sleeve, and one
    // anchored to the shoulder joint to cap the rotating sleeve so no gap opens between
    // them in raised-arm poses (hand-on-hip etc.).
    const chestCap = new THREE.SphereGeometry(rShoulder * 1.06, 22, 14);
    chestCap.scale(1.0, 0.82, 0.96);
    addMeshPart(ctx, 'chest', chestCap, material, 'sleeve', start.x - sign * 0.038, start.y + 0.008, start.z);
    const armCap = new THREE.SphereGeometry(rShoulder * 1.0, 20, 12);
    armCap.scale(0.96, 0.86, 0.96);
    addMeshPart(ctx, `shoulder${side}`, armCap, material, 'sleeve', start.x - sign * 0.01, start.y + 0.012, start.z);

    if (sleeve === 'cap' || sleeve === 'short') {
      const length = sleeve === 'cap' ? Math.min(0.14, upperLen * 0.36) : Math.min(0.23, upperLen * 0.56);
      const end = start.clone().addScaledVector(upperDir, length);
      const endRadius = THREE.MathUtils.lerp(rShoulder, rElbow, length / upperLen) * 0.97;
      const geo = limbGeometry(start, end, rShoulder, endRadius, {
        segments: 22, rings: 6, bulge: 0.03, fold, foldCount: 7, widthScale: 1.02, depthScale: 0.96,
      });
      addPart(ctx, `shoulder${side}`, geo, material, 'sleeve');
      addSleeveHem(ctx, `shoulder${side}`, end, upperDir, endRadius, material, seamMat);
      continue;
    }

    const upperEnd = sleeve === 'elbow'
      ? elbow.clone().addScaledVector(lowerDir, 0.012)
      : elbow.clone().addScaledVector(lowerDir, 0.022);
    const upperGeometry = limbGeometry(start, upperEnd, rShoulder, rElbow * (sleeve === 'elbow' ? 1.04 : 0.98), {
      segments: 22, rings: 7, bulge: 0.028, fold, foldCount: 7, widthScale: 1.02, depthScale: 0.96,
    });
    addPart(ctx, `shoulder${side}`, upperGeometry, material, 'sleeve');
    if (sleeve === 'elbow') {
      addSleeveHem(ctx, `shoulder${side}`, upperEnd, lowerDir, rElbow * 1.03, material, seamMat);
      continue;
    }

    const frac = sleeve === 'three-quarter' ? 0.74 : Math.min(0.95, options.wristEnd ?? 0.93);
    const lowerStart = elbow.clone().addScaledVector(upperDir, -0.022);
    const lowerEnd = elbow.clone().addScaledVector(lowerDir, lowerLen * frac);
    const endRadius = THREE.MathUtils.lerp(rElbow, rWrist, frac) * 0.97;
    const lowerGeometry = limbGeometry(lowerStart, lowerEnd, rElbow * 0.97, endRadius, {
      segments: 22, rings: 7, bulge: 0.02, fold: fold * 0.75, foldCount: 6, widthScale: 1.0, depthScale: 0.95,
    });
    addPart(ctx, `elbow${side}`, lowerGeometry, material, 'sleeve');

    if (sleeve === 'long') {
      const cuffStart = lowerEnd.clone().addScaledVector(lowerDir, -0.035);
      const cuffEnd = lowerEnd.clone().addScaledVector(lowerDir, 0.015);
      const cuffRadius = endRadius * 0.87;
      const cuff = limbGeometry(cuffStart, cuffEnd, endRadius * 0.94, cuffRadius, {
        segments: 20, rings: 3, fold: 0, widthScale: 0.98, depthScale: 0.94,
      });
      addPart(ctx, `elbow${side}`, cuff, material, 'trim');
      addSleeveHem(ctx, `elbow${side}`, cuffEnd, lowerDir, cuffRadius, material, seamMat, false);
      if (design.buttons) {
        const outerSide = side === 'L' ? -1 : 1;
        const buttonPos = cuffEnd.clone().addScaledVector(upperDir, 0.02).add(new THREE.Vector3(outerSide * (cuffRadius + 0.002), 0, 0.012));
        addSharedTransformedPart(ctx, `elbow${side}`, sharedGeometry('button-cuff', () => new THREE.CylinderGeometry(0.0075, 0.0075, 0.003, 12)), [buttonPos.x, buttonPos.y, buttonPos.z], [0, 0, Math.PI / 2], hardwareMaterial('button'), 'hardware');
      }
    } else {
      addSleeveHem(ctx, `elbow${side}`, lowerEnd, lowerDir, endRadius, material, seamMat);
    }
  }
}

function addMeshPart(
  ctx: BuildContext,
  anchor: AnchorId,
  geometry: THREE.BufferGeometry,
  material: THREE.Material,
  kind: GarmentPartKind,
  x: number,
  y: number,
  z: number,
): THREE.Mesh {
  transformGeometry(geometry, [x, y, z]);
  return addPart(ctx, anchor, geometry, material, kind);
}

function addSleeveHem(
  ctx: BuildContext,
  anchor: AnchorId,
  center: THREE.Vector3,
  direction: THREE.Vector3,
  radius: number,
  material: THREE.Material,
  seamMat: THREE.Material,
  addBand = true,
): void {
  const dir = direction.clone().normalize();
  const bandStart = center.clone().addScaledVector(dir, -0.022);
  const bandEnd = center.clone().addScaledVector(dir, 0.001);
  if (addBand) {
    const band = limbGeometry(bandStart, bandEnd, radius * 1.012, radius * 1.012, { segments: 20, rings: 2, fold: 0, widthScale: 1.01, depthScale: 0.97 });
    addPart(ctx, anchor, band, material, 'trim');
  }
  const ref = Math.abs(dir.z) < 0.9 ? new THREE.Vector3(0, 0, 1) : new THREE.Vector3(1, 0, 0);
  const u = new THREE.Vector3().crossVectors(dir, ref).normalize();
  const v = new THREE.Vector3().crossVectors(dir, u).normalize();
  const stitches: THREE.Vector3[] = [];
  for (let i = 0; i <= 20; i++) {
    const theta = (i / 20) * Math.PI * 2;
    const p = center.clone()
      .addScaledVector(u, Math.cos(theta) * (radius + 0.0015))
      .addScaledVector(v, Math.sin(theta) * (radius * 0.96 + 0.0015));
    stitches.push(p);
  }
  addCurvePart(ctx, anchor, stitches, 0.0012, seamMat, 'trim', true);
}

export type BottomKind = 'jeans' | 'trousers' | 'shorts' | 'sportShorts' | 'churidar';

export interface BottomsOptions {
  kind: BottomKind;
  endY: number;
  waistY?: number;
  material?: THREE.Material;
  skipWaistband?: boolean;
}

export interface BottomsInfo {
  kind: BottomKind;
  endY: number;
  material: THREE.Material;
  leftEnd: THREE.Vector3;
  rightEnd: THREE.Vector3;
}

export function addBottoms(ctx: BuildContext, options: BottomsOptions): BottomsInfo {
  const { frame, design } = ctx;
  const material = options.material ?? (design.pattern !== 'solid' && design.patternPlacement === 'all' ? ctx.patternMat : ctx.baseMat);
  const seamMat = threadMaterial(options.kind === 'jeans' ? '#caa66a' : hexMix(design.color, '#1f1915', 0.45));
  const ease = ctx.ease + (options.kind === 'jeans' ? 0.004 : options.kind === 'sportShorts' || options.kind === 'churidar' ? 0.002 : 0.008);
  const waistY = options.waistY ?? frame.waistY + 0.035;
  const flare = options.kind === 'trousers' ? 0.015 : 0.006;
  const hipRadius = torsoRadiusAt(frame, frame.pelvisY, ease + 0.004, flare);
  // Rounded seat closure below the hips so the pelvis shell overlaps the thigh tubes and no
  // skin or inner faces show through the crotch when the legs move.
  const seatRings: LoftRing[] = [
    { y: frame.hipJointY - 0.145, rx: hipRadius.rx * 0.26, rz: hipRadius.rz * 0.3 },
    { y: frame.hipJointY - 0.105, rx: hipRadius.rx * 0.6, rz: hipRadius.rz * 0.64 },
    { y: frame.hipJointY - 0.06, rx: hipRadius.rx * 0.88, rz: hipRadius.rz * 0.88 },
  ];
  const levels = [frame.hipJointY - 0.005, frame.hipJointY + 0.035, frame.pelvisY + 0.015, frame.pelvisY + 0.06, frame.waistY, waistY];
  const rings: LoftRing[] = [
    ...seatRings,
    ...levels.map((y) => {
      const radius = torsoRadiusAt(frame, y, ease + 0.004, flare);
      return { y, rx: radius.rx, rz: radius.rz * 0.98 };
    }),
  ];
  const hipShell = loftGeometry(rings, { segments: 36 });
  rippleShell(hipShell, options.kind === 'trousers' ? 0.0008 : 0.0018, { frequencyY: 28, frequencyTheta: 5 });
  addPart(ctx, 'pelvis', hipShell, material, 'leg');

  if (!options.skipWaistband) {
    const waistRadius = torsoRadiusAt(frame, waistY, ease + 0.007, 0);
    const waistBand = loftGeometry([
      { y: waistY - 0.002, rx: waistRadius.rx, rz: waistRadius.rz * 0.98 },
      { y: waistY - 0.018, rx: waistRadius.rx + 0.002, rz: waistRadius.rz * 0.98 + 0.002 },
      { y: waistY + 0.03, rx: waistRadius.rx + 0.001, rz: waistRadius.rz * 0.98 + 0.001 },
    ], { segments: 36 });
    addPart(ctx, 'pelvis', waistBand, material, 'trim');
    addCurvePart(ctx, 'pelvis', ellipsePoints(waistRadius.rx + 0.004, waistRadius.rz * 0.98 + 0.004, waistY + 0.026, 0, Math.PI * 2, 36), 0.0013, seamMat, 'trim', true);
    if (options.kind === 'jeans' || options.kind === 'trousers') {
      const loopGeo = sharedGeometry('belt-loop', () => new THREE.BoxGeometry(0.011, 0.052, 0.004));
      for (let i = 0; i < 8; i++) {
        const angle = (i / 8) * Math.PI * 2 + 0.2;
        const x = Math.sin(angle) * (waistRadius.rx + 0.004);
        const z = Math.cos(angle) * (waistRadius.rz * 0.98 + 0.004);
        addSharedTransformedPart(ctx, 'pelvis', loopGeo, [x, waistY + 0.012, z], [0, angle, 0], material, 'detail');
      }
    }
    if (options.kind === 'sportShorts' || options.kind === 'shorts') {
      for (const side of [-1, 1]) {
        const points = [
          new THREE.Vector3(side * 0.012, waistY + 0.004, torsoRadiusAt(frame, waistY, ease).rz * 0.98 + 0.008),
          new THREE.Vector3(side * 0.022, waistY - 0.06, torsoRadiusAt(frame, waistY - 0.05, ease).rz * 0.98 + 0.012),
        ];
        addCurvePart(ctx, 'pelvis', points, 0.0026, threadMaterial('#eee4d3'), 'trim');
      }
    }
  }

  const flyTop = waistY - 0.025;
  const flyBottom = frame.hipJointY - 0.015;
  const flyPoints: THREE.Vector3[] = [];
  for (let i = 0; i <= 5; i++) {
    const y = flyBottom + (flyTop - flyBottom) * (i / 5);
    flyPoints.push(new THREE.Vector3(0.006, y, torsoRadiusAt(frame, y, ease + 0.007).rz * 0.98));
  }
  addCurvePart(ctx, 'pelvis', flyPoints, 0.002, seamMat, 'trim');
  if (options.kind === 'jeans' || options.kind === 'trousers') {
    addSewnPocket(ctx, 'pelvis', material, seamMat, -0.092, waistY - 0.015, 0.08, 0.075, options.kind === 'jeans' ? 'jeansFront' : 'slant');
    addSewnPocket(ctx, 'pelvis', material, seamMat, 0.092, waistY - 0.015, 0.08, 0.075, options.kind === 'jeans' ? 'jeansFront' : 'slant');
    if (options.kind === 'jeans') {
      addSewnPocket(ctx, 'pelvis', material, seamMat, -0.07, frame.pelvisY + 0.01, 0.085, 0.085, 'patchBack');
      addSewnPocket(ctx, 'pelvis', material, seamMat, 0.07, frame.pelvisY + 0.01, 0.085, 0.085, 'patchBack');
      addSewnPocket(ctx, 'pelvis', material, seamMat, -0.03, waistY - 0.075, 0.05, 0.042, 'coin');
    }
  }

  const leftEnd = new THREE.Vector3();
  const rightEnd = new THREE.Vector3();
  for (const side of ['L', 'R'] as const) {
    const hipPoint = frame.anchor[`hip${side}`];
    const kneePoint = frame.anchor[`knee${side}`];
    const anklePoint = frame.anchor[`ankle${side}`];
    const hip = new THREE.Vector3(hipPoint.x, hipPoint.y, hipPoint.z);
    const knee = new THREE.Vector3(kneePoint.x, kneePoint.y, kneePoint.z);
    const ankle = new THREE.Vector3(anklePoint.x, anklePoint.y, anklePoint.z);
    const belowKnee = options.endY < frame.kneeY ? (frame.kneeY - options.endY) / (frame.kneeY - frame.ankleY) : 0;
    const legEnd = new THREE.Vector3(
      THREE.MathUtils.lerp(knee.x, ankle.x, belowKnee),
      options.endY,
      THREE.MathUtils.lerp(knee.z, ankle.z, belowKnee),
    );
    if (side === 'L') leftEnd.copy(legEnd); else rightEnd.copy(legEnd);
    const upperStart = hip.clone().add(new THREE.Vector3(0, 0.025, 0));
    const isShort = options.endY > frame.kneeY - 0.03;
    const rHip = frame.thighRadius + ease + 0.01;
    const rKneeRaw = frame.thighRadius * 0.62 + ease + 0.01;
    const rKnee = options.kind === 'jeans' ? rKneeRaw + 0.006 : options.kind === 'trousers' ? rKneeRaw + 0.002 : rKneeRaw + (options.kind === 'shorts' ? 0.018 : 0.004);
    const rAnkle = options.kind === 'churidar' || options.kind === 'sportShorts'
      ? frame.calfRadius * 0.62 + ease
      : options.kind === 'jeans' ? frame.calfRadius * 0.9 + ease + 0.006 : frame.calfRadius * 0.67 + ease + 0.004;
    if (isShort) {
      const end = hip.clone().add(new THREE.Vector3(0, options.endY - hip.y, 0.006));
      const rEnd = THREE.MathUtils.lerp(rHip, rKnee, Math.max(0, Math.min(1, (hip.y - options.endY) / (hip.y - frame.kneeY)))) * 1.02;
      const geo = limbGeometry(upperStart, end, rHip, rEnd, {
        segments: 24, rings: 6, bulge: 0.025, fold: options.kind === 'sportShorts' ? 0.012 : 0.032, foldCount: 6, widthScale: 1.03, depthScale: 1.06,
      });
      addPart(ctx, `hip${side}`, geo, material, 'leg');
      if (options.kind === 'shorts') {
        const cuff = limbGeometry(end.clone().add(new THREE.Vector3(0, 0.038, 0)), end.clone().add(new THREE.Vector3(0, 0.002, 0.006)), rEnd, rEnd * 1.015, { segments: 22, rings: 2, fold: 0 });
        addPart(ctx, `hip${side}`, cuff, material, 'trim');
        addCurvePart(ctx, `hip${side}`, ellipsePoints(rEnd * 1.02, rEnd * 1.02, end.y + 0.018, 0, Math.PI * 2, 24).map((p) => new THREE.Vector3(p.x, p.y, p.z + 0.006)), 0.0012, seamMat, 'trim', true);
      } else if (options.kind === 'sportShorts') {
        addSideStripe(ctx, `hip${side}`, upperStart, end, rHip, rEnd, side === 'L' ? -1 : 1, threadMaterial(hexMix(design.color, '#f2eee3', 0.55)));
      }
      continue;
    }
    const kneeOverlap = 0.02;
    const thighEnd = knee.clone().addScaledVector(ankle.clone().sub(knee).normalize(), kneeOverlap);
    const thighR0 = rHip;
    const thighR1 = options.kind === 'churidar' ? rKnee * 0.94 : rKnee;
    const thighGeo = limbGeometry(upperStart, thighEnd, thighR0, thighR1, {
      segments: 24, rings: 8, bulge: options.kind === 'jeans' ? 0.022 : options.kind === 'trousers' ? 0.012 : 0.02,
      fold: options.kind === 'jeans' || options.kind === 'trousers' ? 0.015 : 0.028, foldCount: 6, widthScale: 1.02, depthScale: 1.06,
    });
    addPart(ctx, `hip${side}`, thighGeo, material, 'leg');

    const calfStart = knee.clone().addScaledVector(hip.clone().sub(knee).normalize(), kneeOverlap);
    const calfGeo = limbGeometry(calfStart, legEnd, thighR1 * 0.98, rAnkle, {
      segments: 24, rings: 8, bulge: options.kind === 'churidar' ? 0.05 : 0.018,
      fold: options.kind === 'churidar' ? 0.07 : 0.022, foldCount: options.kind === 'churidar' ? 10 : 6, widthScale: 1.0, depthScale: 1.04,
    });
    addPart(ctx, `knee${side}`, calfGeo, material, 'leg');

    if (options.kind === 'jeans') {
      const cuff = limbGeometry(legEnd.clone().add(new THREE.Vector3(0, 0.04, 0)), legEnd.clone().add(new THREE.Vector3(0, 0.002, 0)), rAnkle * 1.01, rAnkle * 1.035, { segments: 22, rings: 2, fold: 0 });
      addPart(ctx, `knee${side}`, cuff, material, 'trim');
    }
    addCurvePart(ctx, `knee${side}`, ellipsePoints(rAnkle + 0.003, rAnkle + 0.003, legEnd.y + 0.018, 0, Math.PI * 2, 22).map((p) => new THREE.Vector3(p.x + legEnd.x, p.y, p.z + legEnd.z)), 0.0012, seamMat, 'trim', true);
    if (options.kind === 'trousers') {
      const creasePoints: THREE.Vector3[] = [];
      for (let i = 0; i <= 8; i++) {
        const t = i / 8;
        const p = hip.clone().lerp(legEnd, t);
        const r = THREE.MathUtils.lerp(rHip, rAnkle, t);
        creasePoints.push(new THREE.Vector3(p.x, p.y, p.z + r * 0.99));
      }
      addCurvePart(ctx, `hip${side}`, creasePoints.slice(0, 5), 0.0014, seamMat, 'trim');
      addCurvePart(ctx, `knee${side}`, creasePoints.slice(3), 0.0014, seamMat, 'trim');
    }
  }
  return { kind: options.kind, endY: options.endY, material, leftEnd, rightEnd };
}

function addSideStripe(
  ctx: BuildContext,
  anchor: AnchorId,
  start: THREE.Vector3,
  end: THREE.Vector3,
  rStart: number,
  rEnd: number,
  side: number,
  material: THREE.Material,
): void {
  const points: THREE.Vector3[] = [];
  for (let i = 0; i <= 5; i++) {
    const t = i / 5;
    const p = start.clone().lerp(end, t);
    const r = THREE.MathUtils.lerp(rStart, rEnd, t);
    points.push(new THREE.Vector3(p.x + side * (r + 0.002), p.y, p.z));
  }
  addCurvePart(ctx, anchor, points, 0.005, material, 'trim');
}

function addSewnPocket(
  ctx: BuildContext,
  anchor: AnchorId,
  material: THREE.Material,
  seamMat: THREE.Material,
  xCenter: number,
  yCenter: number,
  width: number,
  height: number,
  style: 'jeansFront' | 'patchBack' | 'coin' | 'slant' | 'patch',
): void {
  const frame = ctx.frame;
  const yTop = yCenter + height / 2;
  const yBottom = yCenter - height / 2;
  if (style === 'jeansFront') {
    const points: THREE.Vector3[] = [];
    for (let i = 0; i <= 6; i++) {
      const t = i / 6;
      const x = xCenter + (t - 0.5) * width * 0.95;
      const curveY = yTop - Math.sin(t * Math.PI) * height * 0.55;
      points.push(new THREE.Vector3(x, curveY, frontZAt(frame, curveY, x, ctx.ease + 0.011) + 0.003));
    }
    addCurvePart(ctx, anchor, points, 0.0022, seamMat, 'trim');
    const stitch = points.map((p) => p.clone().add(new THREE.Vector3(0, -0.007, 0.001)));
    addCurvePart(ctx, anchor, stitch, 0.0011, seamMat, 'trim');
  } else if (style === 'slant') {
    const points = [
      new THREE.Vector3(xCenter - width * 0.25, yTop, frontZAt(frame, yTop, xCenter - width * 0.25, ctx.ease + 0.011) + 0.003),
      new THREE.Vector3(xCenter + width * 0.18, yBottom, frontZAt(frame, yBottom, xCenter + width * 0.18, ctx.ease + 0.011) + 0.003),
    ];
    addCurvePart(ctx, anchor, points, 0.002, seamMat, 'trim');
  } else if (style === 'patchBack') {
    const rows: THREE.Vector3[][] = [];
    for (let r = 0; r < 4; r++) {
      const y = yTop - (r / 3) * height;
      const row: THREE.Vector3[] = [];
      const rr = torsoRadiusAt(frame, y, ctx.ease + 0.012);
      for (let c = 0; c < 7; c++) {
        const x = xCenter + (c / 6 - 0.5) * width;
        const z = -(rr.rz * Math.sqrt(Math.max(0.05, 1 - Math.pow(x / rr.rx, 2)))) - 0.004;
        row.push(new THREE.Vector3(x, y, z));
      }
      rows.push(row);
    }
    addPart(ctx, anchor, gridGeometry(rows, { flip: true }), material, 'detail');
    const stitchRows: THREE.Vector3[] = [];
    for (let i = 0; i <= 8; i++) {
      const t = i / 8;
      stitchRows.push(new THREE.Vector3(xCenter + (t - 0.5) * width * 0.9, yTop + Math.sin(Math.PI * t) * 0.012 - 0.002, -(torsoRadiusAt(frame, yTop, ctx.ease + 0.014).rz + 0.004)));
    }
    addCurvePart(ctx, anchor, stitchRows, 0.0012, seamMat, 'trim');
  } else if (style === 'coin' || style === 'patch') {
    const rows: THREE.Vector3[][] = [];
    for (let r = 0; r < 3; r++) {
      const y = yTop - (r / 2) * height;
      const row: THREE.Vector3[] = [];
      for (let c = 0; c < 5; c++) {
        const x = xCenter + (c / 4 - 0.5) * width;
        row.push(new THREE.Vector3(x, y, frontZAt(frame, y, x, ctx.ease + 0.013) + 0.004));
      }
      rows.push(row);
    }
    addPart(ctx, anchor, gridGeometry(rows, { flip: true, uvScale: [width * 1.1, height * 1.3] }), material, 'detail');
    const outline = [
      new THREE.Vector3(xCenter - width / 2, yTop, frontZAt(frame, yTop, xCenter - width / 2, ctx.ease + 0.014) + 0.004),
      new THREE.Vector3(xCenter + width / 2, yTop, frontZAt(frame, yTop, xCenter + width / 2, ctx.ease + 0.014) + 0.004),
      new THREE.Vector3(xCenter + width / 2, yBottom, frontZAt(frame, yBottom, xCenter + width / 2, ctx.ease + 0.014) + 0.004),
      new THREE.Vector3(xCenter - width / 2, yBottom, frontZAt(frame, yBottom, xCenter - width / 2, ctx.ease + 0.014) + 0.004),
    ];
    addCurvePart(ctx, anchor, outline, 0.0012, seamMat, 'trim', true);
  }
}

export function addSewnPocketOnTorso(
  ctx: BuildContext,
  info: TorsoInfo,
  xCenter: number,
  yCenter: number,
  width: number,
  height: number,
  style: 'patch' | 'welt' | 'flap' = 'patch',
): void {
  const seamMat = threadMaterial(hexMix(ctx.design.color, '#1f1915', 0.44));
  const yTop = yCenter + height / 2;
  const yBottom = yCenter - height / 2;
  if (style === 'welt') {
    const points: THREE.Vector3[] = [];
    for (let i = 0; i <= 6; i++) {
      const x = xCenter + (i / 6 - 0.5) * width;
      points.push(new THREE.Vector3(x, yCenter, info.frontZAt(yCenter, x) + 0.011));
    }
    addPart(ctx, info.anchor, ribbonGeometry(points, 0.016, new THREE.Vector3(0, 0, 1), { normalOffset: 0.002 }), hardwareMaterial('dark'), 'detail');
    const stitch = points.map((p) => new THREE.Vector3(p.x, p.y - 0.016, info.frontZAt(p.y - 0.016, p.x) + 0.013));
    addCurvePart(ctx, info.anchor, stitch, 0.0013, seamMat, 'trim');
    return;
  }
  const rows: THREE.Vector3[][] = [];
  for (let r = 0; r < 4; r++) {
    const y = yTop - (r / 3) * height;
    const row: THREE.Vector3[] = [];
    for (let c = 0; c < 7; c++) {
      const x = xCenter + (c / 6 - 0.5) * width;
      row.push(new THREE.Vector3(x, y, info.frontZAt(y, x) + 0.012 + Math.sin((c / 6) * Math.PI) * 0.003));
    }
    rows.push(row);
  }
  addPart(ctx, info.anchor, gridGeometry(rows, { flip: true, uvScale: [width * 1.1, height * 1.3] }), ctx.baseMat, 'detail');
  const outline = [
    new THREE.Vector3(xCenter - width / 2, yTop, info.frontZAt(yTop, xCenter - width / 2) + 0.014),
    new THREE.Vector3(xCenter + width / 2, yTop, info.frontZAt(yTop, xCenter + width / 2) + 0.014),
    new THREE.Vector3(xCenter + width / 2, yBottom, info.frontZAt(yBottom, xCenter + width / 2) + 0.014),
    new THREE.Vector3(xCenter - width / 2, yBottom, info.frontZAt(yBottom, xCenter - width / 2) + 0.014),
  ];
  addCurvePart(ctx, info.anchor, outline, 0.0013, seamMat, 'trim', true);
  if (style === 'flap') {
    const flapY = yTop - height * 0.25;
    const flapRows: THREE.Vector3[][] = [];
    for (let r = 0; r < 2; r++) {
      const y = r === 0 ? yTop + 0.007 : flapY;
      const row: THREE.Vector3[] = [];
      for (let c = 0; c < 7; c++) {
        const x = xCenter + (c / 6 - 0.5) * width;
        row.push(new THREE.Vector3(x, y, info.frontZAt(y, x) + 0.017));
      }
      flapRows.push(row);
    }
    addPart(ctx, info.anchor, gridGeometry(flapRows, { flip: true, uvScale: [width * 1.1, height * 0.4] }), ctx.baseMat, 'detail');
  }
}

export interface SkirtOptions {
  topY: number;
  bottomY: number;
  flare: number;
  material?: THREE.Material;
  anchor?: AnchorId;
  layers?: number;
  fold?: number;
  foldCount?: number;
  train?: number;
  kind?: 'skirt' | 'lining';
  waistband?: boolean;
  ripple?: number;
}

export function addSkirt(ctx: BuildContext, options: SkirtOptions): THREE.Mesh[] {
  const { frame, design } = ctx;
  const material = options.material ?? (design.pattern !== 'solid' && design.patternPlacement === 'all' ? ctx.patternMat : ctx.baseMat);
  const anchor = options.anchor ?? 'pelvis';
  const layers = Math.max(1, options.layers ?? 1);
  const meshes: THREE.Mesh[] = [];
  for (let layer = 0; layer < layers; layer++) {
    const layerOuter = layer === 0;
    const layerScale = layerOuter ? 1 : 0.94;
    const layerFlare = options.flare * (layerOuter ? 1 : 0.82);
    const fold = layerOuter ? (options.fold ?? 0.045) : (options.fold ?? 0.045) * 0.55;
    const rings: LoftRing[] = [];
    const count = 12;
    const rxTop = torsoRadiusAt(frame, options.topY, ctx.ease + 0.008);
    const rxHip = frame.hipHalfX + ctx.ease + 0.008;
    const rzHip = frame.hipZ + ctx.ease + 0.008;
    for (let i = 0; i <= count; i++) {
      const t = i / count;
      const y = THREE.MathUtils.lerp(options.topY, options.bottomY, t);
      const baseRadius = torsoRadiusAt(frame, Math.max(y, frame.hipJointY - 0.04), ctx.ease + 0.008, 0);
      const flareAmount = layerFlare * Math.pow(t, 1.35);
      const rx = (t < 0.18
        ? THREE.MathUtils.lerp(rxTop.rx, rxHip, t / 0.18)
        : baseRadius.rx) * layerScale + flareAmount;
      const rz = (t < 0.18
        ? THREE.MathUtils.lerp(rxTop.rz, rzHip, t / 0.18)
        : baseRadius.rz) * layerScale + flareAmount * 0.86;
      const train = options.train ? options.train * Math.pow(t, 2) : 0;
      rings.push({
        y, rx, rz,
        cz: -train * 0.55,
        fold: fold * Math.pow(t, 1.2),
        backExtend: train,
      });
    }
    const geometry = loftGeometry(rings, { segments: 44, foldCount: options.foldCount ?? 16, phase: layer * 0.8 });
    if (options.ripple) {
      rippleShell(geometry, options.ripple, { frequencyY: 28, frequencyTheta: 8, phase: layer });
    }
    meshes.push(addPart(ctx, anchor, geometry, layerOuter ? material : hardwareMaterial('lining'), options.kind === 'lining' ? 'lining' : 'skirt'));
  }
  if (options.waistband !== false) {
    const waistRadius = torsoRadiusAt(frame, options.topY, ctx.ease + 0.007);
    const band = loftGeometry([
      { y: options.topY - 0.002, rx: waistRadius.rx, rz: waistRadius.rz },
      { y: options.topY - 0.02, rx: waistRadius.rx + 0.003, rz: waistRadius.rz + 0.003 },
      { y: options.topY + 0.022, rx: waistRadius.rx + 0.001, rz: waistRadius.rz + 0.001 },
    ], { segments: 36 });
    addPart(ctx, anchor, band, material, 'trim');
    const seamMat = threadMaterial(hexMix(design.color, '#1f1915', 0.42));
    addCurvePart(ctx, anchor, ellipsePoints(waistRadius.rx + 0.004, waistRadius.rz + 0.004, options.topY + 0.018, 0, Math.PI * 2, 36), 0.0012, seamMat, 'trim', true);
  }
  const hemRadius = torsoRadiusAt(frame, Math.max(options.bottomY, frame.hipJointY - 0.04), ctx.ease + 0.008);
  const hemRx = hemRadius.rx + options.flare + 0.002;
  const hemRz = hemRadius.rz + options.flare * 0.86 + 0.002;
  const seamMat = threadMaterial(hexMix(design.color, '#1f1915', 0.4));
  addCurvePart(ctx, anchor, ellipsePoints(hemRx, hemRz, options.bottomY + 0.008, 0, Math.PI * 2, 44, 0, options.train ? -options.train * 0.55 : 0), 0.0015, seamMat, 'trim', true);
  return meshes;
}

export function addDrapedRibbon(
  ctx: BuildContext,
  anchor: AnchorId,
  pathPoints: THREE.Vector3[],
  width: number,
  material: THREE.Material,
  options: { normal?: THREE.Vector3; kind?: GarmentPartKind; borderColor?: string; folds?: number; segments?: number; taper?: number; simulate?: boolean; simulatePinRows?: number } = {},
): THREE.Mesh | null {
  const normal = options.normal ?? new THREE.Vector3(0, 0, 1);
  const segments = options.segments ?? 36;
  const curve = new THREE.CatmullRomCurve3(pathPoints, false, 'centripetal');
  const rows: THREE.Vector3[][] = [];
  const cols = 7;
  for (let i = 0; i <= segments; i++) {
    const t = i / segments;
    const center = curve.getPoint(t);
    const tangent = curve.getTangent(t).normalize();
    let side = new THREE.Vector3().crossVectors(normal, tangent);
    if (side.lengthSq() < 1e-5) side = new THREE.Vector3(1, 0, 0);
    side.normalize();
    const widthHere = width * (options.taper ? (1 - options.taper * t) : 1) * (0.9 + 0.1 * Math.sin(t * Math.PI));
    const fold = options.folds ? Math.sin(t * Math.PI * 7) * options.folds : 0;
    const row: THREE.Vector3[] = [];
    for (let c = 0; c < cols; c++) {
      const u = c / (cols - 1) - 0.5;
      const ripple = fold * Math.cos(u * Math.PI * 2);
      row.push(center.clone()
        .addScaledVector(side, u * widthHere)
        .addScaledVector(normal, ripple + Math.abs(u) * 0.012));
    }
    rows.push(row);
  }
  const geometry = gridGeometry(rows, { flip: true });
  if (geometry.getAttribute('position').count === 0) return null;
  const mesh = addPart(ctx, anchor, geometry, material, options.kind ?? 'drape');
  if (options.simulate) mesh.userData.clothSim = { rows: segments + 1, cols, pinRows: options.simulatePinRows ?? 1 };
  if (options.borderColor && !options.simulate) {
    const borderMat = threadMaterial(options.borderColor);
    for (const sideIndex of [0, cols - 1]) {
      const edge = rows.map((row) => row[sideIndex]!.clone().addScaledVector(normal, 0.002));
      addCurvePart(ctx, anchor, edge, 0.0026, borderMat, 'trim');
    }
  }
  return mesh;
}

export function addThinBorderBand(
  ctx: BuildContext,
  anchor: AnchorId,
  rings: LoftRing[],
  material: THREE.Material,
  kind: GarmentPartKind = 'trim',
): THREE.Mesh {
  return addPart(ctx, anchor, loftGeometry(rings, { segments: 42 }), material, kind);
}

export function addBeltBand(ctx: BuildContext, info: TorsoInfo): void {
  const { frame } = ctx;
  const y = frame.waistY + 0.005;
  const radius = info.radiusAt(y);
  const beltMat = hardwareMaterial('belt');
  const band = loftGeometry([
    { y: y - 0.028, rx: radius.rx + 0.007, rz: radius.rz + 0.007 },
    { y: y, rx: radius.rx + 0.009, rz: radius.rz + 0.009 },
    { y: y + 0.028, rx: radius.rx + 0.007, rz: radius.rz + 0.007 },
  ], { segments: 38 });
  addPart(ctx, info.anchor, band, beltMat, 'detail');
  const buckleGeo = sharedGeometry('belt-buckle', () => new THREE.TorusGeometry(0.021, 0.005, 8, 20));
  addSharedTransformedPart(ctx, info.anchor, buckleGeo, [0, y, info.frontZAt(y, 0) + 0.015], [0, 0, 0], hardwareMaterial('gold'), 'hardware', [1.15, 0.9, 0.7]);
  const prong = sharedGeometry('belt-prong', () => new THREE.BoxGeometry(0.026, 0.004, 0.004));
  addSharedTransformedPart(ctx, info.anchor, prong, [0.012, y, info.frontZAt(y, 0) + 0.019], [0, 0, 0], hardwareMaterial('gold'), 'hardware');
}

export function addEmbroideryBand(
  ctx: BuildContext,
  anchor: AnchorId,
  y: number,
  rx: number,
  rz: number,
  intensity = 50,
): void {
  const gold = hardwareMaterial('gold');
  const pearl = hardwareMaterial('pearl');
  const beads: THREE.Vector3[] = [];
  const beadGeo = sharedGeometry('bead-embroidery', () => new THREE.SphereGeometry(0.0075, 8, 6));
  const count = Math.max(12, Math.round(24 + intensity * 0.5));
  for (let i = 0; i < count; i++) {
    const theta = (i / count) * Math.PI * 2;
    const wave = Math.sin(theta * 8) * 0.012;
    beads.push(new THREE.Vector3(
      Math.sin(theta) * (rx + 0.004),
      y + wave + Math.sin(theta * 4) * 0.01,
      Math.cos(theta) * (rz + 0.004),
    ));
  }
  addInstancedBeads(ctx, anchor, 'bead-embroidery', beadGeo, gold, beads, 'embroidery', 1);
  if (intensity > 45) {
    const petals: THREE.Vector3[] = [];
    const petalCount = Math.round(count * 0.55);
    for (let i = 0; i < petalCount; i++) {
      const theta = ((i + 0.5) / petalCount) * Math.PI * 2;
      petals.push(new THREE.Vector3(
        Math.sin(theta) * (rx + 0.005),
        y - 0.022 + Math.cos(theta * 5) * 0.012,
        Math.cos(theta) * (rz + 0.005),
      ));
    }
    addInstancedBeads(ctx, anchor, 'pearl-embroidery', sharedGeometry('pearl-bead', () => new THREE.SphereGeometry(0.007, 8, 6)), pearl, petals, 'embroidery', 1);
  }
  const thread = threadMaterial('#c9a35c');
  const points: THREE.Vector3[] = [];
  for (let i = 0; i <= 40; i++) {
    const theta = (i / 40) * Math.PI * 2;
    points.push(new THREE.Vector3(Math.sin(theta) * (rx + 0.006), y + 0.025, Math.cos(theta) * (rz + 0.006)));
  }
  addCurvePart(ctx, anchor, points, 0.0022, thread, 'embroidery', true);
}

export function addCurvedBorderBand(
  ctx: BuildContext,
  anchor: AnchorId,
  rings: LoftRing[],
  material: THREE.Material,
  kind: GarmentPartKind = 'trim',
): THREE.Mesh {
  return addPart(ctx, anchor, loftGeometry(rings, { segments: 44 }), material, kind);
}

export function decorateTorso(
  ctx: BuildContext,
  info: TorsoInfo,
  options: {
    pattern?: boolean;
    logo?: boolean;
    embroidery?: boolean;
    buttons?: boolean;
    zipper?: boolean;
    pockets?: boolean;
    belt?: boolean;
    skipLogoHem?: boolean;
    pocketCount?: number;
  } = {},
): void {
  const { design, frame } = ctx;
  const seamMat = threadMaterial(hexMix(design.color, '#1f1915', 0.42));

  if (options.pattern !== false && design.pattern !== 'solid' && design.patternPlacement !== 'all') {
    const placement = design.patternPlacement;
    if (placement === 'chest' || placement === 'back') {
      const back = placement === 'back';
      const w = Math.min(info.radiusAt(frame.chestY).rx * 1.25, 0.21);
      const yTop = frame.chestY + 0.07;
      const yBottom = frame.chestY - 0.07;
      const rows: THREE.Vector3[][] = [];
      for (let r = 0; r < 5; r++) {
        const y = THREE.MathUtils.lerp(yTop, yBottom, r / 4);
        const row: THREE.Vector3[] = [];
        for (let c = 0; c < 9; c++) {
          const x = (c / 8 - 0.5) * w;
          const radius = info.radiusAt(y);
          const zBase = frontSurfaceZ(radius.rx, radius.rz, x);
          row.push(new THREE.Vector3(x, y, (back ? -zBase : zBase) + (back ? -0.004 : 0.004)));
        }
        rows.push(row);
      }
      addPart(ctx, info.anchor, gridGeometry(rows, { flip: back }), ctx.patternMat, 'detail');
    } else if (placement === 'hem') {
      const yBottom = info.bottomY + 0.03;
      const radius = info.radiusAt(yBottom + 0.05);
      const band = loftGeometry([
        { y: yBottom, rx: radius.rx + 0.003, rz: radius.rz + 0.003 },
        { y: yBottom + 0.09, rx: radius.rx + 0.002, rz: radius.rz + 0.002 },
      ], { segments: 38 });
      addPart(ctx, info.anchor, band, ctx.patternMat, 'detail');
    }
  }

  if (options.pockets !== false && design.pockets > 0) {
    const count = options.pocketCount ?? design.pockets;
    for (let i = 0; i < Math.min(3, count); i++) {
      const side = i === 0 ? -1 : i === 1 ? 1 : 0;
      const x = side * 0.095;
      const y = Math.max(info.bottomY + 0.11, frame.waistY - 0.01 - i * 0.02);
      addSewnPocketOnTorso(ctx, info, x, y, side === 0 ? 0.11 : 0.085, 0.085, 'patch');
    }
  }

  if (options.buttons) addFrontPlacketAndButtons(ctx, info, seamMat);
  if (options.zipper) addZipper(ctx, info);
  if (options.belt) addBeltBand(ctx, info);

  if (options.embroidery !== false && design.embroidery > 0) {
    const intensity = design.embroidery;
    const intensityScale = Math.max(1, Math.min(3, Math.ceil(intensity / 35)));
    for (let i = 0; i < intensityScale; i++) {
      const radius = info.radiusAt(info.bottomY + 0.04 + i * 0.03);
      addEmbroideryBand(ctx, info.anchor, info.bottomY + 0.035 + i * 0.035, radius.rx, radius.rz, intensity);
    }
    const motifs: THREE.Vector3[] = [];
    const motifCount = Math.round(12 + intensity * 0.35);
    for (let i = 0; i < motifCount; i++) {
      const theta = (i / motifCount) * Math.PI * 2;
      const y = frame.chestY + 0.03 + Math.sin(theta * 5) * 0.035;
      const r = info.radiusAt(y);
      const x = Math.sin(theta) * (info.neckRx + 0.055);
      if (Math.abs(x) < r.rx && Math.cos(theta) > 0.1) {
        motifs.push(new THREE.Vector3(x, y, info.frontZAt(y, x) + 0.007));
      }
    }
    if (motifs.length) addInstancedBeads(ctx, info.anchor, 'sequin-motif', sharedGeometry('sequin', () => new THREE.CylinderGeometry(0.006, 0.006, 0.0015, 8)), hardwareMaterial('gold'), motifs, 'embroidery', 1);
  }

  if (options.logo !== false && design.logo.trim().length > 0) {
    addLogoDecal(ctx, info, seamMat);
  }
}

export function addFrontPlacketAndButtons(ctx: BuildContext, info: TorsoInfo, seamMatInput?: THREE.Material): void {
  const { design } = ctx;
  const seamMat = seamMatInput ?? threadMaterial(hexMix(design.color, '#1f1915', 0.42));
  const top = info.topY - 0.06;
  const bottom = info.bottomY + 0.035;
  const placketBottom = design.garment === 'polo-shirt' ? Math.max(bottom, top - 0.16) : bottom;
  if (top <= placketBottom + 0.06) return;
  const width = design.garment === 'formal-shirt' ? 0.026 : 0.022;
  const points: THREE.Vector3[] = [];
  for (let i = 0; i <= 8; i++) {
    const y = placketBottom + (top - placketBottom) * (i / 8);
    points.push(new THREE.Vector3(0, y, info.frontZAt(y, 0) + 0.009));
  }
  addPart(ctx, info.anchor, ribbonGeometry(points, width, new THREE.Vector3(0, 0, 1), { normalOffset: 0.001 }), ctx.baseMat, 'detail');
  for (const xOffset of [-width * 0.42, width * 0.42]) {
    const edge = points.map((_, index) => {
      const y = placketBottom + (top - placketBottom) * (index / 8);
      return new THREE.Vector3(xOffset, y, info.frontZAt(y, xOffset) + 0.014);
    });
    addCurvePart(ctx, info.anchor, edge, 0.0011, seamMat, 'trim');
  }
  const buttonGeo = sharedGeometry('shirt-button', () => new THREE.CylinderGeometry(0.0078, 0.0082, 0.0034, 14));
  const buttonMat = design.garment === 'formal-shirt' ? hardwareMaterial('pearl') : hardwareMaterial('button');
  const spacing = design.garment === 'formal-shirt' ? 0.074 : design.garment === 'polo-shirt' ? 0.045 : 0.085;
  const count = design.garment === 'polo-shirt' ? 3 : Math.max(2, Math.floor((top - placketBottom) / spacing) + 1);
  for (let i = 0; i < count; i++) {
    const y = top - 0.01 - i * spacing;
    if (y < placketBottom + 0.01) break;
    const z = info.frontZAt(y, 0) + 0.015;
    addSharedTransformedPart(ctx, info.anchor, buttonGeo, [0, y, z], [Math.PI / 2, 0, 0], buttonMat, 'hardware');
    const hole = sharedGeometry('buttonhole', () => new THREE.BoxGeometry(0.011, 0.0018, 0.0012));
    addSharedTransformedPart(ctx, info.anchor, hole, [0, y, z - 0.002], [0, 0, 0], seamMat, 'trim');
  }
}

function addZipper(ctx: BuildContext, info: TorsoInfo): void {
  const top = info.topY - 0.045;
  const bottom = info.bottomY + 0.03;
  const tapeMat = hardwareMaterial('dark');
  const points: THREE.Vector3[] = [];
  for (let i = 0; i <= 8; i++) {
    const y = bottom + (top - bottom) * (i / 8);
    points.push(new THREE.Vector3(0, y, info.frontZAt(y, 0) + 0.013));
  }
  addPart(ctx, info.anchor, ribbonGeometry(points, 0.024, new THREE.Vector3(0, 0, 1)), tapeMat, 'detail');
  const teethGeo = sharedGeometry('zipper-tooth', () => new THREE.BoxGeometry(0.014, 0.0045, 0.003));
  const teeth: THREE.Vector3[] = [];
  for (let y = bottom + 0.01; y <= top - 0.015; y += 0.009) {
    teeth.push(new THREE.Vector3(0, y, info.frontZAt(y, 0) + 0.016));
  }
  if (teeth.length) addInstancedBeads(ctx, info.anchor, 'zipper-tooth', teethGeo, hardwareMaterial('zipper'), teeth, 'hardware', 1);
  const pull = sharedGeometry('zipper-pull', () => new THREE.TorusGeometry(0.008, 0.0025, 6, 12));
  addSharedTransformedPart(ctx, info.anchor, pull, [0, top - 0.025, info.frontZAt(top - 0.025, 0) + 0.018], [0, 0, 0], hardwareMaterial('zipper'), 'hardware');
}

function addLogoDecal(ctx: BuildContext, info: TorsoInfo, seamMat: THREE.Material): void {
  const { design, frame } = ctx;
  const material = logoMaterial(design.logo, design.logoColor);
  const width = 0.17;
  const height = width * 0.375;
  const placement: PlacementId = design.logoPlacement;
  if (placement === 'back') {
    const yCenter = frame.chestY - 0.01;
    const rows: THREE.Vector3[][] = [];
    for (let r = 0; r < 3; r++) {
      const y = yCenter + height / 2 - (r / 2) * height;
      const row: THREE.Vector3[] = [];
      for (let c = 0; c < 5; c++) {
        const x = (c / 4 - 0.5) * width;
        const radius = info.radiusAt(y);
        row.push(new THREE.Vector3(x, y, -frontSurfaceZ(radius.rx, radius.rz, x) - 0.019));
      }
      rows.push(row);
    }
    addPart(ctx, info.anchor, gridGeometry(rows, { flip: true }), material, 'logo');
    return;
  }
  if (placement === 'sleeves') {
    const anchorX = frame.anchor.shoulderR.x;
    const startY = frame.anchor.shoulderR.y - 0.08;
    const rows: THREE.Vector3[][] = [];
    for (let r = 0; r < 2; r++) {
      const y = startY + height / 2 - r * height;
      const row: THREE.Vector3[] = [];
      for (let c = 0; c < 4; c++) {
        const x = anchorX + 0.03 + (c / 3 - 0.5) * width * 0.9;
        row.push(new THREE.Vector3(x, y, frame.upperArmRadius + ctx.ease + 0.032));
      }
      rows.push(row);
    }
    addPart(ctx, 'shoulderR', gridGeometry(rows), material, 'logo');
    return;
  }
  let yCenter: number;
  if (placement === 'hem') {
    yCenter = info.bottomY + 0.085;
  } else {
    yCenter = Math.max(info.bottomY + 0.2, frame.chestY - 0.03);
    if (yCenter + height / 2 > info.topY - 0.07) yCenter = info.topY - 0.07 - height / 2;
  }
  const rows: THREE.Vector3[][] = [];
  for (let r = 0; r < 3; r++) {
    const y = yCenter + height / 2 - (r / 2) * height;
    const row: THREE.Vector3[] = [];
    for (let c = 0; c < 5; c++) {
      const x = (c / 4 - 0.5) * width;
      row.push(new THREE.Vector3(x, y, info.frontZAt(y, x) + 0.019));
    }
    rows.push(row);
  }
  addPart(ctx, info.anchor, gridGeometry(rows), material, 'logo');
  void seamMat;
}

export function addBackYoke(ctx: BuildContext, info: TorsoInfo): void {
  const { frame } = ctx;
  const seamMat = threadMaterial(hexMix(ctx.design.color, '#1f1915', 0.42));
  const y = frame.shoulderY - 0.075;
  const points: THREE.Vector3[] = [];
  for (let i = 0; i <= 20; i++) {
    const theta = Math.PI * 0.1 + (i / 20) * Math.PI * 0.8;
    const radius = info.radiusAt(y);
    points.push(new THREE.Vector3(Math.sin(theta) * radius.rx, y, -Math.cos(theta) * radius.rz * 0.99 + 0.001));
  }
  addCurvePart(ctx, info.anchor, points, 0.0013, seamMat, 'trim');
}

export { countGeometry, GARMENTS, PATTERNS };
