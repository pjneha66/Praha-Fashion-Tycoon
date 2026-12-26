import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { addLeafTranslucency, lowPowerRendering } from './effects.ts';
import { addClothWave, addWindSway } from './fx-nature.ts';
import {
  clampNum,
  fbm2,
  getBannerTexture,
  getBarkTextures,
  getBlossomCardTexture,
  getGrassCardTexture,
  getIvyCardTexture,
  getKoiTexture,
  getLanternPaperTextures,
  getRoofTileTextureSet,
  getRockTextureSet,
  getWoodTextureSet,
  hash3,
  ridged2,
  seededRandom,
  valueNoise2,
} from './procedural.ts';

// ---------------------------------------------------------------------------
// Shared procedural materials for the palace garden (lazy module singletons)
// ---------------------------------------------------------------------------

let roofMaterialCache: THREE.MeshStandardMaterial | null = null;

export function getRoofMaterial(): THREE.MeshStandardMaterial {
  if (roofMaterialCache) return roofMaterialCache;
  const tiles = getRoofTileTextureSet();
  const material = new THREE.MeshStandardMaterial({
    map: tiles.map ?? undefined,
    normalMap: tiles.normalMap ?? undefined,
    roughnessMap: tiles.roughnessMap ?? undefined,
    color: '#b9c8c2',
    roughness: 0.48,
    metalness: 0.22,
    side: THREE.DoubleSide,
    envMapIntensity: 0.85,
  });
  material.name = 'palace-glazed-roof-tiles';
  roofMaterialCache = material;
  return material;
}

let woodMaterialCache: THREE.MeshStandardMaterial | null = null;

export function getWoodMaterial(): THREE.MeshStandardMaterial {
  if (woodMaterialCache) return woodMaterialCache;
  const wood = getWoodTextureSet();
  const material = new THREE.MeshStandardMaterial({
    map: wood.map ?? undefined,
    normalMap: wood.normalMap ?? undefined,
    roughnessMap: wood.roughnessMap ?? undefined,
    color: '#d0a67c',
    roughness: 0.6,
    metalness: 0.04,
    envMapIntensity: 0.5,
  });
  material.name = 'palace-carved-wood';
  woodMaterialCache = material;
  return material;
}

let barkMaterialCache: THREE.MeshStandardMaterial | null = null;

export function getBarkMaterial(): THREE.MeshStandardMaterial {
  if (barkMaterialCache) return barkMaterialCache;
  const bark = getBarkTextures();
  const material = new THREE.MeshStandardMaterial({
    map: bark.map,
    normalMap: bark.normalMap,
    normalScale: new THREE.Vector2(1.1, 1.1),
    color: '#b99c86',
    roughness: 0.88,
    metalness: 0.02,
    envMapIntensity: 0.45,
  });
  material.name = 'garden-blossom-bark';
  barkMaterialCache = material;
  return material;
}

let blossomMaterialCache: THREE.MeshPhysicalMaterial | null = null;

export function getBlossomMaterial(): THREE.MeshPhysicalMaterial {
  if (blossomMaterialCache) return blossomMaterialCache;
  const map = getBlossomCardTexture();
  const material = new THREE.MeshPhysicalMaterial({
    map: map ?? undefined,
    color: '#ffffff',
    roughness: 0.62,
    metalness: 0,
    sheen: 0.4,
    sheenColor: new THREE.Color('#ffd4de'),
    sheenRoughness: 0.6,
    side: THREE.DoubleSide,
    alphaTest: 0.38,
    envMapIntensity: 0.65,
  });
  material.name = 'garden-blossom-cards';
  addLeafTranslucency(material, { color: '#ffd0dc', strength: 0.55, lightDirection: new THREE.Vector3(0.3, 0.5, -0.8) });
  addWindSway(material, { strength: 0.05, speed: 1.35, heightWeight: 1 });
  blossomMaterialCache = material;
  return material;
}

let ivyMaterialCache: THREE.MeshStandardMaterial | null = null;

export function getIvyMaterial(): THREE.MeshStandardMaterial {
  if (ivyMaterialCache) return ivyMaterialCache;
  const ivy = getIvyCardTexture();
  const material = new THREE.MeshStandardMaterial({
    map: ivy?.map ?? undefined,
    alphaTest: 0.36,
    side: THREE.DoubleSide,
    roughness: 0.72,
    metalness: 0.02,
    color: '#cfe0c2',
    envMapIntensity: 0.5,
  });
  material.name = 'garden-hanging-ivy';
  addLeafTranslucency(material, { color: '#a4d070', strength: 0.75, lightDirection: new THREE.Vector3(0.3, 0.5, -0.8) });
  addWindSway(material, { strength: 0.045, speed: 1.15, anchorTop: true });
  ivyMaterialCache = material;
  return material;
}

let grassMaterialCache: THREE.MeshStandardMaterial | null = null;

export function getGardenGrassMaterial(): THREE.MeshStandardMaterial {
  if (grassMaterialCache) return grassMaterialCache;
  const grass = getGrassCardTexture();
  const material = new THREE.MeshStandardMaterial({
    map: grass?.map ?? undefined,
    alphaTest: 0.42,
    side: THREE.DoubleSide,
    roughness: 0.86,
    metalness: 0.02,
    color: '#d5e2bf',
    envMapIntensity: 0.45,
  });
  material.name = 'garden-grass-tufts';
  addLeafTranslucency(material, { color: '#a6d067', strength: 0.7, lightDirection: new THREE.Vector3(0.3, 0.5, -0.8) });
  addWindSway(material, { strength: 0.055, speed: 1.5 });
  grassMaterialCache = material;
  return material;
}

let paperMaterialCache: THREE.MeshStandardMaterial | null = null;

export function getLanternPaperMaterial(): THREE.MeshStandardMaterial {
  if (paperMaterialCache) return paperMaterialCache;
  const paper = getLanternPaperTextures();
  const material = new THREE.MeshStandardMaterial({
    map: paper?.map ?? undefined,
    emissive: new THREE.Color('#ffb35a'),
    emissiveMap: paper?.emissiveMap ?? undefined,
    emissiveIntensity: 1.4,
    color: '#ffe9cb',
    roughness: 0.6,
    metalness: 0.0,
    side: THREE.DoubleSide,
    envMapIntensity: 0.35,
  });
  material.name = 'lantern-translucent-paper';
  paperMaterialCache = material;
  return material;
}

let bannerMaterialCache: THREE.MeshStandardMaterial | null = null;

export function getBannerMaterial(): THREE.MeshStandardMaterial {
  if (bannerMaterialCache) return bannerMaterialCache;
  const banner = getBannerTexture();
  const material = new THREE.MeshStandardMaterial({
    map: banner ?? undefined,
    roughness: 0.82,
    metalness: 0.02,
    side: THREE.DoubleSide,
    envMapIntensity: 0.45,
  });
  material.name = 'garden-cloth-banners';
  addClothWave(material, { strength: 0.14, speed: 2.05, hang: true });
  bannerMaterialCache = material;
  return material;
}

let rockMaterialCache: THREE.MeshStandardMaterial | null = null;

export function getCliffRockMaterial(): THREE.MeshStandardMaterial {
  if (rockMaterialCache) return rockMaterialCache;
  const rock = getRockTextureSet();
  const material = new THREE.MeshStandardMaterial({
    map: rock.map ?? undefined,
    normalMap: rock.normalMap ?? undefined,
    normalScale: new THREE.Vector2(1.35, 1.35),
    roughnessMap: rock.roughnessMap ?? undefined,
    roughness: 0.94,
    metalness: 0.02,
    displacementMap: rock.displacementMap ?? undefined,
    displacementScale: 0.42,
    displacementBias: -0.08,
    color: '#a08e82',
    envMapIntensity: 0.35,
  });
  material.name = 'cliff-sdf-cracked-rock';
  rockMaterialCache = material;
  return material;
}

// ---------------------------------------------------------------------------
// Geometry utilities
// ---------------------------------------------------------------------------

class PartBin {
  private readonly geos: THREE.BufferGeometry[] = [];

  add(geometry: THREE.BufferGeometry, position: THREE.Vector3, rotation?: THREE.Euler, scale?: THREE.Vector3): void {
    const matrix = new THREE.Matrix4().compose(
      position,
      rotation ? new THREE.Quaternion().setFromEuler(rotation) : new THREE.Quaternion(),
      scale ?? new THREE.Vector3(1, 1, 1),
    );
    const transformed = geometry.clone();
    transformed.applyMatrix4(matrix);
    this.geos.push(transformed);
  }

  addMatrix(geometry: THREE.BufferGeometry, matrix: THREE.Matrix4): void {
    const transformed = geometry.clone();
    transformed.applyMatrix4(matrix);
    this.geos.push(transformed);
  }

  merge(): THREE.BufferGeometry | null {
    if (!this.geos.length) return null;
    const merged = mergeGeometries(this.geos, false);
    for (const geo of this.geos) geo.dispose();
    this.geos.length = 0;
    return merged;
  }
}

function mergeAll(geos: THREE.BufferGeometry[]): THREE.BufferGeometry | null {
  if (!geos.length) return null;
  const merged = mergeGeometries(geos, false);
  for (const geo of geos) geo.dispose();
  return merged;
}

