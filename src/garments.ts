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
  addBeltBand,
  addBottoms,
  addCurvePart,
  addDrapedRibbon,
  addEmbroideryBand,
  addPart,
  addSkirt,
  addSleeves,
  addThinBorderBand,
  addTorso,
  addTorso as addUpperTorso,
  createBuildContext,
  decorateTorso,
  disposeBuildContext,
  garmentSignature,
  hardwareMaterial,
  hexMix,
  latheOverskirt,
  threadMaterial,
  torsoRadiusAt,
  type BottomsInfo,
  type BuildContext,
  type DecorTorsoOptions,
  type GarmentPart,
  type TorsoInfo,
} from './garments-core.ts';
import {
  countGeometry,
  extrudePolygon,
  frontSurfaceZ,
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

function pantsEndY(ctx: BuildContext, kind: 'jeans' | 'trousers' | 'shorts' | 'sportShorts'): number {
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
  const base = frame.ankleY + 0.025;
  if (ratio < 1) return clamp(base + (frame.kneeY + 0.08 - base) * clamp((1 - ratio) / 0.45, 0, 1), base, frame.kneeY + 0.08);
  return clamp(base - Math.min(0.075, (ratio - 1) * 0.18), 0.018, base);
}

function decorateWithToggles(
  ctx: BuildContext,
  info: TorsoInfo,
  overrides: DecorTorsoOptions = {},
): void {
  const { design } = ctx;
  decorateTorso(ctx, info, {
    pattern: true,
    logo: true,
    embroidery: true,
    buttons: design.buttons ? true : false,
    zipper: design.zipper,
    pockets: true,
    belt: design.belt,
    ...overrides,
  });
}

function addFrontPlacket(ctx: BuildContext, info: TorsoInfo, width = 0.03, bottomGap = 0.03, topGap = 0.035): void {
  const top = info.topY - topGap;
  const bottom = info.bottomY + bottomGap;
  if (top <= bottom + 0.05) return;
  const points: THREE.Vector3[] = [];
  for (let i = 0; i <= 6; i++) {
    const y = bottom + (top - bottom) * (i / 6);
    points.push(new THREE.Vector3(0, y, info.frontZAt(y, 0) + 0.014));
  }
  addPart(ctx, info.anchor, ribbonGeometry(points, width, new THREE.Vector3(0, 0, 1), { normalOffset: 0.0015 }), ctx.baseMat, 'detail');
  const trim = threadMaterial(hexMix(ctx.design.color, '#f0e8da', 0.3));
  for (const offset of [-width * 0.46, width * 0.46]) {
    const edge = points.map((point, index) => {
      const t = index / 6;
      const y = bottom + (top - bottom) * t;
      return new THREE.Vector3(offset, y, info.frontZAt(y, offset) + 0.021);
    });
    addCurvePart(ctx, info.anchor, edge, 0.0017, trim, 'trim');
  }
}

function addWeltPocket(
  ctx: BuildContext,
  info: TorsoInfo,
  xCenter: number,
  y: number,
  width = 0.085,
  openingMaterial: THREE.Material = hardwareMaterial('dark'),
): void {
  const points: THREE.Vector3[] = [];
  for (let i = 0; i <= 4; i++) {
    const x = xCenter - width / 2 + (width * i) / 4;
    points.push(new THREE.Vector3(x, y, info.frontZAt(y, x) + 0.013));
  }
  addPart(ctx, info.anchor, ribbonGeometry(points, 0.014, new THREE.Vector3(0, 0, 1), { normalOffset: 0.002 }), openingMaterial, 'detail');
  const stitch = threadMaterial(hexMix(ctx.design.color, '#f1e9dc', 0.3));
  const stitchPoints = points.map((p) => new THREE.Vector3(p.x, p.y - 0.015, info.frontZAt(p.y - 0.015, p.x) + 0.016));
  addCurvePart(ctx, info.anchor, stitchPoints, 0.0018, stitch, 'trim');
}

function addBackVent(ctx: BuildContext, info: TorsoInfo): void {
  const points: THREE.Vector3[] = [];
  const top = Math.min(info.topY - 0.12, ctx.frame.waistY - 0.03);
  const bottom = info.bottomY + 0.015;
  if (top <= bottom + 0.03) return;
  for (let i = 0; i <= 4; i++) {
    const y = bottom + (top - bottom) * (i / 4);
    const r = info.radiusAt(y);
    points.push(new THREE.Vector3(0, y, -(r.rz + 0.005)));
  }
  addCurvePart(ctx, info.anchor, points, 0.0028, threadMaterial(hexMix(ctx.design.color, '#1a1512', 0.42)), 'trim');
}

function addSideStripe(
  ctx: BuildContext,
  info: TorsoInfo,
  material: THREE.Material,
  side: -1 | 1,
): void {
  const points: THREE.Vector3[] = [];
  for (const y of [info.bottomY + 0.02, ctx.frame.waistY, ctx.frame.chestY, frameTop(info)]) {
    if (y <= info.bottomY + 0.005 || y >= info.topY - 0.02) continue;
    const r = info.radiusAt(y);
    points.push(new THREE.Vector3(side * (r.rx + 0.008), y, 0.008));
  }
  addCurvePart(ctx, info.anchor, points, 0.0045, material, 'trim');
}

function frameTop(info: TorsoInfo): number {
  return Math.min(info.topY - 0.014, info.topY - 0.02);
}

function addHoodieKangarooPocket(ctx: BuildContext, info: TorsoInfo): void {
  const topY = Math.min(info.topY - 0.08, Math.max(info.bottomY + 0.17, ctx.frame.waistY + 0.02));
  const bottomY = info.bottomY + 0.015;
  if (topY <= bottomY + 0.06) return;
  const rings: LoftRing[] = [];
  for (const y of [bottomY, (bottomY + topY) / 2, topY]) {
    const r = info.radiusAt(y);
    rings.push({ y, rx: r.rx + 0.012, rz: r.rz + 0.012 });
  }
  const mat = ctx.design.pattern !== 'solid' && ctx.design.patternPlacement === 'all' ? ctx.patternMat : ctx.baseMat;
  addPart(ctx, info.anchor, loftGeometry(rings, { segments: 16, startAngle: -0.78, endAngle: 0.78 }), mat, 'detail');
  const seam = threadMaterial(hexMix(ctx.design.color, '#191411', 0.4));
  for (const side of [-1, 1]) {
    const points: THREE.Vector3[] = [];
    for (let i = 0; i <= 4; i++) {
      const t = i / 4;
      const y = bottomY + (topY - bottomY) * t;
      const x = side * (0.058 + t * 0.03);
      points.push(new THREE.Vector3(x, y, info.frontZAt(y, x) + 0.027));
    }
    addCurvePart(ctx, info.anchor, points, 0.0028, seam, 'trim');
  }
  const hem = info.radiusAt(bottomY);
  addPart(
    ctx,
    info.anchor,
    loftGeometry(
      [
        { y: info.bottomY - 0.01, rx: hem.rx + 0.01, rz: hem.rz + 0.01 },
        { y: info.bottomY + 0.05, rx: hem.rx + 0.016, rz: hem.rz + 0.016 },
      ],
      { segments: 30 },
    ),
    mat,
    'trim',
  );
}

function buildTShirt(ctx: BuildContext): void {
  const { frame } = ctx;
  const bottomY = hemBaseline(ctx, frame.pelvisY - 0.035, 0.48);
  const info = addTorso(ctx, { bottomY });
  addSleeves(ctx);
  decorateWithToggles(ctx, info);
}

function buildPolo(ctx: BuildContext): void {
  const { frame } = ctx;
  const bottomY = hemBaseline(ctx, frame.pelvisY - 0.035, 0.48);
  const info = addTorso(ctx, { bottomY });
  addSleeves(ctx);
  addFrontPlacket(ctx, info, 0.034, 0.04, 0.03);
  decorateWithToggles(ctx, info, {
    buttons: ctx.design.buttons ? true : false,
    buttonCount: 3,
  });
}

function buildFormalShirt(ctx: BuildContext): void {
  const { frame, design } = ctx;
  const bottomY = hemBaseline(ctx, frame.pelvisY - 0.025, 0.4);
  const info = addTorso(ctx, { bottomY, extraEase: 0.004 });
  addSleeves(ctx);
  addFrontPlacket(ctx, info, 0.032, 0.025, 0.03);
  const yokePoints: THREE.Vector3[] = [];
  for (let i = 0; i <= 8; i++) {
    const theta = Math.PI - 1.15 + (2.3 * i) / 8;
    const y = frame.shoulderY - 0.085;
    const r = info.radiusAt(y);
    yokePoints.push(new THREE.Vector3(Math.sin(theta) * (r.rx + 0.006), y, Math.cos(theta) * (r.rz + 0.006)));
  }
  addCurvePart(ctx, info.anchor, yokePoints, 0.0022, threadMaterial(hexMix(design.color, '#1d1814', 0.35)), 'trim');
  decorateWithToggles(ctx, info, {
    buttons: design.buttons ? true : false,
    buttonCount: 5,
  });
}

function buildJeans(ctx: BuildContext): void {
  addBottoms(ctx, { kind: 'jeans', endY: pantsEndY(ctx, 'jeans') });
}

function buildTrousers(ctx: BuildContext): void {
  addBottoms(ctx, { kind: 'trousers', endY: pantsEndY(ctx, 'trousers') });
}

function buildShorts(ctx: BuildContext): void {
  addBottoms(ctx, { kind: 'shorts', endY: pantsEndY(ctx, 'shorts') });
}

function buildHoodie(ctx: BuildContext): void {
  const { frame } = ctx;
  const bottomY = hemBaseline(ctx, frame.pelvisY - 0.04, 0.46);
  const info = addTorso(ctx, { bottomY, extraEase: 0.014 });
  addSleeves(ctx);
  addHoodieKangarooPocket(ctx, info);
  decorateWithToggles(ctx, info, {
    pockets: true,
    belt: ctx.design.belt,
  });
}

function buildJacket(ctx: BuildContext): void {
  const { frame, design } = ctx;
  const bottomY = hemBaseline(ctx, frame.waistY + 0.03, 0.44);
  const info = addTorso(ctx, { bottomY, extraEase: 0.018, flareBelowHip: 0.05 });
  addSleeves(ctx);
  addFrontPlacket(ctx, info, 0.03, 0.025, 0.035);
  const hemR = info.radiusAt(info.bottomY + 0.02);
  addPart(
    ctx,
    info.anchor,
    loftGeometry(
      [
        { y: info.bottomY - 0.008, rx: hemR.rx + 0.012, rz: hemR.rz + 0.012 },
        { y: info.bottomY + 0.052, rx: hemR.rx + 0.017, rz: hemR.rz + 0.017 },
      ],
      { segments: 30 },
    ),
    ctx.baseMat,
    'trim',
  );
  for (const side of [-1, 1]) {
    addWeltPocket(ctx, info, side * 0.07, Math.min(info.topY - 0.09, frame.chestY + 0.015), 0.072);
  }
  decorateWithToggles(ctx, info, { pockets: true });
}

function buildBlazer(ctx: BuildContext): void {
  const { frame, design } = ctx;
  const bottomY = hemBaseline(ctx, frame.pelvisY - 0.015, 0.42);
  const info = addTorso(ctx, { bottomY, extraEase: 0.02, flareBelowHip: 0.07 });
  addSleeves(ctx);
  for (const side of [-1, 1]) {
    const dartPoints: THREE.Vector3[] = [];
    for (let i = 0; i <= 4; i++) {
      const t = i / 4;
      const y = frame.waistY + 0.04 + t * (frame.chestY - frame.waistY - 0.04);
      const x = side * (0.058 - t * 0.006);
      dartPoints.push(new THREE.Vector3(x, y, info.frontZAt(y, x) + 0.011));
    }
    addCurvePart(ctx, info.anchor, dartPoints, 0.0022, threadMaterial(hexMix(design.color, '#18130f', 0.45)), 'trim');
    addWeltPocket(ctx, info, side * 0.08, Math.min(bottomY + 0.13, frame.pelvisY - 0.02), 0.095);
  }
  addBackVent(ctx, info);
  decorateWithToggles(ctx, info, {
    pattern: true,
    logo: true,
    embroidery: true,
    buttons: design.buttons ? true : false,
    buttonCount: 2,
    zipper: design.zipper,
    pockets: true,
    belt: design.belt,
  });
}

function buildSuit(ctx: BuildContext): void {
  buildBlazer(ctx);
  addBottoms(ctx, { kind: 'trousers', endY: pantsEndY(ctx, 'trousers') });
}

function buildCoat(ctx: BuildContext): void {
  const { frame, design } = ctx;
  const bottomY = hemBaseline(ctx, frame.kneeY - 0.13, 0.42);
  const info = addTorso(ctx, { bottomY, extraEase: 0.028, flareBelowHip: 0.36 });
  addSleeves(ctx);
  const overlap: THREE.Vector3[] = [];
  for (let i = 0; i <= 7; i++) {
    const t = i / 7;
    const y = info.topY - 0.045 - t * (info.topY - 0.045 - (bottomY + 0.025));
    const x = 0.07 * (1 - t) + 0.008;
    overlap.push(new THREE.Vector3(x, y, info.frontZAt(y, x) + 0.014));
  }
  addCurvePart(ctx, info.anchor, overlap, 0.0032, threadMaterial(hexMix(design.color, '#1a1411', 0.45)), 'trim');
  const backTop = frame.waistY - 0.05;
  const backPoints: THREE.Vector3[] = [];
  for (let i = 0; i <= 4; i++) {
    const y = bottomY + 0.015 + ((backTop - bottomY) * i) / 4;
    const r = info.radiusAt(y);
    backPoints.push(new THREE.Vector3(0, y, -(r.rz + 0.006)));
  }
  addCurvePart(ctx, info.anchor, backPoints, 0.0028, threadMaterial(hexMix(design.color, '#1a1411', 0.4)), 'trim');
  for (const side of [-1, 1]) {
    addWeltPocket(ctx, info, side * 0.085, Math.min(frame.pelvisY + 0.02, bottomY + 0.24), 0.1);
  }
  decorateWithToggles(ctx, info, {
    buttons: design.buttons ? 'double' : false,
    buttonCount: 4,
    pockets: true,
    belt: design.belt,
  });
}

function buildDress(ctx: BuildContext): void {
  const { frame, design } = ctx;
  const bodice = addTorso(ctx, {
    bottomY: frame.waistY - 0.005,
    extraEase: 0.004,
    flareBelowHip: 0,
  });
  addSleeves(ctx);
  decorateTorso(ctx, bodice, {
    pattern: true,
    logo: true,
    embroidery: false,
    buttons: false,
    zipper: false,
    pockets: false,
    belt: false,
    skipPatternHem: true,
    skipLogoHem: true,
  });
  const skirtBottom = clamp(hemBaseline(ctx, 0.29, 0.45), 0.035, frame.kneeY + 0.12);
  const flare = design.fit === 'relaxed' ? 1.85 : design.fit === 'slim' ? 1.28 : 1.58;
  addSkirt(ctx, {
    topY: frame.waistY - 0.005,
    bottomY: skirtBottom,
    flare,
    folds: design.fit === 'relaxed' ? 0.035 : 0.024,
    foldCount: 18,
    waistband: true,
  });
}

function buildSkirtOnly(ctx: BuildContext): void {
  const { frame, design } = ctx;
  const bottomY = clamp(hemBaseline(ctx, 0.28, 0.45), 0.035, frame.pelvisY + 0.03);
  const flare = design.fit === 'relaxed' ? 1.66 : design.fit === 'slim' ? 1.04 : 1.42;
  addSkirt(ctx, {
    bottomY,
    flare,
    folds: design.fit === 'slim' ? 0.012 : 0.026,
    foldCount: 16,
  });
}

function buildSaree(ctx: BuildContext): void {
  const { frame, design } = ctx;
  const bottomY = clamp(0.045 - (design.garmentLength - 1) * 0.15, 0.03, 0.17);
  const blouse = addTorso(ctx, {
    bottomY: frame.waistY - 0.01,
    extraEase: 0.002,
    flareBelowHip: 0,
  });
  addSleeves(ctx);
  decorateTorso(ctx, blouse, {
    pattern: true,
    logo: true,
    embroidery: true,
    buttons: design.buttons,
    zipper: false,
    pockets: false,
    belt: false,
    skipPatternHem: true,
    skipLogoHem: true,
  });
  const skirt = addSkirt(ctx, {
    topY: frame.waistY - 0.018,
    bottomY,
    flare: design.fit === 'relaxed' ? 1.3 : 1.17,
    folds: 0.078,
    foldCount: 26,
    waistband: true,
    segments: 46,
  });
  const hemR = skirt.radiusAt(bottomY + 0.03);
  addThinBorderBand(ctx, 'pelvis', bottomY + 0.035, hemR.rx, hemR.rz, 0.04, 0.078, 26, hardwareMaterial('gold'));
  addThinBorderBand(ctx, 'pelvis', bottomY + 0.082, skirt.radiusAt(bottomY + 0.082).rx, skirt.radiusAt(bottomY + 0.082).rz, 0.018, 0.078, 26, hardwareMaterial('gold'));
  const frontPath: THREE.Vector3[] = [
    new THREE.Vector3(frame.shoulderHalf * 0.55, frame.shoulderY + 0.02, frame.chestZ * 0.5),
    new THREE.Vector3(0.115, frame.chestY + 0.02, blouse.frontZAt(frame.chestY, 0.115) + 0.05),
    new THREE.Vector3(0.03, frame.waistY + 0.02, blouse.frontZAt(frame.waistY, 0.03) + 0.06),
    new THREE.Vector3(-0.105, frame.pelvisY, skirt.frontZAt(frame.pelvisY, -0.105) + 0.055),
    new THREE.Vector3(-0.185, frame.hipJointY - 0.065, skirt.frontZAt(frame.hipJointY - 0.065, -0.185) + 0.055),
  ];
  addDrapedRibbon(ctx, 'chest', frontPath, 0.165, new THREE.Vector3(0, 0, 1), {
    material: ctx.patternMat,
    border: true,
    borderWidth: 0.017,
  });
  const pleatPath = frontPath.map((point, index) => new THREE.Vector3(point.x - 0.055, point.y, point.z + 0.026 + index * 0.002));
  addDrapedRibbon(ctx, 'chest', pleatPath, 0.052, new THREE.Vector3(0, 0, 1), {
    material: ctx.patternMat,
    border: false,
  });
  const backPath: THREE.Vector3[] = [
    new THREE.Vector3(frame.shoulderHalf * 0.55, frame.shoulderY + 0.02, -frame.chestZ * 0.55),
    new THREE.Vector3(0.12, frame.chestY, -(blouse.frontZAt(frame.chestY, 0) + 0.035)),
    new THREE.Vector3(0.03, frame.waistY + 0.02, -(blouse.frontZAt(frame.waistY, 0) + 0.045)),
    new THREE.Vector3(-0.09, frame.pelvisY, -(skirt.frontZAt(frame.pelvisY, 0) + 0.035)),
    new THREE.Vector3(-0.16, frame.hipJointY - 0.035, -(skirt.frontZAt(frame.hipJointY - 0.035, 0.16) + 0.035)),
  ];
  addDrapedRibbon(ctx, 'chest', backPath, 0.25, new THREE.Vector3(0, 0, -1), {
    material: ctx.patternMat,
    border: true,
    borderWidth: 0.018,
  });
}

function buildKurta(ctx: BuildContext): void {
  const { frame, design } = ctx;
  const upperBottom = frame.pelvisY - 0.01;
  const bottomY = clamp(
    hemBaseline(ctx, frame.kneeY + 0.06, 0.55),
    frame.ankleY + 0.025,
    frame.hipJointY - 0.02,
  );
  const upper = addTorso(ctx, {
    bottomY: upperBottom,
    extraEase: 0.008,
    flareBelowHip: 0,
  });
  addSleeves(ctx);
  addFrontPlacket(ctx, upper, 0.03, -0.015, 0.03);
  decorateWithToggles(ctx, upper, {
    pattern: true,
    logo: true,
    embroidery: false,
    buttons: design.buttons,
    buttonCount: 4,
    zipper: false,
    pockets: false,
    belt: design.belt,
    skipPatternHem: true,
    skipLogoHem: true,
  });

  const panelTop = frame.pelvisY + 0.02;
  const panelEase = ctx.ease + 0.012;
  const flareAmount = design.fit === 'relaxed' ? 0.2 : design.fit === 'slim' ? 0.04 : 0.1;
  const panelRadius = (y: number): { rx: number; rz: number } => {
    const anchorY = Math.min(y, frame.pelvisY);
    const base = torsoRadiusAt(frame, anchorY, panelEase, 0);
    const t = clamp((panelTop - y) / Math.max(0.01, panelTop - bottomY), 0, 1);
    const flare = 1 + flareAmount * t;
    return { rx: base.rx * flare, rz: base.rz * flare };
  };
  const levels = [bottomY, bottomY + (panelTop - bottomY) * 0.35, bottomY + (panelTop - bottomY) * 0.7, panelTop];
  const lowerMat = design.pattern !== 'solid' && design.patternPlacement === 'all' ? ctx.patternMat : ctx.baseMat;
  const gap = 0.065;
  const rings: LoftRing[] = levels.map((y, index) => {
    const r = panelRadius(y);
    return { y, rx: r.rx, rz: r.rz, fold: index === 0 ? 0.012 : 0 };
  });
  for (const half of ['front', 'back'] as const) {
    const start = half === 'front' ? -Math.PI / 2 + gap : Math.PI / 2 + gap;
    const end = half === 'front' ? Math.PI / 2 - gap : Math.PI * 1.5 - gap;
    addPart(ctx, 'pelvis', loftGeometry(rings, { segments: 26, startAngle: start, endAngle: end }), lowerMat, 'skirt');
  }
  if (design.pattern !== 'solid' && design.patternPlacement === 'hem') {
    const hemTop = Math.min(panelTop - 0.03, bottomY + 0.15);
    const hemRings: LoftRing[] = [bottomY + 0.006, (bottomY + hemTop) / 2, hemTop].map((y) => {
      const r = panelRadius(y);
      return { y, rx: r.rx + 0.007, rz: r.rz + 0.007 };
    });
    for (const half of ['front', 'back'] as const) {
      const start = half === 'front' ? -Math.PI / 2 + gap + 0.03 : Math.PI / 2 + gap + 0.03;
      const end = half === 'front' ? Math.PI / 2 - gap - 0.03 : Math.PI * 1.5 - gap - 0.03;
      addPart(ctx, 'pelvis', loftGeometry(hemRings, { segments: 24, startAngle: start, endAngle: end }), ctx.patternMat, 'body');
    }
  }
  const edgeMat = threadMaterial(design.patternAccent);
  for (const theta of [-Math.PI / 2 + gap, Math.PI / 2 - gap, Math.PI / 2 + gap, Math.PI * 1.5 - gap]) {
    const points: THREE.Vector3[] = [];
    for (const y of [bottomY + 0.01, (bottomY + panelTop) / 2, panelTop - 0.02]) {
      const r = panelRadius(y);
      points.push(new THREE.Vector3(Math.sin(theta) * (r.rx + 0.004), y, Math.cos(theta) * (r.rz + 0.004)));
    }
    addCurvePart(ctx, 'pelvis', points, 0.0036, edgeMat, 'trim');
  }
  const bottomR = panelRadius(bottomY + 0.012);
  addCurvePart(
    ctx,
    'pelvis',
    [
      ...Array.from({ length: 13 }, (_, i) => {
        const theta = -Math.PI / 2 + gap + 0.02 + ((Math.PI - 2 * gap - 0.04) * i) / 12;
        return new THREE.Vector3(Math.sin(theta) * (bottomR.rx + 0.007), bottomY + 0.012, Math.cos(theta) * (bottomR.rz + 0.007));
      }),
    ],
    0.0028,
    edgeMat,
    'trim',
  );
  addCurvePart(
    ctx,
    'pelvis',
    Array.from({ length: 13 }, (_, i) => {
      const theta = Math.PI / 2 + gap + 0.02 + ((Math.PI - 2 * gap - 0.04) * i) / 12;
      return new THREE.Vector3(Math.sin(theta) * (bottomR.rx + 0.007), bottomY + 0.012, Math.cos(theta) * (bottomR.rz + 0.007));
    }),
    0.0028,
    edgeMat,
    'trim',
  );

  if (design.pockets > 0) {
    const pocketY = clamp(frame.pelvisY - 0.075, bottomY + 0.1, panelTop - 0.13);
    for (const side of [-1, 1]) {
      if (design.pockets === 1 && side > 0) continue;
      const theta = side * 0.58;
      const pocketRings: LoftRing[] = [];
      for (const dy of [-0.045, 0.045]) {
        const r = panelRadius(pocketY + dy);
        pocketRings.push({ y: pocketY + dy, rx: r.rx + 0.012, rz: r.rz + 0.012 });
      }
      addPart(ctx, 'pelvis', loftGeometry(pocketRings, { segments: 8, startAngle: theta - 0.22, endAngle: theta + 0.22 }), ctx.baseMat, 'detail');
    }
  }
  if (design.embroidery > 0) {
    const r = panelRadius(bottomY + 0.04);
    addEmbroideryBand(ctx, 'pelvis', bottomY + 0.04, r.rx, r.rz, design.embroidery, -1.15, 1.15);
  }
  if (design.logo && (design.logoPlacement === 'hem' || design.logoPlacement === 'all')) {
    const y0 = bottomY + 0.02;
    const y1 = Math.min(panelTop - 0.04, bottomY + 0.085);
    const r0 = panelRadius(y0);
    const r1 = panelRadius(y1);
    addPart(
      ctx,
      'pelvis',
      loftGeometry(
        [{ y: y0, rx: r0.rx + 0.013, rz: r0.rz + 0.013 }, { y: y1, rx: r1.rx + 0.013, rz: r1.rz + 0.013 }],
        { segments: 10, startAngle: -0.34, endAngle: 0.34 },
      ),
      logoMaterial(design.logo, design.logoColor),
      'logo',
    );
  }
}

function buildLehenga(ctx: BuildContext): void {
  const { frame, design } = ctx;
  const bottomY = clamp(0.04 - (design.garmentLength - 1) * 0.14, 0.028, 0.14);
  const choli = addTorso(ctx, {
    bottomY: frame.chestY - 0.065,
    extraEase: 0.002,
    flareBelowHip: 0,
  });
  addSleeves(ctx);
  decorateTorso(ctx, choli, {
    pattern: true,
    logo: true,
    embroidery: true,
    buttons: design.buttons,
    buttonCount: 2,
    zipper: design.zipper,
    pockets: false,
    belt: false,
    skipPatternHem: true,
    skipLogoHem: true,
  });
  const skirt = addSkirt(ctx, {
    topY: frame.waistY - 0.015,
    bottomY,
    flare: design.fit === 'relaxed' ? 2.55 : 2.32,
    folds: 0.068,
    foldCount: 28,
    waistband: true,
    segments: 48,
  });
  const hemR = skirt.radiusAt(bottomY + 0.03);
  addThinBorderBand(ctx, 'pelvis', bottomY + 0.036, hemR.rx, hemR.rz, 0.048, 0.068, 28, hardwareMaterial('gold'));
  addThinBorderBand(ctx, 'pelvis', bottomY + 0.095, skirt.radiusAt(bottomY + 0.095).rx, skirt.radiusAt(bottomY + 0.095).rz, 0.022, 0.068, 28, hardwareMaterial('gold'));
  const overskirtBottom = clamp(bottomY + 0.24, bottomY + 0.12, frame.waistY - 0.03);
  const profile: Array<{ r: number; y: number }> = [];
  const profileLevels = [overskirtBottom, bottomY + (frame.waistY - bottomY) * 0.6, frame.waistY - 0.02];
  for (const y of profileLevels.filter((v, i, arr) => arr.indexOf(v) === i).sort((a, b) => a - b)) {
    const t = clamp((frame.pelvisY + 0.04 - y) / Math.max(0.02, frame.pelvisY + 0.04 - overskirtBottom), 0, 1);
    profile.push({ r: skirt.radiusAt(y).rx * (1.02 + 0.065 * t), y });
  }
  latheOverskirt(ctx, 'pelvis', profile, ctx.patternMat, frame.hipZ / frame.hipHalfX, 'skirt');
  addThinBorderBand(ctx, 'pelvis', overskirtBottom + 0.012, skirt.radiusAt(overskirtBottom + 0.012).rx * 1.085, skirt.radiusAt(overskirtBottom + 0.012).rz * 1.085, 0.03, 0.068, 28, hardwareMaterial('gold'));
  const frontPath: THREE.Vector3[] = [
    new THREE.Vector3(frame.shoulderHalf * 0.5, frame.shoulderY + 0.015, frame.chestZ * 0.4),
    new THREE.Vector3(0.12, frame.chestY, choli.frontZAt(frame.chestY, 0.12) + 0.045),
    new THREE.Vector3(0.07, frame.waistY + 0.015, skirt.frontZAt(frame.waistY, 0.07) + 0.06),
    new THREE.Vector3(-0.05, frame.pelvisY - 0.02, skirt.frontZAt(frame.pelvisY - 0.02, -0.05) + 0.065),
    new THREE.Vector3(-0.15, frame.hipJointY - 0.05, skirt.frontZAt(frame.hipJointY - 0.05, -0.15) + 0.065),
  ];
  addDrapedRibbon(ctx, 'chest', frontPath, 0.15, new THREE.Vector3(0, 0, 1), {
    material: ctx.patternMat,
    border: true,
    borderWidth: 0.014,
  });
  const backPath: THREE.Vector3[] = [
    new THREE.Vector3(frame.shoulderHalf * 0.45, frame.shoulderY + 0.02, -frame.chestZ * 0.55),
    new THREE.Vector3(0.1, frame.chestY, -(choli.frontZAt(frame.chestY, 0) + 0.035)),
    new THREE.Vector3(0.04, frame.waistY + 0.01, -(skirt.frontZAt(frame.waistY, 0) + 0.04)),
    new THREE.Vector3(-0.06, frame.pelvisY - 0.01, -(skirt.frontZAt(frame.pelvisY, 0) + 0.04)),
    new THREE.Vector3(-0.13, frame.hipJointY - 0.03, -(skirt.frontZAt(frame.hipJointY, 0) + 0.04)),
  ];
  addDrapedRibbon(ctx, 'chest', backPath, 0.18, new THREE.Vector3(0, 0, -1), {
    material: ctx.patternMat,
    border: true,
    borderWidth: 0.015,
  });
}

function buildWedding(ctx: BuildContext): void {
  const { frame, design } = ctx;
  const bodice = addTorso(ctx, {
    bottomY: frame.waistY - 0.005,
    extraEase: 0.008,
    flareBelowHip: 0,
  });
  addSleeves(ctx);
  decorateTorso(ctx, bodice, {
    pattern: true,
    logo: true,
    embroidery: true,
    buttons: design.buttons,
    buttonCount: 3,
    zipper: design.zipper,
    pockets: false,
    belt: false,
    skipPatternHem: true,
    skipLogoHem: true,
  });
  const bottomY = clamp(0.03 - (design.garmentLength - 1) * 0.06, 0.022, 0.11);
  const skirt = addSkirt(ctx, {
    topY: frame.waistY - 0.005,
    bottomY,
    flare: design.fit === 'relaxed' ? 3.08 : 2.82,
    folds: 0.055,
    foldCount: 32,
    waistband: true,
    segments: 54,
    backExtend: 0.48,
  });
  const hemR = skirt.radiusAt(bottomY + 0.035);
  addThinBorderBand(ctx, 'pelvis', bottomY + 0.04, hemR.rx, hemR.rz, 0.055, 0.055, 32, hardwareMaterial('gold'));
  addThinBorderBand(ctx, 'pelvis', bottomY + 0.11, skirt.radiusAt(bottomY + 0.11).rx, skirt.radiusAt(bottomY + 0.11).rz, 0.026, 0.055, 32, hardwareMaterial('gold'));
  const overskirtBottom = clamp(bottomY + 0.23, bottomY + 0.08, frame.kneeY);
  const profile: Array<{ r: number; y: number }> = [];
  for (const y of [overskirtBottom, bottomY + (frame.waistY - bottomY) * 0.55, frame.waistY - 0.03]) {
    const t = clamp((frame.pelvisY + 0.04 - y) / Math.max(0.02, frame.pelvisY + 0.04 - overskirtBottom), 0, 1);
    profile.push({ r: skirt.radiusAt(y).rx * (1.015 + 0.05 * t), y });
  }
  latheOverskirt(ctx, 'pelvis', profile, ctx.patternMat, frame.hipZ / frame.hipHalfX, 'skirt');
  addThinBorderBand(ctx, 'pelvis', overskirtBottom + 0.016, skirt.radiusAt(overskirtBottom + 0.016).rx * 1.075, skirt.radiusAt(overskirtBottom + 0.016).rz * 1.075, 0.03, 0.055, 32, hardwareMaterial('gold'));
  const veilPath: THREE.Vector3[] = [
    new THREE.Vector3(0, frame.headY + 0.08, -frame.headRadiusZ - 0.02),
    new THREE.Vector3(0, frame.shoulderY - 0.015, -(frame.chestZ + 0.09)),
    new THREE.Vector3(0, frame.chestY - 0.06, -(frame.chestZ + 0.15)),
    new THREE.Vector3(0, frame.waistY + 0.06, -(frame.hipZ + 0.17)),
  ];
  addDrapedRibbon(ctx, 'chest', veilPath, 0.42, new THREE.Vector3(0, 0, -1), {
    material: ctx.patternMat,
    border: true,
    borderWidth: 0.014,
    label: 'drape',
  });
  const waistR = bodice.radiusAt(frame.waistY - 0.01);
  addBeltBand(ctx, 'chest', frame.waistY - 0.01, { rx: waistR.rx, rz: waistR.rz }, bodice);
}

function buildSportswear(ctx: BuildContext): void {
  const { frame, design } = ctx;
  const topBottom = Math.min(
    frame.shoulderY - 0.2,
    Math.max(frame.chestY - 0.05, frame.waistY + 0.05 - (design.garmentLength - 1) * 0.22),
  );
  const top = addTorso(ctx, {
    bottomY: topBottom,
    extraEase: 0.006,
    flareBelowHip: 0,
  });
  addSleeves(ctx);
  const stripeMat = threadMaterial(design.patternColor);
  addSideStripe(ctx, top, stripeMat, -1);
  addSideStripe(ctx, top, stripeMat, 1);
  const bandR = top.radiusAt(topBottom + 0.012);
  addPart(
    ctx,
    top.anchor,
    loftGeometry(
      [
        { y: topBottom - 0.006, rx: bandR.rx + 0.008, rz: bandR.rz + 0.008 },
        { y: topBottom + 0.038, rx: bandR.rx + 0.011, rz: bandR.rz + 0.011 },
      ],
      { segments: 30 },
    ),
    ctx.baseMat,
    'trim',
  );
  decorateTorso(ctx, top, {
    pattern: true,
    logo: true,
    embroidery: true,
    buttons: design.buttons,
    zipper: design.zipper,
    pockets: true,
    belt: false,
    skipLogoHem: true,
  });
  addBottoms(ctx, { kind: 'sportShorts', endY: pantsEndY(ctx, 'sportShorts') });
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

/**
 * Attaches built garment parts to a character's rest-pose joints.
 * Each geometry was generated in character-root space; offsetting by the
 * joint's rest position turns that joint into the rotation pivot.
 */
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
    const geometry = part.object instanceof THREE.Mesh
      ? part.object.geometry
      : part.object instanceof THREE.InstancedMesh ? part.object.geometry : null;
    if (!geometry) continue;
    if (!geometry.boundingBox) geometry.computeBoundingBox();
    if (geometry.boundingBox) box.union(geometry.boundingBox.clone().applyMatrix4(part.object.matrixWorld));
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
