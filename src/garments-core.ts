import * as THREE from 'three';
import {
  GARMENTS,
  PATTERNS,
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
  type Vec3,
} from './body.ts';
import { fabricMaterial, logoMaterial } from './fabrics.ts';
import {
  countGeometry,
  deformNeckline,
  ellipsePoints,
  extrudePolygon,
  frontSurfaceZ,
  latheGeometry,
  limbGeometry,
  loftGeometry,
  pointOnSegment,
  polylineGeometry,
  ribbonGeometry,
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

const hardwareCache = new Map<string, THREE.MeshStandardMaterial>();
const sharedGeometryCache = new Map<string, THREE.BufferGeometry>();

export function createBuildContext(
  designInput: GarmentDesign,
  appearanceInput: CharacterAppearance,
): BuildContext {
  const design = normalizeDesign(designInput);
  const appearance = normalizeAppearance(appearanceInput);
  const frame = bodyFrame(appearance);
  const fitEase = design.fit === 'slim' ? 0.009 : design.fit === 'relaxed' ? 0.039 : 0.021;
  const ease = fitEase + (design.thickness - 1) * 0.0025;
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

export function hardwareMaterial(kind: string): THREE.MeshStandardMaterial {
  const cached = hardwareCache.get(kind);
  if (cached) return cached;
  const configs: Record<string, { color: string; metalness: number; roughness: number }> = {
    gold: { color: '#cba65c', metalness: 0.82, roughness: 0.28 },
    silver: { color: '#b8c0c7', metalness: 0.88, roughness: 0.24 },
    dark: { color: '#332d29', metalness: 0.18, roughness: 0.45 },
    button: { color: '#3c3028', metalness: 0.08, roughness: 0.36 },
    pearl: { color: '#e9e1d3', metalness: 0.12, roughness: 0.3 },
    belt: { color: '#423126', metalness: 0.06, roughness: 0.58 },
    shirt: { color: '#ede6da', metalness: 0, roughness: 0.78 },
    sole: { color: '#2d2b29', metalness: 0.02, roughness: 0.72 },
    rubber: { color: '#f1ede5', metalness: 0, roughness: 0.82 },
    blush: { color: '#d9a5a2', metalness: 0.05, roughness: 0.42 },
    cosmetic: { color: '#ead8c8', metalness: 0.05, roughness: 0.5 },
    bag: { color: '#6d4b3b', metalness: 0.04, roughness: 0.48 },
    lens: { color: '#17242c', metalness: 0.55, roughness: 0.1 },
  };
  const config = configs[kind] ?? configs.dark!;
  const material = new THREE.MeshStandardMaterial({
    color: config.color,
    metalness: config.metalness,
    roughness: config.roughness,
  });
  material.name = `hardware-${kind}`;
  hardwareCache.set(kind, material);
  return material;
}

export function threadMaterial(color: string): THREE.MeshStandardMaterial {
  const key = 'thread:' + color;
  const cached = hardwareCache.get(key);
  if (cached) return cached;
  const material = new THREE.MeshStandardMaterial({ color, roughness: 0.62, metalness: 0.08 });
  material.name = 'thread-' + color;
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

export function frontZAt(frame: BodyFrame, y: number, x: number, ease: number, flare = 0): number {
  const radius = torsoRadiusAt(frame, y, ease, flare);
  return frontSurfaceZ(radius.rx, radius.rz, x);
}

export function torsoRadiusAt(
  frame: BodyFrame,
  y: number,
  ease: number,
  flareBelowHip = 0,
): { rx: number; rz: number } {
  let rx: number;
  let rz: number;
  if (y <= frame.pelvisY) {
    rx = frame.hipHalfX;
    rz = frame.hipZ;
    if (flareBelowHip && y < frame.pelvisY) {
      const factor = 1 + flareBelowHip * Math.max(0, Math.min(1, (frame.pelvisY - y) / 0.45));
      rx *= factor;
      rz *= factor;
    }
  } else if (y <= frame.waistY) {
    const t = (y - frame.pelvisY) / Math.max(1e-4, frame.waistY - frame.pelvisY);
    rx = THREE.MathUtils.lerp(frame.hipHalfX, frame.waistHalfX, t);
    rz = THREE.MathUtils.lerp(frame.hipZ, frame.waistZ, t);
  } else if (y <= frame.chestY) {
    const t = (y - frame.waistY) / Math.max(1e-4, frame.chestY - frame.waistY);
    rx = THREE.MathUtils.lerp(frame.waistHalfX, frame.chestHalfX, t);
    rz = THREE.MathUtils.lerp(frame.waistZ, frame.chestZ, t);
  } else if (y <= frame.shoulderY - 0.015) {
    const t = (y - frame.chestY) / Math.max(1e-4, frame.shoulderY - 0.015 - frame.chestY);
    rx = THREE.MathUtils.lerp(frame.chestHalfX, frame.shoulderHalf * 0.9, t);
    rz = THREE.MathUtils.lerp(frame.chestZ, frame.chestZ * 0.86, t);
  } else {
    const t = Math.max(0, Math.min(1, (y - (frame.shoulderY - 0.015)) / 0.045));
    rx = THREE.MathUtils.lerp(frame.shoulderHalf * 0.9, 0.086, t);
    rz = THREE.MathUtils.lerp(frame.chestZ * 0.86, 0.079, t);
  }
  return { rx: rx + ease, rz: rz + ease };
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
  radiusAt(y: number): { rx: number; rz: number };
  frontZAt(y: number, x: number): number;
}

export interface TorsoOptions {
  bottomY: number;
  anchor?: AnchorId;
  extraEase?: number;
  flareBelowHip?: number;
  neckline?: NecklineId;
  collar?: CollarId;
  skipNeckline?: boolean;
}

export function addTorso(ctx: BuildContext, options: TorsoOptions): TorsoInfo {
  const { frame, design } = ctx;
  const anchor = options.anchor ?? 'chest';
  const neckline = options.neckline ?? design.neckline;
  const collar = options.collar ?? design.collar;
  const ease = ctx.ease + (options.extraEase ?? 0);
  const flare = options.flareBelowHip ?? 0;
  const radiusAt = (y: number): { rx: number; rz: number } => torsoRadiusAt(frame, y, ease, flare);
  const frontZ = (y: number, x: number): number => frontSurfaceZ(radiusAt(y).rx, radiusAt(y).rz, x);

  const topMode: TorsoInfo['topMode'] = neckline === 'off-shoulder'
    ? 'off-shoulder'
    : neckline === 'halter' ? 'halter' : 'normal';

  let topY = frame.shoulderY + 0.03;
  let neckRx = 0.064 + ease * 0.35;
  let neckRz = 0.061 + ease * 0.35;
  if (neckline === 'boat') {
    neckRx = 0.128 + ease;
    neckRz = 0.061 + ease * 0.4;
  }
  if (topMode === 'off-shoulder') {
    topY = frame.shoulderY - 0.03;
    const radius = radiusAt(topY);
    neckRx = radius.rx + 0.004;
    neckRz = radius.rz + 0.004;
  } else if (topMode === 'halter') {
    topY = frame.chestY + 0.1;
    const radius = radiusAt(topY);
    neckRx = radius.rx;
    neckRz = radius.rz;
  }

  const bottomY = Math.min(options.bottomY, topY - 0.09);
  const candidateLevels = [
    bottomY,
    frame.pelvisY - 0.055,
    frame.pelvisY,
    frame.pelvisY + 0.055,
    frame.waistY - 0.04,
    frame.waistY + 0.025,
    frame.chestY - 0.06,
    frame.chestY + 0.045,
    frame.shoulderY - 0.065,
    frame.shoulderY - 0.018,
    topY,
  ];
  const filtered = candidateLevels
    .filter((y) => y > bottomY + 0.018 && y < topY - 0.018)
    .sort((a, b) => a - b);
  const levels: number[] = [bottomY];
  for (const y of filtered) {
    if (y - levels[levels.length - 1]! > 0.027) levels.push(y);
  }
  if (topY - levels[levels.length - 1]! < 0.02 && levels.length > 1) levels[levels.length - 1] = topY;
  else levels.push(topY);

  const rings: LoftRing[] = levels.map((y) => {
    if (topMode === 'normal' && Math.abs(y - topY) < 1e-5) {
      return { y, rx: neckRx, rz: neckRz };
    }
    const radius = radiusAt(y);
    return { y, rx: radius.rx, rz: radius.rz };
  });
  const geometry = loftGeometry(rings, { segments: 34 });
  if (topMode === 'normal') {
    deformNeckline(geometry, neckline, frame.shoulderY, topY, neckRx, neckRz);
  }

  const torsoMat = design.pattern !== 'solid' && design.patternPlacement === 'all'
    ? ctx.patternMat
    : ctx.baseMat;
  addPart(ctx, anchor, geometry, torsoMat, 'body');

  const seamMat = threadMaterial(hexMix(design.color, '#1f1915', 0.42));
  for (const side of [-1, 1]) {
    const seamPoints: THREE.Vector3[] = [];
    for (const y of [bottomY + 0.012, frame.waistY, frame.chestY, Math.min(topY - 0.04, frame.shoulderY - 0.02)]) {
      if (y < bottomY + 0.005 || y > topY - 0.01) continue;
      const radius = radiusAt(y);
      seamPoints.push(new THREE.Vector3(side * (radius.rx + 0.003), y, 0.002));
    }
    addCurvePart(ctx, anchor, seamPoints, 0.0021, seamMat, 'trim');
  }
  const hemRadius = radiusAt(bottomY + 0.012);
  addCurvePart(
    ctx,
    anchor,
    ellipsePoints(hemRadius.rx + 0.004, hemRadius.rz + 0.004, bottomY + 0.012, 0, Math.PI * 2, 30),
    0.0023,
    seamMat,
    'trim',
    true,
  );

  const info: TorsoInfo = {
    anchor, bottomY, topY, ease, flare, neckRx, neckRz, neckline, collar, topMode,
    radiusAt, frontZAt: frontZ,
  };
  if (!options.skipNeckline) addNecklineAndCollar(ctx, info);
  return info;
}

function addHood(ctx: BuildContext, info: TorsoInfo): void {
  const { frame } = ctx;
  const hoodMat = ctx.design.pattern !== 'solid' && ctx.design.patternPlacement === 'all'
    ? ctx.patternMat
    : ctx.baseMat;
  const rings: LoftRing[] = [
    { y: frame.shoulderY - 0.01, rx: 0.135, rz: 0.09, cz: -0.055 },
    { y: frame.neckY + 0.075, rx: 0.145, rz: 0.108, cz: -0.045 },
    { y: frame.headY + 0.035, rx: 0.142, rz: 0.108, cz: -0.04 },
    { y: frame.topY + 0.012, rx: 0.105, rz: 0.082, cz: -0.02 },
  ];
  const geometry = loftGeometry(rings, {
    segments: 22,
    startAngle: Math.PI * 0.48,
    endAngle: Math.PI * 1.52,
  });
  addPart(ctx, info.anchor, geometry, hoodMat, 'collar');
  const rimMat = threadMaterial(hexMix(ctx.design.color, '#1b1512', 0.35));
  const rimPoints = ellipsePoints(0.138, 0.1, frame.headY + 0.02, Math.PI * 0.62, Math.PI * 1.38, 18, 0, -0.03);
  addCurvePart(ctx, info.anchor, rimPoints, 0.005, rimMat, 'trim');
  const drawMat = threadMaterial('#efe5d3');
  for (const side of [-1, 1]) {
    const points: THREE.Vector3[] = [];
    for (let i = 0; i <= 5; i++) {
      const t = i / 5;
      const y = frame.shoulderY - 0.02 - t * 0.19;
      const radius = info.radiusAt(y);
      const x = side * (0.032 + t * 0.012);
      points.push(new THREE.Vector3(x, y, frontSurfaceZ(radius.rx, radius.rz, x) + 0.017));
    }
    addCurvePart(ctx, info.anchor, points, 0.0045, drawMat, 'detail');
    const aglet = sharedGeometry('aglet', () => new THREE.CylinderGeometry(0.0055, 0.0045, 0.026, 8));
    const end = points[points.length - 1]!;
    addSharedTransformedPart(ctx, info.anchor, aglet, [end.x, end.y - 0.012, end.z], [0, 0, 0], hardwareMaterial('silver'), 'hardware');
  }
}

export function addNecklineAndCollar(
  ctx: BuildContext,
  info: TorsoInfo,
  options: { innerShirt?: boolean } = {},
): void {
  const { frame, design } = ctx;
  const bodyMat = design.pattern !== 'solid' && design.patternPlacement === 'all' ? ctx.patternMat : ctx.baseMat;
  const trimMat = threadMaterial(hexMix(design.color, '#f4eee4', 0.28));
  const collar = info.collar;
  const neckline = info.neckline;

  if (info.topMode === 'off-shoulder') {
    const radius = info.radiusAt(info.topY);
    const band = loftGeometry(
      [
        { y: info.topY - 0.012, rx: radius.rx + 0.006, rz: radius.rz + 0.006 },
        { y: info.topY + 0.022, rx: radius.rx + 0.01, rz: radius.rz + 0.01 },
      ],
      { segments: 34 },
    );
    addPart(ctx, info.anchor, band, bodyMat, 'trim');
  } else if (info.topMode === 'halter') {
    for (const side of [-1, 1]) {
      const startY = info.topY - 0.012;
      const startX = side * Math.min(0.085, info.radiusAt(startY).rx * 0.48);
      const startRadius = info.radiusAt(startY);
      const points = [
        new THREE.Vector3(startX, startY, frontSurfaceZ(startRadius.rx, startRadius.rz, startX) + 0.012),
        new THREE.Vector3(side * 0.045, frame.shoulderY - 0.015, 0.072),
        new THREE.Vector3(side * 0.022, frame.neckY + 0.015, 0.055),
      ];
      addCurvePart(ctx, info.anchor, points, 0.012, bodyMat, 'trim');
    }
    const backPoints = [
      new THREE.Vector3(-0.024, frame.neckY + 0.02, -0.05),
      new THREE.Vector3(0, frame.neckY + 0.03, -0.062),
      new THREE.Vector3(0.024, frame.neckY + 0.02, -0.05),
    ];
    addCurvePart(ctx, info.anchor, backPoints, 0.011, bodyMat, 'trim');
  } else if (neckline === 'v-neck') {
    const points: THREE.Vector3[] = [];
    for (let i = 0; i <= 12; i++) {
      const t = i / 12 * 2 - 1;
      const x = t * 0.088;
      const y = frame.shoulderY + 0.004 - 0.152 * Math.pow(1 - Math.abs(t), 1.4);
      points.push(new THREE.Vector3(x, y, info.frontZAt(Math.max(y, info.bottomY + 0.02), x) + 0.013));
    }
    addCurvePart(ctx, info.anchor, points, 0.006, neckline === 'v-neck' ? bodyMat : trimMat, 'trim');
  } else if (neckline === 'scoop') {
    const points: THREE.Vector3[] = [];
    for (let i = 0; i <= 14; i++) {
      const t = i / 14 * 2 - 1;
      const x = t * 0.1;
      const y = frame.shoulderY + 0.004 - 0.105 * (1 - t * t);
      points.push(new THREE.Vector3(x, y, info.frontZAt(Math.max(y, info.bottomY + 0.02), x) + 0.013));
    }
    addCurvePart(ctx, info.anchor, points, 0.006, bodyMat, 'trim');
  } else if (neckline === 'sweetheart') {
    const points: THREE.Vector3[] = [];
    for (let i = 0; i <= 18; i++) {
      const t = i / 18 * 2 - 1;
      const x = t * 0.102;
      const y = frame.shoulderY - 0.02 - 0.06 * (1 - t * t) - 0.017 * Math.cos(t * Math.PI * 2);
      points.push(new THREE.Vector3(x, y, info.frontZAt(Math.max(y, info.bottomY + 0.02), x) + 0.013));
    }
    addCurvePart(ctx, info.anchor, points, 0.006, bodyMat, 'trim');
  } else if (neckline === 'boat') {
    const front = ellipsePoints(
      info.radiusAt(frame.shoulderY - 0.015).rx + 0.004,
      info.radiusAt(frame.shoulderY - 0.015).rz + 0.004,
      frame.shoulderY - 0.004,
      -1.1,
      1.1,
      14,
    );
    addCurvePart(ctx, info.anchor, front, 0.006, bodyMat, 'trim');
  } else {
    const band = loftGeometry(
      [
        { y: info.topY - 0.014, rx: info.neckRx + 0.006, rz: info.neckRz + 0.006 },
        { y: info.topY + 0.009, rx: info.neckRx + 0.008, rz: info.neckRz + 0.008 },
      ],
      { segments: 26 },
    );
    addPart(ctx, info.anchor, band, bodyMat, 'trim');
  }

  if (collar === 'turtleneck') {
    const neckTube = loftGeometry(
      [
        { y: info.topY - 0.015, rx: info.neckRx - 0.001, rz: info.neckRz - 0.001 },
        { y: info.topY + 0.036, rx: info.neckRx + 0.002, rz: info.neckRz + 0.002 },
        { y: info.topY + 0.078, rx: info.neckRx - 0.004, rz: info.neckRz - 0.004 },
      ],
      { segments: 26 },
    );
    addPart(ctx, info.anchor, neckTube, bodyMat, 'collar');
  } else if (collar === 'mandarin') {
    const band = loftGeometry(
      [
        { y: info.topY - 0.014, rx: info.neckRx + 0.006, rz: info.neckRz + 0.006 },
        { y: info.topY + 0.04, rx: info.neckRx + 0.007, rz: info.neckRz + 0.007 },
      ],
      { segments: 26 },
    );
    addPart(ctx, info.anchor, band, bodyMat, 'collar');
    addCurvePart(
      ctx,
      info.anchor,
      [
        new THREE.Vector3(-0.026, info.topY + 0.04, info.frontZAt(info.topY, 0) + 0.012),
        new THREE.Vector3(0, info.topY + 0.015, info.frontZAt(info.topY, 0) + 0.015),
        new THREE.Vector3(0.026, info.topY + 0.04, info.frontZAt(info.topY, 0) + 0.012),
      ],
      0.0025,
      trimMat,
      'trim',
    );
  } else if (collar === 'hood') {
    addHood(ctx, info);
  } else if (collar === 'classic') {
    const backBand = loftGeometry(
      [
        { y: info.topY - 0.016, rx: info.neckRx + 0.009, rz: info.neckRz + 0.009 },
        { y: info.topY + 0.036, rx: info.neckRx + 0.013, rz: info.neckRz + 0.013 },
      ],
      { segments: 16, startAngle: Math.PI * 0.52, endAngle: Math.PI * 1.48 },
    );
    addPart(ctx, info.anchor, backBand, bodyMat, 'collar');
    const sy = frame.shoulderY + 0.005;
    const nx = info.neckRx;
    for (const side of [-1, 1]) {
      const points: Array<[number, number]> = side < 0
        ? [[-nx - 0.006, sy], [-0.03, sy - 0.006], [-0.1, sy - 0.062], [-0.052, sy - 0.085], [-0.012, sy - 0.04]]
        : [[nx + 0.006, sy], [0.03, sy - 0.006], [0.1, sy - 0.062], [0.052, sy - 0.085], [0.012, sy - 0.04]];
      const wing = extrudePolygon(points, 0.009);
      conformToTorsoFront(wing, info, 0.012);
      addPart(ctx, info.anchor, wing, bodyMat, 'collar');
      addCurvePart(
        ctx,
        info.anchor,
        points.slice(0, 4).map(([x, y]) => new THREE.Vector3(x, y, info.frontZAt(y, x) + 0.024)),
        0.0022,
        trimMat,
        'trim',
      );
    }
  } else if (collar === 'lapel' || collar === 'shawl') {
    if (options.innerShirt !== false) {
      const innerPoints: Array<[number, number]> = [
        [-info.neckRx - 0.005, info.topY - 0.005],
        [info.neckRx + 0.005, info.topY - 0.005],
        [0.055, frame.chestY + 0.035],
        [0.018, frame.chestY - 0.02],
        [0, frame.waistY + 0.055],
        [-0.018, frame.chestY - 0.02],
        [-0.055, frame.chestY + 0.035],
      ];
      const inner = extrudePolygon(innerPoints, 0.007);
      conformToTorsoFront(inner, info, 0.009);
      addPart(ctx, info.anchor, inner, hardwareMaterial('shirt'), 'lining');
      const lapelMat = hardwareMaterial('shirt');
      addCurvePart(
        ctx,
        info.anchor,
        innerPoints.slice(2, 7).map(([x, y]) => new THREE.Vector3(x, y, info.frontZAt(y, x) + 0.018)),
        0.0024,
        lapelMat,
        'trim',
      );
    }
    const nx = info.neckRx;
    for (const side of [-1, 1]) {
      const points: Array<[number, number]> = collar === 'shawl'
        ? (side < 0
            ? [[-nx - 0.014, info.topY - 0.006], [-0.125, frame.shoulderY - 0.012], [-0.098, frame.chestY + 0.01], [-0.04, frame.waistY + 0.065], [-0.012, frame.chestY + 0.065], [-0.05, frame.shoulderY + 0.03]]
            : [[nx + 0.014, info.topY - 0.006], [0.125, frame.shoulderY - 0.012], [0.098, frame.chestY + 0.01], [0.04, frame.waistY + 0.065], [0.012, frame.chestY + 0.065], [0.05, frame.shoulderY + 0.03]])
        : (side < 0
            ? [[-nx - 0.012, info.topY - 0.008], [-0.118, frame.shoulderY - 0.028], [-0.092, frame.shoulderY - 0.072], [-0.075, frame.chestY + 0.035], [-0.032, frame.waistY + 0.075], [-0.01, frame.chestY + 0.055], [-0.055, frame.shoulderY + 0.02]]
            : [[nx + 0.012, info.topY - 0.008], [0.118, frame.shoulderY - 0.028], [0.092, frame.shoulderY - 0.072], [0.075, frame.chestY + 0.035], [0.032, frame.waistY + 0.075], [0.01, frame.chestY + 0.055], [0.055, frame.shoulderY + 0.02]]);
      const lapel = extrudePolygon(points, 0.012);
      conformToTorsoFront(lapel, info, 0.016);
      addPart(ctx, info.anchor, lapel, bodyMat, 'collar');
      const edgePoints = points.map(([x, y]) => new THREE.Vector3(x, y, info.frontZAt(y, x) + 0.03));
      addCurvePart(ctx, info.anchor, edgePoints, 0.0021, trimMat, 'trim');
    }
  }
}

export function conformToTorsoFront(
  geometry: THREE.BufferGeometry,
  info: TorsoInfo,
  offset: number,
): void {
  const position = geometry.getAttribute('position');
  if (!position) return;
  for (let i = 0; i < position.count; i++) {
    const x = position.getX(i);
    const y = position.getY(i);
    const localZ = position.getZ(i);
    position.setZ(i, info.frontZAt(y, x) + offset + localZ);
  }
  position.needsUpdate = true;
  geometry.computeVertexNormals();
  geometry.computeBoundingSphere();
}

export function conformToTorsoBack(
  geometry: THREE.BufferGeometry,
  info: TorsoInfo,
  offset: number,
): void {
  const position = geometry.getAttribute('position');
  if (!position) return;
  for (let i = 0; i < position.count; i++) {
    const x = position.getX(i);
    const y = position.getY(i);
    const localZ = position.getZ(i);
    position.setZ(i, -(info.frontZAt(y, x) + offset + localZ));
  }
  position.needsUpdate = true;
  geometry.computeVertexNormals();
  geometry.computeBoundingSphere();
}

export function sleeveMaterial(ctx: BuildContext): THREE.Material {
  const placement = ctx.design.patternPlacement;
  return ctx.design.pattern !== 'solid' && (placement === 'all' || placement === 'sleeves')
    ? ctx.patternMat
    : ctx.baseMat;
}

export function addSleeves(
  ctx: BuildContext,
  options: { sleeve?: SleeveId; logo?: boolean } = {},
): void {
  const { design, frame } = ctx;
  const sleeve = options.sleeve ?? design.sleeve;
  if (sleeve === 'sleeveless') return;
  const material = sleeveMaterial(ctx);
  const cuffMat = design.pattern !== 'solid' && design.patternPlacement === 'hem'
    ? ctx.patternMat
    : ctx.baseMat;
  const extra = design.fit === 'relaxed' ? 0.012 : design.fit === 'slim' ? 0.003 : 0.007;
  const upperStart = frame.upperArmRadius + ctx.ease + extra + 0.012;
  const upperEnd = upperStart * 0.87;
  const lowerStart = frame.lowerArmRadius + ctx.ease + extra + 0.013;
  const lowerEnd = lowerStart * 0.87;

  for (const side of ['L', 'R'] as const) {
    const shoulder = frame.anchor[`shoulder${side}`];
    const elbow = frame.anchor[`elbow${side}`];
    const wrist = frame.anchor[`wrist${side}`];
    const shoulderVec = new THREE.Vector3(shoulder.x, shoulder.y, shoulder.z);
    const elbowVec = new THREE.Vector3(elbow.x, elbow.y, elbow.z);
    const wristVec = new THREE.Vector3(wrist.x, wrist.y, wrist.z);
    const shoulderAnchor: AnchorId = `shoulder${side}`;
    const elbowAnchor: AnchorId = `elbow${side}`;

    if (sleeve === 'cap') {
      const end = pointOnSegment(shoulder, elbow, 0.26);
      addPart(
        ctx,
        shoulderAnchor,
        limbGeometry(shoulderVec, end, upperStart * 1.12, upperEnd * 1.02, { bulge: 0.08, rings: 4 }),
        material,
        'sleeve',
      );
      continue;
    }
    if (sleeve === 'short') {
      const end = pointOnSegment(shoulder, elbow, 0.56);
      addPart(
        ctx,
        shoulderAnchor,
        limbGeometry(shoulderVec, end, upperStart, upperEnd, { bulge: 0.03, rings: 4 }),
        material,
        'sleeve',
      );
      if (design.garmentLength === GARMENTS[design.garment].defaultLength) {
        const cuffStart = pointOnSegment(shoulder, elbow, 0.5);
        addPart(
          ctx,
          shoulderAnchor,
          limbGeometry(cuffStart, end, upperEnd * 1.03, upperEnd * 1.02, { rings: 2 }),
          cuffMat,
          'trim',
        );
      }
      continue;
    }

    addPart(
      ctx,
      shoulderAnchor,
      limbGeometry(shoulderVec, elbowVec, upperStart, upperEnd, { bulge: 0.02, rings: 4 }),
      material,
      'sleeve',
    );

    if (sleeve === 'elbow') {
      addPart(
        ctx,
        shoulderAnchor,
        limbGeometry(pointOnSegment(shoulder, elbow, 0.9), elbowVec, upperEnd * 1.03, upperEnd * 1.04, { rings: 2 }),
        cuffMat,
        'trim',
      );
      continue;
    }

    const lowerT = sleeve === 'three-quarter' ? 0.58 : 0.94;
    const lowerEndPoint = pointOnSegment(elbow, wrist, lowerT);
    addPart(
      ctx,
      elbowAnchor,
      limbGeometry(elbowVec, lowerEndPoint, lowerStart, lowerEnd, { bulge: 0.025, rings: 4 }),
      material,
      'sleeve',
    );
    const cuffStart = pointOnSegment(elbow, wrist, Math.max(0, lowerT - 0.11));
    addPart(
      ctx,
      elbowAnchor,
      limbGeometry(cuffStart, lowerEndPoint, lowerEnd * 1.06, lowerEnd * 1.05, { rings: 2 }),
      cuffMat,
      'trim',
    );
    if (design.buttons && sleeve === 'long') {
      const buttonGeo = sharedGeometry('button', () => new THREE.CylinderGeometry(0.011, 0.011, 0.006, 12));
      const mid = pointOnSegment(elbow, wrist, lowerT - 0.055);
      const outerX = side === 'R' ? 1 : -1;
      addSharedTransformedPart(
        ctx,
        elbowAnchor,
        buttonGeo,
        [mid.x + outerX * (lowerEnd * 0.96), mid.y, mid.z + lowerEnd * 0.35],
        [Math.PI / 2, 0, 0],
        hardwareMaterial('button'),
        'hardware',
      );
    }
  }

  if (design.logo && design.logoPlacement === 'sleeves' && options.logo !== false) {
    const shoulder = frame.anchor.shoulderR;
    const elbow = frame.anchor.elbowR;
    const mid = pointOnSegment(shoulder, elbow, 0.48);
    const plane = new THREE.PlaneGeometry(0.092, 0.038, 6, 2);
    transformGeometry(
      plane,
      [mid.x + upperStart + 0.006, mid.y, mid.z + 0.004],
      [0, Math.PI / 2, 0],
    );
    addPart(ctx, 'shoulderR', plane, logoMaterial(design.logo, design.logoColor), 'logo');
  }
}

function pocketPoints(width: number, height: number): Array<[number, number]> {
  const hw = width / 2;
  const hh = height / 2;
  return [
    [-hw, -hh], [hw, -hh], [hw, hh - 0.012], [hw - 0.014, hh],
    [-hw + 0.014, hh], [-hw, hh - 0.012],
  ];
}

export interface DecorTorsoOptions {
  pattern?: boolean;
  logo?: boolean;
  embroidery?: boolean;
  buttons?: boolean | 'double';
  buttonCount?: number;
  zipper?: boolean;
  pockets?: boolean;
  belt?: boolean;
  skipPatternHem?: boolean;
  skipLogoHem?: boolean;
  pocketY?: number;
}

export function decorateTorso(ctx: BuildContext, info: TorsoInfo, options: DecorTorsoOptions = {}): void {
  const { design, frame } = ctx;
  const placement = design.patternPlacement;
  if (options.pattern !== false && design.pattern !== 'solid' && placement !== 'all' && placement !== 'sleeves') {
    if (placement === 'chest') {
      const rings: LoftRing[] = [];
      for (const y of [frame.chestY - 0.08, frame.chestY, frame.chestY + 0.07]) {
        if (y <= info.bottomY + 0.02 || y >= info.topY - 0.025) continue;
        const r = info.radiusAt(y);
        rings.push({ y, rx: r.rx + 0.006, rz: r.rz + 0.006 });
      }
      if (rings.length >= 2) {
        addPart(ctx, info.anchor, loftGeometry(rings, { segments: 14, startAngle: -0.95, endAngle: 0.95 }), ctx.patternMat, 'body');
      }
    } else if (placement === 'back') {
      const rings: LoftRing[] = [];
      for (const y of [frame.chestY - 0.085, frame.chestY + 0.005, frame.chestY + 0.09]) {
        if (y <= info.bottomY + 0.02 || y >= info.topY - 0.025) continue;
        const r = info.radiusAt(y);
        rings.push({ y, rx: r.rx + 0.006, rz: r.rz + 0.006 });
      }
      if (rings.length >= 2) {
        addPart(ctx, info.anchor, loftGeometry(rings, { segments: 14, startAngle: Math.PI - 0.95, endAngle: Math.PI + 0.95 }), ctx.patternMat, 'body');
      }
    } else if (placement === 'hem' && !options.skipPatternHem) {
      const rings: LoftRing[] = [];
      for (const y of [info.bottomY + 0.006, Math.min(info.bottomY + 0.11, info.topY - 0.03)]) {
        const r = info.radiusAt(y);
        rings.push({ y, rx: r.rx + 0.007, rz: r.rz + 0.007 });
      }
      addPart(ctx, info.anchor, loftGeometry(rings, { segments: 30 }), ctx.patternMat, 'body');
    }
  }

  if (design.logo && options.logo !== false) {
    const logoPlacement = design.logoPlacement;
    if (logoPlacement === 'sleeves' && design.sleeve !== 'sleeveless') {
      // Added by addSleeves.
    } else {
      const mat = logoMaterial(design.logo, design.logoColor);
      const effective = logoPlacement === 'all' ? 'chest' : logoPlacement;
      if (effective === 'chest') {
        const rings: LoftRing[] = [];
        for (const y of [frame.chestY - 0.072, frame.chestY + 0.018]) {
          if (y <= info.bottomY + 0.015 || y >= info.topY - 0.02) continue;
          const r = info.radiusAt(y);
          rings.push({ y, rx: r.rx + 0.024, rz: r.rz + 0.024 });
        }
        if (rings.length === 2) addPart(ctx, info.anchor, loftGeometry(rings, { segments: 12, startAngle: -0.36, endAngle: 0.36 }), mat, 'logo');
      } else if (effective === 'back') {
        const rings: LoftRing[] = [];
        for (const y of [frame.chestY - 0.06, frame.chestY + 0.032]) {
          if (y <= info.bottomY + 0.015 || y >= info.topY - 0.02) continue;
          const r = info.radiusAt(y);
          rings.push({ y, rx: r.rx + 0.024, rz: r.rz + 0.024 });
        }
        if (rings.length === 2) addPart(ctx, info.anchor, loftGeometry(rings, { segments: 12, startAngle: Math.PI - 0.34, endAngle: Math.PI + 0.34 }), mat, 'logo');
      } else if (effective === 'hem' && !options.skipLogoHem) {
        const y0 = info.bottomY + 0.015;
        const y1 = Math.min(info.bottomY + 0.088, info.topY - 0.025);
        const r0 = info.radiusAt(y0);
        const r1 = info.radiusAt(y1);
        addPart(
          ctx,
          info.anchor,
          loftGeometry([{ y: y0, rx: r0.rx + 0.016, rz: r0.rz + 0.016 }, { y: y1, rx: r1.rx + 0.016, rz: r1.rz + 0.016 }], { segments: 12, startAngle: -0.4, endAngle: 0.4 }),
          mat,
          'logo',
        );
      } else if (effective === 'sleeves') {
        const y0 = frame.chestY - 0.072;
        const y1 = frame.chestY + 0.018;
        const r0 = info.radiusAt(y0);
        const r1 = info.radiusAt(y1);
        addPart(ctx, info.anchor, loftGeometry([{ y: y0, rx: r0.rx + 0.024, rz: r0.rz + 0.024 }, { y: y1, rx: r1.rx + 0.024, rz: r1.rz + 0.024 }], { segments: 12, startAngle: -0.36, endAngle: 0.36 }), mat, 'logo');
      }
    }
  }

  if (options.embroidery !== false && design.embroidery > 0) {
    addEmbroideryBand(ctx, info.anchor, info.bottomY + 0.032, info.radiusAt(info.bottomY + 0.032).rx + 0.008, info.radiusAt(info.bottomY + 0.032).rz + 0.008, design.embroidery);
  }

  if (options.buttons) {
    const count = options.buttonCount ?? (options.buttons === 'double' ? 4 : 3);
    const doubleBreasted = options.buttons === 'double';
    const buttonGeo = sharedGeometry('button', () => new THREE.CylinderGeometry(0.0115, 0.0115, 0.006, 14));
    const top = Math.min(info.topY - 0.08, frame.chestY + 0.045);
    const bottom = Math.max(info.bottomY + 0.06, frame.waistY - 0.055);
    const rows = Math.max(1, count);
    const xs = doubleBreasted ? [-0.048, 0.048] : [0];
    for (const x of xs) {
      for (let row = 0; row < (doubleBreasted ? Math.ceil(rows / 2) : rows); row++) {
        const t = rows <= 1 ? 0.5 : row / ((doubleBreasted ? Math.ceil(rows / 2) : rows) - 1);
        const y = top + (bottom - top) * t;
        const z = info.frontZAt(y, x) + 0.019;
        addSharedTransformedPart(ctx, info.anchor, buttonGeo, [x, y, z], [Math.PI / 2, 0, 0], hardwareMaterial('button'), 'hardware');
      }
    }
  }

  if (options.zipper) {
    const top = Math.min(info.topY - 0.028, frame.shoulderY);
    const bottom = info.bottomY + 0.025;
    const points: THREE.Vector3[] = [];
    for (let i = 0; i <= 6; i++) {
      const y = bottom + (top - bottom) * (i / 6);
      points.push(new THREE.Vector3(0, y, info.frontZAt(y, 0) + 0.015));
    }
    addPart(ctx, info.anchor, ribbonGeometry(points, 0.019, new THREE.Vector3(0, 0, 1), { normalOffset: 0.002 }), hardwareMaterial('silver'), 'hardware');
    const pullGeo = sharedGeometry('zipPull', () => new THREE.BoxGeometry(0.016, 0.03, 0.009));
    addSharedTransformedPart(ctx, info.anchor, pullGeo, [0, Math.min(top - 0.03, frame.chestY + 0.07), info.frontZAt(frame.chestY + 0.07, 0) + 0.024], [0, 0, 0], hardwareMaterial('silver'), 'hardware');
  }

  if (options.pockets && design.pockets > 0) {
    const pocketCount = Math.min(3, design.pockets);
    const width = 0.07;
    const height = 0.085;
    const centerY = options.pocketY ?? Math.min(info.topY - 0.075, Math.max(info.bottomY + 0.065, frame.pelvisY));
    const positions: number[] = pocketCount === 1 || pocketCount === 3 ? [-0.062] : [];
    if (pocketCount >= 2) positions.splice(0, positions.length, -0.062, 0.062);
    else if (pocketCount === 1) positions.splice(0, positions.length, -0.062);
    if (pocketCount === 3) positions.push(0.062);
    for (const xCenter of positions) {
      const pocket = extrudePolygon(pocketPoints(width, height), 0.008);
      transformGeometry(pocket, [xCenter, centerY, 0]);
      conformToTorsoFront(pocket, info, 0.011);
      addPart(ctx, info.anchor, pocket, ctx.baseMat, 'detail');
      const seam = threadMaterial(hexMix(design.color, '#f1e8d8', 0.26));
      const outline = pocketPoints(width - 0.01, height - 0.01);
      const points = outline.map(([x, y]) => {
        const wx = xCenter + x;
        const wy = centerY + y;
        return new THREE.Vector3(wx, wy, info.frontZAt(wy, wx) + 0.024);
      });
      addCurvePart(ctx, info.anchor, points, 0.002, seam, 'trim', true);
    }
  }

  if (options.belt && design.belt) {
    addBeltBand(ctx, info.anchor, Math.max(info.bottomY + 0.06, Math.min(frame.waistY - 0.005, info.topY - 0.09)), info.radiusAt(frame.waistY - 0.005), info);
  }
}

export function addBeltBand(
  ctx: BuildContext,
  anchor: AnchorId,
  y: number,
  radius: { rx: number; rz: number },
  torsoInfo?: TorsoInfo,
  zOffset = 0,
): void {
  const bandHeight = 0.05;
  const rings: LoftRing[] = [
    { y: y - bandHeight / 2, rx: radius.rx + 0.013, rz: radius.rz + 0.013 },
    { y: y + bandHeight / 2, rx: radius.rx + 0.014, rz: radius.rz + 0.014 },
  ];
  addPart(ctx, anchor, loftGeometry(rings, { segments: 30 }), hardwareMaterial('belt'), 'detail');
  const frontZ = (torsoInfo ? torsoInfo.frontZAt(y, 0) : radius.rz) + 0.024 + zOffset;
  const buckleGeo = sharedGeometry('buckle', () => new THREE.BoxGeometry(0.056, 0.052, 0.016));
  addSharedTransformedPart(ctx, anchor, buckleGeo, [0, y, frontZ], [0, 0, 0], hardwareMaterial('gold'), 'hardware');
  const innerGeo = sharedGeometry('buckleInner', () => new THREE.BoxGeometry(0.032, 0.028, 0.018));
  addSharedTransformedPart(ctx, anchor, innerGeo, [0, y, frontZ + 0.001], [0, 0, 0], hardwareMaterial('belt'), 'hardware');
}

export function addEmbroideryBand(
  ctx: BuildContext,
  anchor: AnchorId,
  y: number,
  rx: number,
  rz: number,
  embroidery: number,
  angleStart = -1.15,
  angleEnd = 1.15,
): void {
  const count = Math.max(4, Math.min(22, Math.round(embroidery * 0.18)));
  const positions: THREE.Vector3[] = [];
  for (let i = 0; i < count; i++) {
    const theta = angleStart + ((angleEnd - angleStart) * i) / Math.max(1, count - 1);
    positions.push(new THREE.Vector3(Math.sin(theta) * (rx + 0.006), y, Math.cos(theta) * (rz + 0.006)));
  }
  const beadGeo = sharedGeometry('embroideryBead', () => new THREE.OctahedronGeometry(0.0072, 0));
  addInstancedBeads(ctx, anchor, 'embroideryBead', beadGeo, hardwareMaterial('gold'), positions, 'embroidery', 1);
  if (embroidery >= 45) {
    const secondRow: THREE.Vector3[] = [];
    const count2 = Math.max(3, Math.floor(count * 0.65));
    for (let i = 0; i < count2; i++) {
      const theta = angleStart + ((angleEnd - angleStart) * i) / Math.max(1, count2 - 1);
      secondRow.push(new THREE.Vector3(Math.sin(theta) * (rx + 0.008), y + 0.047, Math.cos(theta) * (rz + 0.008)));
    }
    addInstancedBeads(ctx, anchor, 'embroideryBead', beadGeo, hardwareMaterial('gold'), secondRow, 'embroidery', 0.85);
  }
}

export interface LegsSpec {
  kind: 'jeans' | 'trousers' | 'shorts' | 'sportShorts';
  waistTopY?: number;
  endY: number;
  fitOverride?: 'slim' | 'tailored' | 'relaxed';
}

export interface BottomsInfo {
  anchor: AnchorId;
  waistTopY: number;
  crotchY: number;
  hipRadius: { rx: number; rz: number };
  endY: number;
  kind: LegsSpec['kind'];
}

export function addBottoms(ctx: BuildContext, spec: LegsSpec): BottomsInfo {
  const { frame, design } = ctx;
  const placement = design.patternPlacement;
  const patternAll = design.pattern !== 'solid' && placement === 'all';
  const mainMat = patternAll ? ctx.patternMat : ctx.baseMat;
  const ease = ctx.ease;
  const waistTopY = spec.waistTopY ?? frame.waistY - 0.012;
  const crotchY = frame.hipJointY - 0.045;
  const hipRx = frame.hipHalfX + ease + 0.014;
  const hipRz = frame.hipZ + ease + 0.014;
  const waistRx = frame.waistHalfX + ease + 0.016;
  const waistRz = frame.waistZ + ease + 0.016;

  const hipRings: LoftRing[] = [
    { y: crotchY, rx: frame.hipHalfX * 0.94 + ease + 0.01, rz: frame.hipZ * 0.86 + ease + 0.012 },
    { y: frame.hipJointY + 0.035, rx: hipRx, rz: hipRz },
    { y: frame.pelvisY + 0.035, rx: frame.hipHalfX + ease + 0.017, rz: frame.hipZ + ease + 0.017 },
    { y: frame.waistY - 0.03, rx: frame.waistHalfX + ease + 0.016, rz: frame.waistZ + ease + 0.016 },
    { y: waistTopY, rx: waistRx, rz: waistRz },
  ].filter((ring) => ring.y >= crotchY - 1e-4 && ring.y <= waistTopY + 0.04)
    .sort((a, b) => a.y - b.y);
  addPart(ctx, 'pelvis', loftGeometry(hipRings, { segments: 30 }), mainMat, 'leg');

  const waistbandMat = design.pattern !== 'solid' && (placement === 'sleeves' || placement === 'all')
    ? ctx.patternMat
    : ctx.baseMat;
  const waistband = loftGeometry(
    [
      { y: waistTopY - 0.04, rx: waistRx + 0.006, rz: waistRz + 0.006 },
      { y: waistTopY + 0.008, rx: waistRx + 0.009, rz: waistRz + 0.009 },
    ],
    { segments: 30 },
  );
  addPart(ctx, 'pelvis', waistband, waistbandMat, 'leg');

  const seamMat = threadMaterial(hexMix(design.color, '#17120f', 0.44));
  const contrastThread = threadMaterial(spec.kind === 'jeans' ? '#c49a5e' : hexMix(design.color, '#f2eadc', 0.3));
  const flyMat = spec.kind === 'jeans' ? contrastThread : seamMat;
  const flyPoints: THREE.Vector3[] = [];
  for (let i = 0; i <= 4; i++) {
    const t = i / 4;
    const y = waistTopY - 0.015 - t * (waistTopY - crotchY - 0.035);
    const r = torsoRadiusAt(frame, y, ease, 0);
    flyPoints.push(new THREE.Vector3(0.004, y, r.rz + 0.018));
  }
  addCurvePart(ctx, 'pelvis', flyPoints, 0.003, flyMat, 'trim');

  if (spec.kind === 'jeans' || spec.kind === 'trousers') {
    const buttonGeo = sharedGeometry('button', () => new THREE.CylinderGeometry(0.0115, 0.0115, 0.006, 14));
    addSharedTransformedPart(
      ctx,
      'pelvis',
      buttonGeo,
      [0, waistTopY - 0.016, waistRz + 0.028],
      [Math.PI / 2, 0, 0],
      spec.kind === 'jeans' ? hardwareMaterial('gold') : hardwareMaterial('button'),
      'hardware',
    );
  }

  if (design.zipper) {
    const top = waistTopY - 0.035;
    const bottom = crotchY + 0.035;
    const points: THREE.Vector3[] = [];
    for (let i = 0; i <= 4; i++) {
      const y = bottom + (top - bottom) * (i / 4);
      const r = torsoRadiusAt(frame, y, ease, 0);
      points.push(new THREE.Vector3(0, y, r.rz + 0.019));
    }
    addPart(ctx, 'pelvis', ribbonGeometry(points, 0.018, new THREE.Vector3(0, 0, 1), { normalOffset: 0.002 }), hardwareMaterial('silver'), 'hardware');
  }

  if (spec.kind === 'jeans' || spec.kind === 'trousers') {
    const loopGeo = sharedGeometry('beltLoop', () => new THREE.BoxGeometry(0.016, 0.052, 0.012));
    for (const theta of [-1.1, -0.35, 0.35, 1.1, Math.PI - 0.7, Math.PI + 0.7]) {
      const x = Math.sin(theta) * (waistRx + 0.014);
      const z = Math.cos(theta) * (waistRz + 0.014);
      addSharedTransformedPart(
        ctx,
        'pelvis',
        loopGeo,
        [x, waistTopY - 0.015, z],
        [0, theta, 0],
        threadMaterial(hexMix(design.color, '#191411', 0.32)),
        'detail',
      );
    }
  }

  if (spec.kind === 'jeans') {
    const backPocketMat = design.pattern !== 'solid' && placement === 'back' ? ctx.patternMat : ctx.baseMat;
    for (const side of [-1, 1]) {
      const points: Array<[number, number]> = pocketPoints(0.1, 0.105);
      const pocket = extrudePolygon(points, 0.007);
      transformGeometry(pocket, [side * 0.075, frame.pelvisY - 0.025, 0]);
      conformToTorsoBack(pocket, { frontZAt: (y: number, x: number) => torsoRadiusAt(frame, y, ease, 0).rz, radiusAt: (y: number) => torsoRadiusAt(frame, y, ease, 0) } as TorsoInfo, 0.012);
      addPart(ctx, 'pelvis', pocket, backPocketMat, 'detail');
      const outline = pocketPoints(0.09, 0.095).map(([x, y]) => {
        const wx = side * 0.075 + x;
        const wy = frame.pelvisY - 0.025 + y;
        return new THREE.Vector3(wx, wy, -(torsoRadiusAt(frame, wy, ease, 0).rz + 0.025));
      });
      addCurvePart(ctx, 'pelvis', outline, 0.0023, contrastThread, 'trim', true);
      const rivet = sharedGeometry('rivet', () => new THREE.SphereGeometry(0.0055, 8, 6));
      addSharedTransformedPart(ctx, 'pelvis', rivet, [side * 0.11, frame.pelvisY + 0.005, -(hipRz * 0.86)], [0, 0, 0], hardwareMaterial('silver'), 'hardware');
      const frontCurve: THREE.Vector3[] = [];
      for (let i = 0; i <= 5; i++) {
        const t = i / 5;
        const theta = side * (0.95 - t * 0.35);
        const y = waistTopY - 0.05 - t * 0.16;
        const r = torsoRadiusAt(frame, y, ease, 0);
        frontCurve.push(new THREE.Vector3(Math.sin(theta) * (r.rx + 0.012), y, Math.cos(theta) * (r.rz + 0.014)));
      }
      addCurvePart(ctx, 'pelvis', frontCurve, 0.0024, contrastThread, 'trim');
    }
    const coin = extrudePolygon(pocketPoints(0.05, 0.045), 0.006);
    transformGeometry(coin, [0.068, waistTopY - 0.075, 0]);
    conformToTorsoFront(coin, { frontZAt: (y: number, x: number) => torsoRadiusAt(frame, y, ease, 0) && frontSurfaceZ(torsoRadiusAt(frame, y, ease, 0).rx, torsoRadiusAt(frame, y, ease, 0).rz, x) } as TorsoInfo, 0.017);
    addPart(ctx, 'pelvis', coin, ctx.baseMat, 'detail');
  } else if (spec.kind === 'trousers') {
    for (const side of [-1, 1]) {
      const points: THREE.Vector3[] = [];
      for (let i = 0; i <= 4; i++) {
        const t = i / 4;
        const y = waistTopY - 0.045 - t * 0.13;
        const r = torsoRadiusAt(frame, y, ease, 0);
        const theta = side * (0.62 + t * 0.08);
        points.push(new THREE.Vector3(Math.sin(theta) * (r.rx + 0.012), y, Math.cos(theta) * (r.rz + 0.014)));
      }
      addCurvePart(ctx, 'pelvis', points, 0.0026, seamMat, 'trim');
    }
  } else if (spec.kind === 'sportShorts') {
    const drawMat = threadMaterial(hexMix(design.color, '#f4eee4', 0.35));
    for (const side of [-1, 1]) {
      const points = [
        new THREE.Vector3(side * 0.022, waistTopY - 0.022, waistRz + 0.03),
        new THREE.Vector3(side * 0.034, waistTopY - 0.07, waistRz + 0.025),
        new THREE.Vector3(side * 0.026, waistTopY - 0.11, waistRz + 0.021),
      ];
      addCurvePart(ctx, 'pelvis', points, 0.0045, drawMat, 'detail');
    }
  }

  const fit = spec.fitOverride ?? design.fit;
  const endY = spec.endY;
  const legMat = mainMat;
  const hemPatternActive = design.pattern !== 'solid' && placement === 'hem';
  for (const side of ['L', 'R'] as const) {
    const sideSign = side === 'L' ? -1 : 1;
    const hip = frame.anchor[`hip${side}`];
    const knee = frame.anchor[`knee${side}`];
    const ankle = frame.anchor[`ankle${side}`];
    const topPoint = new THREE.Vector3(hip.x, frame.hipJointY + 0.055, hip.z);
    const kneePoint = new THREE.Vector3(knee.x, frame.kneeY, knee.z);
    const anklePoint = new THREE.Vector3(ankle.x, frame.ankleY, ankle.z);

    let topRadius = frame.thighRadius + ease + 0.019;
    let kneeRadius = frame.calfRadius * 1.12 + ease + 0.018;
    let bottomRadius = frame.calfRadius * 0.9 + ease + 0.016;
    if (spec.kind === 'trousers') {
      topRadius += 0.006;
      kneeRadius = frame.calfRadius * (fit === 'slim' ? 1.12 : fit === 'relaxed' ? 1.55 : 1.34) + ease + 0.018;
      bottomRadius = kneeRadius * (fit === 'slim' ? 0.9 : fit === 'relaxed' ? 1.06 : 1.01);
    } else if (spec.kind === 'shorts') {
      topRadius += 0.006;
      kneeRadius = topRadius * 1.12;
      bottomRadius = topRadius * 1.14;
    } else if (spec.kind === 'sportShorts') {
      topRadius = frame.thighRadius + ease + 0.014;
      bottomRadius = topRadius * 0.93;
      kneeRadius = bottomRadius;
    } else if (spec.kind === 'jeans') {
      topRadius += 0.003;
      kneeRadius = frame.calfRadius * (fit === 'relaxed' ? 1.4 : 1.1) + ease + 0.016;
      bottomRadius = frame.calfRadius * (fit === 'relaxed' ? 1.36 : 0.88) + ease + 0.015;
    }

    if (endY > frame.kneeY + 0.025) {
      const span = Math.max(0.01, topPoint.y - frame.kneeY);
      const tEnd = Math.max(0.15, Math.min(1, (topPoint.y - endY) / span));
      const endPoint = topPoint.clone().lerp(kneePoint, tEnd);
      addPart(ctx, `hip${side}`, limbGeometry(topPoint, endPoint, topRadius, bottomRadius, { bulge: 0.025, rings: 5 }), legMat, 'leg');
      if (spec.kind === 'shorts' || hemPatternActive) {
        const cuffStart = topPoint.clone().lerp(kneePoint, Math.max(0, tEnd - 0.16));
        const cuffEnd = topPoint.clone().lerp(kneePoint, Math.min(1.02, tEnd + 0.01));
        addPart(ctx, `hip${side}`, limbGeometry(cuffStart, cuffEnd, bottomRadius + 0.009, bottomRadius + 0.011, { rings: 2 }), hemPatternActive ? ctx.patternMat : ctx.baseMat, 'trim');
      }
      if (design.pockets > 0) {
        const pocketCount = Math.min(2, design.pockets);
        if (pocketCount === 2 || side === 'R') {
          const pocket = extrudePolygon(pocketPoints(0.075, 0.095), 0.014);
          const mid = topPoint.clone().lerp(kneePoint, 0.42);
          transformGeometry(pocket, [mid.x + sideSign * (topRadius + 0.012), mid.y, 0], [0, sideSign * Math.PI / 2, 0]);
          addPart(ctx, `hip${side}`, pocket, ctx.baseMat, 'detail');
        }
      }
      if (spec.kind === 'sportShorts') {
        const stripeMat = ctx.patternMat;
        const outer = sideSign * (topRadius + 0.006);
        const points = [
          new THREE.Vector3(topPoint.x + outer * 0.9, topPoint.y - 0.01, 0.015),
          new THREE.Vector3(endPoint.x + outer, endPoint.y + 0.01, 0.015),
        ];
        addCurvePart(ctx, `hip${side}`, points, 0.006, design.pattern === 'solid' ? ctx.patternMat : stripeMat, 'trim');
      }
      continue;
    }

    addPart(ctx, `hip${side}`, limbGeometry(topPoint, kneePoint, topRadius, kneeRadius, { bulge: 0.02, rings: 5 }), legMat, 'leg');
    const span = Math.max(0.01, frame.kneeY - frame.ankleY);
    const tCalf = Math.max(0.1, Math.min(1.45, (frame.kneeY - endY) / span));
    const endPoint = pointOnSegment(knee, ankle, tCalf);
    addPart(ctx, `knee${side}`, limbGeometry(kneePoint, endPoint, kneeRadius, bottomRadius, { bulge: 0.02, rings: 5 }), legMat, 'leg');

    const seamPointsThigh: THREE.Vector3[] = [];
    const seamPointsCalf: THREE.Vector3[] = [];
    const creaseMat = spec.kind === 'jeans' ? contrastThread : seamMat;
    const outerThigh = sideSign * (topRadius * 0.72);
    const outerKnee = sideSign * (kneeRadius * 0.7);
    const outerAnkle = sideSign * (bottomRadius * 0.68);
    seamPointsThigh.push(
      new THREE.Vector3(topPoint.x + outerThigh, topPoint.y - 0.04, 0.008),
      new THREE.Vector3(kneePoint.x + outerKnee, kneePoint.y + 0.04, 0.008),
    );
    seamPointsCalf.push(
      new THREE.Vector3(kneePoint.x + outerKnee, kneePoint.y - 0.04, 0.008),
      new THREE.Vector3(endPoint.x + outerAnkle, endPoint.y + 0.06, 0.008),
    );
    addCurvePart(ctx, `hip${side}`, seamPointsThigh, 0.0023, creaseMat, 'trim');
    addCurvePart(ctx, `knee${side}`, seamPointsCalf, 0.0023, creaseMat, 'trim');

    if (spec.kind === 'trousers') {
      const creaseThigh = [
        new THREE.Vector3(topPoint.x, topPoint.y - 0.03, topPoint.z + topRadius + 0.002),
        new THREE.Vector3(kneePoint.x, kneePoint.y + 0.025, kneePoint.z + kneeRadius + 0.002),
      ];
      const creaseCalf = [
        new THREE.Vector3(kneePoint.x, kneePoint.y - 0.03, kneePoint.z + kneeRadius + 0.002),
        new THREE.Vector3(endPoint.x, endPoint.y + 0.04, endPoint.z + bottomRadius + 0.002),
      ];
      addCurvePart(ctx, `hip${side}`, creaseThigh, 0.002, seamMat, 'trim');
      addCurvePart(ctx, `knee${side}`, creaseCalf, 0.002, seamMat, 'trim');
    }

    if (hemPatternActive) {
      const cuffStart = pointOnSegment(knee, ankle, Math.max(0, tCalf - 0.14));
      const cuffEnd = pointOnSegment(knee, ankle, Math.min(1.5, tCalf + 0.012));
      addPart(ctx, `knee${side}`, limbGeometry(cuffStart, cuffEnd, bottomRadius + 0.009, bottomRadius + 0.011, { rings: 2 }), ctx.patternMat, 'trim');
    } else if (spec.kind === 'jeans') {
      const cuffStart = pointOnSegment(knee, ankle, Math.max(0, tCalf - 0.06));
      const cuffEnd = pointOnSegment(knee, ankle, Math.min(1.5, tCalf + 0.008));
      addPart(ctx, `knee${side}`, limbGeometry(cuffStart, cuffEnd, bottomRadius + 0.007, bottomRadius + 0.008, { rings: 2 }), ctx.baseMat, 'trim');
    }

    if (design.pockets > 0) {
      const pocketCount = Math.min(2, design.pockets);
      if (pocketCount === 2 || side === 'R') {
        const pocket = extrudePolygon(pocketPoints(0.072, 0.09), 0.014);
        const mid = topPoint.clone().lerp(kneePoint, 0.42);
        transformGeometry(pocket, [mid.x + sideSign * (topRadius * 0.99 + 0.012), mid.y, 0.004], [0, sideSign * Math.PI / 2, 0]);
        addPart(ctx, `hip${side}`, pocket, ctx.baseMat, 'detail');
      }
    }
  }

  if (design.pattern !== 'solid' && (placement === 'chest' || placement === 'back') && placement === 'back') {
    const rings: LoftRing[] = [
      { y: crotchY + 0.03, rx: frame.hipHalfX * 0.96 + ease + 0.021, rz: frame.hipZ * 0.88 + ease + 0.021 },
      { y: waistTopY - 0.055, rx: waistRx + 0.012, rz: waistRz + 0.012 },
    ];
    addPart(ctx, 'pelvis', loftGeometry(rings, { segments: 16, startAngle: Math.PI - 0.68, endAngle: Math.PI + 0.68 }), ctx.patternMat, 'body');
  } else if (design.pattern !== 'solid' && placement === 'chest') {
    const rings: LoftRing[] = [
      { y: crotchY + 0.03, rx: frame.hipHalfX * 0.96 + ease + 0.021, rz: frame.hipZ * 0.88 + ease + 0.021 },
      { y: waistTopY - 0.055, rx: waistRx + 0.012, rz: waistRz + 0.012 },
    ];
    addPart(ctx, 'pelvis', loftGeometry(rings, { segments: 16, startAngle: -0.68, endAngle: 0.68 }), ctx.patternMat, 'body');
  }

  if (design.logo) {
    const mat = logoMaterial(design.logo, design.logoColor);
    const placement = design.logoPlacement;
    if (placement === 'back') {
      const y0 = frame.pelvisY - 0.02;
      const y1 = frame.pelvisY + 0.045;
      const r0 = torsoRadiusAt(frame, y0, ease, 0);
      const r1 = torsoRadiusAt(frame, y1, ease, 0);
      addPart(ctx, 'pelvis', loftGeometry([{ y: y0, rx: r0.rx + 0.022, rz: r0.rz + 0.022 }, { y: y1, rx: r1.rx + 0.022, rz: r1.rz + 0.022 }], { segments: 10, startAngle: Math.PI - 0.32, endAngle: Math.PI + 0.32 }), mat, 'logo');
    } else if (placement === 'hem' || placement === 'sleeves') {
      const plane = new THREE.PlaneGeometry(0.09, 0.036, 5, 2);
      const x = frame.hipJointX + frame.thighRadius + ease + 0.034;
      const y = Math.max(endY + 0.08, frame.kneeY + 0.16);
      transformGeometry(plane, [x, y, 0.004], [0, Math.PI / 2, 0]);
      addPart(ctx, 'hipR', plane, mat, 'logo');
    } else {
      const y0 = waistTopY - 0.11;
      const y1 = waistTopY - 0.045;
      const r0 = torsoRadiusAt(frame, y0, ease, 0);
      const r1 = torsoRadiusAt(frame, y1, ease, 0);
      addPart(ctx, 'pelvis', loftGeometry([{ y: y0, rx: r0.rx + 0.02, rz: r0.rz + 0.02 }, { y: y1, rx: r1.rx + 0.02, rz: r1.rz + 0.02 }], { segments: 10, startAngle: -0.32, endAngle: 0.32 }), mat, 'logo');
    }
  }

  if (design.embroidery > 0) {
    const radius = torsoRadiusAt(frame, waistTopY - 0.085, ease, 0);
    addEmbroideryBand(ctx, 'pelvis', waistTopY - 0.085, radius.rx + 0.02, radius.rz + 0.02, design.embroidery, -0.9, 0.9);
  }

  if (design.buttons && spec.kind !== 'jeans' && spec.kind !== 'trousers') {
    const buttonGeo = sharedGeometry('button', () => new THREE.CylinderGeometry(0.0115, 0.0115, 0.006, 14));
    addSharedTransformedPart(ctx, 'pelvis', buttonGeo, [0, waistTopY - 0.018, waistRz + 0.032], [Math.PI / 2, 0, 0], hardwareMaterial('button'), 'hardware');
  }

  if (design.belt) {
    addBeltBand(ctx, 'pelvis', waistTopY - 0.016, { rx: waistRx, rz: waistRz });
  }

  return {
    anchor: 'pelvis',
    waistTopY,
    crotchY,
    hipRadius: { rx: hipRx, rz: hipRz },
    endY,
    kind: spec.kind,
  };
}

export interface SkirtOptions {
  topY?: number;
  bottomY: number;
  flare: number;
  folds?: number;
  foldCount?: number;
  segments?: number;
  waistband?: boolean;
  topEase?: number;
  backExtend?: number;
  layers?: boolean;
  half?: 'all' | 'front' | 'back';
  material?: THREE.Material;
}

export interface SkirtInfo {
  anchor: AnchorId;
  topY: number;
  bottomY: number;
  flare: number;
  radiusAt(y: number): { rx: number; rz: number };
  frontZAt(y: number, x: number): number;
}

export function addSkirt(ctx: BuildContext, options: SkirtOptions): SkirtInfo {
  const { frame, design } = ctx;
  const anchor: AnchorId = 'pelvis';
  const topY = options.topY ?? frame.waistY - 0.028;
  const bottomY = Math.min(options.bottomY, topY - 0.09);
  const ease = ctx.ease + (options.topEase ?? 0);
  const hipY = Math.min(topY - 0.035, Math.max(bottomY + 0.1, frame.pelvisY + 0.045));
  const topRx = frame.waistHalfX + ease + 0.016;
  const topRz = frame.waistZ + ease + 0.016;
  const hipRx = frame.hipHalfX + ease + 0.02;
  const hipRz = frame.hipZ + ease + 0.02;
  const bottomRx = frame.hipHalfX * options.flare + ease + 0.02;
  const bottomRz = frame.hipZ * options.flare + ease + 0.02;
  const radiusAt = (y: number): { rx: number; rz: number } => {
    if (y >= hipY) {
      const t = Math.max(0, Math.min(1, (y - hipY) / Math.max(1e-4, topY - hipY)));
      return { rx: THREE.MathUtils.lerp(hipRx, topRx, t), rz: THREE.MathUtils.lerp(hipRz, topRz, t) };
    }
    const t = Math.max(0, Math.min(1, (hipY - y) / Math.max(1e-4, hipY - bottomY)));
    const flareCurve = Math.pow(t, 1.12);
    return {
      rx: THREE.MathUtils.lerp(hipRx, bottomRx, flareCurve),
      rz: THREE.MathUtils.lerp(hipRz, bottomRz, flareCurve),
    };
  };
  const frontZ = (y: number, x: number): number => {
    const r = radiusAt(y);
    return frontSurfaceZ(r.rx, r.rz, x);
  };
  const placement = design.patternPlacement;
  const patternAll = design.pattern !== 'solid' && placement === 'all';
  const mainMat = options.material ?? (patternAll ? ctx.patternMat : ctx.baseMat);
  const folds = options.folds ?? 0;
  const foldCount = options.foldCount ?? 18;
  const segments = options.segments ?? 40;

  const levels = [bottomY, bottomY + (hipY - bottomY) * 0.32, bottomY + (hipY - bottomY) * 0.68, hipY, (hipY + topY) / 2, topY]
    .filter((y, index, array) => index === 0 || y - array[index - 1]! > 0.025);
  const rings: LoftRing[] = levels.map((y) => {
    const r = radiusAt(y);
    const t = y < hipY ? Math.max(0, Math.min(1, (hipY - y) / Math.max(1e-4, hipY - bottomY))) : 0;
    const ring: LoftRing = { y, rx: r.rx, rz: r.rz };
    if (folds) ring.fold = folds * Math.pow(t, 1.1);
    if (options.backExtend && y <= bottomY + 0.02) ring.backExtend = options.backExtend;
    return ring;
  });

  if (options.layers) {
    const profile = rings.map((ring) => ({ r: ring.rx, y: ring.y }));
    const lathe = latheGeometry(profile, segments, frame.hipZ / Math.max(0.01, frame.hipHalfX));
    addPart(ctx, anchor, lathe, ctx.baseMat, 'skirt');
  }

  const geometryOptions: { segments: number; foldCount: number; startAngle?: number; endAngle?: number } = {
    segments,
    foldCount,
  };
  if (options.half === 'front') {
    geometryOptions.startAngle = -Math.PI / 2;
    geometryOptions.endAngle = Math.PI / 2;
  } else if (options.half === 'back') {
    geometryOptions.startAngle = Math.PI / 2;
    geometryOptions.endAngle = Math.PI * 1.5;
  }
  addPart(ctx, anchor, loftGeometry(rings, geometryOptions), mainMat, 'skirt');

  if (options.waistband !== false) {
    const band = loftGeometry(
      [
        { y: topY - 0.04, rx: topRx + 0.006, rz: topRz + 0.006 },
        { y: topY + 0.008, rx: topRx + 0.009, rz: topRz + 0.009 },
      ],
      { segments: 32 },
    );
    addPart(ctx, anchor, band, design.pattern !== 'solid' && (placement === 'all' || placement === 'sleeves') ? ctx.patternMat : ctx.baseMat, 'trim');
  }

  const seamMat = threadMaterial(hexMix(design.color, '#181310', 0.42));
  const hemRadius = radiusAt(bottomY + 0.012);
  addCurvePart(
    ctx,
    anchor,
    ellipsePoints(hemRadius.rx + 0.006, hemRadius.rz + 0.006, bottomY + 0.012, 0, Math.PI * 2, Math.max(32, segments)),
    0.0025,
    seamMat,
    'trim',
    true,
  );

  if (design.pattern !== 'solid' && placement !== 'all') {
    if (placement === 'hem') {
      const hemTop = Math.min(topY - 0.03, bottomY + 0.17);
      const hemRings: LoftRing[] = [];
      for (const y of [bottomY + 0.006, bottomY + (hemTop - bottomY) * 0.5, hemTop]) {
        const r = radiusAt(y);
        const t = y < hipY ? Math.max(0, Math.min(1, (hipY - y) / Math.max(1e-4, hipY - bottomY))) : 0;
        hemRings.push({ y, rx: r.rx + 0.007, rz: r.rz + 0.007, fold: folds * Math.pow(t, 1.1) });
      }
      addPart(ctx, anchor, loftGeometry(hemRings, { segments, foldCount }), ctx.patternMat, 'body');
    } else if (placement === 'chest' || placement === 'back') {
      const start = placement === 'chest' ? -0.82 : Math.PI - 0.82;
      const end = placement === 'chest' ? 0.82 : Math.PI + 0.82;
      const partialRings: LoftRing[] = rings.map((ring) => ({ ...ring, rx: ring.rx + 0.007, rz: ring.rz + 0.007 }));
      addPart(ctx, anchor, loftGeometry(partialRings, { segments: 20, foldCount, startAngle: start, endAngle: end }), ctx.patternMat, 'body');
    }
  }

  if (design.pockets > 0) {
    const pocketY = Math.min(topY - 0.11, Math.max(bottomY + 0.13, frame.pelvisY - 0.03));
    for (const side of [-1, 1]) {
      if (design.pockets === 1 && side > 0) continue;
      const theta = side * 0.62;
      const r = radiusAt(pocketY);
      const x = Math.sin(theta) * (r.rx + 0.01);
      const y = pocketY;
      const pocketRings: LoftRing[] = [];
      for (const dy of [-0.045, 0.045]) {
        const ringR = radiusAt(y + dy);
        pocketRings.push({ y: y + dy, rx: ringR.rx + 0.008, rz: ringR.rz + 0.008 });
      }
      addPart(
        ctx,
        anchor,
        loftGeometry(pocketRings, { segments: 8, startAngle: theta - 0.2, endAngle: theta + 0.2 }),
        ctx.baseMat,
        'detail',
      );
      addCurvePart(
        ctx,
        anchor,
        [new THREE.Vector3(x, y + 0.047, frontZ(y + 0.047, x) + 0.01), new THREE.Vector3(x * 0.94, y - 0.047, frontZ(y - 0.047, x * 0.94) + 0.01)],
        0.0022,
        seamMat,
        'trim',
      );
    }
  }

  if (design.buttons) {
    const buttonGeo = sharedGeometry('button', () => new THREE.CylinderGeometry(0.0115, 0.0115, 0.006, 14));
    for (let index = 0; index < 2; index++) {
      const y = topY - 0.03 - index * 0.055;
      addSharedTransformedPart(ctx, anchor, buttonGeo, [0, y, frontZ(y, 0) + 0.026], [Math.PI / 2, 0, 0], hardwareMaterial('button'), 'hardware');
    }
  }
  if (design.zipper) {
    const points: THREE.Vector3[] = [];
    const top = topY - 0.025;
    const bottom = Math.min(top - 0.12, topY - 0.22);
    for (let i = 0; i <= 4; i++) {
      const y = bottom + (top - bottom) * (i / 4);
      const r = radiusAt(y);
      const theta = -1.28;
      points.push(new THREE.Vector3(Math.sin(theta) * (r.rx + 0.015), y, Math.cos(theta) * (r.rz + 0.015)));
    }
    addPart(ctx, anchor, ribbonGeometry(points, 0.018, new THREE.Vector3(-1, 0, 0.2).normalize(), { normalOffset: 0.002 }), hardwareMaterial('silver'), 'hardware');
  }

  if (design.belt) {
    addBeltBand(ctx, anchor, topY - 0.012, { rx: topRx, rz: topRz });
  }

  if (design.embroidery > 0) {
    const r = radiusAt(bottomY + 0.04);
    addEmbroideryBand(ctx, anchor, bottomY + 0.04, r.rx, r.rz, design.embroidery, -1.25, 1.25);
  }

  if (design.logo) {
    const mat = logoMaterial(design.logo, design.logoColor);
    const placement = design.logoPlacement;
    if (placement === 'hem') {
      const y0 = bottomY + 0.03;
      const y1 = Math.min(topY - 0.04, bottomY + 0.1);
      const r0 = radiusAt(y0);
      const r1 = radiusAt(y1);
      addPart(ctx, anchor, loftGeometry([{ y: y0, rx: r0.rx + 0.011, rz: r0.rz + 0.011 }, { y: y1, rx: r1.rx + 0.011, rz: r1.rz + 0.011 }], { segments: 10, startAngle: -0.36, endAngle: 0.36 }), mat, 'logo');
    } else if (placement === 'back') {
      const y0 = Math.max(topY - 0.23, bottomY + 0.15);
      const y1 = Math.min(topY - 0.15, bottomY + 0.24);
      const r0 = radiusAt(y0);
      const r1 = radiusAt(y1);
      addPart(ctx, anchor, loftGeometry([{ y: y0, rx: r0.rx + 0.01, rz: r0.rz + 0.01 }, { y: y1, rx: r1.rx + 0.01, rz: r1.rz + 0.01 }], { segments: 10, startAngle: Math.PI - 0.32, endAngle: Math.PI + 0.32 }), mat, 'logo');
    } else {
      const y0 = Math.max(topY - 0.23, bottomY + 0.15);
      const y1 = Math.min(topY - 0.15, bottomY + 0.24);
      const r0 = radiusAt(y0);
      const r1 = radiusAt(y1);
      addPart(ctx, anchor, loftGeometry([{ y: y0, rx: r0.rx + 0.01, rz: r0.rz + 0.01 }, { y: y1, rx: r1.rx + 0.01, rz: r1.rz + 0.01 }], { segments: 10, startAngle: -0.32, endAngle: 0.32 }), mat, 'logo');
    }
  }

  return { anchor, topY, bottomY, flare: options.flare, radiusAt, frontZAt: frontZ };
}

export function addDrapedRibbon(
  ctx: BuildContext,
  anchor: AnchorId,
  points: THREE.Vector3[],
  width: number,
  normal: THREE.Vector3,
  options: { material?: THREE.Material; border?: boolean; borderMaterial?: THREE.Material; borderWidth?: number; label?: GarmentPartKind } = {},
): void {
  const material = options.material ?? (ctx.design.pattern !== 'solid' && ctx.design.patternPlacement === 'all' ? ctx.patternMat : ctx.baseMat);
  addPart(ctx, anchor, ribbonGeometry(points, width, normal), material, options.label ?? 'drape');
  if (options.border) {
    const borderMat = options.borderMaterial ?? hardwareMaterial('gold');
    const borderWidth = options.borderWidth ?? 0.016;
    const offset = width / 2 - borderWidth / 2;
    for (const side of [-1, 1]) {
      addPart(
        ctx,
        anchor,
        ribbonGeometry(points, borderWidth, normal, { offset: side * offset, normalOffset: 0.0025 }),
        borderMat,
        'trim',
      );
    }
  }
}

export function addThinBorderBand(
  ctx: BuildContext,
  anchor: AnchorId,
  y: number,
  rx: number,
  rz: number,
  width = 0.03,
  fold = 0,
  foldCount = 18,
  material: THREE.Material = hardwareMaterial('gold'),
): void {
  const geometry = loftGeometry(
    [
      { y: y - width / 2, rx: rx + 0.009, rz: rz + 0.009, fold },
      { y: y + width / 2, rx: rx + 0.01, rz: rz + 0.01, fold },
    ],
    { segments: 40, foldCount },
  );
  addPart(ctx, anchor, geometry, material, 'trim');
}

export function latheOverskirt(
  ctx: BuildContext,
  anchor: AnchorId,
  profile: Array<{ r: number; y: number }>,
  material: THREE.Material,
  scaleZ = 0.8,
  kind: GarmentPartKind = 'skirt',
): void {
  addPart(ctx, anchor, latheGeometry(profile, 44, scaleZ), material, kind);
}

export function garmentSignature(ctx: BuildContext): string {
  const parts = ctx.parts.map((part) => `${part.anchor}:${part.kind}`).sort().join(',');
  let vertices = 0;
  let triangles = 0;
  for (const part of ctx.parts) {
    if (part.object instanceof THREE.Mesh) {
      const counted = countGeometry(part.object.geometry);
      vertices += counted.vertices;
      triangles += counted.triangles;
    } else if (part.object instanceof THREE.InstancedMesh) {
      const counted = countGeometry(part.object.geometry);
      vertices += counted.vertices * part.object.count;
      triangles += counted.triangles * part.object.count;
    }
  }
  return `${ctx.design.garment}|${ctx.design.fabric}|${ctx.design.color}|v${vertices}|t${triangles}|${parts}`;
}

export function disposeBuildContext(ctx: BuildContext): void {
  for (const geometry of ctx.ownedGeometries) geometry.dispose();
  ctx.ownedGeometries.clear();
  ctx.parts.length = 0;
}

export function assertNever(value: never): never {
  throw new Error(`Unhandled value: ${String(value)}`);
}

export function garmentLabel(id: GarmentId): string {
  return GARMENTS[id].label;
}

export function patternLabel(design: GarmentDesign): string {
  return PATTERNS[design.pattern].label;
}

export function placementLabel(placement: PlacementId): string {
  return placement;
}

export function anchorVector(frame: BodyFrame, anchor: AnchorId): THREE.Vector3 {
  const point: Vec3 = frame.anchor[anchor];
  return new THREE.Vector3(point.x, point.y, point.z);
}