function createRoofSlabGeometry(length: number, depth: number, rise: number, lift: number): THREE.BufferGeometry {
  const segX = Math.max(6, Math.round(length * 2.2));
  const segZ = 10;
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];
  for (let iz = 0; iz <= segZ; iz++) {
    const v = iz / segZ;
    const z = (0.5 - v) * depth;
    const t = 1 - Math.abs(z) / (depth * 0.5);
    const yBase = rise * Math.pow(Math.max(t, 0), 0.68);
    for (let ix = 0; ix <= segX; ix++) {
      const u = ix / segX;
      const x = (u - 0.5) * length;
      const corner = Math.pow(Math.abs(u - 0.5) * 2, 3.0);
      const y = yBase + lift * corner * Math.pow(1 - t, 1.6);
      positions.push(x, y, z);
      uvs.push(u * length * 0.55, (1 - v) * depth * 1.9);
    }
  }
  for (let iz = 0; iz < segZ; iz++) {
    for (let ix = 0; ix < segX; ix++) {
      const a = iz * (segX + 1) + ix;
      const b = a + 1;
      const c = a + (segX + 1);
      const d = c + 1;
      indices.push(a, b, c, b, d, c);
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  return geometry;
}

// ---------------------------------------------------------------------------
// Shape grammar: parametric production rules -> architectural terminals
// ---------------------------------------------------------------------------

type RuleParams = Record<string, number>;
type EmitFn = (symbol: string, params?: RuleParams) => void;

class ShapeGrammar {
  private readonly rules = new Map<string, (params: RuleParams, emit: EmitFn) => void>();
  private readonly terminals: Array<{ symbol: string; params: RuleParams }> = [];

  rule(symbol: string, handler: (params: RuleParams, emit: EmitFn) => void): void {
    this.rules.set(symbol, handler);
  }

  expand(symbol: string, params: RuleParams = {}): void {
    this.expandSymbol(symbol, { ...params }, 0);
  }

  private expandSymbol(symbol: string, params: RuleParams, depth: number): void {
    if (depth > 14) return;
    const handler = this.rules.get(symbol);
    if (handler) {
      handler(params, (child, childParams = {}) => this.expandSymbol(child, { ...childParams }, depth + 1));
    } else {
      this.terminals.push({ symbol, params });
    }
  }

  takeTerminals(): Array<{ symbol: string; params: RuleParams }> {
    return this.terminals.splice(0, this.terminals.length);
  }
}

export interface PalaceAnchors {
  lightPoints: Array<{ position: THREE.Vector3; intensity: number; radius: number }>;
  ivyAnchors: Array<{ position: [number, number, number]; yaw: number; length: number; cards: number }>;
  bannerAnchors: Array<{ position: [number, number, number]; rotationY: number }>;
}

export interface PalaceResult extends PalaceAnchors {
  group: THREE.Group;
}

const MAT_STONE = 0;
const MAT_STONE_DARK = 1;
const MAT_GOLD = 2;
const MAT_WOOD = 3;
const MAT_ROOF = 4;
const MAT_PAPER = 5;

/**
 * Palace gatehouse + cloister colonnade built with a parametric shape grammar. Rules expand
 * high-level symbols (gate, colonnadeBay, wing, column, stoneLantern...) into primitive
 * terminals that are merged per material; repeated eave tiles become one InstancedMesh.
 */
export interface PalaceOptions {
  gateZ?: number;
  colonnadeX?: number;
  colonnadeStartZ?: number;
  colonnadeBays?: number;
  colonnadeSpacing?: number;
  colonnades?: boolean;
  gate?: boolean;
  wings?: boolean;
  stoneLanterns?: Array<{ x: number; z: number; light?: number; radius?: number }>;
}

export function createPalaceAndColonnade(
  stone: THREE.Material,
  stoneDark: THREE.Material,
  gold: THREE.Material,
  options: PalaceOptions = {},
): PalaceResult {
  const grammar = new ShapeGrammar();
  const gateZ = options.gateZ ?? -8.35;
  const colonnadeX = options.colonnadeX ?? 6.15;
  const colonnadeStartZ = options.colonnadeStartZ ?? -7.4;
  const colonnadeBays = options.colonnadeBays ?? 5;
  const colonnadeSpacing = options.colonnadeSpacing ?? 2.3;
  const buildColonnades = options.colonnades ?? true;
  const buildGate = options.gate ?? true;
  const buildWings = options.wings ?? true;
  const stoneLanterns = options.stoneLanterns ?? [
    { x: -5.0, z: 3.7, light: 2.8, radius: 7 },
    { x: 5.0, z: 3.7, light: 2.8, radius: 7 },
    { x: -5.45, z: -6.95 },
    { x: 5.45, z: -6.95 },
  ];
  const lightPoints: PalaceAnchors['lightPoints'] = [];
  const ivyAnchors: PalaceAnchors['ivyAnchors'] = [];
  const bannerAnchors: PalaceAnchors['bannerAnchors'] = [];
  const tileRows: Array<{ x: number; y: number; z: number; count: number; spacing: number; yaw: number; tilt: number }> = [];

  grammar.rule('gate', (_p, emit) => {
    const z = gateZ;
    // Twin column pairs flanking the runway opening
    for (const side of [-1, 1]) {
      emit('column', { x: side * 2.52, z, r: 0.2, h: 4.42 });
      emit('column', { x: side * 3.34, z, r: 0.185, h: 4.42 });
      emit('lantern', { x: side * 2.93, y: 3.72, z: z + 0.56, s: 0.78 });
      emit('bannerAnchor', { x: side * 3.03, y: 4.3, z: z + 0.36, face: 0 });
    }
    // Lintel layers + gold bands
    emit('stoneBox', { mat: MAT_STONE, x: 0, y: 4.98, z, sx: 7.15, sy: 0.34, sz: 0.86 });
    emit('stoneBox', { mat: MAT_STONE_DARK, x: 0, y: 5.18, z, sx: 6.2, sy: 0.1, sz: 0.74 });
    emit('goldBox', { x: 0, y: 4.8, z: z + 0.45, sx: 6.55, sy: 0.085, sz: 0.06 });
    emit('goldBox', { x: 0, y: 5.15, z: z + 0.45, sx: 7.2, sy: 0.085, sz: 0.08 });
    for (let i = -3; i <= 3; i++) {
      if (i === 0) continue;
      emit('woodBox', { x: i * 0.92, y: 4.52, z: z + 0.32, sx: 0.13, sy: 0.5, sz: 0.46 });
      emit('woodBox', { x: i * 0.92 + 0.24, y: 4.34, z: z + 0.28, sx: 0.42, sy: 0.12, sz: 0.42 });
    }
    // Pair of tall palace doors folded open against the inner jambs
    for (const side of [-1, 1]) {
      emit('woodBox', { x: side * 2.24, y: 2.48, z: z - 0.52, sx: 0.075, sy: 4.3, sz: 0.94 });
      for (const bandY of [1.36, 3.2, 4.42]) {
        emit('goldBox', { x: side * 2.196, y: bandY, z: z - 0.52, sx: 0.035, sy: 0.075, sz: 0.88 });
      }
      for (let stud = 0; stud < 5; stud++) {
        emit('goldBox', { x: side * 2.19, y: 1.72 + stud * 0.62, z: z - 0.52, sx: 0.028, sy: 0.085, sz: 0.085 });
      }
    }
    // Screen tower
    for (const side of [-1, 1]) {
      emit('stoneBox', { mat: MAT_STONE, x: side * 2.97, y: 6.58, z, sx: 0.34, sy: 2.98, sz: 0.52 });
      emit('goldBox', { x: side * 2.78, y: 6.58, z: z + 0.28, sx: 0.055, sy: 2.92, sz: 0.055 });
      emit('goldBox', { x: side * 2.97, y: 5.14, z: z + 0.28, sx: 0.4, sy: 0.07, sz: 0.06 });
      emit('goldBox', { x: side * 2.97, y: 8.02, z: z + 0.28, sx: 0.4, sy: 0.07, sz: 0.06 });
    }
    emit('stoneBox', { mat: MAT_STONE, x: 0, y: 8.16, z, sx: 6.6, sy: 0.28, sz: 0.64 });
    emit('goldBox', { x: 0, y: 8.32, z: z + 0.3, sx: 6.68, sy: 0.06, sz: 0.08 });
    emit('roofCap', { x: 0, y: 8.42, z, sx: 7.0, sy: 0.48, sz: 1.15, lift: 0.42 });
    emit('tileRow', { x: 0, y: 8.52, z: z + 0.58, w: 6.7, yaw: 0, tilt: 0.3 });
    emit('finial', { x: -3.52, y: 8.86, z });
    emit('finial', { x: 3.52, y: 8.86, z });
    // Side wings
    if (buildWings) {
      for (const side of [-1, 1]) {
        emit('wing', { x: side * 4.74, z: gateZ - 0.16, w: 2.78, h: 3.12 });
      }
    }
  });

  grammar.rule('wing', (p, emit) => {
    const cx = p.x ?? 0;
    const cz = p.z ?? gateZ - 0.16;
    const w = p.w ?? 2.8;
    const h = p.h ?? 3.12;
    emit('stoneBox', { mat: MAT_STONE_DARK, x: cx, y: h / 2, z: cz, sx: w, sy: h, sz: 0.74 });
    emit('stoneBox', { mat: MAT_STONE, x: cx, y: 0.26, z: cz + 0.16, sx: w + 0.16, sy: 0.52, sz: 0.92 });
    emit('goldBox', { x: cx, y: 0.54, z: cz + 0.58, sx: w + 0.1, sy: 0.06, sz: 0.06 });
    const windows = Math.max(1, Math.round(w / 1.02));
    for (let i = 0; i < windows; i++) {
      const wx = cx - w / 2 + (i + 0.5) * (w / windows);
      emit('window', { x: wx, y: 1.82, z: cz + 0.38, w: 0.62, h: 1.12 });
    }
    emit('roofCap', { x: cx, y: h + 0.2, z: cz + 0.05, sx: w + 0.82, sy: 1.08, sz: 1.95, lift: 0.6 });
    emit('tileRow', { x: cx, y: h + 0.28, z: cz + 1.0, w: w + 0.7, yaw: 0, tilt: 0.36 });
    emit('tileRow', { x: cx, y: h + 0.28, z: cz - 0.92, w: w + 0.7, yaw: Math.PI, tilt: 0.36 });
    emit('lantern', { x: cx + (cx > 0 ? -0.65 : 0.65), y: h - 0.42, z: cz + 0.92, s: 0.8 });
    emit('ivyAnchor', { x: cx + (cx > 0 ? -0.35 : 0.35), y: h + 0.05, z: cz + 0.88, yaw: 0, len: 1.5 });
  });

  grammar.rule('column', (p, emit) => {
    const x = p.x ?? 0;
    const z = p.z ?? 0;
    const r = p.r ?? 0.2;
    const h = p.h ?? 4.3;
    emit('cylinder', { mat: MAT_STONE, x, y: 0.36 + (h - 0.36) / 2, z, rTop: r * 0.84, rBot: r, h: h - 0.36 });
    emit('stoneBox', { mat: MAT_STONE, x, y: 0.16, z, sx: r * 3.1, sy: 0.32, sz: r * 3.1 });
    emit('goldRing', { x, y: 0.37, z, r: r * 1.07, tube: r * 0.14 });
    emit('goldRing', { x, y: h + 0.07, z, r: r * 1.04, tube: r * 0.11 });
    emit('stoneBox', { mat: MAT_STONE, x, y: h + 0.14, z, sx: r * 3.0, sy: 0.14, sz: r * 3.0 });
    emit('woodBox', { x, y: h + 0.3, z, sx: r * 3.35, sy: 0.18, sz: r * 3.35 });
  });

  grammar.rule('colonnadeBay', (p, emit) => {
    const side = p.side ?? 1;
    const z = p.z ?? 0;
    const x = p.x ?? colonnadeX;
    emit('column', { x, z, r: 0.21, h: 3.86 });
    if ((p.bay ?? 0) % 2 === 0) {
      emit('lantern', { x: x - side * 0.39, y: 3.5, z: z + 1.15, s: 0.74 });
    }
    if ((p.bay ?? 0) === 1 || (p.bay ?? 0) === 3) {
      emit('bannerAnchor', { x: x - side * 0.27, y: 3.96, z: z + 1.15, face: 1 });
    }
    if ((p.bay ?? 0) % 2 === 1) {
      emit('ivyAnchor', { x: x - side * 0.25, y: 3.94, z: z + 0.48, yaw: side > 0 ? -Math.PI / 2 : Math.PI / 2, len: 1.9 });
    }
    emit('woodBox', { x, y: 4.16, z: z + 0.62, sx: 0.52, sy: 0.12, sz: 0.5 });
  });

  grammar.rule('colonnade', (p, emit) => {
    const side = p.side ?? 1;
    const x = p.x ?? colonnadeX;
    const bays = p.bays ?? colonnadeBays;
    const startZ = p.startZ ?? colonnadeStartZ;
    const spacing = p.spacing ?? colonnadeSpacing;
    for (let i = 0; i <= bays; i++) {
      emit('colonnadeBay', { side, x, z: startZ + i * spacing, bay: i });
    }
    const centerZ = startZ + (bays * spacing) / 2;
    const length = bays * spacing + 0.9;
    emit('stoneBox', { mat: MAT_STONE, x, y: 4.16, z: centerZ, sx: 0.44, sy: 0.32, sz: length });
    emit('goldBox', { x: x - side * 0.25, y: 3.98, z: centerZ, sx: 0.06, sy: 0.07, sz: length - 0.3 });
    emit('goldBox', { x: x - side * 0.25, y: 4.35, z: centerZ, sx: 0.06, sy: 0.07, sz: length - 0.3 });
    // Roof canopy along the colonnade (rotated: ridge parallel to Z)
    emit('roofSlab', { x, y: 4.58, z: centerZ, sx: length + 0.7, sy: 0.78, sz: 1.72, lift: 0.42, yaw: Math.PI / 2 });
    emit('tileRow', { x: x - side * 0.83, y: 4.46, z: centerZ, w: length - 0.2, yaw: Math.PI / 2, tilt: 0.42, edge: side });
    emit('tileRow', { x: x + side * 0.83, y: 4.46, z: centerZ, w: length - 0.2, yaw: -Math.PI / 2, tilt: 0.42, edge: side });
    for (const end of [-1, 1]) {
      emit('finial', { x, y: 5.6, z: centerZ + end * (length / 2 + 0.05) });
    }
  });

  grammar.rule('stoneLantern', (p, emit) => {
    const x = p.x ?? 0;
    const z = p.z ?? 0;
    emit('stoneBox', { mat: MAT_STONE_DARK, x, y: 0.14, z, sx: 0.66, sy: 0.28, sz: 0.66 });
    emit('goldBox', { x, y: 0.29, z, sx: 0.54, sy: 0.05, sz: 0.54 });
    emit('cylinder', { mat: MAT_STONE, x, y: 0.82, z, rTop: 0.095, rBot: 0.14, h: 1.02 });
    emit('stoneBox', { mat: MAT_STONE, x, y: 1.36, z, sx: 0.52, sy: 0.08, sz: 0.52 });
    emit('paperBox', { x, y: 1.7, z, sx: 0.37, sy: 0.52, sz: 0.37 });
    for (const dx of [-0.2, 0.2]) {
      for (const dz of [-0.2, 0.2]) {
        emit('woodBox', { x: x + dx, y: 1.7, z: z + dz, sx: 0.045, sy: 0.58, sz: 0.045 });
      }
    }
    emit('roofCap', { x, y: 1.98, z, sx: 0.82, sy: 0.34, sz: 0.82, lift: 0.2 });
    emit('finial', { x, y: 2.36, z });
    if (p.light) emit('lightAnchor', { x, y: 1.7, z, intensity: p.light, radius: p.radius ?? 7 });
  });

  // Expand the architecture
  if (buildGate) grammar.expand('gate');
  if (buildColonnades) {
    grammar.expand('colonnade', { side: -1 });
    grammar.expand('colonnade', { side: 1 });
  }
  for (const lantern of stoneLanterns) {
    grammar.expand('stoneLantern', { ...lantern });
  }

  // Rasterise terminals into merged geometry bins
  const bins: Record<string, PartBin> = {
    stone: new PartBin(),
    stoneDark: new PartBin(),
    gold: new PartBin(),
    wood: new PartBin(),
    roof: new PartBin(),
    paper: new PartBin(),
  };
  const boxGeoCache = new Map<string, THREE.BoxGeometry>();
  const getBoxGeo = (sx: number, sy: number, sz: number): THREE.BoxGeometry => {
    const key = `${sx.toFixed(3)}|${sy.toFixed(3)}|${sz.toFixed(3)}`;
    let geo = boxGeoCache.get(key);
    if (!geo) {
      geo = new THREE.BoxGeometry(sx, sy, sz);
      boxGeoCache.set(key, geo);
    }
    return geo;
  };
  const tempVec = new THREE.Vector3();
  const tempRot = new THREE.Euler();
  const tempScale = new THREE.Vector3();
  const lampGeo = new THREE.SphereGeometry(1, 14, 10);
  const finialGeo = new THREE.ConeGeometry(0.11, 0.42, 6);
  const ringGeoCache = new Map<string, THREE.TorusGeometry>();

  for (const terminal of grammar.takeTerminals()) {
    const p = terminal.params;
    switch (terminal.symbol) {
      case 'stoneBox':
      case 'goldBox':
      case 'woodBox': {
        const binKey = terminal.symbol === 'stoneBox' ? ((p.mat ?? MAT_STONE) === MAT_STONE_DARK ? 'stoneDark' : 'stone') : terminal.symbol === 'goldBox' ? 'gold' : 'wood';
        const geo = getBoxGeo(p.sx ?? 1, p.sy ?? 1, p.sz ?? 1);
        bins[binKey]!.add(geo, tempVec.set(p.x ?? 0, p.y ?? 0, p.z ?? 0), tempRot.set(0, p.ry ?? 0, 0));
        break;
      }
      case 'paperBox': {
        const geo = getBoxGeo(p.sx ?? 0.4, p.sy ?? 0.4, p.sz ?? 0.4);
        bins.paper!.add(geo, tempVec.set(p.x ?? 0, p.y ?? 0, p.z ?? 0));
        break;
      }
      case 'cylinder': {
        const geo = new THREE.CylinderGeometry(p.rTop ?? 0.2, p.rBot ?? 0.22, p.h ?? 1, 14);
        const binKey = (p.mat ?? MAT_STONE) === MAT_STONE_DARK ? 'stoneDark' : 'stone';
        bins[binKey]!.add(geo, tempVec.set(p.x ?? 0, p.y ?? 0, p.z ?? 0));
        geo.dispose();
        break;
      }
      case 'goldRing': {
        const key = `${(p.r ?? 0.2).toFixed(3)}|${(p.tube ?? 0.03).toFixed(3)}`;
        let geo = ringGeoCache.get(key);
        if (!geo) {
          geo = new THREE.TorusGeometry(p.r ?? 0.2, p.tube ?? 0.03, 8, 22);
          ringGeoCache.set(key, geo);
        }
        bins.gold!.add(geo, tempVec.set(p.x ?? 0, p.y ?? 0, p.z ?? 0), tempRot.set(Math.PI / 2, 0, 0));
        break;
      }
      case 'roofCap':
      case 'roofSlab': {
        const geo = createRoofSlabGeometry(p.sx ?? 2, p.sz ?? 1.6, p.sy ?? 1, p.lift ?? 0.4);
        bins.roof!.add(geo, tempVec.set(p.x ?? 0, p.y ?? 0, p.z ?? 0), tempRot.set(0, p.yaw ?? 0, 0));
        geo.dispose();
        break;
      }
      case 'tileRow': {
        const count = Math.max(1, Math.round((p.w ?? 1) / 0.17));
        tileRows.push({
          x: p.x ?? 0,
          y: p.y ?? 0,
          z: p.z ?? 0,
          count,
          spacing: 0.17,
          yaw: p.yaw ?? 0,
          tilt: p.tilt ?? 0.35,
        });
        break;
      }
      case 'finial': {
        bins.gold!.add(finialGeo, tempVec.set(p.x ?? 0, p.y ?? 0, p.z ?? 0), tempRot.set(0, 0, 0), tempScale.set(1, 1, 1));
        break;
      }
      case 'window': {
        const w = p.w ?? 0.6;
        const h = p.h ?? 1.1;
        const wx = p.x ?? 0;
        const wy = p.y ?? 1.7;
        const wz = p.z ?? 0;
        bins.paper!.add(getBoxGeo(w, h, 0.05), tempVec.set(wx, wy, wz));
        // Timber lattice over the glowing paper
        bins.wood!.add(getBoxGeo(w + 0.08, 0.06, 0.09), tempVec.set(wx, wy + h / 2, wz + 0.02));
        bins.wood!.add(getBoxGeo(w + 0.08, 0.06, 0.09), tempVec.set(wx, wy - h / 2, wz + 0.02));
        for (const sx of [-1, 1]) bins.wood!.add(getBoxGeo(0.06, h + 0.06, 0.09), tempVec.set(wx + sx * (w / 2), wy, wz + 0.02));
        bins.wood!.add(getBoxGeo(0.035, h, 0.07), tempVec.set(wx, wy, wz + 0.035));
        bins.wood!.add(getBoxGeo(w, 0.035, 0.07), tempVec.set(wx, wy, wz + 0.035));
        bins.wood!.add(getBoxGeo(w, 0.035, 0.07), tempVec.set(wx, wy + h * 0.28, wz + 0.035));
        bins.wood!.add(getBoxGeo(w, 0.035, 0.07), tempVec.set(wx, wy - h * 0.28, wz + 0.035));
        break;
      }
      case 'lantern': {
        const s = p.s ?? 0.8;
        const lx = p.x ?? 0;
        const ly = p.y ?? 3.5;
        const lz = p.z ?? 0;
        bins.paper!.add(lampGeo, tempVec.set(lx, ly, lz), undefined, tempScale.set(0.21 * s, 0.27 * s, 0.21 * s));
        bins.wood!.add(getBoxGeo(0.24 * s, 0.045 * s, 0.24 * s), tempVec.set(lx, ly + 0.27 * s, lz));
        bins.wood!.add(getBoxGeo(0.2 * s, 0.04 * s, 0.2 * s), tempVec.set(lx, ly - 0.275 * s, lz));
        bins.gold!.add(getBoxGeo(0.035 * s, 0.03 * s, 0.035 * s), tempVec.set(lx, ly - 0.33 * s, lz));
        // Hanging cord up to the eave / beam
        bins.wood!.add(getBoxGeo(0.016, 0.9, 0.016), tempVec.set(lx, ly + 0.27 * s + 0.45, lz));
        break;
      }
      case 'ivyAnchor': {
        ivyAnchors.push({
          position: [p.x ?? 0, p.y ?? 4, p.z ?? 0],
          yaw: p.yaw ?? 0,
          length: p.len ?? 1.8,
          cards: 3,
        });
        break;
      }
      case 'bannerAnchor': {
        const bx = p.x ?? 0;
        const isSide = (p.face ?? 1) >= 1;
        bannerAnchors.push({ position: [bx, p.y ?? 4, p.z ?? 0], rotationY: isSide ? (bx > 0 ? -Math.PI / 2 : Math.PI / 2) : 0 });
        break;
      }
      case 'lightAnchor': {
        lightPoints.push({
          position: new THREE.Vector3(p.x ?? 0, p.y ?? 2, p.z ?? 0),
          intensity: p.intensity ?? 4,
          radius: p.radius ?? 7,
        });
        break;
      }
      default:
        break;
    }
  }

  for (const geo of boxGeoCache.values()) geo.dispose();
  for (const geo of ringGeoCache.values()) geo.dispose();
  lampGeo.dispose();
  finialGeo.dispose();

  const group = new THREE.Group();
  group.name = 'palace-and-colonnade';
  const materialMap: Record<string, THREE.Material> = {
    stone,
    stoneDark,
    gold,
    wood: getWoodMaterial(),
    roof: getRoofMaterial(),
    paper: getLanternPaperMaterial(),
  };
  for (const key of Object.keys(bins)) {
    const merged = bins[key]!.merge();
    if (!merged) continue;
    const mesh = new THREE.Mesh(merged, materialMap[key]!);
    mesh.name = `palace-${key}`;
    mesh.castShadow = key === 'stone' || key === 'stoneDark' || key === 'wood' || key === 'roof';
    mesh.receiveShadow = true;
    group.add(mesh);
  }

  // Instanced glazed barrel roof tiles along every eave
  const totalTiles = tileRows.reduce((sum, row) => sum + row.count, 0);
  if (totalTiles > 0) {
    const tileGeo = new THREE.CylinderGeometry(0.05, 0.058, 0.24, 7, 1, true, 0, Math.PI);
    tileGeo.rotateX(Math.PI / 2);
    tileGeo.rotateZ(Math.PI / 2);
    const tileMaterial = getRoofMaterial();
    const tiles = new THREE.InstancedMesh(tileGeo, tileMaterial, totalTiles);
    tiles.name = 'palace-instanced-roof-tiles';
    tiles.castShadow = false;
    tiles.receiveShadow = true;
    const matrix = new THREE.Matrix4();
    const quat = new THREE.Quaternion();
    const euler = new THREE.Euler();
    const pos = new THREE.Vector3();
    const scale = new THREE.Vector3(1, 1, 1);
    let cursor = 0;
    for (const row of tileRows) {
      for (let i = 0; i < row.count; i++) {
        const offset = (i - (row.count - 1) / 2) * row.spacing;
        const localX = offset;
        const cosY = Math.cos(row.yaw);
        const sinY = Math.sin(row.yaw);
        pos.set(row.x + localX * cosY, row.y + 0.02, row.z - localX * sinY);
        euler.set(row.tilt, row.yaw, 0, 'YXZ');
        quat.setFromEuler(euler);
        matrix.compose(pos, quat, scale);
        tiles.setMatrixAt(cursor++, matrix);
      }
    }
    tiles.instanceMatrix.needsUpdate = true;
    tiles.computeBoundingSphere();
    group.add(tiles);
  }

  // Gate-side warm lantern lights for the scene to instantiate
  if (buildGate) {
    lightPoints.push({ position: new THREE.Vector3(-2.93, 3.72, gateZ + 0.9), intensity: 3.6, radius: 8 });
    lightPoints.push({ position: new THREE.Vector3(2.93, 3.72, gateZ + 0.9), intensity: 3.6, radius: 8 });
  }

  return { group, lightPoints, ivyAnchors, bannerAnchors };
}

export interface BalustradeOptions {
  width: number;
  z: number;
  y?: number;
  height?: number;
  depth?: number;
  opening?: number;
  material: THREE.Material;
  gold?: THREE.Material | null;
}

/** Turned marble balustrade with a central opening, newel posts and gold finial caps. */
export function createBalustrade(options: BalustradeOptions): THREE.Group {
  const group = new THREE.Group();
  group.name = 'marble-balustrade';
  const geos: THREE.BufferGeometry[] = [];
  const goldGeos: THREE.BufferGeometry[] = [];
  const width = options.width;
  const z = options.z;
  const baseY = options.y ?? 0;
  const height = options.height ?? 0.95;
  const depth = options.depth ?? 0.24;
  const opening = Math.max(0, options.opening ?? 0);
  const half = width / 2;
  const spans: Array<[number, number]> = opening > 0 ? [[-half, -opening], [opening, half]] : [[-half, half]];
  const pushBox = (list: THREE.BufferGeometry[], cx: number, cy: number, cz: number, sx: number, sy: number, sz: number): void => {
    const geo = new THREE.BoxGeometry(sx, sy, sz);
    geo.translate(cx, cy, cz);
    list.push(geo);
  };
  for (const [x0, x1] of spans) {
    const span = x1 - x0;
    if (span <= 0.05) continue;
    const cx = (x0 + x1) / 2;
    pushBox(geos, cx, baseY + 0.09, z, span, 0.18, depth + 0.08);
    pushBox(geos, cx, baseY + height, z, span + 0.04, 0.11, depth + 0.14);
    pushBox(geos, cx, baseY + height * 0.52, z, span, 0.055, depth * 0.55);
    const count = Math.max(2, Math.round(span / 0.27));
    for (let i = 0; i < count; i++) {
      const bx = x0 + (i + 0.5) * (span / count);
      const baluster = new THREE.CylinderGeometry(0.046, 0.072, height - 0.3, 8);
      baluster.translate(bx, baseY + 0.18 + (height - 0.3) / 2, z);
      geos.push(baluster);
    }
    for (const px of [x0, x1]) {
      pushBox(geos, px, baseY + height * 0.55, z, 0.2, height + 0.16, depth + 0.1);
      if (options.gold) pushBox(goldGeos, px, baseY + height + 0.13, z, 0.25, 0.055, depth + 0.16);
    }
  }
  const merged = mergeAll(geos);
  if (merged) {
    const mesh = new THREE.Mesh(merged, options.material);
    mesh.name = 'balustrade-stone';
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    group.add(mesh);
  }
  if (options.gold && goldGeos.length) {
    const mergedGold = mergeAll(goldGeos);
    if (mergedGold) {
      const goldMesh = new THREE.Mesh(mergedGold, options.gold);
      goldMesh.name = 'balustrade-gold';
      goldMesh.castShadow = false;
      group.add(goldMesh);
    }
  } else {
    for (const geo of goldGeos) geo.dispose();
  }
  return group;
}

// ---------------------------------------------------------------------------
// SDF-sculpted cliffs with displacement-mapped cracked rock
// ---------------------------------------------------------------------------

export interface CliffWaterfall {
  x: number;
  topY: number;
  bottomY: number;
  z: number;
  width: number;
}

export interface CliffBackdropResult {
  group: THREE.Group;
  waterfalls: CliffWaterfall[];
  mistOrigins: Array<[number, number, number]>;
  ivyAnchors: Array<{ position: [number, number, number]; yaw: number; length: number; cards: number }>;
}

interface SdfLump {
  x: number;
  y: number;
  rx: number;
  ry: number;
  depth: number;
}

function smoothMin(a: number, b: number, k: number): number {
  const h = clampNum(0.5 + 0.5 * (b - a) / k, 0, 1);
  return a * (1 - h) + b * h - k * h * (1 - h);
}

function sdfRockLumps(px: number, py: number, lumps: SdfLump[]): number {
  let distance = 14;
  for (const lump of lumps) {
    const dx = (px - lump.x) / lump.rx;
    const dy = (py - lump.y) / lump.ry;
    const d = (Math.sqrt(dx * dx + dy * dy) - 1) * Math.min(lump.rx, lump.ry);
    distance = smoothMin(distance, d, 2.4);
  }
  return distance;
}

function createCliffGeometry(
  width: number,
  height: number,
  segW: number,
  segH: number,
  seed: number,
  lumps: SdfLump[],
  zOffset: number,
  lean: number,
): THREE.BufferGeometry {
  const geometry = new THREE.PlaneGeometry(width, height, segW, segH);
  const position = geometry.attributes.position as THREE.BufferAttribute;
  const uv = geometry.attributes.uv as THREE.BufferAttribute;
  for (let i = 0; i < position.count; i++) {
    const x = position.getX(i);
    const yBase = position.getY(i) + height / 2;
    // 1) SDF smooth-union of rock masses bulges the wall toward the courtyard.
    const sdf = sdfRockLumps(x, yBase, lumps);
    const bulge = Math.max(0, -sdf) * 0.62;
    // 2) Fractal crags & strata ledges break up the silhouette.
    const crag = (ridged2(x * 0.11, yBase * 0.11, seed, 4) - 0.33) * 2.1 + (fbm2(x * 0.44 + 3.1, yBase * 0.44, seed + 5, 3) - 0.5) * 0.9;
    const ledge = Math.sin(yBase * 0.85 + fbm2(x * 0.07, yBase * 0.05, seed + 11, 2) * 4.2) * 0.3;
    const heightFalloff = 0.55 + Math.min(1, yBase * 0.05);
    const z = Math.max(-0.6, bulge + (crag * heightFalloff + ledge) * 0.85) + zOffset - yBase * lean;
    // 3) Ridged peak silhouette along the cliff crest so the skyline is jagged, not a flat strip.
    const crest = clampNum((yBase / height - 0.42) / 0.58, 0, 1);
    const ridgeNoise = ridged2(x * 0.085 + seed * 1.7, seed * 0.31, seed + 3, 4);
    const silhouette = crest * crest * (ridgeNoise - 0.34) * height * 0.95;
    const y = yBase + silhouette;
    position.setXYZ(i, x, y, z);
    uv.setXY(i, (x + seed * 3.7) / 9.5, yBase / 9.5);
  }
  position.needsUpdate = true;
  uv.needsUpdate = true;
  geometry.computeVertexNormals();
  geometry.computeBoundingSphere();
  return geometry;
}

export interface CliffBackdropOptions {
  /** Base Z of the back wall (default -28). */
  z?: number;
  /** Planar scale multipliers (default 1). */
  scaleX?: number;
  scaleY?: number;
  /** Optional custom waterfall specs (default: the two flanking falls). */
  falls?: Array<{ x: number; width: number; topY: number }>;
}

export function createCliffBackdrop(options: CliffBackdropOptions = {}): CliffBackdropResult {
  const group = new THREE.Group();
  group.name = 'garden-cliffs';
  const material = getCliffRockMaterial();
  const scaleX = options.scaleX ?? 1;
  const scaleY = options.scaleY ?? 1;
  const zOffset = (options.z ?? -28) - -28;
  const backLumps: SdfLump[] = [
    { x: -24, y: 4.4, rx: 10, ry: 4.6, depth: 1 },
    { x: -10, y: 6.0, rx: 9, ry: 4.8, depth: 1 },
    { x: 3, y: 7.0, rx: 8, ry: 4.2, depth: 1 },
    { x: 14, y: 5.4, rx: 9, ry: 4.6, depth: 1 },
    { x: 25, y: 4.0, rx: 9, ry: 4.2, depth: 1 },
    { x: -11, y: 2.1, rx: 8, ry: 3.0, depth: 1 },
    { x: 10, y: 2.3, rx: 8, ry: 3.0, depth: 1 },
  ];
  const backWallZ = -28.0;
  const backWallHeight = 9.6;
  const segScale = lowPowerRendering ? 0.55 : 1;
  const backSegW = Math.max(20, Math.round(84 * segScale));
  const backSegH = Math.max(10, Math.round(34 * segScale));
  const backShape = createCliffGeometry(74, backWallHeight * 0.9, backSegW, backSegH, 17, backLumps, 1.4, 0.04);
  const back = new THREE.Mesh(backShape, material);
  back.position.set(0, 0, backWallZ);
  back.name = 'cliff-back-wall';
  back.castShadow = false;
  back.receiveShadow = true;
  group.add(back);

  const sideLumps: SdfLump[] = [
    { x: -15, y: 4.6, rx: 10, ry: 5.0, depth: 1 },
    { x: 0, y: 6.2, rx: 10, ry: 4.6, depth: 1 },
    { x: 14, y: 4.0, rx: 9, ry: 4.8, depth: 1 },
    { x: -5, y: 1.8, rx: 8, ry: 3.0, depth: 1 },
    { x: 7, y: 2.0, rx: 8, ry: 3.0, depth: 1 },
  ];
  for (const side of [-1, 1]) {
    const shape = createCliffGeometry(54, 8.4, Math.max(18, Math.round(68 * segScale)), Math.max(8, Math.round(28 * segScale)), 31 + side * 7, sideLumps, 0.4, 0.03);
    const wall = new THREE.Mesh(shape, material);
    wall.position.set(side * 22.0, 0, -4.2);
    wall.rotation.y = side < 0 ? Math.PI / 2 : -Math.PI / 2;
    wall.name = 'cliff-side-wall';
    wall.castShadow = false;
    wall.receiveShadow = true;
    group.add(wall);
  }

  // Measure the sculpted surface around each distant waterfall so the sheet sits in front of rock.
  const surfaceZ = (x: number): number => {
    let maxZ = -100;
    for (let y = 1; y <= 9; y += 0.75) {
      const sdf = sdfRockLumps(x, y, backLumps);
      const bulge = Math.max(0, -sdf) * 0.62;
      const crag = (ridged2(x * 0.11, y * 0.11, 17, 4) - 0.33) * 2.1 + (fbm2(x * 0.44 + 3.1, y * 0.44, 22, 3) - 0.5) * 0.9;
      const ledge = Math.sin(y * 0.85 + fbm2(x * 0.07, y * 0.05, 28, 2) * 4.2) * 0.3;
      const z = Math.max(-0.6, bulge + (crag * (0.55 + Math.min(1, y * 0.05)) + ledge) * 0.85) + 1.4 - y * 0.04;
      if (z > maxZ) maxZ = z;
    }
    return backWallZ + maxZ + 0.55;
  };

  const waterfalls: CliffWaterfall[] = [];
  const mistOrigins: Array<[number, number, number]> = [];
  const ivyAnchors: CliffBackdropResult['ivyAnchors'] = [];
  const fallSpecs: Array<{ x: number; width: number; topY: number }> = options.falls ?? [
    { x: -10.2, width: 2.4, topY: 8.0 },
    { x: 10.6, width: 2.0, topY: 7.2 },
  ];
  for (const spec of fallSpecs) {
    const z = surfaceZ(spec.x);
    waterfalls.push({ x: spec.x, topY: spec.topY, bottomY: 0.35, z, width: spec.width });
    mistOrigins.push([spec.x, 1.1, z + 1.35]);
    // Stone notch above the fall + ivy curtains either side
    const lip = new THREE.Mesh(new THREE.BoxGeometry(spec.width + 1.5, 0.9, 1.2), material);
    lip.position.set(spec.x, spec.topY + 0.3, z - 0.45);
    lip.rotation.z = 0.06;
    lip.name = 'waterfall-rock-lip';
    group.add(lip);
    ivyAnchors.push({ position: [spec.x - spec.width * 0.5 - 0.55, spec.topY - 0.9, z + 0.25], yaw: 0, length: 3.0, cards: 3 });
    ivyAnchors.push({ position: [spec.x + spec.width * 0.5 + 0.55, spec.topY - 1.2, z + 0.25], yaw: 0, length: 2.6, cards: 3 });
    ivyAnchors.push({ position: [spec.x + spec.width * 0.5 + 0.1, 5.4, z + 0.3], yaw: 0, length: 2.1, cards: 2 });
  }
  // Extra cliff-crest ivy accents
  for (const [ix, iy] of [[-15.5, 5.8], [15.2, 6.0], [-3.8, 6.2], [4.6, 6.8], [0.8, 4.8]] as Array<[number, number]>) {
    const z = surfaceZ(ix) + 0.25;
    ivyAnchors.push({ position: [ix, iy, z], yaw: 0, length: 2.2, cards: 2 });
  }

  if (scaleX !== 1 || scaleY !== 1 || zOffset !== 0) {
    group.scale.set(scaleX, scaleY, 1);
    group.position.z = zOffset;
    for (const fall of waterfalls) {
      fall.x *= scaleX;
      fall.topY *= scaleY;
      fall.bottomY *= scaleY;
      fall.z = fall.z + zOffset;
      fall.width *= scaleX;
    }
    for (const origin of mistOrigins) {
      origin[0] *= scaleX;
      origin[1] *= scaleY;
      origin[2] += zOffset;
    }
    for (const anchor of ivyAnchors) {
      anchor.position[0] *= scaleX;
      anchor.position[1] *= scaleY;
      anchor.position[2] += zOffset;
    }
  }
  return { group, waterfalls, mistOrigins, ivyAnchors };
}

// ---------------------------------------------------------------------------
// Space-colonization blossom trees + fractal branches
// ---------------------------------------------------------------------------

export interface GroveTreeSpec {
  x: number;
  z: number;
  scale: number;
  seed: number;
}

export interface GroveResult {
  group: THREE.Group;
  trees: Array<{ x: number; z: number; scale: number }>;
}

interface BranchNode {
  pos: THREE.Vector3;
  parent: number;
  depth: number;
}

interface TreeSkeleton {
  nodes: BranchNode[];
  tips: number[];
  maxDistance: number;
}

/**
 * Space colonization: attractor points send growth signals to the nearest branch nodes;
 * branches grow toward averaged attraction directions until the crown is colonised.
 * A short fractal trunk (recursive splitting) seeds the crown.
 */
function growTreeSkeleton(seed: number, height: number, crownRadius: number): TreeSkeleton {
  const rand = seededRandom(seed);
  const nodes: BranchNode[] = [];
  const trunkHeight = height * 0.34;
  // Trunk: gently wobbling chain from the root
  nodes.push({ pos: new THREE.Vector3(0, 0, 0), parent: -1, depth: 0 });
  let previous = 0;
  const trunkSegments = 6;
  for (let i = 1; i <= trunkSegments; i++) {
    const t = i / trunkSegments;
    const pos = new THREE.Vector3((rand() - 0.5) * 0.14 * t, trunkHeight * t, (rand() - 0.5) * 0.14 * t);
    nodes.push({ pos, parent: previous, depth: 0 });
    previous = nodes.length - 1;
  }
  // Fractal trunk forks into 2-3 primary boughs (recursive splitting)
  const forkCount = 3;
  const trunkTop = nodes[previous]!.pos.clone();
  for (let f = 0; f < forkCount; f++) {
    const angle = (f / forkCount) * Math.PI * 2 + rand() * 0.8;
    const dir = new THREE.Vector3(Math.cos(angle) * 0.55, 0.85 + rand() * 0.15, Math.sin(angle) * 0.55).normalize();
    let parentIndex = previous;
    let cursor = trunkTop.clone();
    for (let s = 0; s < 3; s++) {
      cursor = cursor.clone().addScaledVector(dir, height * 0.075);
      nodes.push({ pos: cursor, parent: parentIndex, depth: 1 });
      parentIndex = nodes.length - 1;
    }
  }
  // Attractor cloud in an ellipsoid crown (biased toward the outer shell)
  const attractors: THREE.Vector3[] = [];
  const attractorTarget = lowPowerRendering ? 64 : 120;
  const centerY = height * 0.68;
  const ry = height * 0.3;
  for (let i = 0; i < attractorTarget; i++) {
    const theta = rand() * Math.PI * 2;
    const phi = Math.acos(2 * rand() - 1);
    const radius = 0.38 + 0.62 * Math.sqrt(rand());
    const ax = Math.sin(phi) * Math.cos(theta) * crownRadius * radius;
    const az = Math.sin(phi) * Math.sin(theta) * crownRadius * radius;
    const ay = Math.cos(phi) * ry * radius;
    const point = new THREE.Vector3(ax, centerY + ay, az);
    if (point.y < trunkHeight * 0.85) point.y = trunkHeight * 0.85 + rand() * 0.6;
    attractors.push(point);
  }
  const alive = new Array<boolean>(attractors.length).fill(true);
  const influence = crownRadius * 0.78;
  const killDistance = 0.34;
  const stepLength = height * 0.04;
  const maxNodes = lowPowerRendering ? 170 : 300;
  const sumVectors = new Map<number, THREE.Vector3>();
  const maxIterations = lowPowerRendering ? 40 : 64;
  for (let iteration = 0; iteration < maxIterations; iteration++) {
    if (nodes.length >= maxNodes) break;
    sumVectors.clear();
    let remaining = 0;
    for (let a = 0; a < attractors.length; a++) {
      if (!alive[a]) continue;
      const attractor = attractors[a]!;
      let closestIndex = -1;
      let closestDistance = influence;
      // Check the newest nodes first: growth fronts are at the end of the list.
      for (let n = nodes.length - 1; n >= 0; n--) {
        const dist = nodes[n]!.pos.distanceTo(attractor);
        if (dist < closestDistance) {
          closestDistance = dist;
          closestIndex = n;
        }
      }
      if (closestIndex < 0) continue;
      if (closestDistance < killDistance) {
        alive[a] = false;
        continue;
      }
      remaining++;
      const dir = attractor.clone().sub(nodes[closestIndex]!.pos).normalize();
      const sum = sumVectors.get(closestIndex);
      if (sum) sum.add(dir);
      else sumVectors.set(closestIndex, dir);
    }
    if (remaining === 0) break;
    let grew = false;
    for (const [nodeIndex, sum] of sumVectors) {
      if (sum.lengthSq() < 1e-5) continue;
      const parent = nodes[nodeIndex]!;
      const dir = sum.normalize();
      const candidate = parent.pos.clone().addScaledVector(dir, stepLength);
      let tooClose = false;
      for (let n = Math.max(0, nodes.length - 48); n < nodes.length; n++) {
        if (nodes[n]!.pos.distanceToSquared(candidate) < (stepLength * 0.4) * (stepLength * 0.4)) {
          tooClose = true;
          break;
        }
      }
      if (tooClose) continue;
      nodes.push({ pos: candidate, parent: nodeIndex, depth: parent.depth + 1 });
      grew = true;
      if (nodes.length >= maxNodes) break;
    }
    if (!grew) break;
  }
  // Prune orphan nodes that never reached the crown (keeps the silhouette clean)
  const hasChild = new Set<number>();
  for (const node of nodes) if (node.parent >= 0) hasChild.add(node.parent);
  const maxDistance = nodes.reduce((max, node) => Math.max(max, node.pos.length()), 0.001);
  const connected: number[] = [];
  // Keep every node; the tree is connected by construction.
  for (let i = 0; i < nodes.length; i++) connected.push(i);
  const tips = connected.filter((index) => !hasChild.has(index) && nodes[index]!.depth > 0);
  return { nodes, tips, maxDistance };
}

function buildTreeGeometry(
  skeleton: TreeSkeleton,
  treeScale: number,
  branchGeos: THREE.BufferGeometry[],
  blossomGeos: THREE.BufferGeometry[],
  offsetX: number,
  offsetZ: number,
  rand: () => number,
): void {
  const { nodes, tips, maxDistance } = skeleton;
  const up = new THREE.Vector3(0, 1, 0);
  const childCount = new Map<number, number>();
  for (const node of nodes) {
    if (node.parent >= 0) childCount.set(node.parent, (childCount.get(node.parent) ?? 0) + 1);
  }
  const rootPos = nodes[0]!.pos;
  const matrix = new THREE.Matrix4();
  const quat = new THREE.Quaternion();
  const dirVec = new THREE.Vector3();
  const midPoint = new THREE.Vector3();
  const scaleVec = new THREE.Vector3(1, 1, 1);
  for (let i = 1; i < nodes.length; i++) {
    const node = nodes[i]!;
    const parent = nodes[node.parent]!;
    const length = node.pos.distanceTo(parent.pos);
    if (length < 0.001) continue;
    const distFromRoot = node.pos.distanceTo(rootPos);
    const taper = Math.pow(clampNum(1 - distFromRoot / (maxDistance * 1.05), 0, 1), 1.25);
    const rBottom = Math.max(0.014, (0.028 + taper * 0.17) * treeScale);
    const rTop = Math.max(0.01, rBottom * 0.72);
    const geo = new THREE.CylinderGeometry(rTop, rBottom, length * 1.06, 5, 1, true);
    dirVec.copy(node.pos).sub(parent.pos).normalize();
    quat.setFromUnitVectors(up, dirVec);
    midPoint.copy(parent.pos).add(node.pos).multiplyScalar(0.5);
    matrix.compose(new THREE.Vector3(midPoint.x + offsetX, midPoint.y, midPoint.z + offsetZ), quat, scaleVec);
    geo.applyMatrix4(matrix);
    branchGeos.push(geo);
  }
  // Blossom clusters on crown tips and some upper interior branch points
  const tipsToDecorate = new Set<number>(tips);
  for (const node of nodes) {
    if (node.depth > 3 && node.pos.length() > maxDistance * 0.42 && rand() < 0.16) {
      const idx = nodes.indexOf(node);
      if (idx >= 0) tipsToDecorate.add(idx);
    }
  }
  for (const nodeIndex of tipsToDecorate) {
    const node = nodes[nodeIndex];
    if (!node) continue;
    const distFromRoot = node.pos.length();
    if (distFromRoot < maxDistance * 0.3) continue;
    const cardCount = 1 + Math.floor(rand() * 2.4);
    for (let c = 0; c < cardCount; c++) {
      const size = (0.52 + rand() * 0.3) * treeScale;
      const plane = new THREE.PlaneGeometry(size, size, 1, 1);
      const px = node.pos.x + offsetX + (rand() - 0.5) * 0.42 * treeScale;
      const py = node.pos.y + (rand() - 0.5) * 0.42 * treeScale;
      const pz = node.pos.z + offsetZ + (rand() - 0.5) * 0.42 * treeScale;
      const euler = new THREE.Euler((rand() - 0.5) * 2.2, rand() * Math.PI * 2, (rand() - 0.5) * 2.4);
      const quatCard = new THREE.Quaternion().setFromEuler(euler);
      const m = new THREE.Matrix4().compose(new THREE.Vector3(px, py, pz), quatCard, new THREE.Vector3(1, 1, 1));
      plane.applyMatrix4(m);
      blossomGeos.push(plane);
    }
  }
}

export function createBlossomGrove(specs: GroveTreeSpec[]): GroveResult {
  const group = new THREE.Group();
  group.name = 'garden-blossom-grove';
  const branchGeos: THREE.BufferGeometry[] = [];
  const blossomGeos: THREE.BufferGeometry[] = [];
  for (const spec of specs) {
    const height = 7.6 * spec.scale;
    const crownRadius = 3.1 * spec.scale;
    const skeleton = growTreeSkeleton(spec.seed, height, crownRadius);
    buildTreeGeometry(skeleton, spec.scale, branchGeos, blossomGeos, spec.x, spec.z, seededRandom(spec.seed + 3));
  }
  const mergedBranches = mergeAll(branchGeos);
  if (mergedBranches) {
    const branches = new THREE.Mesh(mergedBranches, getBarkMaterial());
    branches.name = 'grove-branches';
    branches.castShadow = true;
    branches.receiveShadow = true;
    group.add(branches);
  }
  const mergedBlossoms = mergeAll(blossomGeos);
  if (mergedBlossoms) {
    const blossoms = new THREE.Mesh(mergedBlossoms, getBlossomMaterial());
    blossoms.name = 'grove-blossoms';
    blossoms.castShadow = false;
    blossoms.receiveShadow = false;
    group.add(blossoms);
  }
  return { group, trees: specs.map(({ x, z, scale }) => ({ x, z, scale })) };
}

// ---------------------------------------------------------------------------
// Instanced grass tufts
// ---------------------------------------------------------------------------

export interface GrassZone {
  x0: number;
  x1: number;
  z0: number;
  z1: number;
  count: number;
  y?: number;
}

export function createGrassField(zones: GrassZone[], seed = 404): THREE.InstancedMesh | null {
  const countScale = lowPowerRendering ? 0.45 : 1;
  const scaledCounts = zones.map((zone) => Math.max(1, Math.round(zone.count * countScale)));
  const total = scaledCounts.reduce((sum, count) => sum + count, 0);
  if (total <= 0) return null;
  const planeA = new THREE.PlaneGeometry(0.62, 0.58, 1, 2);
  planeA.translate(0, 0.27, 0);
  const planeB = planeA.clone();
  planeB.rotateY(Math.PI / 2);
  const tuft = mergeGeometries([planeA, planeB], false);
  planeA.dispose();
  planeB.dispose();
  if (!tuft) return null;
  const material = getGardenGrassMaterial();
  const mesh = new THREE.InstancedMesh(tuft, material, total);
  mesh.name = 'garden-grass-instanced';
  mesh.castShadow = false;
  mesh.receiveShadow = false;
  mesh.frustumCulled = false;
  const rand = seededRandom(seed);
  const matrix = new THREE.Matrix4();
  const quat = new THREE.Quaternion();
  const pos = new THREE.Vector3();
  const scale = new THREE.Vector3();
  const euler = new THREE.Euler();
  let cursor = 0;
  for (let zoneIndex = 0; zoneIndex < zones.length; zoneIndex++) {
    const zone = zones[zoneIndex]!;
    const zoneCount = scaledCounts[zoneIndex]!;
    for (let i = 0; i < zoneCount; i++) {
      const x = zone.x0 + rand() * (zone.x1 - zone.x0);
      const z = zone.z0 + rand() * (zone.z1 - zone.z0);
      const s = 0.55 + rand() * 0.85;
      pos.set(x, zone.y ?? 0, z);
      euler.set(0, rand() * Math.PI, 0);
      quat.setFromEuler(euler);
      scale.set(s, s * (0.8 + rand() * 0.5), s);
      matrix.compose(pos, quat, scale);
      mesh.setMatrixAt(cursor++, matrix);
    }
  }
  mesh.instanceMatrix.needsUpdate = true;
  mesh.computeBoundingSphere();
  return mesh;
}

// ---------------------------------------------------------------------------
// Hanging ivy cards (alpha-masked, wind sway anchored at the top)
// ---------------------------------------------------------------------------

export interface IvyAnchor {
  position: [number, number, number];
  yaw: number;
  length: number;
  cards: number;
}

export function createHangingIvy(anchors: IvyAnchor[], seed = 515): THREE.Mesh | null {
  if (!anchors.length) return null;
  const rand = seededRandom(seed);
  const geos: THREE.BufferGeometry[] = [];
  for (const anchor of anchors) {
    const cards = Math.max(1, anchor.cards);
    for (let c = 0; c < cards; c++) {
      const height = Math.max(0.8, anchor.length * (0.72 + rand() * 0.55));
      const width = 0.52 + rand() * 0.24;
      const plane = new THREE.PlaneGeometry(width, height, 1, 4);
      plane.translate(0, -height / 2, 0);
      const bend = plane.attributes.position as THREE.BufferAttribute;
      for (let v = 0; v < bend.count; v++) {
        const localY = bend.getY(v);
        const droop = Math.pow(clampNum(-localY / height, 0, 1), 1.7);
        bend.setZ(v, bend.getZ(v)! + droop * 0.28 + Math.sin(localY * 2.2 + c) * 0.05);
      }
      bend.needsUpdate = true;
      plane.computeVertexNormals();
      const yaw = anchor.yaw + (rand() - 0.5) * 0.5 + (c - (cards - 1) / 2) * 0.32;
      const offsetX = (rand() - 0.5) * 0.42;
      const offsetZ = (rand() - 0.5) * 0.2;
      const m = new THREE.Matrix4().compose(
        new THREE.Vector3(anchor.position[0] + offsetX, anchor.position[1] + (rand() - 0.5) * 0.14, anchor.position[2] + offsetZ),
        new THREE.Quaternion().setFromEuler(new THREE.Euler(0, yaw, 0)),
        new THREE.Vector3(1, 1, 1),
      );
      plane.applyMatrix4(m);
      geos.push(plane);
    }
  }
  const merged = mergeAll(geos);
  if (!merged) return null;
  const mesh = new THREE.Mesh(merged, getIvyMaterial());
  mesh.name = 'garden-hanging-ivy';
  mesh.castShadow = false;
  mesh.receiveShadow = false;
  return mesh;
}

// ---------------------------------------------------------------------------
// Banners
// ---------------------------------------------------------------------------

export interface BannerAnchor {
  position: [number, number, number];
  rotationY: number;
}

export function createBanners(anchors: BannerAnchor[]): THREE.Mesh | null {
  if (!anchors.length) return null;
  const geos: THREE.BufferGeometry[] = [];
  for (const anchor of anchors) {
    const plane = new THREE.PlaneGeometry(0.58, 1.75, 4, 10);
    // Pivot at the top edge so the cloth hangs from the pole
    plane.translate(0, -0.875 + 0.875, 0);
    const m = new THREE.Matrix4().compose(
      new THREE.Vector3(anchor.position[0], anchor.position[1] - 0.9, anchor.position[2]),
      new THREE.Quaternion().setFromEuler(new THREE.Euler(0, anchor.rotationY, 0)),
      new THREE.Vector3(1, 1, 1),
    );
    plane.applyMatrix4(m);
    geos.push(plane);
  }
  const merged = mergeAll(geos);
  if (!merged) return null;
  const mesh = new THREE.Mesh(merged, getBannerMaterial());
  mesh.name = 'garden-banners';
  mesh.castShadow = false;
  return mesh;
}

// ---------------------------------------------------------------------------
// Koi fish school (procedural bodies, koi textures, looping swim paths)
// ---------------------------------------------------------------------------

interface KoiRuntime {
  group: THREE.Group;
  tail: THREE.Mesh;
  channelX: number;
  centerZ: number;
  rangeZ: number;
  lateral: number;
  phase: number;
  speed: number;
  baseY: number;
  ringRadius: number;
  ringCenterX: number;
  ringCenterZ: number;
  ringDirection: number;
}

export interface KoiRingOptions {
  radius: number;
  spread: number;
  count: number;
  baseY: number;
  centerX?: number;
  centerZ?: number;
}

export interface KoiSchoolOptions {
  channels?: number[];
  perChannel?: number;
  centerZ?: number;
  rangeZ?: number;
  baseY?: number;
  scale?: number;
  ring?: KoiRingOptions;
}

export interface KoiSchool {
  group: THREE.Group;
  update(time: number): void;
  dispose(): void;
}

export function createKoiSchool(options: KoiSchoolOptions = {}): KoiSchool {
  const group = new THREE.Group();
  group.name = 'koi-school';
  const koiList: KoiRuntime[] = [];
  const bodyGeo = new THREE.SphereGeometry(1, 14, 10);
  bodyGeo.scale(0.048, 0.062, 0.17);
  const tailGeo = new THREE.BufferGeometry();
  const tailVerts = new Float32Array([
    0, 0, 0, 0, 0.085, -0.17, 0, 0, -0.1,
    0, 0, 0, 0, 0, -0.1, 0, -0.085, -0.17,
  ]);
  tailGeo.setAttribute('position', new THREE.BufferAttribute(tailVerts, 3));
  tailGeo.computeVertexNormals();
  const dorsalGeo = new THREE.BufferGeometry();
  const dorsalVerts = new Float32Array([
    0, 0.052, 0.06, 0, 0.115, -0.02, 0, 0.048, -0.07,
  ]);
  dorsalGeo.setAttribute('position', new THREE.BufferAttribute(dorsalVerts, 3));
  dorsalGeo.computeVertexNormals();
  const finColors = ['#ff7a2f', '#f4e8d8', '#ff9a4d', '#e9dccb', '#ffb35c', '#f7efe2'];
  const bodyMaterials: THREE.MeshStandardMaterial[] = [];
  const tailMaterials: THREE.MeshStandardMaterial[] = [];
  for (let variant = 0; variant < 4; variant++) {
    const texture = getKoiTexture(variant);
    const bodyMat = new THREE.MeshStandardMaterial({
      map: texture ?? undefined,
      color: '#ffffff',
      roughness: 0.36,
      metalness: 0.05,
      envMapIntensity: 0.7,
    });
    bodyMat.name = `koi-body-${variant}`;
    bodyMaterials.push(bodyMat);
    const tailMat = new THREE.MeshStandardMaterial({
      color: finColors[variant % finColors.length]!,
      roughness: 0.45,
      metalness: 0.02,
      transparent: true,
      opacity: 0.86,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    tailMat.name = `koi-fin-${variant}`;
    tailMaterials.push(tailMat);
  }
  const scaleMultiplier = options.scale ?? 1;
  let fishIndex = 0;
  const spawnKoi = (
    channelX: number,
    centerZ: number,
    rangeZ: number,
    lateral: number,
    phase: number,
    speed: number,
    baseY: number,
    ringRadius = 0,
    ringCenterX = 0,
    ringCenterZ = 0,
    ringDirection = 1,
  ): void => {
    const fish = new THREE.Group();
    const variant = fishIndex % bodyMaterials.length;
    const body = new THREE.Mesh(bodyGeo, bodyMaterials[variant]!);
    body.name = 'koi-body';
    fish.add(body);
    const tail = new THREE.Mesh(tailGeo, tailMaterials[variant]!);
    tail.position.z = -0.15;
    tail.name = 'koi-tail';
    fish.add(tail);
    const dorsal = new THREE.Mesh(dorsalGeo, tailMaterials[variant]!);
    dorsal.name = 'koi-dorsal';
    fish.add(dorsal);
    // Scale variation
    const scale = (0.85 + ((fishIndex * 37) % 10) * 0.035) * scaleMultiplier;
    fish.scale.setScalar(scale);
    group.add(fish);
    koiList.push({
      group: fish,
      tail,
      channelX,
      centerZ,
      rangeZ,
      lateral,
      phase,
      speed,
      baseY,
      ringRadius,
      ringCenterX,
      ringCenterZ,
      ringDirection,
    });
    fishIndex++;
  };
  const koiScale = lowPowerRendering ? 0.6 : 1;
  if (options.ring) {
    const ring = options.ring;
    const ringCount = Math.max(2, Math.round(ring.count * koiScale));
    for (let i = 0; i < ringCount; i++) {
      const radial = ring.radius + Math.sin(i * 2.37 + 0.6) * ring.spread;
      spawnKoi(
        0,
        0,
        0,
        0,
        (i / ringCount) * Math.PI * 2 + (i % 2) * 0.4,
        (0.13 + (i % 3) * 0.025) * (i % 2 === 0 ? 1 : -1) * 1.6,
        ring.baseY + (i % 3) * 0.035,
        radial,
        ring.centerX ?? 0,
        ring.centerZ ?? 0,
        i % 2 === 0 ? 1 : -1,
      );
    }
  } else {
    const channels = options.channels ?? [-1.78, 1.78];
    const perChannel = Math.max(1, Math.round((options.perChannel ?? 3) * koiScale));
    const centerZ = options.centerZ ?? -3.35;
    const baseRange = options.rangeZ ?? 4.15;
    const baseY = options.baseY ?? 0.105;
    for (const channelX of channels) {
      for (let i = 0; i < perChannel; i++) {
        spawnKoi(
          channelX,
          centerZ,
          baseRange - i * 0.25,
          0.1 + (i % 2) * 0.05,
          fishIndex * 1.9 + i * 0.7,
          0.13 + (i % 3) * 0.035,
          baseY + i * 0.035,
        );
      }
    }
  }
  function update(time: number): void {
    for (const koi of koiList) {
      if (koi.ringRadius > 0) {
        const angle = time * koi.speed + koi.phase;
        const bob = Math.sin(time * 0.8 + koi.phase) * 0.018;
        const x = koi.ringCenterX + Math.cos(angle) * koi.ringRadius;
        const z = koi.ringCenterZ + Math.sin(angle) * koi.ringRadius;
        const dx = -Math.sin(angle) * koi.ringRadius * koi.speed;
        const dz = Math.cos(angle) * koi.ringRadius * koi.speed;
        koi.group.position.set(x, koi.baseY + bob, z);
        koi.group.rotation.y = Math.atan2(dx, dz);
        koi.group.rotation.z = Math.sin(time * 2.0 + koi.phase) * 0.08;
        koi.tail.rotation.y = Math.sin(time * 10 + koi.phase * 3) * 0.55;
        continue;
      }
      const theta = time * koi.speed + koi.phase;
      const z = koi.centerZ + Math.sin(theta) * koi.rangeZ;
      const x = koi.channelX + Math.sin(theta * 1.7 + koi.phase) * koi.lateral;
      const dz = Math.cos(theta) * koi.rangeZ * koi.speed;
      const dx = Math.cos(theta * 1.7 + koi.phase) * koi.lateral * 1.7 * koi.speed;
      koi.group.position.set(x, koi.baseY + Math.sin(theta * 0.8 + koi.phase) * 0.018, z);
      koi.group.rotation.y = Math.atan2(dx, dz);
      koi.group.rotation.z = Math.sin(theta * 2.0 + koi.phase) * 0.08;
      koi.tail.rotation.y = Math.sin(time * 10 + koi.phase * 3) * 0.55;
    }
  }
  return {
    group,
    update,
    dispose() {
      for (const material of bodyMaterials) material.dispose();
      for (const material of tailMaterials) material.dispose();
      bodyGeo.dispose();
      tailGeo.dispose();
      dorsalGeo.dispose();
    },
  };
}
