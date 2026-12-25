import * as THREE from 'three';
import {
  GARMENTS,
  normalizeDesign,
  recommendedRetailPrice,
  type GarmentDesign,
  type GarmentId,
} from './fashion.ts';
import { normalizeAppearance, type AnchorId, type CharacterAppearance } from './body.ts';
import { logoMaterial } from './fabrics.ts';
import {
  addBackYoke,
  addBeltBand,
  addBottoms,
  addCurvePart,
  addDrapedRibbon,
  addEmbroideryBand,
  addFrontPlacketAndButtons,
  addInstancedBeads,
  addNecklineAndCollar,
  addPart,
  addSewnPocketOnTorso,
  addSharedTransformedPart,
  addSkirt,
  addSleeves,
  addTorso,
  createBuildContext,
  decorateTorso,
  disposeBuildContext,
  garmentSignature,
  hardwareMaterial,
  hexMix,
  sharedGeometry,
  threadMaterial,
  torsoRadiusAt,
  veilMaterial,
  type BuildContext,
  type GarmentPart,
  type TorsoInfo,
} from './garments-core.ts';
import {
  countGeometry,
  ellipsePoints,
  frontSurfaceZ,
  gridGeometry,
  loftGeometry,
  ribbonGeometry,
  transformGeometry,
  type LoftRing,
} from './garment-geometry.ts';

export interface BuiltGarment {
  design: GarmentDesign;
  parts: GarmentPart[];
  signature: string;
  silhouette: string;
  vertices: number;
  triangles: number;
  dispose(): void;
}

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

function hemBaseline(ctx: BuildContext, baselineY: number, amplitude = 0.45): number {
  const garment = GARMENTS[ctx.design.garment];
  return baselineY - (ctx.design.garmentLength - garment.defaultLength) * amplitude;
}

function pantsEndY(ctx: BuildContext, kind: 'jeans' | 'trousers' | 'shorts' | 'sportShorts' | 'churidar'): number {
  const { frame, design } = ctx;
  const garment = GARMENTS[design.garment];
  const ratio = design.garmentLength / Math.max(0.01, garment.defaultLength);
  if (kind === 'shorts') {
    const base = frame.kneeY + 0.13;
    return clamp(base - (ratio - 1) * 0.24, frame.kneeY + 0.035, frame.hipJointY - 0.05);
  }
  if (kind === 'sportShorts') {
    const base = frame.kneeY + 0.17;
    return clamp(base - (ratio - 1) * 0.24, frame.kneeY + 0.04, frame.hipJointY - 0.08);
  }
  if (kind === 'churidar') {
    return clamp(frame.ankleY + 0.015 - (ratio - 1) * 0.12, 0.02, frame.kneeY - 0.02);
  }
  const base = frame.ankleY + 0.012;
  if (ratio < 1) return clamp(base + (frame.kneeY + 0.08 - base) * clamp((1 - ratio) / 0.45, 0, 1), base, frame.kneeY + 0.08);
  return clamp(base - Math.min(0.065, (ratio - 1) * 0.16), 0.012, base);
}

function skirtHemY(ctx: BuildContext, baseY: number, amplitude = 0.62): number {
  const garment = GARMENTS[ctx.design.garment];
  return clamp(baseY + (1 - ctx.design.garmentLength / Math.max(0.01, garment.defaultLength)) * amplitude + (ctx.design.garmentLength - garment.defaultLength) * 0.1, 0.012, ctx.frame.hipJointY - 0.08);
}

function addSash(ctx: BuildContext, info: TorsoInfo, color: string, width = 0.034, tails = true): void {
  const { frame } = ctx;
  const y = frame.waistY + 0.008;
  const radius = info.radiusAt(y);
  const mat = threadMaterial(color);
  const band = loftGeometry([
    { y: y - width / 2, rx: radius.rx + 0.005, rz: radius.rz + 0.005 },
    { y, rx: radius.rx + 0.0065, rz: radius.rz + 0.0065 },
    { y: y + width / 2, rx: radius.rx + 0.005, rz: radius.rz + 0.005 },
  ], { segments: 38 });
  addPart(ctx, info.anchor, band, mat, 'trim');
  if (!tails) return;
  const knotZ = info.frontZAt(y, 0.026) + 0.012;
  const knot = addMeshSphere(ctx, info.anchor, mat, [0.026, y, knotZ], [0.019, 0.013, 0.009]);
  void knot;
  for (const side of [-1, 1]) {
    const tailPoints = [
      new THREE.Vector3(0.026 + side * 0.006, y - 0.012, knotZ),
      new THREE.Vector3(0.036 + side * 0.022, y - 0.11, info.frontZAt(y - 0.1, 0.036 + side * 0.018) + 0.016),
      new THREE.Vector3(0.03 + side * 0.035, y - 0.22, info.frontZAt(y - 0.2, 0.03 + side * 0.03) + 0.022),
    ];
    addDrapedRibbon(ctx, info.anchor, tailPoints, width * 1.15, mat, {
      folds: 0.004, segments: 12, kind: 'detail', taper: 0.25,
    });
  }
}

function addMeshSphere(
  ctx: BuildContext,
  anchor: TorsoInfo['anchor'],
  material: THREE.Material,
  position: [number, number, number],
  scale: [number, number, number],
): THREE.Mesh {
  const geo = new THREE.SphereGeometry(1, 12, 8);
  transformGeometry(geo, position, [0, 0, 0], scale);
  return addPart(ctx, anchor, geo, material, 'detail');
}

function addInnerShirtV(ctx: BuildContext, info: TorsoInfo): void {
  const { frame } = ctx;
  const mat = hardwareMaterial('shirt');
  const top = frame.shoulderY + 0.012;
  const bottom = frame.chestY - 0.055;
  const rows: THREE.Vector3[][] = [];
  for (let r = 0; r <= 8; r++) {
    const t = r / 8;
    const y = THREE.MathUtils.lerp(top, bottom, t);
    const halfWidth = THREE.MathUtils.lerp(0.062, 0.004, Math.pow(t, 0.85));
    const row: THREE.Vector3[] = [];
    for (let c = 0; c < 5; c++) {
      const x = (c / 4 - 0.5) * halfWidth * 2;
      row.push(new THREE.Vector3(x, y, info.frontZAt(y, x) + 0.021));
    }
    rows.push(row);
  }
  addPart(ctx, info.anchor, gridGeometry(rows, { flip: true, uvScale: [0.14, 0.22] }), mat, 'lining');
  // Shirt collar tips visible at the lapel opening
  for (const side of [-1, 1]) {
    const collarRows: THREE.Vector3[][] = [];
    for (let r = 0; r < 3; r++) {
      const y = frame.shoulderY + 0.024 - r * 0.03;
      const row: THREE.Vector3[] = [];
      for (let c = 0; c < 4; c++) {
        const u = c / 3;
        const x = side * (0.02 + u * 0.055);
        row.push(new THREE.Vector3(x, y - r * 0.02, info.frontZAt(y, x) + 0.034 + r * 0.005));
      }
      collarRows.push(row);
    }
    addPart(ctx, info.anchor, gridGeometry(collarRows, { flip: side > 0, uvScale: [0.07, 0.07] }), mat, 'collar');
  }
  const seam = threadMaterial('#d8cfbf');
  const placketPoints: THREE.Vector3[] = [];
  for (let i = 0; i <= 3; i++) {
    const t = i / 3;
    const y = top - t * 0.08;
    placketPoints.push(new THREE.Vector3(0, y, info.frontZAt(y, 0) + 0.032));
  }
  addCurvePart(ctx, info.anchor, placketPoints, 0.0012, seam, 'trim');
}

function addKangarooPocket(ctx: BuildContext, info: TorsoInfo): void {
  const { frame } = ctx;
  const top = Math.min(info.topY - 0.16, frame.waistY + 0.015);
  const bottom = info.bottomY + 0.02;
  if (top <= bottom + 0.05) return;
  const rows: THREE.Vector3[][] = [];
  for (let r = 0; r <= 5; r++) {
    const t = r / 5;
    const y = THREE.MathUtils.lerp(top, bottom, t);
    const widthFactor = 0.1 + t * 0.06;
    const row: THREE.Vector3[] = [];
    for (let c = 0; c < 7; c++) {
      const x = (c / 6 - 0.5) * 2 * widthFactor;
      row.push(new THREE.Vector3(x, y, info.frontZAt(y, x) + 0.015));
    }
    rows.push(row);
  }
  addPart(ctx, info.anchor, gridGeometry(rows, { flip: true, uvScale: [0.34, 0.24] }), ctx.baseMat, 'detail');
  const seam = threadMaterial(hexMix(ctx.design.color, '#191411', 0.4));
  for (const side of [-1, 1]) {
    const edge = rows.map((row) => row[side < 0 ? 0 : 6]!.clone().add(new THREE.Vector3(0, 0, 0.002)));
    addCurvePart(ctx, info.anchor, edge, 0.0015, seam, 'trim');
  }
  const stitch = rows.map((row) => row[0]!.clone().add(new THREE.Vector3(0.008, -0.004, 0.002)));
  addCurvePart(ctx, info.anchor, stitch, 0.001, seam, 'trim');
}

function addMidiBeltCm(ctx: BuildContext, y: number): void {
  const { frame, design } = ctx;
  const radius = torsoRadiusAt(frame, y, ctx.ease + 0.01);
  const beltMat = hardwareMaterial('belt');
  addPart(ctx, 'pelvis', loftGeometry([
    { y: y - 0.02, rx: radius.rx + 0.003, rz: radius.rz + 0.003 },
    { y: y + 0.02, rx: radius.rx + 0.004, rz: radius.rz + 0.004 },
  ], { segments: 36 }), beltMat, 'detail');
  addSharedTransformedPart(ctx, 'pelvis', sharedGeometry('buckle-small', () => new THREE.BoxGeometry(0.035, 0.026, 0.008)), [0, y, radius.rz + 0.007], [0, 0, 0], hardwareMaterial('gold'), 'hardware');
  if (design.belt) addCurvePart(ctx, 'pelvis', ellipsePoints(radius.rx + 0.006, radius.rz + 0.006, y + 0.02, 0, Math.PI * 2, 30), 0.0012, threadMaterial('#caa66a'), 'trim', true);
}

function decorateLower(ctx: BuildContext, y: number): void {
  const { design, frame } = ctx;
  if (design.embroidery > 0) {
    const radius = torsoRadiusAt(frame, y, ctx.ease + 0.01);
    addEmbroideryBand(ctx, 'pelvis', y, radius.rx, radius.rz, design.embroidery);
  }
  if (design.logo.trim() && design.logoPlacement !== 'chest') {
    const mat = logoMaterial(design.logo, design.logoColor);
    const radius = torsoRadiusAt(frame, y + 0.05, ctx.ease + 0.013);
    const width = 0.12;
    const height = width * 0.375;
    const back = design.logoPlacement === 'back';
    const rows: THREE.Vector3[][] = [];
    for (let r = 0; r < 2; r++) {
      const yy = y + 0.05 + height / 2 - r * height;
      const rr = torsoRadiusAt(frame, yy, ctx.ease + 0.013);
      const row: THREE.Vector3[] = [];
      for (let c = 0; c < 4; c++) {
        const x = (c / 3 - 0.5) * width;
        const z = frontSurfaceZ(rr.rx, rr.rz, Math.min(Math.abs(x), rr.rx * 0.9));
        row.push(new THREE.Vector3(x, yy, back ? -z - 0.009 : z + 0.009));
      }
      rows.push(row);
    }
    addPart(ctx, 'pelvis', gridGeometry(rows, { flip: back }), mat, 'logo');
    void radius;
  }
}

function addSplitTunicLower(ctx: BuildContext, topY: number, bottomY: number): void {
  const { frame, design } = ctx;
  const material = design.pattern !== 'solid' && design.patternPlacement === 'all' ? ctx.patternMat : ctx.baseMat;
  const seam = threadMaterial(hexMix(design.color, '#1f1915', 0.4));
  const levels = 10;
  const arcs: Array<[number, number, number]> = [
    [-1.22, 1.22, 0],
    [Math.PI - 1.12, Math.PI + 1.12, 1],
  ];
  for (const [start, end] of arcs) {
    const rings: LoftRing[] = [];
    for (let i = 0; i <= levels; i++) {
      const t = i / levels;
      const y = THREE.MathUtils.lerp(topY, bottomY, t);
      const radius = torsoRadiusAt(frame, Math.max(frame.hipJointY - 0.04, y), ctx.ease + 0.012, 0);
      const flare = 0.032 * Math.pow(t, 1.25);
      rings.push({ y, rx: radius.rx + flare, rz: radius.rz + flare, fold: 0.014 * t });
    }
    const geometry = loftGeometry(rings, { segments: 34, startAngle: start, endAngle: end, foldCount: 9 });
    addPart(ctx, 'pelvis', geometry, material, 'body');
    const leftEdge: THREE.Vector3[] = [];
    const rightEdge: THREE.Vector3[] = [];
    for (let i = 0; i <= levels; i++) {
      const t = i / levels;
      const y = THREE.MathUtils.lerp(topY, bottomY, t);
      const radius = torsoRadiusAt(frame, Math.max(frame.hipJointY - 0.04, y), ctx.ease + 0.014, 0);
      const flare = 0.032 * Math.pow(t, 1.25) + 0.004;
      leftEdge.push(new THREE.Vector3(Math.sin(start) * (radius.rx + flare), y, Math.cos(start) * (radius.rz + flare)));
      rightEdge.push(new THREE.Vector3(Math.sin(end) * (radius.rx + flare), y, Math.cos(end) * (radius.rz + flare)));
    }
    addCurvePart(ctx, 'pelvis', leftEdge, 0.002, seam, 'trim');
    addCurvePart(ctx, 'pelvis', rightEdge, 0.002, seam, 'trim');
  }
  if (design.embroidery > 0) {
    const radius = torsoRadiusAt(frame, bottomY + 0.03, ctx.ease + 0.014);
    addEmbroideryBand(ctx, 'pelvis', bottomY + 0.035, radius.rx, radius.rz, design.embroidery);
  }
  const radius = torsoRadiusAt(frame, bottomY + 0.02, ctx.ease + 0.014);
  addCurvePart(ctx, 'pelvis', ellipsePoints(radius.rx + 0.004, radius.rz + 0.004, bottomY + 0.025, -1.1, 1.1, 26), 0.0013, seam, 'trim');
  addCurvePart(ctx, 'pelvis', ellipsePoints(radius.rx + 0.004, radius.rz + 0.004, bottomY + 0.025, Math.PI - 1.05, Math.PI + 1.05, 26), 0.0013, seam, 'trim');
}

// ---------------------------------------------------------------------------
// Individual garment builders (18 categories)
// ---------------------------------------------------------------------------

function buildTShirt(ctx: BuildContext): void {
  const { frame } = ctx;
  const bottomY = hemBaseline(ctx, frame.pelvisY - 0.055, 0.42);
  const info = addTorso(ctx, { bottomY });
  addSleeves(ctx);
  decorateTorso(ctx, info, {
    pattern: true, logo: true, embroidery: true,
    buttons: ctx.design.buttons, zipper: ctx.design.zipper,
    pockets: true, belt: ctx.design.belt,
  });
}

function buildPolo(ctx: BuildContext): void {
  const { frame, design } = ctx;
  const bottomY = hemBaseline(ctx, frame.pelvisY - 0.035, 0.3);
  const info = addTorso(ctx, {
    bottomY,
    neckline: 'collared',
    collar: design.collar === 'none' ? 'classic' : design.collar,
  });
  addSleeves(ctx);
  decorateTorso(ctx, info, {
    pattern: true, logo: true, embroidery: true, buttons: true,
    zipper: design.zipper, pockets: design.pockets > 0, belt: false,
    pocketCount: design.pockets,
  });
  if (design.pockets > 0) addSewnPocketOnTorso(ctx, info, -0.072, frame.chestY - 0.025, 0.07, 0.075, 'patch');
}

function buildFormalShirt(ctx: BuildContext): void {
  const { frame, design } = ctx;
  const bottomY = hemBaseline(ctx, frame.pelvisY - 0.025, 0.2);
  const info = addTorso(ctx, {
    bottomY,
    neckline: 'collared',
    collar: design.collar === 'none' ? 'classic' : design.collar,
    extraEase: design.fit === 'relaxed' ? 0.006 : 0,
  });
  addSleeves(ctx, { sleeve: design.sleeve === 'sleeveless' ? 'long' : design.sleeve });
  decorateTorso(ctx, info, {
    pattern: true, logo: true, embroidery: true, buttons: true,
    zipper: design.zipper, pockets: false, belt: design.belt,
  });
  addBackYoke(ctx, info);
  if (design.pockets > 0) addSewnPocketOnTorso(ctx, info, 0.075, frame.chestY - 0.025, 0.075, 0.085, 'patch');
}

function buildJeans(ctx: BuildContext): void {
  const endY = pantsEndY(ctx, 'jeans');
  const built = addBottoms(ctx, { kind: 'jeans', endY });
  decorateLower(ctx, ctx.frame.waistY - 0.08);
  if (ctx.design.belt) addMidiBeltCm(ctx, ctx.frame.waistY + 0.015);
  void built;
}

function buildTrousers(ctx: BuildContext): void {
  const endY = pantsEndY(ctx, 'trousers');
  addBottoms(ctx, { kind: 'trousers', endY });
  decorateLower(ctx, ctx.frame.waistY - 0.09);
  if (ctx.design.belt) addMidiBeltCm(ctx, ctx.frame.waistY + 0.015);
}

function buildShorts(ctx: BuildContext): void {
  const endY = pantsEndY(ctx, 'shorts');
  addBottoms(ctx, { kind: 'shorts', endY });
  decorateLower(ctx, ctx.frame.waistY - 0.04);
}

function buildHoodie(ctx: BuildContext): void {
  const { frame, design } = ctx;
  const bottomY = hemBaseline(ctx, frame.pelvisY - 0.05, 0.38);
  const info = addTorso(ctx, {
    bottomY,
    extraEase: 0.01,
    neckline: 'crew',
    collar: design.collar === 'hood' ? 'hood' : design.collar,
  });
  addSleeves(ctx, { foldOverride: 0.05 });
  decorateTorso(ctx, info, {
    pattern: true, logo: true, embroidery: true, buttons: false,
    zipper: design.zipper, pockets: false, belt: design.belt,
  });
  addKangarooPocket(ctx, info);
  // Ribbed hem band
  const radius = info.radiusAt(bottomY + 0.03);
  const ribMat = ctx.baseMat;
  addPart(ctx, info.anchor, loftGeometry([
    { y: bottomY - 0.005, rx: radius.rx + 0.003, rz: radius.rz + 0.003 },
    { y: bottomY + 0.04, rx: radius.rx + 0.002, rz: radius.rz + 0.002 },
  ], { segments: 38 }), ribMat, 'trim');
  const seam = threadMaterial(hexMix(design.color, '#1f1915', 0.4));
  for (let i = 0; i < 9; i++) {
    const theta = (i / 9) * Math.PI * 2;
    addCurvePart(ctx, info.anchor, [
      new THREE.Vector3(Math.sin(theta) * (radius.rx + 0.004), bottomY + 0.003, Math.cos(theta) * (radius.rz + 0.004)),
      new THREE.Vector3(Math.sin(theta) * (radius.rx + 0.004), bottomY + 0.038, Math.cos(theta) * (radius.rz + 0.004)),
    ], 0.001, seam, 'trim');
  }
}

function addOuterTailoring(ctx: BuildContext, bottomY: number, collarOverride: GarmentDesign['collar']): TorsoInfo {
  const { frame, design } = ctx;
  const info = addTorso(ctx, {
    bottomY,
    extraEase: 0.013,
    neckline: 'collared',
    collar: collarOverride === 'none' ? design.collar : collarOverride,
    skipNeckline: false,
  });
  addInnerShirtV(ctx, info);
  addSleeves(ctx, { foldOverride: 0.018, wristEnd: 0.92 });
  decorateTorso(ctx, info, {
    pattern: true, logo: true, embroidery: true, buttons: false,
    zipper: false, pockets: false, belt: false,
  });
  return info;
}

function addTailoredFrontDetails(ctx: BuildContext, info: TorsoInfo, buttonCount: number): void {
  const { frame, design } = ctx;
  const seam = threadMaterial(hexMix(design.color, '#1b1613', 0.42));
  const buttonGeo = sharedGeometry('blazer-button', () => new THREE.CylinderGeometry(0.0085, 0.0085, 0.0035, 14));
  const closureBottom = Math.max(info.bottomY + 0.12, frame.waistY - 0.08);
  const closureTop = frame.waistY + 0.09;
  for (let i = 0; i < buttonCount; i++) {
    const y = THREE.MathUtils.lerp(closureTop, closureBottom, buttonCount === 1 ? 0.0 : i / (buttonCount - 1));
    addSharedTransformedPart(ctx, info.anchor, buttonGeo, [0.008, y, info.frontZAt(y, 0.008) + 0.017], [Math.PI / 2, 0, 0], hardwareMaterial('horn'), 'hardware');
  }
  // Front edge seams / darts
  for (const side of [-1, 1]) {
    const dart: THREE.Vector3[] = [];
    for (let i = 0; i <= 7; i++) {
      const t = i / 7;
      const y = THREE.MathUtils.lerp(info.bottomY + 0.04, frame.chestY + 0.03, t);
      const x = side * (0.085 + (1 - t) * 0.03);
      dart.push(new THREE.Vector3(x, y, info.frontZAt(y, x) + 0.013));
    }
    addCurvePart(ctx, info.anchor, dart, 0.0013, seam, 'trim');
  }
  addSewnPocketOnTorso(ctx, info, -0.1, info.bottomY + 0.14, 0.095, 0.06, 'flap');
  addSewnPocketOnTorso(ctx, info, 0.1, info.bottomY + 0.14, 0.095, 0.06, 'flap');
  // Back vent seam
  const ventTop = frame.hipJointY + 0.02;
  const ventBottom = info.bottomY + 0.02;
  if (ventBottom < ventTop - 0.04) {
    const ventPoints = [
      new THREE.Vector3(0, ventTop, -(info.radiusAt(ventTop).rz + 0.004)),
      new THREE.Vector3(0, (ventTop + ventBottom) / 2, -(info.radiusAt((ventTop + ventBottom) / 2).rz + 0.004)),
      new THREE.Vector3(0, ventBottom, -(info.radiusAt(ventBottom).rz + 0.004)),
    ];
    addCurvePart(ctx, info.anchor, ventPoints, 0.0016, seam, 'trim');
  }
  if (design.zipper) {
    const zipPts: THREE.Vector3[] = [];
    for (let i = 0; i <= 6; i++) {
      const y = THREE.MathUtils.lerp(info.bottomY + 0.03, info.topY - 0.06, i / 6);
      zipPts.push(new THREE.Vector3(0, y, info.frontZAt(y, 0) + 0.014));
    }
    addCurvePart(ctx, info.anchor, zipPts, 0.0024, hardwareMaterial('zipper'), 'hardware');
  }
  if (design.belt) addBeltBand(ctx, info);
}

function buildJacket(ctx: BuildContext): void {
  const { frame, design } = ctx;
  const bottomY = hemBaseline(ctx, frame.pelvisY + 0.01, 0.62);
  const info = addTorso(ctx, {
    bottomY,
    extraEase: 0.018,
    neckline: 'collared',
    collar: design.collar === 'none' ? 'mandarin' : design.collar,
  });
  addInnerShirtV(ctx, info);
  addSleeves(ctx, { foldOverride: 0.036 });
  decorateTorso(ctx, info, {
    pattern: true, logo: true, embroidery: true, buttons: design.buttons,
    zipper: true, pockets: true, belt: design.belt,
  });
  addTailoredFrontDetails(ctx, info, 0);
  // Elasticated ribbed hem for streetwear jacket
  const radius = info.radiusAt(bottomY + 0.025);
  addPart(ctx, info.anchor, loftGeometry([
    { y: bottomY - 0.004, rx: radius.rx + 0.003, rz: radius.rz + 0.003 },
    { y: bottomY + 0.034, rx: radius.rx + 0.002, rz: radius.rz + 0.002 },
  ], { segments: 38 }), ctx.baseMat, 'trim');
  const seam = threadMaterial(hexMix(design.color, '#1f1915', 0.42));
  for (const side of [-1, 1]) {
    addSewnPocketOnTorso(ctx, info, side * 0.085, frame.chestY - 0.035, 0.075, 0.07, 'flap');
  }
  addCurvePart(ctx, info.anchor, ellipsePoints(radius.rx + 0.004, radius.rz + 0.004, bottomY + 0.034, 0, Math.PI * 2, 38), 0.0012, seam, 'trim', true);
}

function buildBlazer(ctx: BuildContext): void {
  const { frame, design } = ctx;
  const bottomY = hemBaseline(ctx, frame.pelvisY - 0.11, 0.46);
  const info = addOuterTailoring(ctx, bottomY, design.collar === 'none' ? 'lapel' : design.collar);
  addTailoredFrontDetails(ctx, info, 2);
  // Soft structured shoulder pads
  for (const side of [-1, 1]) {
    const shoulderX = frame.anchor[side < 0 ? 'shoulderL' : 'shoulderR'].x;
    const padGeo = new THREE.SphereGeometry(0.065, 16, 10);
    padGeo.scale(1.02, 0.45, 1.1);
    transformGeometry(padGeo, [shoulderX - side * 0.035, frame.shoulderY - 0.018, 0], [0, 0, 0]);
    addPart(ctx, info.anchor, padGeo, ctx.baseMat, 'detail');
  }
  if (design.zipper) {
    addFrontPlacketAndButtons(ctx, info, threadMaterial('#caa66a'));
  }
}

function buildSuit(ctx: BuildContext): void {
  const { frame, design } = ctx;
  const jacketBottom = hemBaseline(ctx, frame.pelvisY - 0.1, 0.44);
  const info = addOuterTailoring(ctx, jacketBottom, 'lapel');
  addTailoredFrontDetails(ctx, info, 2);
  // A subtle tie for the full tailored look
  const tieMat = threadMaterial('#2a343c');
  const tiePoints = [
    new THREE.Vector3(0, frame.shoulderY + 0.006, info.frontZAt(frame.shoulderY + 0.006, 0) + 0.038),
    new THREE.Vector3(0, frame.chestY - 0.01, info.frontZAt(frame.chestY - 0.01, 0) + 0.04),
    new THREE.Vector3(0, frame.chestY - 0.22, info.frontZAt(frame.chestY - 0.22, 0) + 0.046),
  ];
  addDrapedRibbon(ctx, info.anchor, tiePoints, 0.044, tieMat, { kind: 'detail', taper: 0.35, folds: 0.002, segments: 14, borderColor: '#3d4a54' });
  addBottoms(ctx, { kind: 'trousers', endY: pantsEndY(ctx, 'trousers'), material: ctx.design.pattern !== 'solid' && ctx.design.patternPlacement === 'all' ? ctx.patternMat : ctx.baseMat });
  decorateLower(ctx, frame.waistY - 0.08);
  if (design.belt) addMidiBeltCm(ctx, frame.waistY + 0.015);
}

function buildCoat(ctx: BuildContext): void {
  const { frame, design } = ctx;
  const bottomY = hemBaseline(ctx, frame.kneeY + 0.02, 0.5);
  const info = addTorso(ctx, {
    bottomY,
    extraEase: 0.028,
    flareBelowHip: 0.28,
    neckline: 'collared',
    collar: design.collar === 'none' ? 'shawl' : design.collar,
  });
  addInnerShirtV(ctx, info);
  addSleeves(ctx, { foldOverride: 0.028 });
  decorateTorso(ctx, info, {
    pattern: true, logo: true, embroidery: true, buttons: design.buttons,
    zipper: design.zipper, pockets: design.pockets > 0, belt: false,
  });
  addTailoredFrontDetails(ctx, info, design.buttons ? 3 : 2);
  if (design.belt) addBeltBand(ctx, info);
  // Sweeping back panel seam and soft folds below waist
  const seam = threadMaterial(hexMix(design.color, '#1f1915', 0.42));
  const centerBack = [
    new THREE.Vector3(0, frame.waistY, -(info.radiusAt(frame.waistY).rz + 0.004)),
    new THREE.Vector3(0, (frame.waistY + bottomY) / 2, -(info.radiusAt((frame.waistY + bottomY) / 2).rz + 0.004)),
    new THREE.Vector3(0, bottomY + 0.03, -(info.radiusAt(bottomY + 0.03).rz + 0.004)),
  ];
  addCurvePart(ctx, info.anchor, centerBack, 0.0019, seam, 'trim');
  if (design.embroidery > 0) {
    const radius = info.radiusAt(bottomY + 0.03);
    addEmbroideryBand(ctx, info.anchor, bottomY + 0.04, radius.rx, radius.rz, design.embroidery);
  }
}

function buildDress(ctx: BuildContext): void {
  const { frame, design } = ctx;
  const waistY = frame.waistY + 0.015;
  const hemY = skirtHemY(ctx, frame.ankleY + 0.015, 0.6);
  const bodice = addTorso(ctx, {
    bottomY: waistY - 0.035,
    anchor: 'chest',
    neckline: design.neckline,
    collar: design.collar,
    extraEase: design.fit === 'slim' ? 0 : 0.002,
  });
  addSleeves(ctx, { foldOverride: 0.02 });
  decorateTorso(ctx, bodice, {
    pattern: true, logo: true, embroidery: true, buttons: design.buttons,
    zipper: design.zipper, pockets: false, belt: false,
  });
  const flare = design.garmentLength > 1.15 ? 0.5 : 0.38;
  addSkirt(ctx, {
    topY: waistY + 0.025,
    bottomY: hemY,
    flare,
    layers: 2,
    fold: design.fit === 'relaxed' ? 0.075 : 0.05,
    foldCount: 20,
    train: design.garmentLength > 1.05 ? 0.22 : 0.06,
    ripple: 0.0018,
  });
  addSash(ctx, bodice, design.belt ? hardwareMaterial('gold').color.getStyle() : hexMix(design.color, '#c9a468', 0.28), 0.028, false);
  if (design.embroidery > 0) {
    const radius = torsoRadiusAt(frame, Math.max(hemY + 0.05, frame.hipJointY - 0.04), ctx.ease + 0.008);
    addEmbroideryBand(ctx, 'pelvis', hemY + 0.08, radius.rx + flare * 0.95, radius.rz + flare * 0.85, design.embroidery);
  }
  // Draped overskirt drape at the side for movement
  const drapePath = [
    new THREE.Vector3(0.12, waistY, 0.03),
    new THREE.Vector3(0.21, frame.kneeY + 0.15, 0.08),
    new THREE.Vector3(0.26, hemY + 0.04, 0.12),
  ];
  addDrapedRibbon(ctx, 'pelvis', drapePath, 0.17, ctx.baseMat, { folds: 0.02, taper: 0.45, segments: 24, kind: 'drape', borderColor: hexMix(design.color, '#d8b46e', 0.45), simulate: true, simulatePinRows: 3 });
}

function buildSkirtOnly(ctx: BuildContext): void {
  const { frame } = ctx;
  const hemY = skirtHemY(ctx, frame.kneeY + 0.02, 0.45);
  addSkirt(ctx, {
    topY: frame.waistY + 0.02,
    bottomY: hemY,
    flare: 0.24,
    layers: 1,
    fold: 0.055,
    foldCount: 18,
    ripple: 0.0014,
  });
  decorateLower(ctx, frame.waistY - 0.03);
}

function buildSaree(ctx: BuildContext): void {
  const { frame, design } = ctx;
  const floorY = frame.ankleY + 0.014;
  const blouseBottom = frame.waistY - 0.005;
  const blouse = addTorso(ctx, {
    bottomY: blouseBottom,
    neckline: design.neckline,
    collar: 'none',
    extraEase: 0.004,
  });
  addSleeves(ctx, { sleeve: design.sleeve === 'sleeveless' ? 'cap' : design.sleeve });
  decorateTorso(ctx, blouse, {
    pattern: true, logo: true, embroidery: true, buttons: false,
    zipper: design.zipper, pockets: false, belt: false,
  });
  const goldBorder = hexMix(design.patternColor, '#d6ae62', 0.55);
  addSkirt(ctx, {
    topY: frame.waistY + 0.025,
    bottomY: floorY,
    flare: 0.13,
    layers: 1,
    fold: 0.026,
    foldCount: 14,
    material: ctx.baseMat,
    waistband: false,
  });
  // Pleated centre drape hugging the front of the skirt from waist to floor
  const waistRadius = torsoRadiusAt(frame, frame.waistY, ctx.ease + 0.025);
  const pleatPath = [
    new THREE.Vector3(0, frame.waistY + 0.03, frontSurfaceZ(waistRadius.rx, waistRadius.rz, 0) + 0.022),
    new THREE.Vector3(0.008, frame.kneeY + 0.14, 0.15),
    new THREE.Vector3(0.012, floorY + 0.02, 0.172),
  ];
  addDrapedRibbon(ctx, 'pelvis', pleatPath, 0.2, ctx.patternMat, {
    kind: 'drape', borderColor: goldBorder, folds: 0.022, segments: 26, taper: 0.12,
  });
  // Diagonal pallu across the chest from the right shoulder to the left waist
  const frontZFor = (x: number, y: number): number => {
    const r = torsoRadiusAt(frame, y, ctx.ease + 0.03);
    return frontSurfaceZ(r.rx, r.rz, x) + 0.026;
  };
  const palluFrontPath = [
    new THREE.Vector3(0.086, frame.shoulderY + 0.004, frontZFor(0.086, frame.shoulderY - 0.004)),
    new THREE.Vector3(0.045, frame.chestY + 0.04, frontZFor(0.045, frame.chestY + 0.02)),
    new THREE.Vector3(-0.03, frame.chestY - 0.04, frontZFor(-0.03, frame.chestY - 0.04)),
    new THREE.Vector3(-0.105, frame.waistY + 0.075, frontZFor(-0.105, frame.waistY + 0.06)),
    new THREE.Vector3(-0.15, frame.waistY + 0.01, frontZFor(-0.15, frame.waistY + 0.01)),
  ];
  addDrapedRibbon(ctx, 'chest', palluFrontPath, 0.235, ctx.patternMat, {
    kind: 'drape', borderColor: goldBorder, folds: 0.016, segments: 22, taper: 0.1,
  });
  // Pallu tail falling behind the right shoulder down the back (simulated)
  const palluBackPath = [
    new THREE.Vector3(0.09, frame.shoulderY + 0.028, -0.036),
    new THREE.Vector3(0.14, frame.shoulderY - 0.08, -0.115),
    new THREE.Vector3(0.165, frame.chestY - 0.13, -0.15),
    new THREE.Vector3(0.155, frame.waistY - 0.12, -0.165),
    new THREE.Vector3(0.135, frame.pelvisY - 0.33, -0.16),
  ];
  addDrapedRibbon(ctx, 'chest', palluBackPath, 0.215, ctx.patternMat, {
    kind: 'drape', borderColor: goldBorder, folds: 0.02, segments: 30, taper: 0.12, normal: new THREE.Vector3(0, 0, -1), simulate: true, simulatePinRows: 7,
  });
  addEmbroideryBand(ctx, 'pelvis', floorY + 0.075, frame.hipHalfX + ctx.ease + 0.125, frame.hipZ + ctx.ease + 0.11, design.embroidery > 0 ? design.embroidery : 55);
  addSash(ctx, blouse, goldBorder, 0.026, false);
}

function buildKurta(ctx: BuildContext): void {
  const { frame, design } = ctx;
  const hemY = clamp(frame.kneeY + 0.06 + (design.garmentLength - 1) * 0.28, frame.kneeY - 0.05, frame.ankleY + 0.08);
  // One continuous straight tunic from shoulder to knee (no waist seam)
  const tunicFlare = 0.035;
  const info = addTorso(ctx, {
    bottomY: hemY,
    neckline: 'collared',
    collar: design.collar === 'none' ? 'mandarin' : design.collar,
    extraEase: 0.004,
    flareBelowHip: tunicFlare,
  });
  addSleeves(ctx, { sleeve: design.sleeve === 'sleeveless' ? 'long' : design.sleeve });
  decorateTorso(ctx, info, {
    pattern: true, logo: true, embroidery: true, buttons: true,
    zipper: design.zipper, pockets: design.pockets > 0, belt: false,
  });
  addBottoms(ctx, { kind: 'churidar', endY: frame.ankleY + 0.015, skipWaistband: true });
  if (design.pockets > 0) {
    addSewnPocketOnTorso(ctx, info, 0.092, frame.waistY - 0.02, 0.085, 0.09, 'patch');
  }
}

function buildLehenga(ctx: BuildContext): void {
  const { frame, design } = ctx;
  const floorY = frame.ankleY + 0.012;
  const choliBottom = frame.chestY - 0.08;
  const choli = addTorso(ctx, {
    bottomY: choliBottom,
    neckline: design.neckline,
    collar: 'none',
    extraEase: 0.002,
    maxWidth: 0.26,
  });
  addSleeves(ctx, { sleeve: design.sleeve === 'sleeveless' ? 'cap' : design.sleeve });
  decorateTorso(ctx, choli, {
    pattern: true, logo: true, embroidery: true, buttons: design.buttons,
    zipper: design.zipper, pockets: false, belt: false,
  });
  const goldBorder = hexMix(design.patternColor, '#d6ae62', 0.55);
  addSkirt(ctx, {
    topY: frame.waistY + 0.02,
    bottomY: floorY,
    flare: 0.5,
    layers: 2,
    fold: 0.1,
    foldCount: 28,
    train: 0.1,
    ripple: 0.002,
  });
  addSash(ctx, choli, goldBorder, 0.03);
  // Draped dupatta over both arms and back
  const dupattaPath = [
    new THREE.Vector3(-0.13, frame.waistY + 0.015, 0.005),
    new THREE.Vector3(-0.205, frame.chestY + 0.02, 0.025),
    new THREE.Vector3(-0.155, frame.shoulderY + 0.015, -0.035),
    new THREE.Vector3(0, frame.shoulderY + 0.02, -0.115),
    new THREE.Vector3(0.155, frame.shoulderY - 0.02, -0.08),
    new THREE.Vector3(0.205, frame.waistY - 0.12, -0.03),
    new THREE.Vector3(0.225, frame.pelvisY - 0.43, 0.0),
  ];
  addDrapedRibbon(ctx, 'pelvis', dupattaPath, 0.175, ctx.patternMat, {
    kind: 'drape', borderColor: goldBorder, folds: 0.02, segments: 42, taper: 0.16, normal: new THREE.Vector3(0, 0, 1), simulate: true, simulatePinRows: 29,
  });
  addEmbroideryBand(ctx, 'pelvis', floorY + 0.1, frame.hipHalfX + ctx.ease + 0.48, frame.hipZ + ctx.ease + 0.43, design.embroidery > 0 ? design.embroidery : 70);
  // Mirror-work motifs scattered across the skirt surface
  const beads: THREE.Vector3[] = [];
  for (let i = 0; i < 26; i++) {
    const theta = (i / 26) * Math.PI * 2;
    const y = floorY + 0.24 + Math.sin(i * 1.7) * 0.16;
    const t = clamp((frame.waistY - y) / (frame.waistY - floorY), 0, 1);
    const radiusX = frame.hipHalfX + ctx.ease + 0.5 * Math.pow(t, 1.35);
    const radiusZ = frame.hipZ + ctx.ease + 0.43 * Math.pow(t, 1.35);
    beads.push(new THREE.Vector3(Math.sin(theta) * (radiusX + 0.004), y, Math.cos(theta) * (radiusZ + 0.004)));
  }
  if (beads.length) {
    addInstancedBeads(ctx, 'pelvis', 'mirror-work', new THREE.CircleGeometry(0.008, 8), hardwareMaterial('gold'), beads, 'embroidery', 1);
  }
}

function buildWedding(ctx: BuildContext): void {
  const { frame, design, appearance } = ctx;
  const goldBorder = hexMix(design.patternColor, '#d6ae62', 0.65);
  if (appearance.gender === 'male') {
    const hemY = clamp(frame.kneeY + 0.06, frame.kneeY, frame.hipJointY);
    const info = addTorso(ctx, {
      bottomY: hemY,
      extraEase: 0.022,
      flareBelowHip: 0.12,
      neckline: 'collared',
      collar: design.collar === 'none' ? 'mandarin' : design.collar,
    });
    addSleeves(ctx, { foldOverride: 0.02 });
    decorateTorso(ctx, info, {
      pattern: true, logo: true, embroidery: true, buttons: true,
      zipper: design.zipper, pockets: false, belt: false,
    });
    addTailoredFrontDetails(ctx, info, 4);
    addBottoms(ctx, { kind: 'churidar', endY: frame.ankleY + 0.016, skipWaistband: true });
    addSash(ctx, info, goldBorder, 0.05, false);
    const hemRadius = info.radiusAt(hemY + 0.04);
    addEmbroideryBand(ctx, 'pelvis', hemY + 0.04, hemRadius.rx + 0.006, hemRadius.rz + 0.006, 85);
    return;
  }
  const waistY = frame.waistY + 0.01;
  const floorY = frame.ankleY + 0.01;
  const bodice = addTorso(ctx, {
    bottomY: waistY,
    neckline: design.neckline === 'collared' ? 'off-shoulder' : design.neckline,
    collar: 'none',
    extraEase: 0.004,
  });
  addSleeves(ctx, { sleeve: design.sleeve === 'sleeveless' ? 'cap' : design.sleeve, foldOverride: 0.025 });
  decorateTorso(ctx, bodice, {
    pattern: true, logo: true, embroidery: true, buttons: design.buttons,
    zipper: design.zipper, pockets: false, belt: false,
  });
  addSkirt(ctx, {
    topY: waistY - 0.005,
    bottomY: floorY,
    flare: 0.6,
    layers: 2,
    fold: 0.085,
    foldCount: 30,
    train: 0.34,
    ripple: 0.0024,
  });
  // Tulle overskirt with soft volume
  addSkirt(ctx, {
    topY: waistY + 0.005,
    bottomY: floorY + 0.08,
    flare: 0.68,
    layers: 1,
    fold: 0.05,
    foldCount: 24,
    material: veilMaterial(hexMix(design.color, '#ffffff', 0.62)),
    waistband: false,
  });
  addSash(ctx, bodice, goldBorder, 0.036, false);
  addEmbroideryBand(ctx, 'pelvis', floorY + 0.12, frame.hipHalfX + ctx.ease + 0.58, frame.hipZ + ctx.ease + 0.5, 95);
  // Cathedral veil attached to the head
  const veilTop = frame.headY + 0.04;
  const veilPath = [
    new THREE.Vector3(0, veilTop, -0.115),
    new THREE.Vector3(0.04, frame.shoulderY - 0.05, -0.24),
    new THREE.Vector3(0.1, frame.waistY, -0.36),
    new THREE.Vector3(0.17, frame.pelvisY - 0.62, -0.48),
  ];
  addDrapedRibbon(ctx, 'head', veilPath, 0.5, veilMaterial(hexMix(design.color, '#ffffff', 0.55)), {
    kind: 'drape', borderColor: goldBorder, folds: 0.018, segments: 36, taper: 0.05, normal: new THREE.Vector3(0, 0, -1), simulate: true, simulatePinRows: 2,
  });
}

function buildSportswear(ctx: BuildContext): void {
  const { frame, design } = ctx;
  const topBottom = clamp(frame.waistY + 0.075 - (design.garmentLength - 1) * 0.2, frame.waistY - 0.02, frame.chestY - 0.03);
  const info = addTorso(ctx, {
    bottomY: topBottom,
    extraEase: 0.004,
    neckline: design.neckline,
    collar: design.collar === 'none' ? 'none' : design.collar,
  });
  addSleeves(ctx, { sleeve: design.sleeve === 'long' ? 'long' : 'sleeveless', foldOverride: 0.014 });
  decorateTorso(ctx, info, {
    pattern: true, logo: true, embroidery: true, buttons: false,
    zipper: design.zipper, pockets: false, belt: false,
  });
  const endY = pantsEndY(ctx, 'sportShorts');
  addBottoms(ctx, { kind: 'sportShorts', endY });
  const sideStripeColor = hexMix(design.color, '#f2ede2', 0.55);
  for (const side of ['L', 'R'] as const) {
    const hip = frame.anchor[`hip${side}`];
    const end = new THREE.Vector3(hip.x, endY, hip.z + 0.006);
    const start = new THREE.Vector3(hip.x, hip.y + 0.02, hip.z);
    const pts: THREE.Vector3[] = [];
    for (let i = 0; i <= 5; i++) {
      const t = i / 5;
      const p = start.clone().lerp(end, t);
      const r = THREE.MathUtils.lerp(frame.thighRadius + ctx.ease + 0.02, frame.thighRadius * 0.8, t);
      pts.push(new THREE.Vector3(p.x + (side === 'L' ? -1 : 1) * r, p.y, p.z));
    }
    addCurvePart(ctx, `hip${side}`, pts, 0.0045, threadMaterial(sideStripeColor), 'trim');
  }
  addSash(ctx, info, sideStripeColor, 0.026, false);
}

const BUILDERS: Record<GarmentId, (ctx: BuildContext) => void> = {
  't-shirt': buildTShirt,
  'polo-shirt': buildPolo,
  'formal-shirt': buildFormalShirt,
  jeans: buildJeans,
  trousers: buildTrousers,
  shorts: buildShorts,
  hoodie: buildHoodie,
  jacket: buildJacket,
  blazer: buildBlazer,
  suit: buildSuit,
  coat: buildCoat,
  dress: buildDress,
  skirt: buildSkirtOnly,
  saree: buildSaree,
  kurta: buildKurta,
  lehenga: buildLehenga,
  wedding: buildWedding,
  sportswear: buildSportswear,
};

export function buildGarment(
  designInput: GarmentDesign,
  appearanceInput: CharacterAppearance,
): BuiltGarment {
  const design = normalizeDesign(designInput);
  const appearance = normalizeAppearance(appearanceInput);
  const ctx = createBuildContext(design, appearance);
  const builder = BUILDERS[design.garment];
  builder(ctx);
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
  return {
    design,
    parts: ctx.parts,
    signature: garmentSignature(ctx),
    silhouette: GARMENTS[design.garment].silhouette,
    vertices,
    triangles,
    dispose() {
      disposeBuildContext(ctx);
    },
  };
}

export function attachGarmentParts(
  built: BuiltGarment,
  joints: Partial<Record<AnchorId, THREE.Object3D>>,
  anchors: Record<AnchorId, { x: number; y: number; z: number }>,
): void {
  for (const part of built.parts) {
    const joint = joints[part.anchor];
    const anchor = anchors[part.anchor];
    if (!joint || !anchor) continue;
    part.object.position.set(-anchor.x, -anchor.y, -anchor.z);
    joint.add(part.object);
  }
}

export function detachGarment(built: BuiltGarment): void {
  for (const part of built.parts) {
    part.object.removeFromParent();
  }
}

export function buildStaticGarmentGroup(built: BuiltGarment): THREE.Group {
  const group = new THREE.Group();
  group.name = 'garment-display';
  for (const part of built.parts) {
    part.object.position.set(0, 0, 0);
    group.add(part.object);
  }
  return group;
}

export function garmentBounds(built: BuiltGarment): THREE.Box3 {
  const box = new THREE.Box3();
  for (const part of built.parts) {
    const object = part.object;
    let geometry: THREE.BufferGeometry | null = null;
    if (object instanceof THREE.Mesh) geometry = object.geometry;
    else if (object instanceof THREE.InstancedMesh) geometry = object.geometry;
    if (!geometry) continue;
    if (!geometry.boundingBox) geometry.computeBoundingBox();
    if (geometry.boundingBox) box.union(geometry.boundingBox.clone().applyMatrix4(object.matrixWorld));
  }
  return box;
}

export function geometryFingerprint(built: BuiltGarment): string {
  let hash = 2166136261;
  let sampleCount = 0;
  const mix = (value: number): void => {
    hash ^= Math.round(value * 10000) & 0xffffffff;
    hash = Math.imul(hash, 16777619) >>> 0;
  };
  for (const part of built.parts) {
    const object = part.object;
    let geometry: THREE.BufferGeometry | null = null;
    let instances = 1;
    if (object instanceof THREE.Mesh) geometry = object.geometry;
    else if (object instanceof THREE.InstancedMesh) {
      geometry = object.geometry;
      instances = object.count;
    }
    if (!geometry) continue;
    const position = geometry.getAttribute('position');
    if (!position) continue;
    mix(position.count);
    mix(instances);
    const step = Math.max(1, Math.floor(position.count / 120));
    for (let i = 0; i < position.count; i += step) {
      mix(position.getX(i));
      mix(position.getY(i));
      mix(position.getZ(i));
      sampleCount++;
    }
    if (!geometry.boundingBox) geometry.computeBoundingBox();
    if (geometry.boundingBox) {
      mix(geometry.boundingBox.min.x);
      mix(geometry.boundingBox.min.y);
      mix(geometry.boundingBox.min.z);
      mix(geometry.boundingBox.max.x);
      mix(geometry.boundingBox.max.y);
      mix(geometry.boundingBox.max.z);
    }
  }
  return `${built.design.garment}:${built.parts.length}:${built.vertices}:${built.triangles}:${sampleCount}:${hash.toString(16)}`;
}

export function designPriceSuggestion(design: GarmentDesign, quality: 1 | 2 | 3, categoryBasePrice: number): number {
  return recommendedRetailPrice(design, quality, categoryBasePrice);
}
