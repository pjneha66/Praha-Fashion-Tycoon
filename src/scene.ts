import * as THREE from 'three';
import { WebGPURenderer } from 'three/webgpu';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import {
  appearanceSignature,
  defaultAppearance,
  normalizeAppearance,
  seededAppearance,
  type AnimationClipId,
  type CharacterAppearance,
  type ExpressionId,
} from './body.ts';
import {
  designSignature,
  normalizeDesign,
  type GarmentDesign,
} from './fashion.ts';
import type { GameState, Product } from './sim.ts';
import { createCharacter, type CharacterInstance } from './character.ts';
import { buildGarment, buildStaticGarmentGroup, type BuiltGarment } from './garments.ts';
import { addPart, createBuildContext, decorateTorso, addTorso, addSleeves, disposeBuildContext, garmentSignature, hexMix } from './garments-core.ts';
import { loftGeometry } from './garment-geometry.ts';
import { loadFaceTemplate } from './faceModel.ts';
import { Reflector } from 'three/addons/objects/Reflector.js';
import {
  CascadedShadows,
  RippleSimulation,
  RunwayPostFX,
  addClearcoatFlakes,
  addParallaxOcclusion,
  addPlanarReflection,
  createFoliage,
  createSmokeVolume,
  createWaterMaterial,
  fxTime,
  getNonCSMClone,
  loadPhotoscannedSet,
  lowPowerRendering,
  tileSource,
  type PhotoscannedSet,
} from './effects.ts';
import {
  SKY_PALETTES,
  addCaustics,
  createParticleSystem,
  createSdfStatue,
  createSkyDome,
  createSkyEnvironment,
  createWaterfallMaterial,
  type SkyPalette,
} from './fx-nature.ts';
import {
  createBalustrade,
  createBanners,
  createBlossomGrove,
  createCliffBackdrop,
  createGrassField,
  createHangingIvy,
  createKoiSchool,
  createPalaceAndColonnade,
  getLanternPaperMaterial,
  getWoodMaterial,
} from './garden.ts';
import {
  createFlowMapTexture,
  getMistTexture,
  getMossGroundTextureSet,
  getPetalTexture,
  getPondPebbleTextureSet,
} from './procedural.ts';

export type SceneMode = 'atelier' | 'boutique' | 'runway';
export type CameraView = 'front' | 'side' | 'rear' | 'orbit' | 'portrait' | 'detail';
export type BackgroundPreset = 'ivory' | 'rose' | 'midnight' | 'garden';
export type LightingPreset = 'softbox' | 'golden' | 'editorial' | 'cool';
export type QualityPreset = 'auto' | 'high' | 'medium' | 'low';
export type RunwayCameraMode = 'auto' | 'manual';

export interface AtelierOptions {
  design: GarmentDesign;
  appearance: CharacterAppearance;
  pose?: AnimationClipId;
  expression?: ExpressionId;
  background?: BackgroundPreset;
  lighting?: LightingPreset;
  cameraView?: CameraView;
  autoRotate?: boolean;
  photoMode?: boolean;
}

export interface SceneStats {
  fps: number;
  frameMs: number;
  backend: 'webgpu' | 'webgl2';
  quality: QualityPreset;
  pixelRatio: number;
  calls: number;
  triangles: number;
  batterySaving: boolean;
  mode: SceneMode;
}

export interface SceneCallbacks {
  onStats?: (stats: SceneStats) => void;
  onContextLost?: () => void;
  onContextRestored?: () => void;
}

export interface FashionScene {
  readonly mode: SceneMode;
  readonly backend: 'webgpu' | 'webgl2';
  update(state: GameState): void;
  setMode(mode: SceneMode): void;
  setAtelier(options: AtelierOptions): void;
  setRunway(products: Product[], appearances?: CharacterAppearance[], collectionName?: string): void;
  playRunway(): void;
  setRunwayCameraMode(mode: RunwayCameraMode): void;
  setCameraView(view: CameraView): void;
  setAutoRotate(enabled: boolean): void;
  setBackground(preset: BackgroundPreset): void;
  setLighting(preset: LightingPreset): void;
  setQuality(preset: QualityPreset): void;
  setBatterySaving(enabled: boolean): void;
  setPaused(paused: boolean): void;
  resetCamera(): void;
  stats(): SceneStats;
  dispose(): void;
}

type Renderer = THREE.WebGLRenderer | WebGPURenderer;

const RUNWAY_TOP = 0.32;
const THUMB_WIDTH = 320;
const THUMB_HEIGHT = 400;
const RUNWAY_START_Z = -10.35;
const RUNWAY_FRONT_Z = 1.85;
// Low golden-hour sun behind the palace, aligned between the cliff waterfalls.
const RUNWAY_SUN_POSITION = new THREE.Vector3(-11.0, 3.4, -17.0);
const RUNWAY_SUN_DIRECTION = RUNWAY_SUN_POSITION.clone().normalize();
// Sun directions for the atelier and boutique garden skies (position = direction * distance).
const ATELIER_SKY_SUN_POSITION = new THREE.Vector3(3.2, 5.2, -30.0);
const ATELIER_SKY_SUN_DIRECTION = ATELIER_SKY_SUN_POSITION.clone().normalize();
const BOUTIQUE_SKY_SUN_POSITION = new THREE.Vector3(-4.8, 4.4, -28.0);
const BOUTIQUE_SKY_SUN_DIRECTION = BOUTIQUE_SKY_SUN_POSITION.clone().normalize();

// ---------------------------------------------------------------------------
// Texture helpers
// ---------------------------------------------------------------------------

function makeCanvas(width: number, height: number): { canvas: HTMLCanvasElement; ctx: CanvasRenderingContext2D } {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas 2D is unavailable.');
  return { canvas, ctx };
}

function gradientTexture(stops: Array<[number, string]>, width = 512, height = 512, vignette = false): THREE.CanvasTexture {
  const { canvas, ctx } = makeCanvas(width, height);
  const gradient = ctx.createLinearGradient(0, 0, 0, height);
  for (const [offset, color] of stops) gradient.addColorStop(offset, color);
  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, width, height);
  if (vignette) {
    const radial = ctx.createRadialGradient(width / 2, height * 0.46, width * 0.12, width / 2, height * 0.5, width * 0.72);
    radial.addColorStop(0, 'rgba(0,0,0,0)');
    radial.addColorStop(0.72, 'rgba(0,0,0,0.04)');
    radial.addColorStop(1, 'rgba(0,0,0,0.22)');
    ctx.fillStyle = radial;
    ctx.fillRect(0, 0, width, height);
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.needsUpdate = true;
  return texture;
}

function contactShadowTexture(): THREE.CanvasTexture {
  const { canvas, ctx } = makeCanvas(256, 256);
  const gradient = ctx.createRadialGradient(128, 128, 4, 128, 128, 126);
  gradient.addColorStop(0, 'rgba(18,16,14,0.66)');
  gradient.addColorStop(0.48, 'rgba(18,16,14,0.34)');
  gradient.addColorStop(0.8, 'rgba(18,16,14,0.1)');
  gradient.addColorStop(1, 'rgba(18,16,14,0)');
  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, 256, 256);
  const texture = new THREE.CanvasTexture(canvas);
  texture.needsUpdate = true;
  return texture;
}

function floorTexture(base: string, alt: string, tile = 64, size = 512): THREE.CanvasTexture {
  const { canvas, ctx } = makeCanvas(size, size);
  for (let y = 0; y < size / tile; y++) {
    for (let x = 0; x < size / tile; x++) {
      ctx.fillStyle = (x + y) % 2 === 0 ? base : alt;
      ctx.fillRect(x * tile, y * tile, tile, tile);
    }
  }
  ctx.strokeStyle = 'rgba(60,50,42,0.12)';
  ctx.lineWidth = 1;
  for (let i = 0; i <= size / tile; i++) {
    ctx.beginPath();
    ctx.moveTo(i * tile, 0);
    ctx.lineTo(i * tile, size);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(0, i * tile);
    ctx.lineTo(size, i * tile);
    ctx.stroke();
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  texture.anisotropy = 4;
  texture.needsUpdate = true;
  return texture;
}

function studioBackdropTexture(background: BackgroundPreset): THREE.CanvasTexture {
  const palettes: Record<BackgroundPreset, Array<[number, string]>> = {
    ivory: [[0, '#f2efe9'], [0.48, '#e9e4db'], [0.78, '#dcd5c9'], [1, '#cfc7b9']],
    rose: [[0, '#f2e4df'], [0.5, '#e5d0c8'], [0.82, '#d4b8ae'], [1, '#c39f95']],
    midnight: [[0, '#2e3444'], [0.5, '#1d2331'], [0.84, '#121722'], [1, '#090d14']],
    garden: [[0, '#e9ede4'], [0.52, '#d1d9c8'], [0.84, '#aebca6'], [1, '#8d9f88']],
  };
  return gradientTexture(palettes[background], 512, 640, true);
}

function vanityMirrorTexture(): THREE.CanvasTexture {
  const { canvas, ctx } = makeCanvas(128, 256);
  const base = ctx.createLinearGradient(0, 0, 0, 256);
  base.addColorStop(0, '#3f4650');
  base.addColorStop(0.45, '#7d7b78');
  base.addColorStop(1, '#3a3632');
  ctx.fillStyle = base;
  ctx.fillRect(0, 0, 128, 256);
  const glow = ctx.createRadialGradient(64, 46, 4, 64, 46, 120);
  glow.addColorStop(0, 'rgba(255,236,200,0.62)');
  glow.addColorStop(0.5, 'rgba(255,226,185,0.18)');
  glow.addColorStop(1, 'rgba(255,226,185,0)');
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, 128, 256);
  ctx.strokeStyle = 'rgba(255,245,225,0.12)';
  ctx.lineWidth = 2;
  for (let i = -2; i < 6; i++) {
    ctx.beginPath();
    ctx.moveTo(i * 30 - 30, 256);
    ctx.lineTo(i * 30 + 30, 0);
    ctx.stroke();
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

function screenTexture(title: string, subtitle: string, collection: string, accent: string, dark = true): THREE.CanvasTexture {
  const { canvas, ctx } = makeCanvas(1024, 512);
  const bg = dark ? '#080b12' : '#f3eee4';
  const fg = dark ? '#f4ead7' : '#2c3430';
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, 1024, 512);
  // Art-deco geometric frame
  const glow = ctx.createLinearGradient(0, 0, 1024, 512);
  glow.addColorStop(0, 'rgba(210,172,105,0.16)');
  glow.addColorStop(0.5, 'rgba(210,172,105,0.02)');
  glow.addColorStop(1, 'rgba(210,172,105,0.12)');
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, 1024, 512);
  ctx.strokeStyle = accent;
  ctx.lineWidth = 4;
  ctx.strokeRect(28, 28, 968, 456);
  ctx.strokeStyle = 'rgba(210,172,105,0.42)';
  ctx.lineWidth = 1.5;
  ctx.strokeRect(44, 44, 936, 424);
  for (const side of [-1, 1]) {
    const cx = 512 + side * 400;
    for (let i = 0; i < 4; i++) {
      ctx.strokeStyle = `rgba(210,172,105,${0.32 - i * 0.06})`;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(cx - side * 70, 110 - i * 8);
      ctx.lineTo(cx, 210);
      ctx.lineTo(cx - side * 70, 400 + i * 8);
      ctx.stroke();
    }
  }
  ctx.fillStyle = fg;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = '128px Georgia, "Times New Roman", serif';
  ctx.fillText(title, 512, 208);
  ctx.fillStyle = accent;
  ctx.fillRect(354, 288, 316, 3);
  ctx.fillStyle = fg;
  ctx.font = '600 28px Inter, system-ui, sans-serif';
  ctx.fillText(subtitle.toUpperCase(), 512, 332);
  ctx.fillStyle = accent;
  ctx.font = '500 22px Inter, system-ui, sans-serif';
  ctx.fillText(collection.toUpperCase().slice(0, 34), 512, 382);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 4;
  texture.needsUpdate = true;
  return texture;
}

function sidePanelTexture(accent: string): THREE.CanvasTexture {
  const { canvas, ctx } = makeCanvas(256, 1024);
  ctx.fillStyle = '#090c13';
  ctx.fillRect(0, 0, 256, 1024);
  ctx.strokeStyle = accent;
  for (let i = 0; i < 10; i++) {
    ctx.globalAlpha = 0.12 + (i % 3) * 0.05;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(20, 120 + i * 70);
    ctx.lineTo(236, 60 + i * 70);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(236, 120 + i * 70);
    ctx.lineTo(20, 60 + i * 70);
    ctx.stroke();
  }
  ctx.globalAlpha = 0.75;
  ctx.fillStyle = accent;
  ctx.fillRect(0, 0, 10, 1024);
  ctx.fillRect(246, 0, 10, 1024);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.needsUpdate = true;
  return texture;
}

function signTexture(title: string, subtitle: string, background: string, foreground: string, accent: string): THREE.CanvasTexture {
  const { canvas, ctx } = makeCanvas(1024, 320);
  ctx.fillStyle = background;
  ctx.fillRect(0, 0, 1024, 320);
  ctx.strokeStyle = accent;
  ctx.lineWidth = 4;
  ctx.strokeRect(22, 22, 980, 276);
  ctx.fillStyle = foreground;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = '104px Georgia, "Times New Roman", serif';
  ctx.fillText(title, 512, 128);
  ctx.fillStyle = accent;
  ctx.fillRect(340, 200, 344, 3);
  ctx.fillStyle = foreground;
  ctx.font = '600 30px Inter, system-ui, sans-serif';
  ctx.fillText(subtitle, 512, 244);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.needsUpdate = true;
  return texture;
}

function flashTexture(): THREE.CanvasTexture {
  const { canvas, ctx } = makeCanvas(128, 128);
  const gradient = ctx.createRadialGradient(64, 64, 0, 64, 64, 64);
  gradient.addColorStop(0, 'rgba(255,255,255,1)');
  gradient.addColorStop(0.25, 'rgba(255,248,224,0.95)');
  gradient.addColorStop(0.55, 'rgba(255,232,180,0.35)');
  gradient.addColorStop(1, 'rgba(255,232,180,0)');
  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, 128, 128);
  ctx.fillStyle = 'rgba(255,255,255,0.92)';
  ctx.beginPath();
  for (let i = 0; i < 8; i++) {
    const angle = (i / 8) * Math.PI * 2;
    const radius = i % 2 === 0 ? 52 : 16;
    ctx.lineTo(64 + Math.cos(angle) * radius, 64 + Math.sin(angle) * radius);
  }
  ctx.closePath();
  ctx.fill();
  const texture = new THREE.CanvasTexture(canvas);
  texture.needsUpdate = true;
  return texture;
}

interface StudioEnvironment {
  texture: THREE.Texture;
  dispose(): void;
}

/**
 * Pre-filtered studio lighting environment (PMREM). Built from a tiny procedural room with
 * emissive softboxes so PBR materials (skin, hair, leather, silk, satin, eyes) receive
 * realistic soft reflections instead of flat uniform ambient light.
 */
function createStudioEnvironment(renderer: THREE.WebGLRenderer): StudioEnvironment | null {
  try {
    const pmrem = new THREE.PMREMGenerator(renderer);
    const envScene = new THREE.Scene();
    const geometries: THREE.BufferGeometry[] = [];
    const materials: THREE.Material[] = [];
    const addMat = (color: THREE.ColorRepresentation, intensity: number, side: THREE.Side = THREE.FrontSide): THREE.MeshBasicMaterial => {
      const material = new THREE.MeshBasicMaterial({ color, side });
      material.color.multiplyScalar(intensity);
      materials.push(material);
      return material;
    };
    const addBox = (w: number, h: number, d: number, material: THREE.Material, x: number, y: number, z: number, rx = 0, ry = 0): void => {
      const geometry = new THREE.BoxGeometry(w, h, d);
      geometries.push(geometry);
      const mesh = new THREE.Mesh(geometry, material);
      mesh.position.set(x, y, z);
      mesh.rotation.set(rx, ry, 0);
      envScene.add(mesh);
    };
    // Neutral studio shell
    addBox(18, 11, 18, addMat('#77736c', 0.85, THREE.BackSide), 0, 4.4, 0);
    addBox(18, 0.2, 18, addMat('#4a4640', 0.9), 0, -0.6, 0);
    // Softboxes: large overhead key, warm left key, cool right fill, narrow back rim
    addBox(7, 0.2, 6.5, addMat('#fff4e4', 6.2), 0, 7.0, 0.6);
    addBox(0.2, 4.6, 5.0, addMat('#ffe9cf', 4.8), -8.2, 2.8, 2.2, 0, 0.36);
    addBox(0.2, 3.6, 4.2, addMat('#d9e7ff', 2.4), 8.2, 2.3, 1.6, 0, -0.4);
    addBox(4.5, 0.2, 0.4, addMat('#ffd7ae', 4.2), 0.5, 5.2, -8.4);
    addBox(1.6, 0.16, 1.2, addMat('#fff8f0', 2.6), 2.6, 4.6, 5.8);
    const target = pmrem.fromScene(envScene, 0.035);
    for (const geometry of geometries) geometry.dispose();
    for (const material of materials) material.dispose();
    pmrem.dispose();
    return {
      texture: target.texture,
      dispose() { target.dispose(); },
    };
  } catch (error) {
    console.warn('Studio environment generation failed; falling back to gradient environment.', error);
    return null;
  }
}

function environmentTexture(): THREE.CanvasTexture {
  const { canvas, ctx } = makeCanvas(256, 128);
  const gradient = ctx.createLinearGradient(0, 0, 0, 128);
  gradient.addColorStop(0, '#fff6e8');
  gradient.addColorStop(0.4, '#d9d1c5');
  gradient.addColorStop(0.56, '#8e8579');
  gradient.addColorStop(0.72, '#5f584f');
  gradient.addColorStop(1, '#3e3934');
  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, 256, 128);
  const texture = new THREE.CanvasTexture(canvas);
  texture.mapping = THREE.EquirectangularReflectionMapping;
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.needsUpdate = true;
  return texture;
}

async function createRenderer(): Promise<{ renderer: Renderer; backend: 'webgpu' | 'webgl2' }> {
  const hasWebGPU = typeof navigator !== 'undefined' && 'gpu' in navigator && typeof VideoFrame !== 'undefined';
  if (hasWebGPU) {
    try {
      const candidate = new WebGPURenderer({ antialias: true, alpha: false });
      await candidate.init();
      return { renderer: candidate, backend: 'webgpu' };
    } catch (error) {
      console.warn('WebGPU initialization failed; using WebGL2 fallback.', error);
    }
  }
  const fallback = new THREE.WebGLRenderer({ antialias: true, alpha: false, powerPreference: 'high-performance' });
  return { renderer: fallback, backend: 'webgl2' };
}

function createMesh(
  parent: THREE.Object3D,
  geometry: THREE.BufferGeometry,
  material: THREE.Material,
  position: [number, number, number] = [0, 0, 0],
  rotation: [number, number, number] = [0, 0, 0],
  scale: [number, number, number] = [1, 1, 1],
  castShadow = true,
  receiveShadow = true,
): THREE.Mesh {
  const mesh = new THREE.Mesh(geometry, material);
  mesh.position.set(...position);
  mesh.rotation.set(...rotation);
  mesh.scale.set(...scale);
  mesh.castShadow = castShadow;
  mesh.receiveShadow = receiveShadow;
  parent.add(mesh);
  return mesh;
}

function seededRandom(seed: number): () => number {
  let value = (Math.floor(Math.abs(seed)) + 1) * 2654435761;
  return () => {
    value = (value * 1664525 + 1013904223) >>> 0;
    return value / 0x100000000;
  };
}

// ---------------------------------------------------------------------------
// Product thumbnails (actual locally rendered garments in the new studio)
// ---------------------------------------------------------------------------

let thumbnailRenderer: THREE.WebGLRenderer | null = null;
let thumbnailEnvironment: StudioEnvironment | null = null;
const thumbnailCache = new Map<string, string>();

function getThumbnailEnvironment(renderer: THREE.WebGLRenderer): THREE.Texture {
  if (!thumbnailEnvironment) {
    const created = createStudioEnvironment(renderer);
    thumbnailEnvironment = created;
  }
  return thumbnailEnvironment ? thumbnailEnvironment.texture : environmentTexture();
}

export function renderDesignThumbnail(
  designInput: GarmentDesign,
  appearanceInput: CharacterAppearance = defaultAppearance('female'),
  width = THUMB_WIDTH,
  height = THUMB_HEIGHT,
): string {
  if (typeof document === 'undefined') return '';
  const design = normalizeDesign(designInput);
  const appearance = normalizeAppearance(appearanceInput);
  const key = `${designSignature(design)}|${appearanceSignature(appearance)}|${width}x${height}`;
  const cached = thumbnailCache.get(key);
  if (cached) {
    thumbnailCache.delete(key);
    thumbnailCache.set(key, cached);
    return cached;
  }
  try {
    if (!thumbnailRenderer) {
      thumbnailRenderer = new THREE.WebGLRenderer({ antialias: true, alpha: false, preserveDrawingBuffer: true, powerPreference: 'low-power' });
      thumbnailRenderer.setPixelRatio(1);
      thumbnailRenderer.outputColorSpace = THREE.SRGBColorSpace;
      thumbnailRenderer.toneMapping = THREE.ACESFilmicToneMapping;
      thumbnailRenderer.toneMappingExposure = 1.03;
      thumbnailRenderer.shadowMap.enabled = true;
      thumbnailRenderer.shadowMap.type = THREE.PCFSoftShadowMap;
    }
    const renderer = thumbnailRenderer;
    renderer.setSize(width, height, false);
    const scene = new THREE.Scene();
    scene.background = new THREE.Color('#e9e5de');
    scene.environment = getThumbnailEnvironment(renderer);
    scene.environmentIntensity = 0.45;
    const camera = new THREE.PerspectiveCamera(27, width / height, 0.1, 30);
    camera.position.set(0.72, 1.15, 4.35);
    camera.lookAt(0, 0.93, 0);
    const hemi = new THREE.HemisphereLight(0xfff7ec, 0x8a8178, 1.1);
    scene.add(hemi);
    const keyLight = new THREE.DirectionalLight(0xfff4e2, 2.5);
    keyLight.position.set(-2.4, 4.4, 3.8);
    keyLight.castShadow = true;
    keyLight.shadow.mapSize.set(768, 768);
    keyLight.shadow.camera.left = -1.3;
    keyLight.shadow.camera.right = 1.3;
    keyLight.shadow.camera.top = 2.2;
    keyLight.shadow.camera.bottom = -0.2;
    keyLight.shadow.bias = -0.0005;
    keyLight.shadow.normalBias = 0.015;
    scene.add(keyLight);
    const fill = new THREE.DirectionalLight(0xe5eeff, 0.8);
    fill.position.set(3, 2.1, 2.4);
    scene.add(fill);
    const rim = new THREE.DirectionalLight(0xffd9ae, 1.3);
    rim.position.set(0.6, 3.2, -3.4);
    scene.add(rim);
    const floorMat = new THREE.MeshStandardMaterial({ color: '#d8d1c5', roughness: 0.86 });
    const floor = new THREE.Mesh(new THREE.CircleGeometry(2.2, 48), floorMat);
    floor.rotation.x = -Math.PI / 2;
    floor.receiveShadow = true;
    scene.add(floor);
    const shadowTex = contactShadowTexture();
    const shadowMat = new THREE.MeshBasicMaterial({ map: shadowTex, transparent: true, opacity: 0.42, depthWrite: false });
    const shadow = new THREE.Mesh(new THREE.PlaneGeometry(1.15, 1.15), shadowMat);
    shadow.rotation.x = -Math.PI / 2;
    shadow.position.y = 0.003;
    scene.add(shadow);
    const character = createCharacter(appearance, { outfit: design, clip: 'pose', expression: 'confident', lod: 'high' });
    character.root.position.y = 0;
    scene.add(character.root);
    character.update(0.05);
    character.update(0.05);
    // The scene shares cached garment/skin materials with the main renderer, where they carry
    // cascaded-shadow defines. The thumbnail renderer has no CSM, so swap in plain clones.
    const thumbnailRestores: Array<{ mesh: THREE.Mesh; material: THREE.Material | THREE.Material[] }> = [];
    const needsCSMSwap = (entry: THREE.Material): boolean =>
      Boolean((entry as unknown as { defines?: Record<string, unknown> }).defines?.USE_CSM);
    scene.traverse((object) => {
      const mesh = object as THREE.Mesh;
      if (!mesh.isMesh) return;
      const material = mesh.material;
      if (Array.isArray(material)) {
        if (material.some(needsCSMSwap)) {
          thumbnailRestores.push({ mesh, material });
          mesh.material = material.map((entry) => (needsCSMSwap(entry) ? getNonCSMClone(entry) : entry));
        }
      } else if (material && needsCSMSwap(material)) {
        thumbnailRestores.push({ mesh, material });
        mesh.material = getNonCSMClone(material);
      }
    });
    renderer.render(scene, camera);
    for (const restore of thumbnailRestores) restore.mesh.material = restore.material;
    const dataUrl = renderer.domElement.toDataURL('image/jpeg', 0.88);
    character.dispose();
    scene.remove(character.root);
    floor.geometry.dispose();
    floorMat.dispose();
    shadow.geometry.dispose();
    shadowMat.dispose();
    shadowTex.dispose();
    thumbnailCache.set(key, dataUrl);
    while (thumbnailCache.size > 48) {
      const oldest = thumbnailCache.keys().next().value;
      if (oldest === undefined) break;
      thumbnailCache.delete(oldest);
    }
    return dataUrl;
  } catch (error) {
    console.warn('Could not render product thumbnail.', error);
    return '';
  }
}

export function disposeThumbnailRenderer(): void {
  thumbnailEnvironment?.dispose();
  thumbnailEnvironment = null;
  thumbnailRenderer?.dispose();
  thumbnailRenderer = null;
  thumbnailCache.clear();
}

// ---------------------------------------------------------------------------
// Scene mount
// ---------------------------------------------------------------------------

export async function mountScene(host: HTMLElement, callbacks: SceneCallbacks = {}): Promise<FashionScene> {
  const { renderer, backend } = await createRenderer();
  const mobileLite = lowPowerRendering;
  const webglRenderer = renderer instanceof THREE.WebGLRenderer ? renderer : null;
  if (webglRenderer) await loadFaceTemplate(webglRenderer);
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5));
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.02;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  const canvas = renderer.domElement;
  canvas.style.touchAction = 'none';
  host.append(canvas);

  // Photoscanned CC0 material sets (Poly Haven) for the runway stage. Loaded before the scene is
  // assembled so the first frame already shows the marble, steel plate and granite surfaces.
  let runwayScans: { marble: PhotoscannedSet; metal: PhotoscannedSet; granite: PhotoscannedSet } | null = null;
  if (webglRenderer) {
    const anisotropy = Math.min(8, webglRenderer.capabilities.getMaxAnisotropy());
    const baseUrl = import.meta.env.BASE_URL || './';
    const [marble, metal, granite] = await Promise.all([
      loadPhotoscannedSet(baseUrl, 'marble_01', anisotropy),
      loadPhotoscannedSet(baseUrl, 'metal_plate_02', anisotropy),
      loadPhotoscannedSet(baseUrl, 'granite_tile_02', anisotropy),
    ]);
    runwayScans = { marble, metal, granite };
  }

  const crowdTime = { value: 0 };
  const scene = new THREE.Scene();
  scene.background = new THREE.Color('#e8e4dc');
  const studioEnv = renderer instanceof THREE.WebGLRenderer ? createStudioEnvironment(renderer) : null;
  const envTexture = studioEnv ? studioEnv.texture : environmentTexture();
  const runwaySkyEnv = webglRenderer ? createSkyEnvironment(webglRenderer, RUNWAY_SUN_DIRECTION.clone(), SKY_PALETTES.golden, 0.42) : null;
  const atelierSkyEnv = webglRenderer ? createSkyEnvironment(webglRenderer, ATELIER_SKY_SUN_DIRECTION.clone(), SKY_PALETTES.ivory, 0.46) : null;
  scene.environment = envTexture;
  scene.environmentIntensity = 0.45;
  scene.fog = new THREE.FogExp2('#e3a578', 0);

  const camera = new THREE.PerspectiveCamera(33, 1, 0.1, 90);
  camera.position.set(0, 1.0, 4.25);
  const controls = new OrbitControls(camera, canvas);
  controls.enableDamping = true;
  controls.dampingFactor = 0.075;
  controls.enablePan = true;
  controls.screenSpacePanning = true;
  controls.minDistance = 0.7;
  controls.maxDistance = 18;
  controls.maxPolarAngle = Math.PI * 0.497;
  controls.target.set(0, 0.94, 0);
  let userInteracted = false;
  controls.addEventListener('start', () => { userInteracted = true; });

  const hemiLight = new THREE.HemisphereLight(0xfff7ec, 0x7d7469, 0.55);
  scene.add(hemiLight);
  const keyLight = new THREE.DirectionalLight(0xfff3e2, 2.9);
  keyLight.position.set(-3.8, 5.4, 3.9);
  keyLight.castShadow = true;
  keyLight.shadow.mapSize.set(1024, 1024);
  keyLight.shadow.camera.left = -6;
  keyLight.shadow.camera.right = 6;
  keyLight.shadow.camera.top = 7;
  keyLight.shadow.camera.bottom = -3;
  keyLight.shadow.camera.near = 1;
  keyLight.shadow.camera.far = 26;
  keyLight.shadow.bias = -0.0005;
  keyLight.shadow.normalBias = 0.018;
  scene.add(keyLight);
  const fillLight = new THREE.DirectionalLight(0xe8f0ff, 0.55);
  fillLight.position.set(4.6, 2.7, 3.4);
  scene.add(fillLight);
  const rimLight = new THREE.DirectionalLight(0xffd8ae, 1.55);
  rimLight.position.set(1.2, 4.2, -5.2);
  scene.add(rimLight);
  const studioFill = new THREE.PointLight(0xffe8cf, 0.22, 8, 2);
  studioFill.position.set(0, 2.8, 1.6);
  scene.add(studioFill);

  // Cascaded shadow maps replace the single key-light shadow. Three cascade lights follow the
  // camera frustum (practical split, faded hand-off); the original keyLight just supplies the
  // light direction and colour, while fill/rim remain regular directional lights.
  let cascadedShadows: CascadedShadows | null = null;
  if (webglRenderer) {
    cascadedShadows = new CascadedShadows({
      camera,
      parent: scene,
      cascades: mobileLite ? 2 : 3,
      maxFar: mobileLite ? 20 : 28,
      shadowMapSize: mobileLite ? 512 : 1024,
      lightDirection: new THREE.Vector3(3.8, -5.4, -3.9),
      lightIntensity: 2.9,
    });
    keyLight.visible = false;
    keyLight.castShadow = false;
    keyLight.intensity = 0;
  }
  const csmify = (root: THREE.Object3D): void => {
    cascadedShadows?.applyTo(root);
  };
  // Mobile lite: characters/garments live on layer 1 so the planar reflection pass (layer 0) skips
  // their many skinned draw calls while the main camera still renders them.
  const applyMobileCharLayer = (root: THREE.Object3D): void => {
    if (!mobileLite) return;
    root.traverse((object) => { object.layers.set(1); });
  };
  const applyKeyLight = (color: THREE.ColorRepresentation, intensity: number, position: [number, number, number]): void => {
    keyLight.color.set(color);
    keyLight.position.set(position[0], position[1], position[2]);
    if (cascadedShadows) {
      keyLight.intensity = 0;
      cascadedShadows.setLight(keyLight.color, intensity, position);
    } else {
      keyLight.intensity = intensity;
    }
  };

  const ownedMaterials: THREE.Material[] = [];
  const ownedTextures: THREE.Texture[] = [];
  const materialCache = new Map<string, THREE.Material>();

  function sceneTexture<T extends THREE.Texture>(texture: T): T {
    ownedTextures.push(texture);
    return texture;
  }

  function envMaterial(color: string, roughness = 0.7, metalness = 0, extra: Partial<THREE.MeshStandardMaterialParameters> = {}): THREE.MeshStandardMaterial {
    const key = `${color}|${roughness}|${metalness}|${JSON.stringify(extra)}`;
    const cached = materialCache.get(key);
    if (cached) return cached as THREE.MeshStandardMaterial;
    const material = new THREE.MeshStandardMaterial({ color, roughness, metalness, ...extra });
    materialCache.set(key, material);
    ownedMaterials.push(material);
    return material;
  }

  function emissiveMaterial(color: string, intensity = 1.2): THREE.MeshStandardMaterial {
    return envMaterial(color, 0.42, 0.05, { emissive: new THREE.Color(color), emissiveIntensity: intensity });
  }

  // ---- Shared scanned palace materials, garden systems & staging helpers ----
  const tileOwned = (source: THREE.Texture | null | undefined, rx: number, ry: number, ox = 0, oy = 0): THREE.Texture | undefined => {
    const copy = tileSource(source ?? null, rx, ry, ox, oy);
    if (!copy) return undefined;
    ownedTextures.push(copy);
    return copy;
  };
  const sharedMarble = runwayScans?.marble ?? null;
  const sharedGranite = runwayScans?.granite ?? null;

  const palaceStoneMap = tileOwned(sharedMarble?.map, 1.4, 2.6);
  const palaceStoneNormal = tileOwned(sharedMarble?.normalMap, 1.4, 2.6);
  const palaceStoneRough = tileOwned(sharedMarble?.roughnessMap, 1.4, 2.6);
  const palaceStoneHeight = tileOwned(sharedMarble?.heightMap, 1.4, 2.6);
  const palaceStoneMat = new THREE.MeshStandardMaterial({
    color: '#e2d2bc',
    ...(palaceStoneMap ? { map: palaceStoneMap } : {}),
    ...(palaceStoneNormal ? { normalMap: palaceStoneNormal } : {}),
    normalScale: new THREE.Vector2(0.55, 0.55),
    ...(palaceStoneRough ? { roughnessMap: palaceStoneRough } : {}),
    roughness: 0.4,
    metalness: 0.06,
    envMapIntensity: 0.65,
  });
  palaceStoneMat.name = 'palace-photoscanned-marble';
  ownedMaterials.push(palaceStoneMat);
  if (palaceStoneHeight) addParallaxOcclusion(palaceStoneMat, { heightMap: palaceStoneHeight, scale: 0.016, steps: mobileLite ? 4 : 8 });
  const palaceDarkMap = tileOwned(sharedGranite?.map, 1.6, 2.2);
  const palaceDarkNormal = tileOwned(sharedGranite?.normalMap, 1.6, 2.2);
  const palaceDarkMat = new THREE.MeshStandardMaterial({
    color: '#7a7068',
    ...(palaceDarkMap ? { map: palaceDarkMap } : {}),
    ...(palaceDarkNormal ? { normalMap: palaceDarkNormal } : {}),
    normalScale: new THREE.Vector2(0.8, 0.8),
    roughness: 0.6,
    metalness: 0.12,
    envMapIntensity: 0.5,
  });
  palaceDarkMat.name = 'palace-photoscanned-granite';
  ownedMaterials.push(palaceDarkMat);
  const inlayGold = new THREE.MeshStandardMaterial({ color: '#c9a25c', roughness: 0.24, metalness: 0.96, envMapIntensity: 0.9 });
  const inlayDark = new THREE.MeshStandardMaterial({ color: '#23252d', roughness: 0.3, metalness: 0.7, envMapIntensity: 0.7 });
  ownedMaterials.push(inlayGold, inlayDark);

  const mossGroundSet = getMossGroundTextureSet();
  const mossPavingMat = new THREE.MeshStandardMaterial({
    color: '#8e9a78',
    ...(mossGroundSet.map ? { map: mossGroundSet.map } : {}),
    ...(mossGroundSet.normalMap ? { normalMap: mossGroundSet.normalMap } : {}),
    normalScale: new THREE.Vector2(0.9, 0.9),
    roughness: 0.95,
    metalness: 0.02,
    envMapIntensity: 0.32,
  });
  mossPavingMat.name = 'moss-valley-floor-shared';
  ownedMaterials.push(mossPavingMat);
  const granitePavingMap = tileOwned(sharedGranite?.map, 1, 1);
  const granitePavingNormal = tileOwned(sharedGranite?.normalMap, 1, 1);
  const granitePavingRough = tileOwned(sharedGranite?.roughnessMap, 1, 1);
  const granitePavingMat = new THREE.MeshStandardMaterial({
    color: '#8c8278',
    ...(granitePavingMap ? { map: granitePavingMap } : {}),
    ...(granitePavingNormal ? { normalMap: granitePavingNormal } : {}),
    normalScale: new THREE.Vector2(0.7, 0.7),
    ...(granitePavingRough ? { roughnessMap: granitePavingRough } : {}),
    roughness: 0.6,
    metalness: 0.1,
    envMapIntensity: 0.42,
  });
  granitePavingMat.name = 'courtyard-granite-paving-shared';
  ownedMaterials.push(granitePavingMat);
  const pebbleGroundSet = getPondPebbleTextureSet();
  const pebbleFloorMap = tileOwned(pebbleGroundSet.map, 1, 1);
  const pebbleFloorNormal = tileOwned(pebbleGroundSet.normalMap, 1, 1);
  const koiPoolFloorMat = new THREE.MeshStandardMaterial({
    color: '#9a8468',
    ...(pebbleFloorMap ? { map: pebbleFloorMap } : {}),
    ...(pebbleFloorNormal ? { normalMap: pebbleFloorNormal } : {}),
    normalScale: new THREE.Vector2(0.8, 0.8),
    roughness: 0.84,
    metalness: 0.03,
    envMapIntensity: 0.35,
  });
  koiPoolFloorMat.name = 'koi-pool-pebble-caustics';
  ownedMaterials.push(koiPoolFloorMat);
  addCaustics(koiPoolFloorMat, { strength: 0.9, color: '#ffd28c' });

  const sharedWaterFlow = sceneTexture(createFlowMapTexture(0, -1, 0.5));
  const sharedRillFallFlow = sceneTexture(createFlowMapTexture(0, -1, 0.95));
  const sharedCliffFallFlow = sceneTexture(createFlowMapTexture(0, -1, 0.8));
  const rillWaterfallMat = createWaterfallMaterial({
    flowMap: sharedRillFallFlow,
    speed: 1.15,
    opacity: 0.85,
    color: '#1c3d47',
    foamColor: '#e8d8c2',
    sunDirection: RUNWAY_SUN_DIRECTION,
  });
  ownedMaterials.push(rillWaterfallMat);
  const cliffWaterfallMat = createWaterfallMaterial({
    flowMap: sharedCliffFallFlow,
    speed: 0.8,
    opacity: 0.7,
    color: '#27424b',
    foamColor: '#ecd5ba',
    sunDirection: RUNWAY_SUN_DIRECTION,
  });
  ownedMaterials.push(cliffWaterfallMat);
  const petalTex = getPetalTexture();
  const mistTex = getMistTexture();

  const particleSystems: THREE.Points[] = [];
  const waterMaterials: THREE.ShaderMaterial[] = [];
  const skyDomes: Partial<Record<SceneMode, ReturnType<typeof createSkyDome>>> = {};
  const koiSchools: Partial<Record<SceneMode, ReturnType<typeof createKoiSchool>>> = {};
  const rippleSimulation: RippleSimulation | null = webglRenderer ? new RippleSimulation(mobileLite ? 40 : 64, mobileLite ? 200 : 320) : null;
  let atelierReflector: Reflector | null = null;
  let atelierWaterMaterial: THREE.ShaderMaterial | null = null;
  let boutiqueReflector: Reflector | null = null;
  let boutiqueWaterMaterial: THREE.ShaderMaterial | null = null;
  let runwayReflector: Reflector | null = null;
  let waterMaterial: THREE.ShaderMaterial | null = null;
  let runwayPostFX: RunwayPostFX | null = null;
  let waterfallDropTimer = 0;
  let ambientRippleTimer = 0;
  const waterMeshes: THREE.Mesh[] = [];
  const smokeVolumes: Array<{ mesh: THREE.Mesh; material: THREE.ShaderMaterial; inverse: THREE.Matrix4 }> = [];
  const gtaoHidden: THREE.Object3D[] = [];
  const atelierGtaoHidden: THREE.Object3D[] = [];
  const boutiqueGtaoHidden: THREE.Object3D[] = [];
  const runwayGodAnchors: Array<{ position: THREE.Vector3; intensity: number }> = [
    { position: RUNWAY_SUN_POSITION.clone(), intensity: 0.95 },
    { position: new THREE.Vector3(0, 6.5, -8.2), intensity: 0.6 },
    { position: new THREE.Vector3(0.4, 7.0, 1.0), intensity: 0.14 },
  ];
  const atelierGodAnchors: Array<{ position: THREE.Vector3; intensity: number }> = [
    { position: ATELIER_SKY_SUN_POSITION.clone(), intensity: 0.85 },
    { position: new THREE.Vector3(0, 3.4, -8.3), intensity: 0.5 },
    { position: new THREE.Vector3(0.4, 2.0, 3.0), intensity: 0.12 },
  ];
  const boutiqueGodAnchors: Array<{ position: THREE.Vector3; intensity: number }> = [
    { position: BOUTIQUE_SKY_SUN_POSITION.clone(), intensity: 0.8 },
    { position: new THREE.Vector3(0, 3.6, -8.3), intensity: 0.55 },
    { position: new THREE.Vector3(0, 2.4, 2.6), intensity: 0.12 },
  ];

  const palaceTemplate = createPalaceAndColonnade(palaceStoneMat, palaceDarkMat, inlayGold);

  const scaleGeometryUv = (geometry: THREE.BufferGeometry, sx: number, sy: number): THREE.BufferGeometry => {
    const uv = geometry.attributes.uv as THREE.BufferAttribute | undefined;
    if (uv) {
      for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * sx, uv.getY(i) * sy);
      uv.needsUpdate = true;
    }
    return geometry;
  };
  const addGroundRect = (target: THREE.Object3D, x0: number, x1: number, z0: number, z1: number, material: THREE.Material, y = -0.035, tile = 3.4): THREE.Mesh => {
    const w = x1 - x0;
    const d = z1 - z0;
    const geo = scaleGeometryUv(new THREE.PlaneGeometry(w, d), w / tile, d / tile);
    const mesh = createMesh(target, geo, material, [(x0 + x1) / 2, y, (z0 + z1) / 2], [-Math.PI / 2, 0, 0], [1, 1, 1], false, true);
    mesh.name = 'garden-moss-ground';
    return mesh;
  };
  const addParticle = (target: THREE.Group, options: Parameters<typeof createParticleSystem>[0], hidden?: THREE.Object3D[]): THREE.Points => {
    const system = createParticleSystem(options);
    target.add(system);
    particleSystems.push(system);
    const material = system.material as THREE.ShaderMaterial;
    ownedMaterials.push(material);
    hidden?.push(system);
    return system;
  };
  const addLanternLights = (target: THREE.Group, points: Array<{ position: THREE.Vector3; intensity: number; radius: number }>): void => {
    for (const lightPoint of points) {
      const lanternLight = new THREE.PointLight(0xffb066, lightPoint.intensity, lightPoint.radius, 2);
      lanternLight.position.copy(lightPoint.position);
      target.add(lanternLight);
    }
  };
  const addGuardianLion = (
    target: THREE.Group,
    x: number,
    z: number,
    options: { sunDirection: THREE.Vector3; sunColor: string; ambientColor: string; rotationY: number; layerOne: boolean; hidden: THREE.Object3D[] },
  ): void => {
    createMesh(target, new THREE.BoxGeometry(0.92, 1.12, 0.92), palaceStoneMat, [x, 0.56, z], [0, 0, 0], [1, 1, 1], true, true);
    createMesh(target, new THREE.BoxGeometry(1.02, 0.12, 1.02), inlayGold, [x, 1.16, z], [0, 0, 0], [1, 1, 1], false, true);
    createMesh(target, new THREE.BoxGeometry(0.78, 0.06, 0.78), inlayGold, [x, 0.86, z], [0, 0, 0], [1, 1, 1], false, false);
    createMesh(target, new THREE.BoxGeometry(1.02, 0.16, 1.02), palaceDarkMat, [x, 0.08, z], [0, 0, 0], [1, 1, 1], true, true);
    const guardian = createSdfStatue({
      sunDirection: options.sunDirection,
      stoneColor: '#e0d3bf',
      sunColor: options.sunColor,
      ambientColor: options.ambientColor,
      scale: 1.22,
    });
    guardian.position.set(x, 1.91, z);
    guardian.rotation.y = options.rotationY;
    if (options.layerOne) guardian.layers.set(1);
    target.add(guardian);
    options.hidden.push(guardian);
  };
  const addIvyMesh = (target: THREE.Group, anchors: Parameters<typeof createHangingIvy>[0], layerOne = true, seed?: number): void => {
    const ivy = createHangingIvy(anchors, seed);
    if (!ivy) return;
    if (layerOne) ivy.layers.set(1);
    target.add(ivy);
  };
  const addCliffScenery = (
    target: THREE.Group,
    cliffs: ReturnType<typeof createCliffBackdrop>,
    ivyAnchors: Parameters<typeof createHangingIvy>[0],
    hidden: THREE.Object3D[],
    mistCount = 60,
  ): void => {
    target.add(cliffs.group);
    cliffs.group.traverse((object) => {
      if ((object as THREE.Mesh).isMesh) object.layers.set(1);
    });
    ivyAnchors.push(...cliffs.ivyAnchors);
    for (const fall of cliffs.waterfalls) {
      const height = fall.topY - fall.bottomY;
      const sheet = createMesh(
        target,
        new THREE.PlaneGeometry(fall.width, height, 1, 8),
        cliffWaterfallMat,
        [fall.x, fall.bottomY + height / 2, fall.z],
        [0, fall.x < 0 ? 0.1 : -0.1, 0],
        [1, 1, 1],
        false,
        false,
      );
      sheet.layers.set(1);
      sheet.renderOrder = 4;
      sheet.name = 'cliff-waterfall';
      hidden.push(sheet);
    }
    if (mistTex) {
      for (const origin of cliffs.mistOrigins) {
        addParticle(
          target,
          {
            kind: 'mist',
            count: mistCount,
            texture: mistTex,
            origin,
            area: [3.0, 3.2, 1.6],
            size: 0.95,
            opacity: 0.22,
            color: '#ffe2c8',
            seed: 51 + Math.round(origin[0] * 3 + origin[2]),
            speed: 0.32,
          },
          hidden,
        );
      }
    }
  };

  const atelierGroup = new THREE.Group();
  atelierGroup.name = 'atelier';
  const boutiqueGroup = new THREE.Group();
  boutiqueGroup.name = 'boutique';
  const runwayGroup = new THREE.Group();
  runwayGroup.name = 'runway';
  scene.add(atelierGroup, boutiqueGroup, runwayGroup);

  const shadowTex = sceneTexture(contactShadowTexture());
  const shadowMat = new THREE.MeshBasicMaterial({ map: shadowTex, transparent: true, opacity: 0.34, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 });
  ownedMaterials.push(shadowMat);

  // ------------------------------- Atelier -------------------------------
  // Clean 360° cyclorama studio (shown in Product photography mode)
  const atelierStudio: {
    backdrop: THREE.Mesh | null;
    floor: THREE.Mesh | null;
    disc: THREE.Mesh | null;
    ring: THREE.Mesh | null;
  } = { backdrop: null, floor: null, disc: null, ring: null };
  const atelierProps = new THREE.Group();
  atelierProps.name = 'studio-lighting-rig';
  atelierGroup.add(atelierProps);
  const atelierBackdrops: Record<BackgroundPreset, THREE.CanvasTexture> = {
    ivory: sceneTexture(studioBackdropTexture('ivory')),
    rose: sceneTexture(studioBackdropTexture('rose')),
    midnight: sceneTexture(studioBackdropTexture('midnight')),
    garden: sceneTexture(studioBackdropTexture('garden')),
  };
  let backdropMaterial: THREE.MeshBasicMaterial;
  {
    const studioFloor = new THREE.Mesh(
      new THREE.CircleGeometry(5.6, 64),
      envMaterial('#d7d1c6', 0.86, 0.01),
    );
    studioFloor.rotation.x = -Math.PI / 2;
    studioFloor.receiveShadow = true;
    studioFloor.name = 'studio-base-floor';
    atelierGroup.add(studioFloor);
    atelierStudio.floor = studioFloor;
    // Seamless 360° cyclorama so every camera angle stays inside the studio
    backdropMaterial = new THREE.MeshBasicMaterial({ map: atelierBackdrops.ivory, side: THREE.BackSide });
    ownedMaterials.push(backdropMaterial);
    const backdrop = createMesh(atelierGroup, new THREE.CylinderGeometry(5.55, 5.55, 6.6, 56, 1, true), backdropMaterial, [0, 2.7, 0], [0, 0, 0], [1, 1, 1], false, false);
    backdrop.name = 'studio-backdrop';
    atelierStudio.backdrop = backdrop;
    // Flush studio floor disc
    const floorDisc = createMesh(atelierGroup, new THREE.CircleGeometry(2.6, 64), envMaterial('#dcd6cb', 0.88), [0, 0.001, 0], [-Math.PI / 2, 0, 0], [1, 1, 1], false, true);
    floorDisc.name = 'studio-floor';
    atelierStudio.disc = floorDisc;
    // Subtle floor ring line
    const ring = createMesh(atelierGroup, new THREE.RingGeometry(1.02, 1.04, 64), envMaterial('#c6bdaf', 0.8), [0, 0.002, 0], [-Math.PI / 2, 0, 0], [1, 1, 1], false, false);
    ring.name = 'studio-floor-ring';
    atelierStudio.ring = ring;
  }
  const atelierShadow = createMesh(atelierGroup, new THREE.PlaneGeometry(1.45, 1.45), shadowMat, [0, 0.004, 0], [-Math.PI / 2, 0, 0], [1, 1, 1], false, false);
  atelierShadow.name = 'atelier-contact-shadow';
  const softboxMat = emissiveMaterial('#fff6ea', 0.95);
  const softboxFrameMat = envMaterial('#2e302f', 0.55, 0.15);
  {
    // Overhead softbox
    const topBox = createMesh(atelierProps, new THREE.BoxGeometry(2.1, 0.06, 1.25), softboxMat, [0, 3.55, 0.3], [0.08, 0, 0], [1, 1, 1], false, false);
    topBox.name = 'overhead-softbox';
    createMesh(atelierProps, new THREE.BoxGeometry(2.22, 0.03, 1.37), softboxFrameMat, [0, 3.59, 0.3], [0.08, 0, 0], [1, 1, 1], false, false);
    // Side softboxes with stands
    for (const side of [-1, 1]) {
      const box = createMesh(atelierProps, new THREE.BoxGeometry(0.06, 1.85, 1.15), softboxMat, [side * 2.92, 1.72, -0.55], [0.02, side * -0.82, side * 0.05], [1, 1, 1], false, false);
      box.name = 'softbox';
      createMesh(atelierProps, new THREE.BoxGeometry(0.03, 1.98, 1.27), softboxFrameMat, [side * 2.98, 1.72, -0.61], [0.02, side * -0.82, side * 0.05], [1, 1, 1], false, false);
      createMesh(atelierProps, new THREE.CylinderGeometry(0.022, 0.028, 3.0, 10), softboxFrameMat, [side * 3.25, 1.45, -0.78], [0, 0, 0], [1, 1, 1], false, false);
      for (let leg = 0; leg < 3; leg++) {
        const angle = (leg / 3) * Math.PI * 2 + side;
        createMesh(atelierProps, new THREE.CylinderGeometry(0.015, 0.018, 0.72, 8), softboxFrameMat, [side * 3.25 + Math.cos(angle) * 0.24, 0.28, -0.78 + Math.sin(angle) * 0.24], [Math.sin(angle) * 0.65, 0, -Math.cos(angle) * 0.65], [1, 1, 1], false, false);
      }
    }
  }

  // Open-air palace courtyard studio (normal Atelier mode): polished marble dais inside a koi moat,
  // shape-grammar palace gate and cloister, SDF guardians, blossom grove, cliffs, waterfall and sky.
  const atelierGarden = new THREE.Group();
  atelierGarden.name = 'atelier-palace-courtyard';
  atelierGroup.add(atelierGarden);
  const ATELIER_MOAT_OUTER = 4.3;
  {
    const daisRadius = 2.78;
    const moatOuter = ATELIER_MOAT_OUTER;
    const waterY = -0.095;
    const moatFloorY = -0.42;

    // Polished photoscanned marble dais with clearcoat flakes and gold inlays
    const daisMap = tileOwned(sharedMarble?.map, 1.3, 1.3);
    const daisNormal = tileOwned(sharedMarble?.normalMap, 1.3, 1.3);
    const daisRough = tileOwned(sharedMarble?.roughnessMap, 1.3, 1.3);
    const atelierDaisMat = new THREE.MeshPhysicalMaterial({
      color: '#e6dbca',
      ...(daisMap ? { map: daisMap } : {}),
      ...(daisNormal ? { normalMap: daisNormal } : {}),
      normalScale: new THREE.Vector2(0.25, 0.25),
      ...(daisRough ? { roughnessMap: daisRough } : {}),
      roughness: 0.24,
      metalness: 0.05,
      clearcoat: 1.0,
      clearcoatRoughness: 0.055,
      envMapIntensity: 0.32,
    });
    atelierDaisMat.name = 'atelier-marble-dais';
    ownedMaterials.push(atelierDaisMat);
    addClearcoatFlakes(atelierDaisMat, { scale: 44, strength: 0.18, sparkle: 0.55, tint: '#ffe7c6', lightDirection: [-0.3, 0.82, 0.48] });
    const dais = new THREE.Mesh(new THREE.CylinderGeometry(daisRadius, daisRadius, 0.62, 96), atelierDaisMat);
    dais.position.set(0, -0.31, 0);
    dais.receiveShadow = true;
    dais.name = 'atelier-marble-dais';
    atelierGarden.add(dais);
    createMesh(atelierGarden, new THREE.RingGeometry(2.58, 2.72, 96), inlayGold, [0, 0.004, 0], [-Math.PI / 2, 0, 0], [1, 1, 1], false, false);
    createMesh(atelierGarden, new THREE.RingGeometry(1.02, 1.048, 96), inlayGold, [0, 0.004, 0], [-Math.PI / 2, 0, 0], [1, 1, 1], false, false);
    createMesh(atelierGarden, new THREE.RingGeometry(0.56, 0.59, 64), inlayDark, [0, 0.0035, 0], [-Math.PI / 2, 0, 0], [1, 1, 1], false, false);

    // Sunken koi moat: pebble floor with caustics, basin wall, marble coping, planar reflection + refraction
    const moatFloorGeo = scaleGeometryUv(new THREE.RingGeometry(daisRadius + 0.02, moatOuter, 96, 4), (moatOuter * 2) / 0.78, (moatOuter * 2) / 0.78);
    const moatFloor = createMesh(atelierGarden, moatFloorGeo, koiPoolFloorMat, [0, moatFloorY, 0], [-Math.PI / 2, 0, 0], [1, 1, 1], false, false);
    moatFloor.name = 'atelier-koi-moat-floor';
    const basinMat = new THREE.MeshStandardMaterial({ color: '#3a383f', roughness: 0.58, metalness: 0.5, envMapIntensity: 0.4, side: THREE.DoubleSide });
    ownedMaterials.push(basinMat);
    const outerWall = createMesh(atelierGarden, new THREE.CylinderGeometry(moatOuter, moatOuter, 0.4, 96, 1, true), basinMat, [0, -0.2, 0], [0, 0, 0], [1, 1, 1], false, true);
    outerWall.name = 'atelier-moat-outer-wall';
    const copingGeo = scaleGeometryUv(new THREE.RingGeometry(moatOuter, moatOuter + 0.24, 96, 1), 1.2, 1.2);
    createMesh(atelierGarden, copingGeo, palaceStoneMat, [0, 0.004, 0], [-Math.PI / 2, 0, 0], [1, 1, 1], false, true).name = 'atelier-moat-coping';
    createMesh(atelierGarden, new THREE.RingGeometry(moatOuter + 0.04, moatOuter + 0.08, 96), inlayGold, [0, 0.008, 0], [-Math.PI / 2, 0, 0], [1, 1, 1], false, false);

    // Paved granite courtyard ring and mossy valley floor
    const courtyardGeo = scaleGeometryUv(new THREE.RingGeometry(moatOuter + 0.24, 9.3, 96, 6), (9.3 * 2) / 2.2, (9.3 * 2) / 2.2);
    createMesh(atelierGarden, courtyardGeo, granitePavingMat, [0, -0.002, 0], [-Math.PI / 2, 0, 0], [1, 1, 1], false, true).name = 'atelier-courtyard-paving';
    const mossGeo = scaleGeometryUv(new THREE.RingGeometry(moatOuter + 0.24, 48, 72, 6), (48 * 2) / 3.4, (48 * 2) / 3.4);
    createMesh(atelierGarden, mossGeo, mossPavingMat, [0, -0.032, 0], [-Math.PI / 2, 0, 0], [1, 1, 1], false, true).name = 'atelier-moss-ground';

    if (webglRenderer) {
      atelierReflector = new Reflector(new THREE.CircleGeometry(moatOuter - 0.005, 64), {
        clipBias: 0.003,
        textureWidth: 512,
        textureHeight: 512,
        color: 0xffffff,
        multisample: 0,
      });
      atelierReflector.rotation.x = -Math.PI / 2;
      atelierReflector.position.set(0, waterY - 0.016, 0);
      atelierReflector.renderOrder = -100;
      atelierReflector.name = 'atelier-planar-reflector';
      atelierReflector.camera.layers.set(0);
      atelierGarden.add(atelierReflector);
      const reflectionTexture = atelierReflector.getRenderTarget().texture;
      const reflectionMatrix = (atelierReflector.material as THREE.ShaderMaterial).uniforms.textureMatrix.value as THREE.Matrix4;
      if (rippleSimulation) {
        atelierWaterMaterial = createWaterMaterial({
          reflectionTexture,
          reflectionMatrix,
          rippleTexture: rippleSimulation.texture,
          rippleTexel: rippleSimulation.texel,
          rippleStrength: 0.15,
          flowMap: sharedWaterFlow,
          color: '#12414a',
          tint: '#ecfff8',
          foamColor: '#ffe6c8',
        });
        ownedMaterials.push(atelierWaterMaterial);
        waterMaterials.push(atelierWaterMaterial);
      }
    }
    let atelierWaterSurface: THREE.Material;
    if (atelierWaterMaterial) {
      atelierWaterSurface = atelierWaterMaterial;
    } else {
      const fallbackWater = new THREE.MeshPhysicalMaterial({ color: '#0a1a22', roughness: 0.08, metalness: 0.4, clearcoat: 0.7, envMapIntensity: 1.1 });
      ownedMaterials.push(fallbackWater);
      atelierWaterSurface = fallbackWater;
    }
    const moatWater = createMesh(atelierGarden, new THREE.RingGeometry(daisRadius + 0.01, moatOuter - 0.02, 96, 1), atelierWaterSurface, [0, waterY, 0], [-Math.PI / 2, 0, 0], [1, 1, 1], false, false);
    moatWater.layers.set(1);
    moatWater.name = 'atelier-koi-moat-water';
    atelierGtaoHidden.push(moatWater);

    koiSchools.atelier = createKoiSchool({
      ring: { radius: 3.55, spread: 0.16, count: 8, baseY: -0.27, centerX: 0, centerZ: 0 },
      scale: 1.35,
    });
    atelierGarden.add(koiSchools.atelier.group);

    // Shape-grammar palace gate + cloister around the courtyard (cloned from the shared template)
    const atelierPalace = palaceTemplate.group.clone(true);
    atelierPalace.name = 'atelier-palace';
    atelierGarden.add(atelierPalace);
    addLanternLights(atelierGarden, palaceTemplate.lightPoints);
    const atelierIvyAnchors: Parameters<typeof createHangingIvy>[0] = [...palaceTemplate.ivyAnchors];
    const atelierBanners = createBanners(palaceTemplate.bannerAnchors);
    if (atelierBanners) atelierGarden.add(atelierBanners);

    // SDF guardian lions on plinths flanking the path to the gate
    for (const side of [-1, 1]) {
      addGuardianLion(atelierGarden, side * 4.25, -6.55, {
        sunDirection: new THREE.Vector3(-0.42, 0.72, 0.55).normalize(),
        sunColor: '#ffd7a4',
        ambientColor: '#8b96c4',
        rotationY: side * -0.16,
        layerOne: true,
        hidden: atelierGtaoHidden,
      });
    }

    // Low distant cliffs with a central waterfall framed by the palace gate
    const atelierCliffs = createCliffBackdrop({
      z: -32,
      scaleX: 1.15,
      scaleY: 0.5,
      falls: [
        { x: -4.35, width: 1.8, topY: 8.6 },
        { x: 4.35, width: 1.8, topY: 8.6 },
        { x: -10.2, width: 2.4, topY: 8.0 },
        { x: 10.6, width: 2.0, topY: 7.2 },
      ],
    });
    addCliffScenery(atelierGarden, atelierCliffs, atelierIvyAnchors, atelierGtaoHidden, 46);

    // Space-colonization blossom grove
    const atelierGrove = createBlossomGrove([
      { x: -2.6, z: -11.3, scale: 1.0, seed: 131 },
      { x: 2.65, z: -11.5, scale: 1.02, seed: 143 },
      { x: -3.1, z: -14.6, scale: 1.08, seed: 157 },
      { x: 3.2, z: -14.9, scale: 1.06, seed: 163 },
      { x: -8.8, z: -11.5, scale: 1.12, seed: 21 },
      { x: 9.0, z: -11.8, scale: 1.14, seed: 35 },
      { x: -6.4, z: -15.6, scale: 1.2, seed: 53 },
      { x: 6.6, z: -16.0, scale: 1.2, seed: 67 },
      { x: -10.4, z: -4.0, scale: 1.05, seed: 11 },
      { x: 10.4, z: -4.2, scale: 1.02, seed: 23 },
      { x: -10.8, z: 2.2, scale: 1.0, seed: 37 },
      { x: 10.8, z: 2.6, scale: 1.0, seed: 41 },
      { x: -9.2, z: 7.6, scale: 1.02, seed: 71 },
      { x: 9.4, z: 7.4, scale: 1.0, seed: 83 },
      { x: 0.5, z: 11.5, scale: 1.08, seed: 97 },
    ]);
    atelierGarden.add(atelierGrove.group);
    atelierGrove.group.traverse((object) => {
      if ((object as THREE.Mesh).isMesh) object.layers.set(1);
    });

    const atelierGrass = createGrassField([
      { x0: -14, x1: -2.8, z0: -15.5, z1: -8.8, count: 110 },
      { x0: 2.8, x1: 14, z0: -15.5, z1: -8.8, count: 110 },
      { x0: -8, x1: 8, z0: -22, z1: -15.5, count: 90, y: -0.02 },
      { x0: -16, x1: -9.4, z0: -8, z1: 9, count: 110 },
      { x0: 9.4, x1: 16, z0: -8, z1: 9, count: 110 },
      { x0: -11, x1: 11, z0: 9.5, z1: 14, count: 60 },
    ]);
    if (atelierGrass) {
      atelierGrass.layers.set(1);
      atelierGarden.add(atelierGrass);
    }
    addIvyMesh(atelierGarden, atelierIvyAnchors, true, 616);

    // Golden-hour sky dome with volumetric clouds, drifting petals and lantern embers
    const atelierSky = createSkyDome(ATELIER_SKY_SUN_DIRECTION, 0.44, SKY_PALETTES.ivory);
    atelierSky.mesh.layers.set(1);
    atelierGarden.add(atelierSky.mesh);
    atelierGtaoHidden.push(atelierSky.mesh);
    skyDomes.atelier = atelierSky;

    if (petalTex) {
      addParticle(
        atelierGarden,
        {
          kind: 'petal',
          count: 130,
          texture: petalTex,
          origin: [0, 0.2, -3.5],
          area: [15, 9, 15],
          size: 0.075,
          opacity: 0.85,
          color: '#ffe0e8',
          seed: 17,
        },
        atelierGtaoHidden,
      );
    }
    if (mistTex) {
      addParticle(
        atelierGarden,
        {
          kind: 'ember',
          count: 40,
          texture: mistTex,
          origin: [-2.93, 3.3, -7.4],
          area: [0.9, 2.6, 4.0],
          size: 0.028,
          opacity: 0.6,
          color: '#ffc46b',
          seed: 91,
        },
        atelierGtaoHidden,
      );
      addParticle(
        atelierGarden,
        {
          kind: 'ember',
          count: 40,
          texture: mistTex,
          origin: [2.93, 3.3, -7.4],
          area: [0.9, 2.6, 4.0],
          size: 0.028,
          opacity: 0.6,
          color: '#ffc46b',
          seed: 95,
        },
        atelierGtaoHidden,
      );
    }
  }

  // Studio guests watching the fitting from the courtyard edge (world dressing: people)
  const atelierSpectators: CharacterInstance[] = [];
  {
    const guests: Array<{ x: number; z: number; garment: GarmentDesign['garment']; color: string; fabric: GarmentDesign['fabric']; clip: AnimationClipId; accessory: CharacterAppearance['accessory']; expression: ExpressionId }> = [
      { x: -4.7, z: 2.3, garment: 'blazer', color: '#6d7b8f', fabric: 'wool', clip: 'idle', accessory: 'handbag', expression: 'smile' },
      { x: 4.6, z: 1.6, garment: 'coat', color: '#b88a6f', fabric: 'linen', clip: 'shop', accessory: 'tote', expression: 'confident' },
      { x: 4.9, z: -2.4, garment: 'dress', color: '#9d7f97', fabric: 'silk', clip: 'holdBags', accessory: 'necklace', expression: 'smile' },
    ];
    guests.forEach((guest, index) => {
      const appearance = seededAppearance(910 + index * 71);
      appearance.accessory = guest.accessory;
      const design = normalizeDesign({ garment: guest.garment, fabric: guest.fabric, color: guest.color, pattern: 'solid', patternColor: '#efe3d1' });
      const person = createCharacter(appearance, { outfit: design, clip: guest.clip, lod: 'low', expression: guest.expression });
      person.root.position.set(guest.x, 0, guest.z);
      person.root.rotation.y = Math.atan2(-guest.x, -guest.z);
      atelierGarden.add(person.root);
      applyMobileCharLayer(person.root);
      atelierSpectators.push(person);
    });
  }

  // Background presets recolour the palace garden sky, fog and bounce light in the open-air atelier
  const ATELIER_SKY_PRESETS: Record<BackgroundPreset, {
    palette: SkyPalette;
    cloudCover: number;
    background: string;
    fog: string;
    fogDensity: number;
    hemiGround: string;
    hemiColor?: string;
    hemiScale: number;
    keyScale: number;
    exposureScale: number;
    envScale: number;
  }> = {
    ivory: {
      palette: SKY_PALETTES.ivory,
      cloudCover: 0.44,
      background: '#dfe7ef',
      fog: '#e3e6e2',
      fogDensity: 0.0032,
      hemiGround: '#6f6a61',
      hemiScale: 0.85,
      keyScale: 0.62,
      exposureScale: 0.78,
      envScale: 1,
    },
    rose: {
      palette: SKY_PALETTES.rose,
      cloudCover: 0.4,
      background: '#e6a98f',
      fog: '#e7a58e',
      fogDensity: 0.0055,
      hemiGround: '#4f3a3d',
      hemiScale: 0.78,
      keyScale: 0.6,
      exposureScale: 0.76,
      envScale: 0.75,
    },
    midnight: {
      palette: SKY_PALETTES.midnight,
      cloudCover: 0.34,
      background: '#0a1020',
      fog: '#0c1324',
      fogDensity: 0.008,
      hemiGround: '#1a1a24',
      hemiColor: '#93a7dc',
      hemiScale: 0.55,
      keyScale: 0.34,
      exposureScale: 0.82,
      envScale: 0.35,
    },
    garden: {
      palette: SKY_PALETTES.garden,
      cloudCover: 0.45,
      background: '#bcd6e8',
      fog: '#c6d6d0',
      fogDensity: 0.0032,
      hemiGround: '#4c5a3e',
      hemiScale: 0.88,
      keyScale: 0.64,
      exposureScale: 0.78,
      envScale: 1,
    },
  };

  function syncAtelierSetVisibility(): void {
    const natural = !atelierPhotoMode;
    atelierGarden.visible = natural;
    if (atelierStudio.backdrop) atelierStudio.backdrop.visible = !natural;
    if (atelierStudio.floor) atelierStudio.floor.visible = !natural;
    if (atelierStudio.disc) atelierStudio.disc.visible = !natural;
    if (atelierStudio.ring) atelierStudio.ring.visible = !natural;
    const sky = skyDomes.atelier;
    if (sky) sky.mesh.visible = natural;
  }

  // ------------------------------- Boutique -------------------------------
  const boutiqueDisplay = new THREE.Group();
  boutiqueGroup.add(boutiqueDisplay);
  const boutiqueSlots = [{ x: -4.15, z: -0.9 }, { x: -1.38, z: -0.9 }, { x: 1.38, z: -0.9 }, { x: 4.15, z: -0.9 }];
  const boutiqueRackAnchors = [
    { x: -5.1, z: -2.7, yaw: Math.PI / 2 },
    { x: -5.1, z: -0.2, yaw: Math.PI / 2 },
    { x: 5.1, z: -2.7, yaw: -Math.PI / 2 },
    { x: 5.1, z: -0.2, yaw: -Math.PI / 2 },
  ];
  const boutiqueShoppers: CharacterInstance[] = [];
  let boutiqueModels: Array<{ character: CharacterInstance; slot: number }> = [];
  let boutiqueRacks: Array<{ group: THREE.Group; built: BuiltGarment }> = [];
  let boutiqueSignature = '';
  let boutiqueState: GameState | null = null;
  let boutiqueSky: ReturnType<typeof createSkyDome> | null = null;
  {
    // Palace terrace floor: polished photoscanned marble with planar reflections and clearcoat flakes
    const floorW = 12.6;
    const floorD = 12.7;
    const floorCenterZ = 1.65;
    const floorMap = tileOwned(sharedMarble?.map, 2.2, 2.2);
    const floorNormal = tileOwned(sharedMarble?.normalMap, 2.2, 2.2);
    const floorRough = tileOwned(sharedMarble?.roughnessMap, 2.2, 2.2);
    const boutiqueFloorMat = new THREE.MeshPhysicalMaterial({
      color: '#e2d7c6',
      ...(floorMap ? { map: floorMap } : {}),
      ...(floorNormal ? { normalMap: floorNormal } : {}),
      normalScale: new THREE.Vector2(0.24, 0.24),
      ...(floorRough ? { roughnessMap: floorRough } : {}),
      roughness: 0.26,
      metalness: 0.06,
      clearcoat: 1.0,
      clearcoatRoughness: 0.06,
      envMapIntensity: 0.2,
    });
    boutiqueFloorMat.name = 'boutique-photoscanned-marble';
    ownedMaterials.push(boutiqueFloorMat);
    addClearcoatFlakes(boutiqueFloorMat, { scale: 46, strength: 0.16, sparkle: 0.45, tint: '#ffe8c4', lightDirection: [-0.3, 0.82, 0.48] });
    if (webglRenderer) {
      boutiqueReflector = new Reflector(new THREE.PlaneGeometry(floorW, floorD), {
        clipBias: 0.003,
        textureWidth: 768,
        textureHeight: 768,
        color: 0xffffff,
        multisample: 0,
      });
      boutiqueReflector.rotation.x = -Math.PI / 2;
      boutiqueReflector.position.set(0, -0.045, floorCenterZ);
      boutiqueReflector.renderOrder = -100;
      boutiqueReflector.name = 'boutique-planar-reflector';
      boutiqueReflector.camera.layers.set(0);
      boutiqueGroup.add(boutiqueReflector);
      const reflectionTexture = boutiqueReflector.getRenderTarget().texture;
      const reflectionMatrix = (boutiqueReflector.material as THREE.ShaderMaterial).uniforms.textureMatrix.value as THREE.Matrix4;
      addPlanarReflection(boutiqueFloorMat, {
        texture: reflectionTexture,
        matrix: reflectionMatrix,
        strength: 0.4,
        tint: '#f2e3d0',
      });
      if (rippleSimulation) {
        boutiqueWaterMaterial = createWaterMaterial({
          reflectionTexture,
          reflectionMatrix,
          rippleTexture: rippleSimulation.texture,
          rippleTexel: rippleSimulation.texel,
          rippleStrength: 0.18,
          flowMap: sharedWaterFlow,
          color: '#0f3d48',
          tint: '#f2fff9',
          foamColor: '#ffe6c8',
        });
        ownedMaterials.push(boutiqueWaterMaterial);
        waterMaterials.push(boutiqueWaterMaterial);
      }
    }
    const boutiqueFloor = createMesh(boutiqueGroup, new THREE.PlaneGeometry(floorW, floorD), boutiqueFloorMat, [0, 0, floorCenterZ], [-Math.PI / 2, 0, 0], [1, 1, 1], false, true);
    boutiqueFloor.layers.set(1);
    boutiqueFloor.name = 'boutique-marble-floor';
    // Gold border inlays framing the terrace
    for (const side of [-1, 1]) {
      createMesh(boutiqueGroup, new THREE.BoxGeometry(0.035, 0.012, floorD - 0.3), inlayGold, [side * (floorW / 2 - 0.18), 0.012, floorCenterZ], [0, 0, 0], [1, 1, 1], false, false);
    }
    for (const z of [-4.45, 7.78]) {
      createMesh(boutiqueGroup, new THREE.BoxGeometry(floorW - 0.36, 0.012, 0.035), inlayGold, [0, 0.012, z], [0, 0, 0], [1, 1, 1], false, false);
    }

    // Garden ground around the terrace (moss valley floor) and paving strips beside the koi pond
    addGroundRect(boutiqueGroup, -42, -floorW / 2, -42, 42, mossPavingMat, -0.035, 3.4);
    addGroundRect(boutiqueGroup, floorW / 2, 42, -42, 42, mossPavingMat, -0.035, 3.4);
    addGroundRect(boutiqueGroup, -floorW / 2, floorW / 2, -42, -8.38, mossPavingMat, -0.035, 3.4);
    addGroundRect(boutiqueGroup, -floorW / 2, floorW / 2, 8.0, 42, mossPavingMat, -0.035, 3.4);
    for (const side of [-1, 1]) {
      addGroundRect(boutiqueGroup, side * 4.92, side * (floorW / 2), -8.38, -4.7, granitePavingMat, -0.004, 2.2);
    }

    // Flush koi pond between the terrace and the palace gate: pebble floor with caustics, marble coping
    const pondZ0 = -8.3;
    const pondZ1 = -4.72;
    const pondW = 9.6;
    const pondDepth = pondZ1 - pondZ0;
    const pondCenterZ = (pondZ0 + pondZ1) / 2;
    const pondY = -0.015;
    const pondFloorGeo = scaleGeometryUv(new THREE.PlaneGeometry(pondW, pondDepth), pondW / 0.78, pondDepth / 0.78);
    const pondFloor = createMesh(boutiqueGroup, pondFloorGeo, koiPoolFloorMat, [0, -0.36, pondCenterZ], [-Math.PI / 2, 0, 0], [1, 1, 1], false, true);
    pondFloor.name = 'boutique-koi-pond-floor';
    for (const side of [-1, 1]) {
      createMesh(boutiqueGroup, new THREE.BoxGeometry(0.1, 0.4, pondDepth + 0.16), palaceDarkMat, [side * (pondW / 2 + 0.05), -0.18, pondCenterZ], [0, 0, 0], [1, 1, 1], false, true);
    }
    createMesh(boutiqueGroup, new THREE.BoxGeometry(pondW + 0.2, 0.4, 0.1), palaceDarkMat, [0, -0.18, pondZ0 - 0.05], [0, 0, 0], [1, 1, 1], false, true);
    createMesh(boutiqueGroup, new THREE.BoxGeometry(pondW + 0.2, 0.4, 0.1), palaceDarkMat, [0, -0.18, pondZ1 + 0.05], [0, 0, 0], [1, 1, 1], false, true);
    createMesh(boutiqueGroup, new THREE.BoxGeometry(pondW + 0.3, 0.075, 0.22), palaceStoneMat, [0, 0.03, pondZ1 + 0.12], [0, 0, 0], [1, 1, 1], false, true);
    createMesh(boutiqueGroup, new THREE.BoxGeometry(pondW + 0.3, 0.025, 0.05), inlayGold, [0, 0.075, pondZ1 + 0.12], [0, 0, 0], [1, 1, 1], false, false);
    let boutiqueWaterSurface: THREE.Material;
    if (boutiqueWaterMaterial) {
      boutiqueWaterSurface = boutiqueWaterMaterial;
    } else {
      const fallbackWater = new THREE.MeshPhysicalMaterial({ color: '#0a1a22', roughness: 0.08, metalness: 0.4, clearcoat: 0.7, envMapIntensity: 1.1 });
      ownedMaterials.push(fallbackWater);
      boutiqueWaterSurface = fallbackWater;
    }
    const pondWater = createMesh(boutiqueGroup, new THREE.PlaneGeometry(pondW - 0.06, pondDepth - 0.06), boutiqueWaterSurface, [0, pondY, pondCenterZ], [-Math.PI / 2, 0, 0], [1, 1, 1], false, false);
    pondWater.layers.set(1);
    pondWater.name = 'boutique-koi-pond-water';
    boutiqueGtaoHidden.push(pondWater);

    koiSchools.boutique = createKoiSchool({
      channels: [-3.1, -1.05, 1.05, 3.1],
      perChannel: 2,
      centerZ: pondCenterZ,
      rangeZ: 1.12,
      baseY: -0.24,
      scale: 1.35,
    });
    boutiqueGroup.add(koiSchools.boutique.group);

    // Turned marble balustrade between the shop terrace and the koi pond
    const balustrade = createBalustrade({
      width: 11.6,
      z: -4.6,
      height: 0.96,
      opening: 2.5,
      material: palaceStoneMat,
      gold: inlayGold,
    });
    boutiqueGroup.add(balustrade);

    // Shape-grammar palace gate + cloister behind the pond; boutique name plaque in the tower
    const boutiquePalace = palaceTemplate.group.clone(true);
    boutiquePalace.name = 'boutique-palace';
    boutiqueGroup.add(boutiquePalace);
    addLanternLights(boutiqueGroup, palaceTemplate.lightPoints);
    const boutiqueIvyAnchors: Parameters<typeof createHangingIvy>[0] = [...palaceTemplate.ivyAnchors];
    const boutiqueBanners = createBanners(palaceTemplate.bannerAnchors);
    if (boutiqueBanners) boutiqueGroup.add(boutiqueBanners);

    const boutiqueSign = sceneTexture(signTexture('PRAHA', 'A T E L I E R', '#f4efe5', '#363a32', '#a68d6a'));
    const boutiqueSignMat = new THREE.MeshStandardMaterial({
      map: boutiqueSign,
      emissive: new THREE.Color('#ffffff'),
      emissiveMap: boutiqueSign,
      emissiveIntensity: 0.5,
      roughness: 0.72,
      metalness: 0.02,
    });
    ownedMaterials.push(boutiqueSignMat);
    createMesh(boutiqueGroup, new THREE.PlaneGeometry(5.0, 1.57), boutiqueSignMat, [0, 6.35, -8.18], [0, 0, 0], [1, 1, 1], false, false);
    createMesh(boutiqueGroup, new THREE.BoxGeometry(5.18, 0.07, 0.1), inlayGold, [0, 7.17, -8.2], [0, 0, 0], [1, 1, 1], false, false);
    createMesh(boutiqueGroup, new THREE.BoxGeometry(5.18, 0.07, 0.1), inlayGold, [0, 5.53, -8.2], [0, 0, 0], [1, 1, 1], false, false);
    for (const side of [-1, 1]) {
      createMesh(boutiqueGroup, new THREE.BoxGeometry(0.07, 1.72, 0.1), inlayGold, [side * 2.54, 6.35, -8.2], [0, 0, 0], [1, 1, 1], false, false);
    }

    // SDF guardian lions on marble plinths flanking the terrace
    for (const side of [-1, 1]) {
      addGuardianLion(boutiqueGroup, side * 4.3, -4.05, {
        sunDirection: new THREE.Vector3(-0.42, 0.72, 0.55).normalize(),
        sunColor: '#ffcf9a',
        ambientColor: '#8b96c4',
        rotationY: side * -0.16,
        layerOne: true,
        hidden: boutiqueGtaoHidden,
      });
    }

    // Distant cliffs, blossom grove, grass, ivy, waterfalls and mist
    const boutiqueCliffs = createCliffBackdrop({ z: -32, scaleX: 1.1, scaleY: 0.5 });
    addCliffScenery(boutiqueGroup, boutiqueCliffs, boutiqueIvyAnchors, boutiqueGtaoHidden, 46);

    const boutiqueGrove = createBlossomGrove([
      { x: -8.6, z: -10.6, scale: 1.12, seed: 13 },
      { x: 8.8, z: -10.9, scale: 1.14, seed: 27 },
      { x: -6.9, z: -14.6, scale: 1.2, seed: 39 },
      { x: 7.1, z: -15.0, scale: 1.22, seed: 51 },
      { x: -10.5, z: -4.6, scale: 1.05, seed: 63 },
      { x: 10.6, z: -4.4, scale: 1.05, seed: 75 },
      { x: -10.9, z: 2.4, scale: 1.0, seed: 87 },
      { x: 11.0, z: 2.6, scale: 1.0, seed: 99 },
      { x: -9.6, z: 8.2, scale: 1.05, seed: 111 },
      { x: 9.8, z: 8.0, scale: 1.02, seed: 123 },
    ]);
    boutiqueGroup.add(boutiqueGrove.group);
    boutiqueGrove.group.traverse((object) => {
      if ((object as THREE.Mesh).isMesh) object.layers.set(1);
    });

    const boutiqueGrass = createGrassField([
      { x0: -16, x1: -6.6, z0: -14, z1: 8, count: 140 },
      { x0: 6.6, x1: 16, z0: -14, z1: 8, count: 140 },
      { x0: -7, x1: 7, z0: -17, z1: -9.2, count: 70, y: -0.02 },
      { x0: -9.5, x1: 9.5, z0: 8.3, z1: 13, count: 50 },
    ]);
    if (boutiqueGrass) {
      boutiqueGrass.layers.set(1);
      boutiqueGroup.add(boutiqueGrass);
    }
    addIvyMesh(boutiqueGroup, boutiqueIvyAnchors, true, 727);

    // Two spouts pour from the palace gate piers into the koi pond (flow-mapped waterfall sheets + spray)
    for (const side of [-1, 1]) {
      createMesh(boutiqueGroup, new THREE.BoxGeometry(0.82, 0.13, 0.38), palaceDarkMat, [side * 1.78, 2.12, -8.38], [0, 0, 0], [1, 1, 1], true, true);
      createMesh(boutiqueGroup, new THREE.BoxGeometry(0.76, 0.045, 0.05), inlayGold, [side * 1.78, 2.05, -8.2], [0, 0, 0], [1, 1, 1], false, false);
      const fall = createMesh(boutiqueGroup, new THREE.PlaneGeometry(0.72, 2.12, 1, 7), rillWaterfallMat, [side * 1.78, 1.06, -8.14], [0, 0, 0], [1, 1, 1], false, false);
      fall.layers.set(1);
      fall.renderOrder = 4;
      fall.name = 'boutique-rill-waterfall';
      boutiqueGtaoHidden.push(fall);
    }

    const boutiqueSkyDome = createSkyDome(BOUTIQUE_SKY_SUN_DIRECTION, 0.42, SKY_PALETTES.golden);
    boutiqueSkyDome.mesh.layers.set(1);
    boutiqueGroup.add(boutiqueSkyDome.mesh);
    boutiqueGtaoHidden.push(boutiqueSkyDome.mesh);
    boutiqueSky = boutiqueSkyDome;
    skyDomes.boutique = boutiqueSkyDome;

    if (petalTex) {
      addParticle(
        boutiqueGroup,
        {
          kind: 'petal',
          count: 150,
          texture: petalTex,
          origin: [0, 0.2, -3.0],
          area: [17, 9.5, 16],
          size: 0.075,
          opacity: 0.85,
          color: '#ffe0e8',
          seed: 7,
        },
        boutiqueGtaoHidden,
      );
    }
    if (mistTex) {
      for (const side of [-1, 1]) {
        addParticle(
          boutiqueGroup,
          {
            kind: 'mist',
            count: 34,
            texture: mistTex,
            origin: [side * 1.78, 0.16, -8.0],
            area: [0.62, 0.42, 0.5],
            size: 0.21,
            opacity: 0.3,
            color: '#ffe9d4',
            seed: 31 + side,
            speed: 0.6,
          },
          boutiqueGtaoHidden,
        );
        addParticle(
          boutiqueGroup,
          {
            kind: 'ember',
            count: 36,
            texture: mistTex,
            origin: [side * 2.93, 3.3, -7.4],
            area: [0.9, 2.6, 4.0],
            size: 0.028,
            opacity: 0.6,
            color: '#ffc46b',
            seed: 191 + side,
          },
          boutiqueGtaoHidden,
        );
      }
    }

    // Display plinths (mannequins) and side clothing racks
    for (const slot of boutiqueSlots) {
      createMesh(boutiqueGroup, new THREE.CylinderGeometry(0.42, 0.47, 0.26, 36), palaceStoneMat, [slot.x, 0.13, slot.z], [0, 0, 0], [1, 1, 1], true, true);
      createMesh(boutiqueGroup, new THREE.TorusGeometry(0.455, 0.009, 10, 48), inlayGold, [slot.x, 0.255, slot.z], [Math.PI / 2, 0, 0], [1, 1, 1], false, false);
    }
    for (const anchor of boutiqueRackAnchors) {
      const rack = new THREE.Group();
      rack.position.set(anchor.x, 0, anchor.z);
      rack.rotation.y = anchor.yaw;
      rack.name = 'boutique-clothing-rack';
      createMesh(rack, new THREE.BoxGeometry(2.2, 0.1, 0.62), getWoodMaterial(), [0, 0.06, 0], [0, 0, 0], [1, 1, 1], true, true);
      for (const side of [-1, 1]) {
        createMesh(rack, new THREE.CylinderGeometry(0.03, 0.03, 2.0, 12), inlayGold, [side * 0.98, 1.0, 0], [0, 0, 0], [1, 1, 1], false, true);
      }
      createMesh(rack, new THREE.CylinderGeometry(0.032, 0.032, 2.04, 12), inlayGold, [0, 1.98, 0], [0, 0, Math.PI / 2], [1, 1, 1], false, true);
      boutiqueGroup.add(rack);
    }

    // Marble counter with warm wood top and gold trim
    createMesh(boutiqueGroup, new THREE.BoxGeometry(2.7, 1.08, 0.95), palaceStoneMat, [4.25, 0.54, 2.85], [0, -0.12, 0], [1, 1, 1], true, true);
    createMesh(boutiqueGroup, new THREE.BoxGeometry(2.86, 0.11, 1.08), getWoodMaterial(), [4.25, 1.13, 2.85], [0, -0.12, 0], [1, 1, 1], true, true);
    createMesh(boutiqueGroup, new THREE.BoxGeometry(2.86, 0.025, 0.05), inlayGold, [4.25, 1.08, 3.37], [0, -0.12, 0], [1, 1, 1], false, false);
    createMesh(boutiqueGroup, new THREE.BoxGeometry(0.42, 0.32, 0.3), envMaterial('#2f342f', 0.44), [4.55, 1.36, 2.78], [0, -0.12, 0], [1, 1, 1], true, true);
    // Marble display table with wood top and folded fabric stacks
    createMesh(boutiqueGroup, new THREE.BoxGeometry(1.85, 0.75, 1.05), palaceStoneMat, [0, 0.375, 2.85], [0, 0, 0], [1, 1, 1], true, true);
    createMesh(boutiqueGroup, new THREE.BoxGeometry(1.97, 0.055, 1.17), getWoodMaterial(), [0, 0.775, 2.85], [0, 0, 0], [1, 1, 1], true, true);
    createMesh(boutiqueGroup, new THREE.BoxGeometry(1.87, 0.03, 0.04), inlayGold, [0, 0.79, 2.28], [0, 0, 0], [1, 1, 1], false, false);
    const stacks = ['#a7bcb1', '#c98d79', '#6f8a9d', '#d9bf95'];
    stacks.forEach((color, index) => {
      createMesh(boutiqueGroup, new THREE.BoxGeometry(0.36, 0.09, 0.46), envMaterial(color, 0.84), [-0.62 + index * 0.41, 0.85, 2.82], [0, 0.12 * (index - 1.5), 0], [1, 1, 1], true, true);
      createMesh(boutiqueGroup, new THREE.BoxGeometry(0.34, 0.07, 0.44), envMaterial(color, 0.84), [-0.62 + index * 0.41, 0.93, 2.82], [0, -0.09 * (index - 1.5), 0], [1, 1, 1], true, true);
    });
    // Marble planters with alpha-masked foliage
    for (const [px, pz] of [[5.35, -3.7], [-5.35, 3.7]] as Array<[number, number]>) {
      createMesh(boutiqueGroup, new THREE.CylinderGeometry(0.3, 0.23, 0.58, 22), palaceDarkMat, [px, 0.29, pz], [0, 0, 0], [1, 1, 1], true, true);
      createMesh(boutiqueGroup, new THREE.TorusGeometry(0.285, 0.022, 8, 18), inlayGold, [px, 0.585, pz], [Math.PI / 2, 0, 0], [1, 1, 1], false, false);
      const foliage = createFoliage(241 + Math.round(px * 13), 1.2, 0.52);
      foliage.position.set(px, 0.6, pz);
      csmify(foliage);
      boutiqueGroup.add(foliage);
    }
  }

  function createShopperCharacters(): void {
    const looks: Array<{ garment: GarmentDesign['garment']; color: string; fabric: GarmentDesign['fabric'] }> = [
      { garment: 't-shirt', color: '#7f978b', fabric: 'cotton' },
      { garment: 'dress', color: '#b77f86', fabric: 'linen' },
      { garment: 'hoodie', color: '#b0866a', fabric: 'knit' },
      { garment: 'formal-shirt', color: '#6b8296', fabric: 'cotton' },
    ];
    looks.forEach((entry, index) => {
      const appearance = seededAppearance(430 + index * 53);
      const design = normalizeDesign({ garment: entry.garment, fabric: entry.fabric, color: entry.color, pattern: index === 1 ? 'floral' : index === 3 ? 'stripes' : 'solid', patternColor: '#efe3d1' });
      appearance.accessory = index === 2 ? 'tote' : index === 1 ? 'handbag' : 'none';
      const shopper = createCharacter(appearance, { outfit: design, clip: index % 3 === 0 ? 'shop' : index % 3 === 1 ? 'walk' : 'holdBags', lod: 'low', expression: 'smile' });
      shopper.root.visible = false;
      boutiqueGroup.add(shopper.root);
      csmify(shopper.root);
      applyMobileCharLayer(shopper.root);
      boutiqueShoppers.push(shopper);
    });
  }
  createShopperCharacters();

  function clearBoutiqueDisplay(): void {
    for (const { character } of boutiqueModels) character.dispose();
    boutiqueModels = [];
    for (const { group, built } of boutiqueRacks) {
      group.removeFromParent();
      group.traverse((object) => {
        if (object instanceof THREE.Mesh || object instanceof THREE.InstancedMesh) object.geometry.dispose();
      });
      built.dispose();
    }
    boutiqueRacks = [];
  }

  function updateBoutique(state: GameState): void {
    boutiqueState = state;
    const totalStock = state.products.reduce((total, product) => total + product.stock, 0);
    const shopperTarget = state.products.length === 0 ? 0 : Math.min(boutiqueShoppers.length, Math.floor(totalStock / 14) + Math.floor(state.fame / 26));
    boutiqueShoppers.forEach((shopper, index) => { shopper.root.visible = index < shopperTarget; });
    const ordered = [...state.products].reverse();
    const chosen = [...ordered.filter((product) => product.stock > 0), ...ordered.filter((product) => product.stock <= 0)].slice(0, 4);
    const signature = chosen.map((product) => `${product.id}:${designSignature(product.design)}:${product.stock > 0 ? 's' : 'o'}`).join('|');
    if (signature === boutiqueSignature) return;
    boutiqueSignature = signature;
    clearBoutiqueDisplay();
    if (!chosen.length) return;
    chosen.forEach((product, slotIndex) => {
      const slot = boutiqueSlots[slotIndex];
      if (!slot) return;
      const displayAppearance = seededAppearance(product.id * 97 + slotIndex * 17);
      displayAppearance.accessory = slotIndex % 2 === 0 ? 'necklace' : 'none';
      const character = createCharacter(displayAppearance, {
        outfit: product.design,
        clip: slotIndex % 2 === 0 ? 'pose' : 'idle',
        expression: slotIndex % 2 === 0 ? 'confident' : 'smile',
        lod: 'low',
      });
      character.root.position.set(slot.x, 0.26, slot.z);
      character.root.rotation.y = slotIndex % 2 === 0 ? 0.12 : -0.12;
      boutiqueGroup.add(character.root);
      csmify(character.root);
      applyMobileCharLayer(character.root);
      boutiqueModels.push({ character, slot: slotIndex });
      if (product.stock > 0) {
        const lookAppearance = defaultAppearance(slotIndex % 2 === 0 ? 'female' : 'male');
        const built = buildGarment(product.design, lookAppearance);
        const group = buildStaticGarmentGroup(built);
        const rack = boutiqueRackAnchors[slotIndex] ?? boutiqueRackAnchors[0]!;
        group.scale.setScalar(0.48);
        group.position.set(rack.x, 1.26, rack.z);
        group.rotation.y = rack.yaw;
        boutiqueGroup.add(group);
        csmify(group);
        applyMobileCharLayer(group);
        boutiqueRacks.push({ group, built });
      }
    });
  }

  // ------------------------------- Runway --------------------------------
  const runwayModelsGroup = new THREE.Group();
  runwayModelsGroup.name = 'runway-models';
  runwayGroup.add(runwayModelsGroup);
  const runwayFlashGroup = new THREE.Group();
  runwayGroup.add(runwayFlashGroup);
  let runwaySignMaterial: THREE.MeshStandardMaterial | null = null;
  let runwayScreenTexture: THREE.CanvasTexture | null = null;
  const runwaySpotlights: Array<{ light: THREE.SpotLight; cone: THREE.Mesh; fixture: THREE.Group; baseX: number; baseZ: number; color: string }> = [];
  let runwayRuntimes: Array<{ character: CharacterInstance; lastClip: AnimationClipId; index: number }> = [];
  let runwayShowTime = 0;
  let runwayShowActive = false;
  let runwayCameraMode: RunwayCameraMode = 'auto';
  let runwayFlashTimer = 0.35;
  const runwayRandom = seededRandom(90210);
  const flashSprites: Array<{ sprite: THREE.Sprite; life: number; maxLife: number }> = [];
  const runwayLookTarget = new THREE.Vector3(0, 1.2, 0.2);
  const activeModelPosition = new THREE.Vector3(0, 1.2, 0);
  let activeShot = 'backstage';

  {
    // ---- Photoscanned stage materials (Poly Haven CC0 maps) ----
    const marble = runwayScans?.marble ?? null;
    const metal = runwayScans?.metal ?? null;
    const granite = runwayScans?.granite ?? null;
    const tiled = (source: THREE.Texture | null, rx: number, ry: number, ox = 0, oy = 0): THREE.Texture | undefined => {
      const copy = tileSource(source, rx, ry, ox, oy);
      if (!copy) return undefined;
      ownedTextures.push(copy);
      return copy;
    };

    // Courtyard paving: photoscanned granite slabs over a mossy garden valley floor
    const hallFloorMap = tiled(granite?.map ?? null, 9, 10);
    const hallFloorNormal = tiled(granite?.normalMap ?? null, 9, 10);
    const hallFloorRough = tiled(granite?.roughnessMap ?? null, 9, 10);
    const hallFloorMat = new THREE.MeshStandardMaterial({
      color: '#8c8278',
      ...(hallFloorMap ? { map: hallFloorMap } : {}),
      ...(hallFloorNormal ? { normalMap: hallFloorNormal } : {}),
      normalScale: new THREE.Vector2(0.7, 0.7),
      ...(hallFloorRough ? { roughnessMap: hallFloorRough } : {}),
      roughness: 0.6,
      metalness: 0.1,
      envMapIntensity: 0.42,
    });
    ownedMaterials.push(hallFloorMat);
    const hallFloor = createMesh(runwayGroup, new THREE.PlaneGeometry(18, 20), hallFloorMat, [0, 0.002, -2.2], [-Math.PI / 2, 0, 0], [1, 1, 1], false, true);
    hallFloor.name = 'courtyard-photoscanned-paving';
    const mossGround = getMossGroundTextureSet();
    const mossMap = tiled(mossGround.map ?? null, 26, 26);
    const mossNormal = tiled(mossGround.normalMap ?? null, 26, 26);
    const mossMaterial = new THREE.MeshStandardMaterial({
      color: '#8e9a78',
      ...(mossMap ? { map: mossMap } : {}),
      ...(mossNormal ? { normalMap: mossNormal } : {}),
      normalScale: new THREE.Vector2(0.9, 0.9),
      roughness: 0.95,
      metalness: 0.02,
      envMapIntensity: 0.32,
    });
    ownedMaterials.push(mossMaterial);
    const mossFloor = createMesh(runwayGroup, new THREE.PlaneGeometry(84, 84), mossMaterial, [0, -0.035, -6], [-Math.PI / 2, 0, 0], [1, 1, 1], false, true);
    mossFloor.name = 'garden-valley-floor';
    // Low garden walls / ha-ha around the courtyard terrace edge
    const terraceEdgeMat = new THREE.MeshStandardMaterial({ color: '#6f675f', roughness: 0.82, metalness: 0.04, envMapIntensity: 0.4 });
    ownedMaterials.push(terraceEdgeMat);
    for (const side of [-1, 1]) {
      createMesh(runwayGroup, new THREE.BoxGeometry(0.34, 0.42, 16.2), terraceEdgeMat, [side * 13.2, 0.16, -4.4], [0, 0, 0], [1, 1, 1], false, true);
    }
    createMesh(runwayGroup, new THREE.BoxGeometry(26.4, 0.42, 0.34), terraceEdgeMat, [0, 0.16, 3.85 + 4.38], [0, 0, 0], [1, 1, 1], false, true);
    createMesh(runwayGroup, new THREE.BoxGeometry(26.4, 0.42, 0.34), terraceEdgeMat, [0, 0.16, -13.55], [0, 0, 0], [1, 1, 1], false, true);

    // Runway deck: polished photoscanned marble with resin clearcoat, mica flake sparkle and
    // real-time planar reflections of the models, audience and LED wall.
    const reflectiveY = RUNWAY_TOP - 0.034;
    const deckFloorMap = tiled(marble?.map ?? null, 0.72, 2.3);
    const deckFloorNormal = tiled(marble?.normalMap ?? null, 0.72, 2.3);
    const deckFloorRough = tiled(marble?.roughnessMap ?? null, 0.72, 2.3);
    const runwayFloorMat = new THREE.MeshPhysicalMaterial({
      color: '#4b4f63',
      ...(deckFloorMap ? { map: deckFloorMap } : {}),
      ...(deckFloorNormal ? { normalMap: deckFloorNormal } : {}),
      normalScale: new THREE.Vector2(0.28, 0.28),
      ...(deckFloorRough ? { roughnessMap: deckFloorRough } : {}),
      roughness: 0.24,
      metalness: 0.06,
      clearcoat: 1.0,
      clearcoatRoughness: 0.045,
      envMapIntensity: 0.18,
    });
    runwayFloorMat.name = 'runway-photoscanned-marble';
    ownedMaterials.push(runwayFloorMat);
    addClearcoatFlakes(runwayFloorMat, { scale: 62, strength: 0.4, sparkle: 1.15, tint: '#ffe8c4', lightDirection: [-0.3, 0.82, 0.48] });

    // Steel-plate runway body with parallax-occluded panel relief
    const deckSideMap = tiled(metal?.map ?? null, 7, 0.55);
    const deckSideNormal = tiled(metal?.normalMap ?? null, 7, 0.55);
    const deckSideRough = tiled(metal?.roughnessMap ?? null, 7, 0.55);
    const deckSideHeight = tiled(metal?.heightMap ?? null, 7, 0.55);
    const deckSideMat = new THREE.MeshStandardMaterial({
      color: '#847c76',
      ...(deckSideMap ? { map: deckSideMap } : {}),
      ...(deckSideNormal ? { normalMap: deckSideNormal } : {}),
      normalScale: new THREE.Vector2(0.9, 0.9),
      ...(deckSideRough ? { roughnessMap: deckSideRough } : {}),
      roughness: 0.62,
      metalness: 0.78,
      envMapIntensity: 0.55,
    });
    ownedMaterials.push(deckSideMat);
    if (deckSideHeight) addParallaxOcclusion(deckSideMat, { heightMap: deckSideHeight, scale: 0.028, steps: mobileLite ? 4 : 9 });
    createMesh(runwayGroup, new THREE.BoxGeometry(2.6, RUNWAY_TOP, 13.9), deckSideMat, [0, RUNWAY_TOP / 2, -4.3], [0, 0, 0], [1, 1, 1], true, true);

    const runwayFloor = createMesh(runwayGroup, new THREE.PlaneGeometry(2.44, 13.62), runwayFloorMat, [0, RUNWAY_TOP + 0.012, -4.3], [-Math.PI / 2, 0, 0], [1, 1, 1], false, true);
    runwayFloor.name = 'runway-marble-floor';
    // Layer 1 keeps the deck out of the planar-reflection pass (the reflection camera only sees layer 0).
    runwayFloor.layers.set(1);
    camera.layers.enable(1);

    // Gold and onyx inlays framing the deck
    for (const side of [-1, 1]) {
      createMesh(runwayGroup, new THREE.BoxGeometry(0.032, 0.012, 13.62), inlayGold, [side * 1.19, RUNWAY_TOP + 0.019, -4.3], [0, 0, 0], [1, 1, 1], false, false);
      createMesh(runwayGroup, new THREE.BoxGeometry(0.016, 0.012, 13.62), inlayDark, [side * 0.62, RUNWAY_TOP + 0.019, -4.3], [0, 0, 0], [1, 1, 1], false, false);
    }
    for (const z of [-6.9, -4.55, -2.2, 0.15]) {
      createMesh(runwayGroup, new THREE.BoxGeometry(2.34, 0.011, 0.03), inlayGold, [0, RUNWAY_TOP + 0.019, z], [0, 0, 0], [1, 1, 1], false, false);
    }

    // Front apron for the photographer pit (kept low and clear of the camera corridor)
    createMesh(runwayGroup, new THREE.BoxGeometry(6.5, 0.05, 1.3), envMaterial('#1c2029', 0.72, 0.12), [0, 0.03, 2.8], [0, 0, 0], [1, 1, 1], false, true);

    // Mirror pools flanking the deck: dynamic planar reflection + refraction + ripple simulation
    const rillCenterZ = -2.875;
    const rillLength = 10.85;
    if (webglRenderer) {
      runwayReflector = new Reflector(new THREE.PlaneGeometry(4.34, 11.1), {
        clipBias: 0.003,
        textureWidth: 1024,
        textureHeight: 1024,
        color: 0xffffff,
        multisample: 0,
      });
      runwayReflector.rotation.x = -Math.PI / 2;
      runwayReflector.position.set(0, reflectiveY, rillCenterZ);
      runwayReflector.renderOrder = -100;
      runwayReflector.name = 'runway-planar-reflector';
      runwayGroup.add(runwayReflector);
      // The reflection camera only renders layer 0; deck and water live on layer 1.
      runwayReflector.camera.layers.set(0);
      const reflectorMaterial = runwayReflector.material as THREE.ShaderMaterial;
      const reflectionTexture = runwayReflector.getRenderTarget().texture;
      const reflectionMatrix = reflectorMaterial.uniforms.textureMatrix.value as THREE.Matrix4;
      addPlanarReflection(runwayFloorMat, {
        texture: reflectionTexture,
        matrix: reflectionMatrix,
        strength: 0.68,
        tint: '#e2d2c2',
      });
      if (rippleSimulation) {
        waterMaterial = createWaterMaterial({
          reflectionTexture,
          reflectionMatrix,
          rippleTexture: rippleSimulation.texture,
          rippleTexel: rippleSimulation.texel,
          rippleStrength: 0.16,
          flowMap: sharedWaterFlow,
          color: '#071c24',
          tint: '#fff0dc',
          foamColor: '#ffe6c8',
        });
      }
    }
    let waterSurfaceMat: THREE.Material;
    if (waterMaterial) {
      waterSurfaceMat = waterMaterial;
      ownedMaterials.push(waterMaterial);
    } else {
      const fallbackWater = new THREE.MeshPhysicalMaterial({ color: '#0a1a22', roughness: 0.08, metalness: 0.4, clearcoat: 0.7, envMapIntensity: 1.1 });
      ownedMaterials.push(fallbackWater);
      waterSurfaceMat = fallbackWater;
    }
    const rillMetalMap = tiled(metal?.map ?? null, 2, 8);
    const rillMetalNormal = tiled(metal?.normalMap ?? null, 2, 8);
    const rillMetalRough = tiled(metal?.roughnessMap ?? null, 2, 8);
    const rillBasinMat = new THREE.MeshStandardMaterial({
      color: '#3a393f',
      ...(rillMetalMap ? { map: rillMetalMap } : {}),
      ...(rillMetalNormal ? { normalMap: rillMetalNormal } : {}),
      ...(rillMetalRough ? { roughnessMap: rillMetalRough } : {}),
      roughness: 0.55,
      metalness: 0.8,
      envMapIntensity: 0.5,
    });
    ownedMaterials.push(rillBasinMat);
    // Koi pool floor with animated caustics and procedural pebble PBR textures
    const pebbleTextures = getPondPebbleTextureSet();
    const pebbleMap = tiled(pebbleTextures.map ?? null, 1.1, 15);
    const pebbleNormal = tiled(pebbleTextures.normalMap ?? null, 1.1, 15);
    const poolFloorMat = new THREE.MeshStandardMaterial({
      color: '#9a8468',
      ...(pebbleMap ? { map: pebbleMap } : {}),
      ...(pebbleNormal ? { normalMap: pebbleNormal } : {}),
      normalScale: new THREE.Vector2(0.8, 0.8),
      roughness: 0.84,
      metalness: 0.03,
      envMapIntensity: 0.35,
    });
    ownedMaterials.push(poolFloorMat);
    addCaustics(poolFloorMat, { strength: 0.9, color: '#ffd28c' });
    for (const side of [-1, 1]) {
      const rillX = side * 1.78;
      // Hollow stone basin walls so the water has real depth for refraction and koi
      createMesh(runwayGroup, new THREE.BoxGeometry(0.06, 0.29, rillLength), rillBasinMat, [side * 1.36, 0.145, rillCenterZ], [0, 0, 0], [1, 1, 1], false, true);
      createMesh(runwayGroup, new THREE.BoxGeometry(0.06, 0.29, rillLength), rillBasinMat, [side * 2.18, 0.145, rillCenterZ], [0, 0, 0], [1, 1, 1], false, true);
      createMesh(runwayGroup, new THREE.BoxGeometry(0.94, 0.29, 0.06), rillBasinMat, [rillX, 0.145, rillCenterZ + rillLength / 2], [0, 0, 0], [1, 1, 1], false, true);
      createMesh(runwayGroup, new THREE.BoxGeometry(0.94, 0.29, 0.06), rillBasinMat, [rillX, 0.145, rillCenterZ - rillLength / 2], [0, 0, 0], [1, 1, 1], false, true);
      createMesh(runwayGroup, new THREE.BoxGeometry(0.94, 0.03, rillLength), envMaterial('#17181f', 0.8, 0.1), [rillX, 0.015, rillCenterZ], [0, 0, 0], [1, 1, 1], false, true);
      const poolFloor = createMesh(
        runwayGroup,
        new THREE.PlaneGeometry(0.84, rillLength - 0.08),
        poolFloorMat,
        [rillX, 0.05, rillCenterZ],
        [-Math.PI / 2, 0, 0],
        [1, 1, 1],
        false,
        false,
      );
      poolFloor.name = 'koi-pool-floor';
      createMesh(runwayGroup, new THREE.BoxGeometry(0.06, 0.044, rillLength + 0.04), inlayGold, [side * 2.18, 0.3, rillCenterZ], [0, 0, 0], [1, 1, 1], false, true);
      createMesh(runwayGroup, new THREE.BoxGeometry(0.06, 0.052, rillLength + 0.04), deckSideMat, [side * 1.36, RUNWAY_TOP - 0.01, rillCenterZ], [0, 0, 0], [1, 1, 1], false, true);
      createMesh(runwayGroup, new THREE.BoxGeometry(0.94, 0.05, 0.06), inlayGold, [rillX, 0.296, rillCenterZ + rillLength / 2 + 0.02], [0, 0, 0], [1, 1, 1], false, true);
      createMesh(runwayGroup, new THREE.BoxGeometry(0.94, 0.05, 0.06), inlayGold, [rillX, 0.296, rillCenterZ - rillLength / 2 - 0.02], [0, 0, 0], [1, 1, 1], false, true);
      const waterMesh = createMesh(
        runwayGroup,
        new THREE.PlaneGeometry(0.74, rillLength - 0.04, 1, 1),
        waterSurfaceMat,
        [rillX, 0.301, rillCenterZ],
        [-Math.PI / 2, 0, 0],
        [1, 1, 1],
        false,
        false,
      );
      waterMesh.layers.set(1);
      waterMesh.name = 'runway-water-rill';
      waterMeshes.push(waterMesh);
      gtaoHidden.push(waterMesh);
    }

    // Koi fish school swimming in both mirror channels (visible through the refractive water)
    koiSchools.runway = createKoiSchool();
    runwayGroup.add(koiSchools.runway.group);

    // ---- Shape-grammar palace gate, cloister colonnade, lanterns, banners & SDF guardians ----
    const palace = palaceTemplate;
    runwayGroup.add(palace.group);
    addLanternLights(runwayGroup, palace.lightPoints);
    const gardenIvyAnchors: Array<{ position: [number, number, number]; yaw: number; length: number; cards: number }> = [...palace.ivyAnchors];
    const palaceBanners = createBanners(palace.bannerAnchors);
    if (palaceBanners) runwayGroup.add(palaceBanners);

    // SDF-raymarched guardian statues on plinths flanking the palace steps
    for (const side of [-1, 1]) {
      const pedestalX = side * 5.35;
      const pedestalZ = -7.52;
      createMesh(runwayGroup, new THREE.BoxGeometry(0.92, 1.12, 0.92), palaceDarkMat, [pedestalX, 0.56, pedestalZ], [0, 0, 0], [1, 1, 1], true, true);
      createMesh(runwayGroup, new THREE.BoxGeometry(1.02, 0.12, 1.02), inlayGold, [pedestalX, 1.16, pedestalZ], [0, 0, 0], [1, 1, 1], false, true);
      createMesh(runwayGroup, new THREE.BoxGeometry(1.02, 0.16, 1.02), palaceStoneMat, [pedestalX, 0.08, pedestalZ], [0, 0, 0], [1, 1, 1], true, true);
      const guardian = createSdfStatue({
        sunDirection: RUNWAY_SUN_DIRECTION,
        stoneColor: '#e0d3bf',
        sunColor: '#ffb069',
        ambientColor: '#5d6a96',
        scale: 1.22,
      });
      guardian.position.set(pedestalX, 1.91, pedestalZ);
      guardian.rotation.y = side * -0.16;
      guardian.layers.set(1);
      runwayGroup.add(guardian);
      gtaoHidden.push(guardian);
    }

    // Main LED brand screen mounted in the palace tower
    const initialScreen = sceneTexture(screenTexture('PRAHA', 'Runway Show', 'Atelier Collection', '#d4b06d', true));
    runwayScreenTexture = initialScreen;
    const screenMat = new THREE.MeshStandardMaterial({ map: initialScreen, emissive: new THREE.Color('#ffffff'), emissiveMap: initialScreen, emissiveIntensity: 1.05, roughness: 0.58, metalness: 0.05 });
    runwaySignMaterial = screenMat;
    ownedMaterials.push(screenMat);
    createMesh(runwayGroup, new THREE.PlaneGeometry(5.42, 2.58), screenMat, [0, 6.55, -8.2], [0, 0, 0], [1, 1, 1], false, false);
    // Slim suspension cables for the stage lights (the open courtyard has no ceiling truss)
    const riggingMat = envMaterial('#232832', 0.42, 0.55);

    // Backstage dressing room behind portal
    createMesh(runwayGroup, new THREE.BoxGeometry(6.2, 0.04, 3.1), envMaterial('#2f2b28', 0.6, 0.16), [0, RUNWAY_TOP - 0.008, -10.15], [0, 0, 0], [1, 1, 1], false, true);
    // Backstage wall with a grand doorway the models emerge from and disappear into
    const doorHalfW = 0.98;
    const doorTopY = RUNWAY_TOP + 0.012 + 2.98;
    const backWallMat = envMaterial('#231a16', 0.84);
    for (const side of [-1, 1]) {
      const segW = 3.1 - doorHalfW;
      createMesh(runwayGroup, new THREE.BoxGeometry(segW, 4.2, 0.2), backWallMat, [side * (doorHalfW + segW / 2), 2.4, -11.65], [0, 0, 0], [1, 1, 1], false, true);
    }
    const lintelH = 4.5 - doorTopY;
    createMesh(runwayGroup, new THREE.BoxGeometry(doorHalfW * 2, lintelH, 0.2), backWallMat, [0, doorTopY + lintelH / 2, -11.65], [0, 0, 0], [1, 1, 1], false, true);
    // Carved stone and gold door surround
    for (const side of [-1, 1]) {
      createMesh(runwayGroup, new THREE.BoxGeometry(0.2, 3.12, 0.36), palaceStoneMat, [side * (doorHalfW + 0.1), RUNWAY_TOP + 0.012 + 1.56, -11.58], [0, 0, 0], [1, 1, 1], false, true);
      createMesh(runwayGroup, new THREE.BoxGeometry(0.05, 2.98, 0.38), inlayGold, [side * (doorHalfW - 0.015), RUNWAY_TOP + 0.012 + 1.49, -11.54], [0, 0, 0], [1, 1, 1], false, false);
    }
    createMesh(runwayGroup, new THREE.BoxGeometry(doorHalfW * 2 + 0.56, 0.28, 0.42), palaceStoneMat, [0, doorTopY + 0.16, -11.58], [0, 0, 0], [1, 1, 1], false, true);
    createMesh(runwayGroup, new THREE.BoxGeometry(doorHalfW * 2 + 0.24, 0.06, 0.46), inlayGold, [0, doorTopY + 0.015, -11.54], [0, 0, 0], [1, 1, 1], false, false);
    // Dark corridor beyond the wall so models vanish inside the wall
    const tunnelMat = envMaterial('#0d0b0a', 0.96, 0.0);
    createMesh(runwayGroup, new THREE.BoxGeometry(doorHalfW * 2, 0.03, 1.45), envMaterial('#18130f', 0.86), [0, RUNWAY_TOP + 0.008, -12.38], [0, 0, 0], [1, 1, 1], false, true);
    createMesh(runwayGroup, new THREE.BoxGeometry(0.06, 3.02, 1.45), tunnelMat, [-doorHalfW, RUNWAY_TOP + 0.012 + 1.51, -12.38], [0, 0, 0], [1, 1, 1], false, true);
    createMesh(runwayGroup, new THREE.BoxGeometry(0.06, 3.02, 1.45), tunnelMat, [doorHalfW, RUNWAY_TOP + 0.012 + 1.51, -12.38], [0, 0, 0], [1, 1, 1], false, true);
    createMesh(runwayGroup, new THREE.BoxGeometry(doorHalfW * 2, 0.06, 1.45), tunnelMat, [0, doorTopY + 0.02, -12.38], [0, 0, 0], [1, 1, 1], false, true);
    createMesh(runwayGroup, new THREE.BoxGeometry(doorHalfW * 2, 3.04, 0.06), tunnelMat, [0, RUNWAY_TOP + 0.012 + 1.52, -13.08], [0, 0, 0], [1, 1, 1], false, true);
    // Warm threshold lamp inside the doorway silhouettes the models
    createMesh(runwayGroup, new THREE.BoxGeometry(0.42, 0.03, 0.06), emissiveMaterial('#ffbf7a', 2.2), [0, doorTopY - 0.06, -12.72], [0, 0, 0], [1, 1, 1], false, false);
    // Door leaves folded open inside the corridor + carved gold studs
    const backDoorWood = getWoodMaterial();
    const backDoorPaper = getLanternPaperMaterial();
    for (const side of [-1, 1]) {
      createMesh(runwayGroup, new THREE.BoxGeometry(0.07, 2.86, 0.96), backDoorWood, [side * (doorHalfW - 0.055), RUNWAY_TOP + 0.012 + 1.45, -12.16], [0, 0, 0], [1, 1, 1], false, true);
      for (let stud = 0; stud < 4; stud++) {
        createMesh(runwayGroup, new THREE.BoxGeometry(0.025, 0.09, 0.09), inlayGold, [side * (doorHalfW - 0.1), RUNWAY_TOP + 0.012 + 0.72 + stud * 0.72, -12.16], [0, 0, 0], [1, 1, 1], false, false);
      }
      // Paper lanterns flanking the lintel
      createMesh(runwayGroup, new THREE.SphereGeometry(1, 12, 8), backDoorPaper, [side * 1.34, 3.5, -11.42], [0, 0, 0], [0.16, 0.21, 0.13], false, false);
    }
    for (const side of [-1, 1]) {
      createMesh(runwayGroup, new THREE.BoxGeometry(0.18, 4.2, 3.1), envMaterial('#171412', 0.84), [side * 3.1, 2.4, -10.15], [0, 0, 0], [1, 1, 1], false, true);
      createMesh(runwayGroup, new THREE.BoxGeometry(3.1 - 1.24, 0.08, 0.18), envMaterial('#c8a565', 0.32, 0.7), [side * (1.24 + (3.1 - 1.24) / 2), 3.44, -11.52], [0, 0, 0], [1, 1, 1], false, false);
    }
    // Vanity mirrors with warm bulbs flank the doorway on the back wall
    const bulbGeo = new THREE.SphereGeometry(0.035, 10, 8);
    const bulbMat = emissiveMaterial('#ffe2a8', 1.6);
    const mirrorMat = new THREE.MeshBasicMaterial({ map: sceneTexture(vanityMirrorTexture()) });
    ownedMaterials.push(mirrorMat);
    const vanityXs = [-2.22, 2.22];
    for (const vx of vanityXs) {
      createMesh(runwayGroup, new THREE.BoxGeometry(1.05, 1.85, 0.06), envMaterial('#b99b6d', 0.42, 0.45), [vx, 2.0, -11.48], [0, 0, 0], [1, 1, 1], false, true);
      const mirror = createMesh(runwayGroup, new THREE.PlaneGeometry(0.88, 1.58), mirrorMat, [vx, 2.02, -11.44], [0, 0, 0], [1, 1, 1], false, false);
      mirror.name = 'vanity-mirror';
      for (let i = 0; i < 7; i++) {
        const bx = vx - 0.48 + i * 0.16;
        createMesh(runwayGroup, bulbGeo, bulbMat, [bx, 2.94, -11.38], [0, 0, 0], [1, 1, 1], false, false);
        createMesh(runwayGroup, bulbGeo, bulbMat, [bx, 1.1, -11.38], [0, 0, 0], [1, 1, 1], false, false);
      }
      for (let i = 0; i < 5; i++) {
        const by = 1.26 + i * 0.34;
        createMesh(runwayGroup, bulbGeo, bulbMat, [vx - 0.52, by, -11.38], [0, 0, 0], [1, 1, 1], false, false);
        createMesh(runwayGroup, bulbGeo, bulbMat, [vx + 0.52, by, -11.38], [0, 0, 0], [1, 1, 1], false, false);
      }
      createMesh(runwayGroup, new THREE.BoxGeometry(1.3, 0.06, 0.62), envMaterial('#3a2d25', 0.55), [vx, 1.02, -11.15], [0, 0, 0], [1, 1, 1], true, true);
      createMesh(runwayGroup, new THREE.BoxGeometry(1.24, 0.64, 0.54), envMaterial('#241c18', 0.62), [vx, 0.67, -11.2], [0, 0, 0], [1, 1, 1], false, true);
      createMesh(runwayGroup, new THREE.BoxGeometry(0.16, 0.12, 0.16), emissiveMaterial('#e8c98f', 0.5), [vx - 0.34, 1.12, -11.12], [0, 0, 0], [1, 1, 1], false, false);
      createMesh(runwayGroup, new THREE.CylinderGeometry(0.028, 0.036, 0.14, 12), envMaterial('#b56a7a', 0.35, 0.05), [vx + 0.3, 1.12, -11.14], [0, 0, 0], [1, 1, 1], false, false);
    }
    // Garment rail along the right backstage wall, clear of the doorway
    createMesh(runwayGroup, new THREE.CylinderGeometry(0.025, 0.025, 1.95, 10), envMaterial('#b79a64', 0.32, 0.75), [2.72, 1.85, -9.95], [Math.PI / 2, 0, 0], [1, 1, 1], false, false);
    for (const sz of [-10.9, -9.0]) {
      createMesh(runwayGroup, new THREE.CylinderGeometry(0.025, 0.025, 1.85, 10), envMaterial('#b79a64', 0.32, 0.75), [2.72, 0.94, sz], [0, 0, 0], [1, 1, 1], false, false);
    }
    const railColors = ['#8f3b4a', '#c7a36a', '#384b6c', '#d8d1c5', '#3f5c48'];
    railColors.forEach((color, index) => {
      const hang = createMesh(runwayGroup, new THREE.BoxGeometry(0.32, 0.9 + (index % 2) * 0.25, 0.055), envMaterial(color, 0.82), [2.71, 1.32, -10.62 + index * 0.34], [0, Math.PI / 2 + 0.06 * (index - 2), 0], [1, 1, 1], false, true);
      hang.name = 'backstage-garment';
      createMesh(runwayGroup, new THREE.TorusGeometry(0.055, 0.006, 6, 14, Math.PI), envMaterial('#c8a565', 0.3, 0.75), [2.7, 1.77 + (index % 2) * 0.125, -10.62 + index * 0.34], [0, Math.PI / 2, 0], [1, 1, 1], false, false);
    });
    createMesh(runwayGroup, new THREE.BoxGeometry(0.8, 0.52, 0.42), envMaterial('#1f242c', 0.6), [-2.55, 0.28, -9.05], [0, 0, 0], [1, 1, 1], true, true);
    const backLight = new THREE.PointLight(0xffd9a6, 0.9, 6.5, 2);
    backLight.position.set(0, 3.2, -10.2);
    runwayGroup.add(backLight);

    // Audience seating and detailed seated figures (instanced)
    const rows = 4;
    const seatsPerSide = 12;
    const totalSeats = rows * seatsPerSide * 2;
    const positions: Array<{ x: number; y: number; z: number; side: number; rot: number; row: number; seat: number }> = [];
    for (const side of [-1, 1]) {
      for (let row = 0; row < rows; row++) {
        const tierH = 0.1 + row * 0.105;
        const x = side * (2.62 + row * 0.56);
        createMesh(runwayGroup, new THREE.BoxGeometry(0.56, tierH, 10.9), envMaterial('#161922', 0.72, 0.1), [x, tierH / 2, -2.65], [0, 0, 0], [1, 1, 1], false, true);
        for (let seat = 0; seat < seatsPerSide; seat++) {
          const z = -7.35 + seat * 0.8 + row * 0.12;
          positions.push({ x, y: tierH, z, side, rot: side < 0 ? Math.PI / 2 : -Math.PI / 2, row, seat });
        }
      }
    }
    // One draw call for the whole audience: every seated figure and chair is merged into a
    // single geometry with per-vertex part ids; colours, builds, clapping and head turns are
    // driven per instance in the vertex/fragment shaders via packed instanced attributes.
    const audienceParts: THREE.BufferGeometry[] = [];
    const pushCrowdPart = (
      geometry: THREE.BufferGeometry,
      partId: number,
      x: number,
      y: number,
      z: number,
      sx = 1,
      sy = 1,
      sz = 1,
      rx = 0,
      ry = 0,
      rz = 0,
    ): void => {
      const baked = geometry.index ? geometry.toNonIndexed() : geometry.clone();
      for (const name of Object.keys(baked.attributes)) {
        if (name !== 'position' && name !== 'normal') baked.deleteAttribute(name);
      }
      const matrix4 = new THREE.Matrix4().compose(
        new THREE.Vector3(x, y, z),
        new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz)),
        new THREE.Vector3(sx, sy, sz),
      );
      baked.applyMatrix4(matrix4);
      const vertexCount = baked.getAttribute('position').count;
      baked.setAttribute('aPart', new THREE.BufferAttribute(new Float32Array(vertexCount).fill(partId), 1));
      audienceParts.push(baked);
    };
    {
      // Part ids: 0 chair, 1 neck (skin), 2 hair cap, 3 outfit, 4 head (skin), 5/6 arms (outfit),
      // 7/8 hands (skin), 9 shoes, 10 bun (hair)
      const chairSeatGeo = new THREE.BoxGeometry(0.46, 0.07, 0.44);
      const chairBackGeo = new THREE.BoxGeometry(0.46, 0.5, 0.07);
      const chairArmGeo = new THREE.BoxGeometry(0.045, 0.24, 0.4);
      const chairLegGeo = new THREE.BoxGeometry(0.035, 0.4, 0.035);
      pushCrowdPart(chairSeatGeo, 0, 0, 0.46, 0);
      pushCrowdPart(chairBackGeo, 0, 0, 0.76, -0.2);
      pushCrowdPart(chairArmGeo, 0, -0.25, 0.58, 0);
      pushCrowdPart(chairArmGeo, 0, 0.25, 0.58, 0);
      for (const lx of [-0.19, 0.19]) {
        for (const lz of [-0.18, 0.18]) pushCrowdPart(chairLegGeo, 0, lx, 0.2, lz);
      }
      const torsoGeo = loftGeometry([
        { y: 0.56, rx: 0.19, rz: 0.15 }, { y: 0.72, rx: 0.16, rz: 0.12 }, { y: 0.92, rx: 0.18, rz: 0.125 },
        { y: 1.06, rx: 0.205, rz: 0.115 }, { y: 1.11, rx: 0.12, rz: 0.09 },
      ], { segments: 12 });
      const neckGeo = new THREE.CylinderGeometry(0.036, 0.042, 0.11, 8);
      const headGeo = new THREE.SphereGeometry(1, 12, 10);
      const hairCapGeo = new THREE.SphereGeometry(1, 12, 8, 0, Math.PI * 2, 0, Math.PI * 0.62);
      const bunGeo = new THREE.SphereGeometry(0.055, 8, 6);
      const lapGeo = loftGeometry([{ y: 0.52, rx: 0.19, rz: 0.22 }, { y: 0.66, rx: 0.17, rz: 0.19 }], { segments: 10 });
      const shoeGeo = new THREE.BoxGeometry(0.09, 0.07, 0.19);
      const handGeo = new THREE.SphereGeometry(0.032, 8, 6);
      const armGeo = new THREE.CapsuleGeometry(0.04, 0.25, 4, 8);
      pushCrowdPart(torsoGeo, 3, 0, 0, -0.03);
      pushCrowdPart(lapGeo, 3, 0, 0, 0.18, 1, 1, 1.1);
      pushCrowdPart(neckGeo, 1, 0, 1.12, -0.02);
      pushCrowdPart(headGeo, 4, 0, 1.255, 0.015, 0.108, 0.1145, 0.1058);
      pushCrowdPart(hairCapGeo, 2, 0, 1.278, 0, 0.117, 0.114, 0.112, -0.06, 0, 0);
      pushCrowdPart(bunGeo, 10, 0, 1.31, -0.115, 1, 1, 0.9);
      for (const sideSign of [-1, 1]) {
        const leftSide = sideSign < 0;
        pushCrowdPart(armGeo, leftSide ? 5 : 6, sideSign * 0.25, 0.73, 0.08, 1, 1, 1, 0.55, 0, sideSign * 0.16);
        pushCrowdPart(handGeo, leftSide ? 7 : 8, sideSign * 0.15, 0.585, 0.235);
        pushCrowdPart(shoeGeo, 9, sideSign * 0.14, 0.12, 0.46);
      }
      for (const geo of [chairSeatGeo, chairBackGeo, chairArmGeo, chairLegGeo, torsoGeo, neckGeo, headGeo, hairCapGeo, bunGeo, lapGeo, shoeGeo, handGeo, armGeo]) geo.dispose();
    }
    const audienceGeometry = mergeGeometries(audienceParts, false);
    for (const part of audienceParts) part.dispose();
    const audienceSkin = new Float32Array(totalSeats * 3);
    const audienceHair = new Float32Array(totalSeats * 3);
    const audienceOutfit = new Float32Array(totalSeats * 3);
    const audienceAnim = new Float32Array(totalSeats * 4);
    const audienceBody = new Float32Array(totalSeats * 4);
    const clothingPalette = ['#2d313c', '#493e4a', '#34444b', '#58483e', '#272b36', '#5a3f49', '#344a44', '#6b5a45', '#23262e', '#7c6a56'];
    const skinPalette = ['#ecc8ad', '#d9a37e', '#bb8160', '#986247', '#7a4d38', '#583a2d'];
    const hairPalette = ['#241b17', '#33241c', '#4a2f21', '#17181c', '#6b5847', '#2d2a26'];
    const audienceMatrix = new THREE.Matrix4();
    const audienceQuat = new THREE.Quaternion();
    const audiencePos = new THREE.Vector3();
    const audienceScale = new THREE.Vector3(1, 1, 1);
    const audienceRandom = seededRandom(1913);
    positions.forEach((entry, index) => {
      audienceQuat.setFromEuler(new THREE.Euler(0, entry.rot, 0));
      audiencePos.set(entry.x, entry.y, entry.z);
      audienceMatrix.compose(audiencePos, audienceQuat, audienceScale);
      const skin = new THREE.Color(skinPalette[Math.floor(audienceRandom() * skinPalette.length)]!);
      const cloth = new THREE.Color(clothingPalette[Math.floor(audienceRandom() * clothingPalette.length)]!);
      const hair = new THREE.Color(hairPalette[Math.floor(audienceRandom() * hairPalette.length)]!);
      audienceSkin.set([skin.r, skin.g, skin.b], index * 3);
      audienceHair.set([hair.r, hair.g, hair.b], index * 3);
      audienceOutfit.set([cloth.r, cloth.g, cloth.b], index * 3);
      const female = audienceRandom() > 0.5;
      const claps = audienceRandom() < 0.34;
      audienceAnim.set([
        audienceRandom(),
        claps ? 0.22 + audienceRandom() * 0.28 : 0,
        audienceRandom() * 2 - 1,
        0.95 + audienceRandom() * 0.1,
      ], index * 4);
      const hasBun = female || audienceRandom() > 0.72;
      audienceBody.set([
        female ? 0.93 : 1.05,
        hasBun ? (female ? 1 : 0.62) : 0,
        audienceRandom(),
        0,
      ], index * 4);
    });
    audienceGeometry.setAttribute('aSkin', new THREE.InstancedBufferAttribute(audienceSkin, 3));
    audienceGeometry.setAttribute('aHair', new THREE.InstancedBufferAttribute(audienceHair, 3));
    audienceGeometry.setAttribute('aOutfit', new THREE.InstancedBufferAttribute(audienceOutfit, 3));
    audienceGeometry.setAttribute('aAnim', new THREE.InstancedBufferAttribute(audienceAnim, 4));
    audienceGeometry.setAttribute('aBody', new THREE.InstancedBufferAttribute(audienceBody, 4));
    const crowdMaterial = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.8, metalness: 0 });
    crowdMaterial.onBeforeCompile = (shader) => {
      shader.uniforms.uCrowdTime = crowdTime;
      shader.uniforms.uChairColor = { value: new THREE.Color('#27242d') };
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', `#include <common>
attribute float aPart;
attribute vec3 aSkin;
attribute vec3 aHair;
attribute vec3 aOutfit;
attribute vec4 aAnim;
attribute vec4 aBody;
uniform float uCrowdTime;
varying float vCrowdPart;
varying vec3 vCrowdSkin;
varying vec3 vCrowdHair;
varying vec3 vCrowdOutfit;`)
        .replace('#include <begin_vertex>', `#include <begin_vertex>
vCrowdPart = aPart;
vCrowdSkin = aSkin;
vCrowdHair = aHair;
vCrowdOutfit = aOutfit;
float crowdT = uCrowdTime * (0.6 + fract(aAnim.x) * 0.55) + aAnim.x * 41.0;
bool crowdChair = aPart < 0.5;
bool crowdHead = (aPart > 3.5 && aPart < 4.5);
bool crowdHairPart = (aPart > 1.5 && aPart < 2.5) || aPart > 9.5;
bool crowdBun = aPart > 9.5;
if (!crowdChair) {
  transformed.x *= aBody.x;
  transformed.y += sin(crowdT * 1.35) * 0.0045 + sin(crowdT * 0.9 + 1.7) * 0.0025;
  if (crowdBun && aBody.y < 0.5) {
    transformed = vec3(0.0, -40.0, 0.0);
  }
  if (crowdHead || crowdHairPart) {
    if (!crowdBun || aBody.y >= 0.5) {
      vec3 headPivot = vec3(0.0, 1.255, 0.0);
      transformed = headPivot + (transformed - headPivot) * aAnim.w;
      float yaw = aAnim.z * sin(crowdT * 0.58) * 0.26;
      float cy = cos(yaw);
      float sy = sin(yaw);
      vec2 headRel = vec2(transformed.x, transformed.z + 0.02);
      transformed.x = headRel.x * cy + headRel.y * sy;
      transformed.z = (-headRel.x * sy + headRel.y * cy) - 0.02;
    }
  }
  if (aPart > 4.5 && aPart < 8.5) {
    float clap = aAnim.y * (0.5 + 0.5 * sin(crowdT * 6.2));
    bool leftSide = (aPart > 4.5 && aPart < 5.5) || (aPart > 6.5 && aPart < 7.5);
    float sideSign = leftSide ? -1.0 : 1.0;
    vec3 shoulder = vec3(sideSign * 0.25, 0.86, 0.02);
    vec3 rel = transformed - shoulder;
    float lift = -clap * 0.4;
    float cx = cos(lift);
    float sx = sin(lift);
    rel = vec3(rel.x, rel.y * cx - rel.z * sx, rel.y * sx + rel.z * cx);
    float inward = leftSide ? clap * 0.34 : -clap * 0.34;
    float cz = cos(inward);
    float sz = sin(inward);
    rel = vec3(rel.x * cz - rel.y * sz, rel.x * sz + rel.y * cz, rel.z);
    transformed = shoulder + rel;
  }
}`);
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', `#include <common>
uniform vec3 uChairColor;
varying float vCrowdPart;
varying vec3 vCrowdSkin;
varying vec3 vCrowdHair;
varying vec3 vCrowdOutfit;`)
        .replace('#include <color_fragment>', `#include <color_fragment>
vec3 crowdColor = vCrowdOutfit;
if (vCrowdPart < 0.5) crowdColor = uChairColor;
else if (vCrowdPart < 1.5) crowdColor = vCrowdSkin;
else if (vCrowdPart < 2.5) crowdColor = vCrowdHair;
else if (vCrowdPart < 3.5) crowdColor = vCrowdOutfit;
else if (vCrowdPart < 4.5) crowdColor = vCrowdSkin;
else if (vCrowdPart < 6.5) crowdColor = vCrowdOutfit;
else if (vCrowdPart < 8.5) crowdColor = vCrowdSkin;
else if (vCrowdPart < 9.5) crowdColor = vec3(0.014, 0.013, 0.015);
else crowdColor = vCrowdHair;
diffuseColor.rgb = crowdColor;`);
    };
    crowdMaterial.customProgramCacheKey = () => 'runway-crowd-v1';
    const audienceMesh = new THREE.InstancedMesh(audienceGeometry, crowdMaterial, totalSeats);
    positions.forEach((entry, index) => {
      audienceQuat.setFromEuler(new THREE.Euler(0, entry.rot, 0));
      audiencePos.set(entry.x, entry.y, entry.z);
      audienceMatrix.compose(audiencePos, audienceQuat, audienceScale.set(1, 1, 1));
      audienceMesh.setMatrixAt(index, audienceMatrix);
    });
    audienceMesh.instanceMatrix.needsUpdate = true;
    audienceMesh.castShadow = false;
    audienceMesh.receiveShadow = true;
    audienceMesh.frustumCulled = false;
    audienceMesh.name = 'runway-audience';
    runwayGroup.add(audienceMesh);

    // Photographer pit: tripods, cameras and flash units kept to the front sides so the
    // central camera corridor to the runway stays clear
    const pressXs = [-3.5, -3.05, -2.6, 2.6, 3.05, 3.5];
    const tripodMat = envMaterial('#22252b', 0.42, 0.5);
    for (let i = 0; i < pressXs.length; i++) {
      const px = pressXs[i]!;
      const pz = 3.0 + (i % 2) * 0.32;
      const facing = px < 0 ? -0.28 : 0.28;
      createMesh(runwayGroup, new THREE.CylinderGeometry(0.016, 0.02, 1.08, 8), tripodMat, [px, 0.56, pz], [0, 0, 0], [1, 1, 1], false, false);
      for (let leg = 0; leg < 3; leg++) {
        const angle = (leg / 3) * Math.PI * 2;
        createMesh(runwayGroup, new THREE.CylinderGeometry(0.011, 0.015, 0.86, 6), tripodMat, [px + Math.cos(angle) * 0.2, 0.38, pz + Math.sin(angle) * 0.2], [Math.sin(angle) * 0.55, 0, -Math.cos(angle) * 0.55], [1, 1, 1], false, false);
      }
      const cam = createMesh(runwayGroup, new THREE.BoxGeometry(0.14, 0.1, 0.11), envMaterial('#17191e', 0.38, 0.35), [px, 1.14, pz], [0, facing, 0], [1, 1, 1], true, true);
      cam.name = 'press-camera';
      createMesh(runwayGroup, new THREE.CylinderGeometry(0.036, 0.045, 0.16, 14), envMaterial('#101216', 0.28, 0.4), [px + Math.sin(facing) * -0.11, 1.14, pz - 0.12], [Math.PI / 2, 0, facing], [1, 1, 1], true, true);
      const flash = createMesh(runwayGroup, new THREE.BoxGeometry(0.08, 0.055, 0.055), emissiveMaterial('#fff1d2', 0.4), [px + 0.03, 1.25, pz + 0.03], [0, 0, 0], [1, 1, 1], false, false);
      flash.name = 'press-flash';
    }

    // Spotlights with visible fixtures and beams
    const spotConfigs = [
      { x: -2.9, z: -6.4, color: '#ffe3bd', tiltX: 0.52, tiltZ: -0.28, intensity: 116 },
      { x: 2.9, z: -5.2, color: '#e6ecff', tiltX: 0.48, tiltZ: 0.3, intensity: 108 },
      { x: -2.4, z: -1.2, color: '#ffe8cc', tiltX: 0.42, tiltZ: -0.2, intensity: 98 },
      { x: 2.4, z: 0.4, color: '#f2dcf5', tiltX: 0.4, tiltZ: 0.22, intensity: 94 },
      { x: 0, z: 2.2, color: '#fff2d9', tiltX: 0.5, tiltZ: 0, intensity: 104 },
    ];
    for (const config of spotConfigs) {
      const fixture = new THREE.Group();
      fixture.position.set(config.x, 8.2, config.z);
      const body = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.2, 0.34, 14), envMaterial('#15171c', 0.36, 0.55));
      body.rotation.x = Math.PI / 2;
      body.position.z = 0.12;
      fixture.add(body);
      const yoke = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.3, 0.06), envMaterial('#2b303a', 0.4, 0.55));
      yoke.position.y = 0.18;
      fixture.add(yoke);
      const lens = new THREE.Mesh(new THREE.CircleGeometry(0.145, 16), emissiveMaterial(config.color, 1.2));
      lens.position.z = 0.295;
      fixture.add(lens);
      fixture.rotation.set(config.tiltX, 0, config.tiltZ);
      runwayGroup.add(fixture);
      const light = new THREE.SpotLight(new THREE.Color(config.color), config.intensity, 24, Math.PI / 8.5, 0.6, 1.15);
      light.position.set(config.x, 8.05, config.z);
      light.target.position.set(0, 1.1, 0.4);
      runwayGroup.add(light, light.target);
      const coneMaterial = new THREE.MeshBasicMaterial({ color: new THREE.Color(config.color), transparent: true, opacity: 0.016, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide });
      ownedMaterials.push(coneMaterial);
      const cone = createMesh(runwayGroup, new THREE.ConeGeometry(0.7, 6.2, 20, 1, true), coneMaterial, [config.x, 4.15, config.z], [0, 0, 0], [1, 1, 1], false, false);
      cone.name = 'spotlight-beam';
      cone.visible = false;
      // Slim suspension cable rising out of frame
      createMesh(runwayGroup, new THREE.CylinderGeometry(0.011, 0.011, 4.8, 6), riggingMat, [config.x, 10.55, config.z], [0, 0, 0], [1, 1, 1], false, false);
      runwaySpotlights.push({ light, cone, fixture, baseX: config.x, baseZ: config.z, color: config.color });
    }
    // Flash sprite pool
    const flashTex = sceneTexture(flashTexture());
    for (let index = 0; index < 12; index++) {
      const material = new THREE.SpriteMaterial({ map: flashTex, color: '#ffffff', transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false });
      ownedMaterials.push(material);
      const sprite = new THREE.Sprite(material);
      sprite.position.set(0, -10, 0);
      sprite.scale.set(0.7, 0.7, 1);
      runwayFlashGroup.add(sprite);
      flashSprites.push({ sprite, life: 0, maxLife: 0.15 });
    }

    // Photoreal potted foliage with translucent leaf cards flanking the runway and backstage
    const planterMap = tiled(marble?.map ?? null, 1, 1.4);
    const planterNormal = tiled(marble?.normalMap ?? null, 1, 1.4);
    const planterMat = new THREE.MeshStandardMaterial({
      color: '#4f4a50',
      ...(planterMap ? { map: planterMap } : {}),
      ...(planterNormal ? { normalMap: planterNormal } : {}),
      roughness: 0.5,
      metalness: 0.22,
      envMapIntensity: 0.6,
    });
    ownedMaterials.push(planterMat);
    const planterPositions: Array<[number, number, number, number]> = [
      [-2.02, 0.0, 3.28, 1.05],
      [2.02, 0.0, 3.28, 1.05],
      [-2.58, RUNWAY_TOP + 0.012, -10.42, 0.94],
      [2.58, RUNWAY_TOP + 0.012, -10.42, 0.94],
    ];
    planterPositions.forEach(([px, py, pz, scale], index) => {
      const planter = new THREE.Group();
      planter.position.set(px, py, pz);
      const pot = new THREE.Mesh(new THREE.CylinderGeometry(0.33, 0.25, 0.72, 8), planterMat);
      pot.position.y = 0.36;
      pot.castShadow = true;
      pot.receiveShadow = true;
      planter.add(pot);
      const lip = new THREE.Mesh(new THREE.TorusGeometry(0.315, 0.024, 8, 16), inlayGold);
      lip.rotation.x = Math.PI / 2;
      lip.position.y = 0.72;
      planter.add(lip);
      const soil = new THREE.Mesh(new THREE.CylinderGeometry(0.29, 0.29, 0.04, 12), envMaterial('#1d1915', 0.95));
      soil.position.y = 0.7;
      planter.add(soil);
      const foliage = createFoliage(97 + index * 31, 1.05 * scale, 0.45 * scale);
      foliage.position.y = 0.7;
      planter.add(foliage);
      planter.name = 'runway-planter';
      runwayGroup.add(planter);
    });

    // Smoke machine heads at the pit corners and warm volumetric stage fog
    for (const side of [-1, 1]) {
      createMesh(runwayGroup, new THREE.BoxGeometry(0.36, 0.2, 0.28), envMaterial('#1b1e25', 0.42, 0.5), [side * 1.05, 0.14, 3.55], [0, side * -0.3, 0], [1, 1, 1], false, true);
      createMesh(runwayGroup, new THREE.BoxGeometry(0.05, 0.03, 0.02), emissiveMaterial('#ffcf8a', 2.0), [side * 1.05, 0.23, 3.7], [0, 0, 0], [1, 1, 1], false, false);
    }
    const smokeSpecs: Array<{
      width: number;
      height: number;
      depth: number;
      position: [number, number, number];
      color: string;
      edge: string;
      density: number;
      seed: number;
      speed: number;
      steps: number;
    }> = [
      { width: 5.2, height: 0.72, depth: 2.4, position: [0, 0.4, 3.35], color: '#b8a39c', edge: '#2a1c1c', density: 0.24, seed: 1.3, speed: 0.28, steps: 8 },
      { width: 4.2, height: 1.7, depth: 1.6, position: [0, 1.25, -10.35], color: '#b3a3ab', edge: '#1e161e', density: 0.16, seed: 2.1, speed: 0.22, steps: 8 },
    ];
    for (const spec of smokeSpecs) {
      const mesh = createSmokeVolume({
        width: spec.width,
        height: spec.height,
        depth: spec.depth,
        color: spec.color,
        edgeColor: spec.edge,
        density: spec.density,
        seed: spec.seed,
        speed: spec.speed,
        steps: spec.steps,
      });
      mesh.position.set(spec.position[0], spec.position[1], spec.position[2]);
      // Layer 1: seen by the main camera, skipped by the planar reflection pass to save fill-rate.
      mesh.layers.set(1);
      runwayGroup.add(mesh);
      gtaoHidden.push(mesh);
      const material = mesh.material as THREE.ShaderMaterial;
      ownedMaterials.push(material);
      smokeVolumes.push({ mesh, material, inverse: new THREE.Matrix4() });
    }

    // ---- Golden-hour sky with volumetric clouds, SDF cliffs, blossom grove and mist ----
    const runwaySky = createSkyDome(RUNWAY_SUN_DIRECTION, 0.37, SKY_PALETTES.golden);
    runwaySky.mesh.layers.set(1);
    runwayGroup.add(runwaySky.mesh);
    gtaoHidden.push(runwaySky.mesh);
    skyDomes.runway = runwaySky;

    const cliffs = createCliffBackdrop();
    runwayGroup.add(cliffs.group);
    gardenIvyAnchors.push(...cliffs.ivyAnchors);
    // Far scenery lives on layer 1: visible to the main camera, skipped by the reflection pass.
    cliffs.group.traverse((object) => {
      if ((object as THREE.Mesh).isMesh) object.layers.set(1);
    });

    const grove = createBlossomGrove([
      { x: -9.9, z: -5.4, scale: 1.05, seed: 11 },
      { x: 9.9, z: -5.6, scale: 1.0, seed: 23 },
      { x: -10.3, z: 0.6, scale: 0.95, seed: 37 },
      { x: 10.2, z: 0.3, scale: 1.0, seed: 41 },
      { x: -12.6, z: -13.2, scale: 1.28, seed: 53 },
      { x: 12.2, z: -13.6, scale: 1.22, seed: 67 },
      { x: -10.0, z: 5.6, scale: 0.92, seed: 71 },
      { x: 10.1, z: 5.5, scale: 0.9, seed: 83 },
    ]);
    runwayGroup.add(grove.group);
    grove.group.traverse((object) => {
      if ((object as THREE.Mesh).isMesh) object.layers.set(1);
    });

    const grass = createGrassField([
      { x0: -16.5, x1: -7.05, z0: -14.5, z1: 7.8, count: 170 },
      { x0: 7.05, x1: 16.5, z0: -14.5, z1: 7.8, count: 170 },
      { x0: -16.5, x1: 16.5, z0: -22.5, z1: -14.2, count: 150, y: -0.02 },
      { x0: -9.0, x1: -5.5, z0: 3.2, z1: 7.4, count: 45 },
      { x0: 5.5, x1: 9.0, z0: 3.2, z1: 7.4, count: 45 },
      { x0: -7.2, x1: 7.2, z0: 5.0, z1: 7.9, count: 40 },
    ]);
    if (grass) {
      grass.layers.set(1);
      runwayGroup.add(grass);
    }

    const ivy = createHangingIvy(gardenIvyAnchors);
    if (ivy) {
      ivy.layers.set(1);
      runwayGroup.add(ivy);
    }

    // Waterfalls: two carved spouts feed the koi rills, plus distant cliff falls
    for (const side of [-1, 1]) {
      // Carved stone spout projecting from the gate pier
      createMesh(runwayGroup, new THREE.BoxGeometry(0.82, 0.13, 0.38), palaceDarkMat, [side * 1.78, 2.12, -8.38], [0, 0, 0], [1, 1, 1], true, true);
      createMesh(runwayGroup, new THREE.BoxGeometry(0.76, 0.045, 0.05), inlayGold, [side * 1.78, 2.05, -8.2], [0, 0, 0], [1, 1, 1], false, false);
      const rillFall = createMesh(runwayGroup, new THREE.PlaneGeometry(0.72, 1.76, 1, 6), rillWaterfallMat, [side * 1.78, 1.18, -8.14], [0, 0, 0], [1, 1, 1], false, false);
      rillFall.layers.set(1);
      rillFall.renderOrder = 4;
      rillFall.name = 'rill-waterfall';
      gtaoHidden.push(rillFall);
    }
    for (const fall of cliffs.waterfalls) {
      const height = fall.topY - fall.bottomY;
      const sheet = createMesh(
        runwayGroup,
        new THREE.PlaneGeometry(fall.width, height, 1, 8),
        cliffWaterfallMat,
        [fall.x, fall.bottomY + height / 2, fall.z],
        [0, fall.x < 0 ? 0.1 : -0.1, 0],
        [1, 1, 1],
        false,
        false,
      );
      sheet.layers.set(1);
      sheet.renderOrder = 4;
      sheet.name = 'cliff-waterfall';
      gtaoHidden.push(sheet);
    }

    // Flow-mapped spray, drifting blossom petals and lantern embers (GPU particles)
    const petalTexture = petalTex;
    const mistTexture = mistTex;
    if (petalTexture) {
      const petals = createParticleSystem({
        kind: 'petal',
        count: 200,
        texture: petalTexture,
        origin: [0, 0.2, -1.0],
        area: [17, 10.5, 15],
        size: 0.075,
        opacity: 0.85,
        color: '#ffe0e8',
        seed: 7,
      });
      runwayGroup.add(petals);
      particleSystems.push(petals);
    }
    if (mistTexture) {
      for (const side of [-1, 1]) {
        const spray = createParticleSystem({
          kind: 'mist',
          count: 42,
          texture: mistTexture,
          origin: [side * 1.78, 0.36, -8.0],
          area: [0.62, 0.5, 0.55],
          size: 0.21,
          opacity: 0.3,
          color: '#ffe9d4',
          seed: 31 + side,
          speed: 0.6,
        });
        runwayGroup.add(spray);
        particleSystems.push(spray);
      }
      for (const origin of cliffs.mistOrigins) {
        const spray = createParticleSystem({
          kind: 'mist',
          count: 80,
          texture: mistTexture,
          origin,
          area: [3.0, 3.2, 1.6],
          size: 0.95,
          opacity: 0.22,
          color: '#ffe2c8',
          seed: 51 + Math.round(origin[0]),
          speed: 0.32,
        });
        runwayGroup.add(spray);
        particleSystems.push(spray);
      }
      const embersA = createParticleSystem({
        kind: 'ember',
        count: 50,
        texture: mistTexture,
        origin: [-5.55, 2.2, -2.0],
        area: [1.0, 3.2, 8.0],
        size: 0.028,
        opacity: 0.6,
        color: '#ffc46b',
        seed: 91,
      });
      const embersB = createParticleSystem({
        kind: 'ember',
        count: 50,
        texture: mistTexture,
        origin: [5.55, 2.2, -2.0],
        area: [1.0, 3.2, 8.0],
        size: 0.028,
        opacity: 0.6,
        color: '#ffc46b',
        seed: 95,
      });
      runwayGroup.add(embersA, embersB);
      particleSystems.push(embersA, embersB);
    }
    for (const system of particleSystems) {
      const material = system.material as THREE.ShaderMaterial;
      ownedMaterials.push(material);
      gtaoHidden.push(system);
    }

    // Cinematic post-processing (GTAO, per-object motion blur, heat haze, god rays, bloom)
    if (webglRenderer) {
      runwayPostFX = new RunwayPostFX({
        renderer: webglRenderer,
        scene,
        camera,
        modelsRoot: runwayModelsGroup,
        width: host.clientWidth || window.innerWidth || 1280,
        height: host.clientHeight || window.innerHeight || 800,
        pixelRatio: renderer.getPixelRatio(),
        reflector: runwayReflector,
        waterMaterial,
        gtaoHidden,
        refractionEnabled: Boolean(waterMaterial),
      });
    }
  }

  // Per-stage post-processing configuration: one shared composer switches stage focus (reflector,
  // refraction water, GTAO masking, motion-blur root) and frame parameters when the mode changes.
  const stagePostConfigs: Record<SceneMode, {
    modelsRoot: THREE.Group | null;
    reflector: THREE.Object3D | null;
    waterMaterial: THREE.ShaderMaterial | null;
    gtaoHidden: THREE.Object3D[];
    godAnchors: Array<{ position: THREE.Vector3; intensity: number }>;
    heat: number;
    god: number;
    blur: number;
  }> = {
    atelier: {
      modelsRoot: null,
      reflector: atelierReflector,
      waterMaterial: atelierWaterMaterial,
      gtaoHidden: atelierGtaoHidden,
      godAnchors: atelierGodAnchors,
      heat: 0.05,
      god: 0.22,
      blur: 0,
    },
    boutique: {
      modelsRoot: null,
      reflector: boutiqueReflector,
      waterMaterial: boutiqueWaterMaterial,
      gtaoHidden: boutiqueGtaoHidden,
      godAnchors: boutiqueGodAnchors,
      heat: 0.06,
      god: 0.28,
      blur: 0,
    },
    runway: {
      modelsRoot: runwayModelsGroup,
      reflector: runwayReflector,
      waterMaterial,
      gtaoHidden,
      godAnchors: runwayGodAnchors,
      heat: 0.42,
      god: 0.5,
      blur: 0.42,
    },
  };
  function applyStageForMode(target: SceneMode): void {
    if (!runwayPostFX) return;
    const config = stagePostConfigs[target];
    runwayPostFX.setStage({
      modelsRoot: config.modelsRoot,
      reflector: config.reflector,
      waterMaterial: config.waterMaterial,
      gtaoHidden: config.gtaoHidden,
    });
  }

  function disposeRunwayModels(): void {
    for (const runtime of runwayRuntimes) runtime.character.dispose();
    runwayRuntimes = [];
  }

  function configureScreen(collectionName?: string): void {
    if (!runwaySignMaterial) return;
    const subtitle = collectionName && collectionName.trim() ? 'Runway Show' : 'Runway Show';
    const collection = collectionName && collectionName.trim() ? collectionName.trim() : 'Atelier Collection';
    const next = screenTexture('PRAHA', subtitle, collection, '#d4b06d', true);
    if (runwayScreenTexture && ownedTextures.includes(runwayScreenTexture)) {
      const index = ownedTextures.indexOf(runwayScreenTexture);
      if (index >= 0) ownedTextures.splice(index, 1);
      runwayScreenTexture.dispose();
    }
    runwayScreenTexture = next;
    ownedTextures.push(next);
    runwaySignMaterial.map = next;
    runwaySignMaterial.emissiveMap = next;
    runwaySignMaterial.needsUpdate = true;
  }

  function configureRunway(products: Product[], appearances?: CharacterAppearance[], collectionName?: string): void {
    disposeRunwayModels();
    runwayShowActive = false;
    configureScreen(collectionName);
    if (!products.length) return;
    for (let index = 0; index < 4; index++) {
      const product = products[index % products.length]!;
      let appearance: CharacterAppearance;
      if (appearances?.[index]) appearance = normalizeAppearance(appearances[index]);
      else {
        const seeded = seededAppearance(220 + index * 41);
        appearance = normalizeAppearance({
          ...seeded, gender: index % 2 === 0 ? 'female' : 'male', height: 1.72 + (index % 3) * 0.05,
          hairStyle: index % 4 === 0 ? 'bun' : index % 4 === 1 ? 'short' : index % 4 === 2 ? 'ponytail' : 'long',
          accessory: index % 3 === 0 ? 'necklace' : 'none',
        });
      }
      const character = createCharacter(appearance, {
        outfit: product.design, clip: 'idle', expression: index % 2 === 0 ? 'confident' : 'serious', lod: 'high',
      });
      character.root.position.set(0, RUNWAY_TOP + 0.01, -12.15);
      character.root.rotation.y = 0;
      runwayModelsGroup.add(character.root);
      csmify(character.root);
      applyMobileCharLayer(character.root);
      runwayRuntimes.push({ character, lastClip: 'idle', index });
    }
    runwayPostFX?.resetMotion();
  }

  function startRunwayShow(): void {
    if (!runwayRuntimes.length) return;
    runwayShowTime = 0;
    runwayShowActive = true;
    runwayFlashTimer = 0.35;
    runwayRuntimes.forEach((runtime) => {
      runtime.character.setClip('idle', 0.2);
      runtime.lastClip = 'idle';
      runtime.character.root.visible = true;
      runtime.character.root.position.set(0, RUNWAY_TOP + 0.01, -12.15);
      runtime.character.root.rotation.y = 0;
    });
  }

  function spawnFlash(): void {
    const entry = flashSprites.find((flash) => flash.life <= 0);
    if (!entry) return;
    const side = runwayRandom() > 0.5 ? 1 : -1;
    entry.sprite.position.set(side * (1.1 + runwayRandom() * 2.5), 1.2 + runwayRandom() * 0.6, 1.8 + runwayRandom() * 2.4);
    const size = 0.45 + runwayRandom() * 0.5;
    entry.sprite.scale.set(size, size, 1);
    entry.life = entry.maxLife;
    (entry.sprite.material as THREE.SpriteMaterial).opacity = 1;
  }

  function updateRunway(delta: number): void {
    if (!runwayRuntimes.length) {
      if (runwayCameraMode === 'auto') {
        controls.enabled = false;
        const t = performance.now() * 0.00012;
        const desiredPos = new THREE.Vector3(Math.sin(t) * 5.8, 4.1, 9.6);
        const desiredLook = new THREE.Vector3(0, 3.2, -5.5);
        camera.position.lerp(desiredPos, 1 - Math.exp(-delta * 1.4));
        runwayLookTarget.lerp(desiredLook, 1 - Math.exp(-delta * 1.6));
        camera.lookAt(runwayLookTarget);
        controls.target.copy(runwayLookTarget);
      } else {
        controls.enabled = true;
        controls.update();
      }
      return;
    }
    if (!runwayShowActive) startRunwayShow();
    const prepDuration = 3.2;
    const stagger = 1.7;
    const walkInDuration = 8.4;
    const poseDuration = 2.4;
    const turnDuration = 1.1;
    const walkBackDuration = 7.6;
    const cycleLength = prepDuration + stagger * 3 + walkInDuration + poseDuration + turnDuration + walkBackDuration + 0.8;
    runwayShowTime += delta;
    if (runwayShowTime > cycleLength) startRunwayShow();
    const showTime = runwayShowTime;
    let activePhase = 'wide';
    let activeIndex = -1;
    let activeProgress = 0;

    runwayRuntimes.forEach((runtime, index) => {
      const delay = prepDuration + index * stagger;
      const t = showTime - delay;
      const root = runtime.character.root;
      const lineupX = (index - 1.5) * 0.58;
      const lineupZ = -10.18 + index * 0.2;
      const startX = lineupX;
      const slotX = (index - 1.5) * 0.62;
      const zStart = lineupZ;
      let clip: AnimationClipId = 'idle';
      let x = startX;
      let z = zStart;
      let rotY = 0;
      let visible = true;
      let speedScale = 1;
      if (showTime < prepDuration) {
        // Backstage prep: each model steps out of the doorway inside the wall,
        // then inspects their look and lines up before the gate.
        const emergeStart = index * 0.42;
        const emerge = clamp01((showTime - emergeStart) / 1.4);
        if (emerge < 1) {
          const eased = emerge * emerge * (3 - 2 * emerge);
          x = THREE.MathUtils.lerp(0, lineupX, eased);
          z = THREE.MathUtils.lerp(-12.15, lineupZ, eased);
          rotY = 0;
          clip = 'runway';
          speedScale = 0.9;
        } else {
          const settle = clamp01((showTime - emergeStart - 1.4) / Math.max(0.3, prepDuration - emergeStart - 1.4));
          if (index === 0) clip = settle < 0.55 ? 'examine' : 'pose';
          else if (index === 1) clip = settle < 0.5 ? 'pose' : 'idle';
          else if (index === 2) clip = settle < 0.5 ? 'examine' : 'idle';
          else clip = 'idle';
          x = lineupX;
          z = lineupZ;
          rotY = index % 2 === 0 ? 0.35 : -0.25;
        }
        if (activeIndex < 0) { activeIndex = index; activePhase = 'prep'; activeProgUpdate(activeProgress, showTime / prepDuration); }
      } else if (t < 0) {
        clip = 'idle';
        x = lineupX;
        z = lineupZ;
        rotY = 0;
      } else if (t < walkInDuration) {
        const p = clamp01(t / walkInDuration);
        const eased = p * p * (3 - 2 * p);
        z = THREE.MathUtils.lerp(zStart, RUNWAY_FRONT_Z, eased);
        x = THREE.MathUtils.lerp(startX, slotX, eased);
        rotY = 0;
        clip = 'runway';
        // Match stride speed to root motion in world units/sec
        const distance = Math.abs(RUNWAY_FRONT_Z - zStart);
        const speed = distance / walkInDuration;
        const naturalSpeed = 1.123;
        speedScale = speed / naturalSpeed;
        if (activeIndex < 0) { activeIndex = index; activePhase = 'walk'; activeProgress = p; }
      } else if (t < walkInDuration + poseDuration) {
        x = slotX;
        z = RUNWAY_FRONT_Z;
        rotY = -0.16 + (index - 1.5) * 0.09;
        clip = 'pose';
        if (activeIndex < 0) { activeIndex = index; activePhase = 'pose'; activeProgress = (t - walkInDuration) / poseDuration; }
      } else if (t < walkInDuration + poseDuration + turnDuration) {
        const p = clamp01((t - walkInDuration - poseDuration) / turnDuration);
        const eased = p * p * (3 - 2 * p);
        x = slotX;
        z = RUNWAY_FRONT_Z;
        rotY = THREE.MathUtils.lerp(-0.16 + (index - 1.5) * 0.09, Math.PI, eased);
        clip = 'turn';
        if (activeIndex < 0) { activeIndex = index; activePhase = 'turn'; activeProgress = p; }
      } else if (t < walkInDuration + poseDuration + turnDuration + walkBackDuration) {
        const p = clamp01((t - walkInDuration - poseDuration - turnDuration) / walkBackDuration);
        const eased = p * p * (3 - 2 * p);
        // Walk back through the gate and vanish through the doorway inside the backstage wall
        z = THREE.MathUtils.lerp(RUNWAY_FRONT_Z, -12.25, eased);
        x = THREE.MathUtils.lerp(slotX, (index - 1.5) * 0.26, eased);
        rotY = Math.PI;
        clip = 'runway';
        const distance = Math.abs(RUNWAY_FRONT_Z - -12.25);
        speedScale = (distance / walkBackDuration) / 1.123;
        if (activeIndex < 0) { activeIndex = index; activePhase = 'walkback'; activeProgress = p; }
      } else {
        visible = false;
      }
      runtime.character.root.visible = visible;
      if (visible) {
        root.position.set(x, RUNWAY_TOP + 0.01, z);
        root.rotation.y = rotY;
        runtime.character.mixer.timeScale = speedScale;
        if (runtime.lastClip !== clip) {
          runtime.character.setClip(clip, 0.32);
          runtime.lastClip = clip;
        }
        runtime.character.update(delta);
      }
    });

    const activeRuntime = activeIndex >= 0 ? runwayRuntimes[activeIndex] : undefined;
    if (activeRuntime) {
      activeModelPosition.set(activeRuntime.character.root.position.x, activeRuntime.character.root.position.y + 1.15, activeRuntime.character.root.position.z);
    }

    // Cinematic camera choreography (offsets adapt to portrait phones so the model stays framed)
    if (runwayCameraMode === 'auto') {
      controls.enabled = false;
      const viewAspect = (host.clientWidth || 1) / Math.max(1, host.clientHeight || 1);
      const narrow = viewAspect < 0.92;
      const sideScale = narrow ? 0.52 : 1;
      const distScale = narrow ? 1.2 : 1;
      let desiredPos: THREE.Vector3;
      let desiredLook: THREE.Vector3;
      if (showTime < prepDuration) {
        // Slow crane down the runway centre toward the backstage dressing area
        const t = showTime / prepDuration;
        desiredPos = new THREE.Vector3(0.55 - t * 0.9, 2.95 - t * 0.45, 1.9 - t * 5.6);
        desiredLook = new THREE.Vector3(-0.1, 1.8, -10.2);
      } else if (showTime < prepDuration + 3.0) {
        // Wide establishing shot: palace gate, golden sky, cliffs, grove and the runway
        const t = (showTime - prepDuration) / 3.0;
        desiredPos = new THREE.Vector3(
          (-6.8 + t * 3.2) * (narrow ? 0.34 : 1),
          6.05,
          15.2 + (narrow ? 2.0 : 0),
        );
        desiredLook = new THREE.Vector3(0, narrow ? 5.2 : 5.9, -8.6);
      } else if (activePhase === 'walk' && activeRuntime) {
        const p = activeProgress;
        const px = activeModelPosition.x;
        const pz = activeModelPosition.z;
        if (p < 0.28) {
          desiredPos = new THREE.Vector3(px + 2.9 * sideScale, 2.2, pz + 4.4 * distScale);
          desiredLook = new THREE.Vector3(px, activeModelPosition.y, pz - 0.2);
        } else {
          desiredPos = new THREE.Vector3(px + 2.1 * sideScale, 1.56, Math.min(6.6, pz + 3.7 * distScale));
          desiredLook = new THREE.Vector3(px * (narrow ? 1 : 0.7), activeModelPosition.y - 0.06, pz);
        }
      } else if (activePhase === 'pose' && activeRuntime) {
        const side = activeIndex % 2 === 0 ? 1 : -1;
        desiredPos = new THREE.Vector3(side * 1.15 * sideScale, 1.35, RUNWAY_FRONT_Z + 2.75 * distScale);
        desiredLook = new THREE.Vector3(activeModelPosition.x * (narrow ? 1 : 0.8), activeModelPosition.y - 0.02, RUNWAY_FRONT_Z);
        if (activeProgress > 0.55) {
          desiredPos = new THREE.Vector3(side * 0.9 * sideScale, 1.3, RUNWAY_FRONT_Z + 2.2 * distScale);
        }
      } else if (activePhase === 'turn' && activeRuntime) {
        desiredPos = new THREE.Vector3(-2.4 * sideScale, 1.75, RUNWAY_FRONT_Z + 2.8 * distScale);
        desiredLook = new THREE.Vector3(activeModelPosition.x, activeModelPosition.y - 0.05, RUNWAY_FRONT_Z);
      } else if (activePhase === 'walkback' && activeRuntime) {
        // Tracking shot following the model back down the runway toward the backstage
        const mx = activeModelPosition.x;
        const mz = activeModelPosition.z;
        desiredPos = new THREE.Vector3(mx + 1.15 * sideScale, 2.35, mz + 2.35 * distScale);
        desiredLook = new THREE.Vector3(mx, activeModelPosition.y - 0.08, mz - 0.15);
      } else {
        desiredPos = new THREE.Vector3(Math.sin(showTime * 0.14) * 5.8, 4.3, 9.8);
        desiredLook = new THREE.Vector3(0, 3.4, -5.5);
      }
      const follow = 1 - Math.exp(-delta * (activePhase === 'walk' || activePhase === 'walkback' ? 1.9 : 1.45));
      camera.position.lerp(desiredPos, follow);
      runwayLookTarget.lerp(desiredLook, follow);
      camera.lookAt(runwayLookTarget);
      controls.target.copy(runwayLookTarget);
    } else {
      controls.enabled = true;
      controls.update();
    }

    // Dynamic spotlights track the active model and sweep gracefully
    runwaySpotlights.forEach((entry, index) => {
      const sweep = Math.sin(showTime * 0.55 + index * 1.35) * 1.35;
      const targetX = activeRuntime && activePhase !== 'prep' ? activeModelPosition.x * 0.7 + sweep * 0.35 : sweep;
      const targetZ = activeRuntime && activePhase !== 'prep'
        ? activeModelPosition.z * 0.5 + Math.cos(showTime * 0.4 + index) * 1.2
        : -5.2 + ((showTime * 0.4 + index * 2.2) % 7.4);
      const targetY = RUNWAY_TOP + 1.05;
      entry.light.target.position.set(targetX, targetY, targetZ);
      entry.light.target.updateMatrixWorld();
      const dimPhase = showTime < 1.2 ? 0.4 + 0.5 * (showTime / 1.2) : 1;
      entry.light.intensity = entry.light.userData.baseIntensity ?? (entry.light.userData.baseIntensity = entry.light.intensity);
      entry.light.intensity *= 1;
      const base = entry.light.userData.baseIntensity as number;
      entry.light.intensity = base * dimPhase * (0.88 + 0.12 * Math.sin(showTime * 1.2 + index));
      const fixtureTarget = new THREE.Vector3(targetX, targetY, targetZ);
      const fixturePos = entry.fixture.position;
      const dir = fixtureTarget.clone().sub(fixturePos);
      const yaw = Math.atan2(dir.x, dir.z);
      entry.fixture.rotation.y = yaw;
      entry.fixture.rotation.x = Math.min(0.9, Math.max(0.25, Math.atan2(Math.hypot(dir.x, dir.z), -dir.y)));
      entry.fixture.rotation.z = 0;
      entry.cone.position.set(entry.baseX + (targetX - entry.baseX) * 0.2, 4.0, entry.baseZ + (targetZ - entry.baseZ) * 0.2);
      entry.cone.rotation.set(Math.PI * 0.1 * Math.cos(showTime * 0.4 + index), 0, -0.2 * Math.sin(showTime * 0.5 + index * 1.2));
      (entry.cone.material as THREE.MeshBasicMaterial).opacity = 0.03 * dimPhase * (0.75 + 0.25 * Math.sin(showTime * 1.15 + index));
    });

    // Camera flashes at the photo pit when models pose or walk near front
    if (showTime > prepDuration + 1.2 && (activePhase === 'pose' || activePhase === 'walk')) {
      runwayFlashTimer -= delta;
      if (runwayFlashTimer <= 0) {
        spawnFlash();
        if (runwayRandom() > 0.7) spawnFlash();
        runwayFlashTimer = 0.14 + runwayRandom() * 0.42;
      }
    }
    for (const flash of flashSprites) {
      if (flash.life <= 0) continue;
      flash.life -= delta;
      (flash.sprite.material as THREE.SpriteMaterial).opacity = Math.max(0, flash.life / flash.maxLife);
      if (flash.life <= 0) flash.sprite.position.set(0, -10, 0);
    }
  }

  function activeProgUpdate(progress: number, next: number): void {
    // kept for parity with the prep shot metadata
    void progress;
    void next;
  }
  function clamp01(value: number): number {
    return Math.max(0, Math.min(1, value));
  }

  // ------------------------------- Atelier runtime -------------------------
  let mode: SceneMode = 'atelier';
  let atelierCharacter: CharacterInstance | null = null;
  let atelierAppearanceSig = '';
  let atelierDesignSig = '';
  let atelierBackground: BackgroundPreset = 'ivory';
  let atelierLighting: LightingPreset = 'softbox';
  let atelierCameraView: CameraView = 'front';
  let atelierAutoRotate = false;
  let atelierPhotoMode = false;
  let paused = false;
  let contextLost = false;
  let disposed = false;
  const atelierKeys = { up: false, down: false, left: false, right: false };
  let atelierPose: AnimationClipId = 'pose';
  let atelierWalking = false;

  function resetAtelierKeys(): void {
    atelierKeys.up = false;
    atelierKeys.down = false;
    atelierKeys.left = false;
    atelierKeys.right = false;
  }

  function onAtelierKeyDown(event: KeyboardEvent): void {
    if (mode !== 'atelier' || event.metaKey || event.ctrlKey || event.altKey) return;
    const target = event.target;
    if (target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement || target instanceof HTMLSelectElement) return;
    if (event.key === 'ArrowUp') { atelierKeys.up = true; event.preventDefault(); }
    else if (event.key === 'ArrowDown') { atelierKeys.down = true; event.preventDefault(); }
    else if (event.key === 'ArrowLeft') { atelierKeys.left = true; event.preventDefault(); }
    else if (event.key === 'ArrowRight') { atelierKeys.right = true; event.preventDefault(); }
  }

  function onAtelierKeyUp(event: KeyboardEvent): void {
    if (event.key === 'ArrowUp') atelierKeys.up = false;
    else if (event.key === 'ArrowDown') atelierKeys.down = false;
    else if (event.key === 'ArrowLeft') atelierKeys.left = false;
    else if (event.key === 'ArrowRight') atelierKeys.right = false;
  }

  function stepAtelierWalk(delta: number): void {
    const character = atelierCharacter;
    if (!character) return;
    const anyKey = atelierKeys.up || atelierKeys.down || atelierKeys.left || atelierKeys.right;
    if (!anyKey) {
      if (atelierWalking) {
        atelierWalking = false;
        character.setClip(atelierPose, 0.35);
      }
      return;
    }
    if (atelierPhotoMode || mode !== 'atelier') return;
    if (!atelierWalking) {
      atelierWalking = true;
      character.setClip('walk', 0.25);
    }
    const root = character.root;
    const turn = (atelierKeys.left ? 1 : 0) - (atelierKeys.right ? 1 : 0);
    if (turn !== 0) root.rotation.y += turn * delta * 2.3;
    const move = (atelierKeys.up ? 1 : 0) - (atelierKeys.down ? 1 : 0);
    if (move !== 0) {
      // 0.9 m/s matches the walk clip's planted-foot stride so the feet do not slide.
      const reach = 0.9 * delta * move;
      root.position.x = THREE.MathUtils.clamp(root.position.x + Math.sin(root.rotation.y) * reach, -1.65, 1.65);
      root.position.z = THREE.MathUtils.clamp(root.position.z + Math.cos(root.rotation.y) * reach, -1.65, 1.65);
    }
  }

  const rippleRaycaster = new THREE.Raycaster();
  const ripplePointer = new THREE.Vector2();
  function onCanvasPointerDown(event: PointerEvent): void {
    if (mode !== 'runway' || !rippleSimulation) return;
    const width = host.clientWidth;
    const height = host.clientHeight;
    if (!width || !height) return;
    const rect = canvas.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    ripplePointer.set(((event.clientX - rect.left) / rect.width) * 2 - 1, -((event.clientY - rect.top) / rect.height) * 2 + 1);
    rippleRaycaster.setFromCamera(ripplePointer, camera);
    const hits = rippleRaycaster.intersectObjects(waterMeshes, false);
    const hit = hits[0];
    if (hit?.uv) rippleSimulation.drop(hit.uv.x, hit.uv.y, 1.0, 3.3);
  }
  canvas.addEventListener('pointerdown', onCanvasPointerDown);

  window.addEventListener('keydown', onAtelierKeyDown);
  window.addEventListener('keyup', onAtelierKeyUp);
  window.addEventListener('blur', resetAtelierKeys);

  function disposeAtelierCharacter(): void {
    if (atelierCharacter) {
      atelierCharacter.dispose();
      atelierCharacter = null;
      atelierAppearanceSig = '';
      atelierDesignSig = '';
    }
  }

  function applyAtelierOptions(options: AtelierOptions): void {
    const previousView = atelierCameraView;
    const previousPhoto = atelierPhotoMode;
    const previousAutoRotate = atelierAutoRotate;
    atelierBackground = options.background ?? atelierBackground;
    atelierLighting = options.lighting ?? atelierLighting;
    atelierCameraView = options.cameraView ?? atelierCameraView;
    atelierAutoRotate = options.autoRotate ?? atelierAutoRotate;
    atelierPhotoMode = options.photoMode ?? atelierPhotoMode;
    if (options.pose) atelierPose = options.pose;
    const appearance = normalizeAppearance(options.appearance);
    const design = normalizeDesign(options.design);
    const appearanceSig = appearanceSignature(appearance);
    if (!atelierCharacter || appearanceSig !== atelierAppearanceSig) {
      disposeAtelierCharacter();
      atelierCharacter = createCharacter(appearance, {
        outfit: design, clip: options.pose ?? 'pose', expression: options.expression ?? 'neutral', lod: 'high',
      });
      atelierCharacter.root.position.set(0, 0, 0);
      atelierCharacter.root.rotation.y = 0;
      atelierWalking = false;
      atelierGroup.add(atelierCharacter.root);
      csmify(atelierCharacter.root);
      applyMobileCharLayer(atelierCharacter.root);
      atelierAppearanceSig = appearanceSig;
      atelierDesignSig = designSignature(design);
    } else {
      const designSig = designSignature(design);
      if (designSig !== atelierDesignSig) {
        atelierCharacter.setOutfit(design);
        csmify(atelierCharacter.root);
        applyMobileCharLayer(atelierCharacter.root);
        atelierDesignSig = designSig;
      }
      if (options.pose && !atelierWalking && options.pose !== atelierCharacter.clip) atelierCharacter.setClip(options.pose, 0.3);
      if (options.expression) atelierCharacter.setExpression(options.expression);
    }
    atelierProps.visible = false;
    backdropMaterial.map = atelierPhotoMode ? atelierBackdrops.ivory : atelierBackdrops[atelierBackground];
    backdropMaterial.needsUpdate = true;
    syncAtelierSetVisibility();
    if (mode === 'atelier') {
      if (previousView !== atelierCameraView || previousPhoto !== atelierPhotoMode || previousAutoRotate !== atelierAutoRotate) applyAtelierCamera();
      else controls.autoRotate = atelierAutoRotate || atelierCameraView === 'orbit';
      applyLightingForMode();
    }
  }

  function atelierBackgroundColor(preset: BackgroundPreset): THREE.Color {
    const colors: Record<BackgroundPreset, string> = { ivory: '#e9e5de', rose: '#e6d5cf', midnight: '#141a25', garden: '#c8d1c1' };
    return new THREE.Color(colors[preset]);
  }

  function applyAtelierCamera(): void {
    if (mode !== 'atelier') return;
    const width = host.clientWidth || 1;
    const height = host.clientHeight || 1;
    const aspect = width / height;
    const narrow = aspect < 0.78;
    const fit = narrow ? 1.3 : aspect < 1.0 ? 1.12 : 1;
    camera.fov = narrow ? 34 : 31;
    camera.updateProjectionMatrix();
    let position: THREE.Vector3;
    let lookAt: THREE.Vector3;
    if (atelierCameraView === 'portrait') {
      const distance = 1.28 * (narrow ? 1.18 : 1);
      position = new THREE.Vector3(0.06, 1.56, distance);
      lookAt = new THREE.Vector3(0, 1.55, 0);
      camera.fov = 26;
    } else if (atelierCameraView === 'detail') {
      const distance = 0.98 * (narrow ? 1.18 : 1);
      position = new THREE.Vector3(0.05, 1.2, distance);
      lookAt = new THREE.Vector3(0, 1.16, 0);
      camera.fov = 26;
    } else {
      const photoZoom = atelierPhotoMode ? 0.92 : 1;
      const distance = 4.35 * fit * photoZoom;
      lookAt = new THREE.Vector3(0, atelierPhotoMode ? 0.98 : 0.94, 0);
      if (atelierCameraView === 'side') position = new THREE.Vector3(distance, 0.98, 0.06);
      else if (atelierCameraView === 'rear') position = new THREE.Vector3(0, 0.98, -distance);
      else if (atelierCameraView === 'orbit') position = new THREE.Vector3(distance * 0.55, 1.05, distance * 0.84);
      else position = new THREE.Vector3(0.06, 1.02, distance);
    }
    camera.updateProjectionMatrix();
    camera.position.copy(position);
    controls.target.copy(lookAt);
    controls.minDistance = atelierCameraView === 'detail' ? 0.45 : 1.05;
    controls.maxDistance = atelierCameraView === 'portrait' ? 3.0 : 9;
    controls.minPolarAngle = 0.18;
    controls.maxPolarAngle = Math.PI * 0.52;
    controls.enabled = true;
    controls.autoRotate = (atelierAutoRotate || atelierCameraView === 'orbit') && atelierCameraView !== 'portrait' && atelierCameraView !== 'detail';
    controls.autoRotateSpeed = 1.35;
    controls.update();
    userInteracted = false;
  }

  function frameLookHeightPortrait(): number {
    return 1.54;
  }

  function applyBoutiqueCamera(): void {
    const width = host.clientWidth || 1;
    const height = host.clientHeight || 1;
    const aspect = width / height;
    const narrow = aspect < 1.0;
    const distance = narrow ? 13.4 : 10.4;
    camera.fov = narrow ? 46 : 43;
    camera.updateProjectionMatrix();
    camera.position.set(0, narrow ? 4.9 : 4.2, distance);
    controls.target.set(0, narrow ? 1.6 : 1.55, -1.6);
    controls.minDistance = 3;
    controls.maxDistance = 21;
    controls.minPolarAngle = 0.24;
    controls.maxPolarAngle = Math.PI * 0.49;
    controls.enabled = true;
    controls.autoRotate = false;
    controls.update();
    userInteracted = false;
  }

  function applyLightingForMode(): void {
    if (mode === 'atelier') {
      const presets: Record<LightingPreset, { key: string; keyI: number; keyPos: [number, number, number]; fill: string; fillI: number; rim: string; rimI: number; hemi: number; exposure: number; env: number }> = {
        softbox: { key: '#fff3e1', keyI: 3.05, keyPos: [-3.8, 5.2, 3.9], fill: '#e3edff', fillI: 0.52, rim: '#ffdcb4', rimI: 1.6, hemi: 0.52, exposure: 1.02, env: 0.35 },
        golden: { key: '#ffcf94', keyI: 3.0, keyPos: [-4.2, 5.0, 4.4], fill: '#e8b9a3', fillI: 0.55, rim: '#ffc27e', rimI: 2.1, hemi: 0.66, exposure: 1.05, env: 0.4 },
        editorial: { key: '#fff8ee', keyI: 3.3, keyPos: [-2.4, 6.2, 4.0], fill: '#cbc1ff', fillI: 0.42, rim: '#fff083', rimI: 2.2, hemi: 0.48, exposure: 1.02, env: 0.35 },
        cool: { key: '#e5efff', keyI: 2.35, keyPos: [-3.2, 5.8, 5.0], fill: '#aac9ff', fillI: 1.15, rim: '#cfe4ff', rimI: 1.65, hemi: 0.78, exposure: 1.0, env: 0.45 },
      };
      const p = presets[atelierLighting];
      if (atelierPhotoMode) {
        // Clean cyclorama studio
        const dark = atelierBackground === 'midnight';
        hemiLight.color.set(p.key); hemiLight.groundColor.set(dark ? '#36322d' : '#8c8173'); hemiLight.intensity = p.hemi * (dark ? 0.8 : 1);
        applyKeyLight(p.key, p.keyI, p.keyPos);
        fillLight.color.set(p.fill); fillLight.intensity = p.fillI;
        rimLight.color.set(p.rim); rimLight.intensity = p.rimI;
        studioFill.color.set(p.key); studioFill.intensity = dark ? 0.22 : 0.32;
        renderer.toneMappingExposure = p.exposure;
        scene.environment = envTexture;
        scene.environmentIntensity = p.env;
        const studioFog = scene.fog as THREE.FogExp2 | null;
        if (studioFog) studioFog.density = 0;
        scene.background = new THREE.Color('#e9e5de');
        backdropMaterial.color.set('#ffffff');
      } else {
        // Open-air palace courtyard studio: lighting preset drives key/fill/rim, background preset drives the sky
        const env = ATELIER_SKY_PRESETS[atelierBackground];
        hemiLight.color.set(env.hemiColor ?? p.key);
        hemiLight.groundColor.set(env.hemiGround);
        hemiLight.intensity = p.hemi * env.hemiScale;
        applyKeyLight(p.key, p.keyI * env.keyScale, p.keyPos);
        fillLight.color.set(p.fill); fillLight.intensity = p.fillI * 0.6;
        rimLight.color.set(p.rim); rimLight.intensity = p.rimI * 0.75;
        studioFill.color.set(p.key); studioFill.intensity = 0.1;
        renderer.toneMappingExposure = p.exposure * env.exposureScale;
        scene.environment = atelierSkyEnv ? atelierSkyEnv.texture : envTexture;
        scene.environmentIntensity = 0.2 * env.envScale;
        const gardenFog = scene.fog as THREE.FogExp2 | null;
        if (gardenFog) {
          gardenFog.color.set(env.fog);
          gardenFog.density = env.fogDensity;
        }
        scene.background = new THREE.Color(env.background);
        skyDomes.atelier?.setPalette(env.palette, env.cloudCover);
        backdropMaterial.color.set('#ffffff');
      }
    } else if (mode === 'boutique') {
      // Golden hour on the palace terrace boutique: warm low sun, cool sky fill, lantern bounce
      hemiLight.color.set('#ffe4ca'); hemiLight.groundColor.set('#76644f'); hemiLight.intensity = 0.95;
      applyKeyLight('#ffd6a8', 2.5, [-3.4, 7.0, 5.6]);
      fillLight.color.set('#aebbe4'); fillLight.intensity = 0.8;
      rimLight.color.set('#ffc994'); rimLight.intensity = 1.2;
      studioFill.color.set('#ffdcb4'); studioFill.intensity = 0.38;
      renderer.toneMappingExposure = 0.98;
      scene.environment = runwaySkyEnv ? runwaySkyEnv.texture : envTexture;
      scene.environmentIntensity = 0.42;
      scene.background = new THREE.Color('#e2a172');
      const boutiqueFog = scene.fog as THREE.FogExp2 | null;
      if (boutiqueFog) {
        boutiqueFog.color.set('#e3a578');
        boutiqueFog.density = 0.0055;
      }
      boutiqueSky?.setPalette(SKY_PALETTES.golden, 0.42);
    } else {
      // Golden hour in the palace garden: low warm sun, cool sky fill, warm lantern bounce.
      hemiLight.color.set('#ffcaa0'); hemiLight.groundColor.set('#4b3a33'); hemiLight.intensity = 0.42;
      applyKeyLight('#ffb26a', 1.0, [RUNWAY_SUN_POSITION.x, RUNWAY_SUN_POSITION.y, RUNWAY_SUN_POSITION.z]);
      fillLight.color.set('#7e92c8'); fillLight.intensity = 0.28;
      rimLight.color.set('#ffcf98'); rimLight.intensity = 0.6;
      studioFill.color.set('#ffd9b0'); studioFill.intensity = 0.04;
      renderer.toneMappingExposure = 0.78;
      scene.environment = runwaySkyEnv ? runwaySkyEnv.texture : envTexture;
      scene.environmentIntensity = 0.44;
      scene.background = new THREE.Color('#e2a172');
      const runwayFog = scene.fog as THREE.FogExp2 | null;
      if (runwayFog) {
        runwayFog.color.set('#e3a578');
        runwayFog.density = 0.008;
      }
    }
  }

  function setModeInternal(nextMode: SceneMode): void {
    mode = nextMode;
    resetAtelierKeys();
    atelierWalking = false;
    atelierGroup.visible = mode === 'atelier';
    boutiqueGroup.visible = mode === 'boutique';
    runwayGroup.visible = mode === 'runway';
    syncAtelierSetVisibility();
    applyStageForMode(mode);
    controls.enabled = true;
    controls.autoRotate = false;
    userInteracted = false;
    if (mode === 'atelier') {
      applyLightingForMode();
      applyAtelierCamera();
    } else if (mode === 'boutique') {
      applyLightingForMode();
      applyBoutiqueCamera();
      if (boutiqueState) updateBoutique(boutiqueState);
    } else {
      applyLightingForMode();
      controls.enabled = runwayCameraMode === 'manual';
      controls.autoRotate = false;
      controls.target.set(0, 1.4, -1.6);
      controls.minDistance = 2.0;
      controls.maxDistance = 20;
      controls.minPolarAngle = 0.14;
      controls.maxPolarAngle = Math.PI * 0.49;
      if (runwayRuntimes.length && !runwayShowActive) startRunwayShow();
      if (runwayCameraMode === 'manual') controls.update();
      else {
        camera.position.set(2.6, 2.6, -4.2);
        runwayLookTarget.set(-0.2, 1.85, -10.1);
        camera.lookAt(runwayLookTarget);
      }
    }
  }

  // ------------------------------- Quality & loop ---------------------------
  let qualityPreset: QualityPreset = 'auto';
  let batterySaving = false;
  let adaptiveScale = 1;
  let lastFps = 60;
  let lastFrameMs = 16;
  let statFrames = 0;
  let statWindowStart = performance.now();
  let lastStatsPublish = performance.now();
  let lowFpsTimer = 0;
  let highFpsTimer = 0;
  let lastRenderTime = 0;
  let lastLoopTime = performance.now();

  function effectiveMaxPixelRatio(): number {
    const dpr = window.devicePixelRatio || 1;
    let cap: number;
    if (mobileLite) {
      // Phones: cap the drawing buffer near CSS pixels; adaptive scaling handles the rest.
      if (qualityPreset === 'high') cap = 1.25;
      else if (qualityPreset === 'medium') cap = 1;
      else if (qualityPreset === 'low') cap = 0.85;
      else cap = 1;
    } else if (qualityPreset === 'high') cap = 2;
    else if (qualityPreset === 'medium') cap = 1.5;
    else if (qualityPreset === 'low') cap = 1;
    else cap = 1.5;
    if (batterySaving) cap = Math.min(cap, mobileLite ? 0.75 : 0.85);
    return Math.max(mobileLite ? 0.5 : 0.55, Math.min(dpr, cap) * adaptiveScale);
  }

  function rendererPixelRatio(): number {
    return effectiveMaxPixelRatio();
  }

  function syncPostFXSize(): void {
    if (!runwayPostFX) return;
    const width = host.clientWidth;
    const height = host.clientHeight;
    if (!width || !height) return;
    runwayPostFX.setSize(width, height, rendererPixelRatio());
  }

  function applyRendererResolution(): void {
    renderer.setPixelRatio(rendererPixelRatio());
    const width = host.clientWidth;
    const height = host.clientHeight;
    if (width > 0 && height > 0) renderer.setSize(width, height, false);
    syncPostFXSize();
  }

  function applyShadowQuality(): void {
    const shadowsEnabled = !batterySaving && (qualityPreset !== 'low' || adaptiveScale > 0.7);
    const size = mobileLite
      ? (qualityPreset === 'low' ? 384 : 512)
      : (qualityPreset === 'high' ? 2048 : qualityPreset === 'low' ? 512 : 1024);
    if (cascadedShadows) {
      cascadedShadows.setShadowQuality(shadowsEnabled, size);
    } else {
      keyLight.castShadow = shadowsEnabled;
      if (keyLight.shadow.mapSize.x !== size) {
        keyLight.shadow.mapSize.set(size, size);
        keyLight.shadow.map?.dispose();
        (keyLight.shadow as { map?: THREE.WebGLRenderTarget | null }).map = null;
      }
    }
    const reflectionSize = mobileLite
      ? (qualityPreset === 'low' ? 192 : 256)
      : (qualityPreset === 'high' ? 1024 : qualityPreset === 'low' ? 512 : 640);
    for (const reflector of [runwayReflector, atelierReflector, boutiqueReflector]) {
      if (!reflector) continue;
      const target = reflector.getRenderTarget();
      if (target.width !== reflectionSize) target.setSize(reflectionSize, reflectionSize);
    }
  }

  function applyQualitySettings(): void {
    applyRendererResolution();
    applyShadowQuality();
  }

  function currentStats(): SceneStats {
    const info = (renderer as unknown as { info?: { render?: { calls?: number; triangles?: number } } }).info;
    return {
      fps: Math.round(lastFps * 10) / 10,
      frameMs: Math.round(lastFrameMs * 10) / 10,
      backend,
      quality: qualityPreset,
      pixelRatio: Math.round(effectiveMaxPixelRatio() * 100) / 100,
      calls: info?.render?.calls ?? 0,
      triangles: info?.render?.triangles ?? 0,
      batterySaving,
      mode,
    };
  }

  let residentTime = 0;
  function updateShoppers(delta: number, elapsed: number): void {
    boutiqueShoppers.forEach((shopper, index) => {
      if (!shopper.root.visible) return;
      const phaseRate = 0.16 + index * 0.012;
      const phase = elapsed * phaseRate + index * 1.7;
      const radiusX = 2.7 + (index % 2) * 0.65;
      const radiusZ = 2.0 + (index % 3) * 0.3;
      const x = Math.sin(phase) * radiusX + (index % 2 === 0 ? -0.6 : 0.9);
      const z = 2.05 + Math.cos(phase) * radiusZ;
      shopper.root.position.set(x, 0, z);
      shopper.root.rotation.y = Math.atan2(Math.cos(phase) * radiusX, -Math.sin(phase) * radiusZ);
      // Match the walk clip's cadence to the shopper's actual ground speed (0.90 m/s natural gait).
      if (shopper.clip === 'walk') {
        const speed = phaseRate * Math.hypot(Math.cos(phase) * radiusX, Math.sin(phase) * radiusZ);
        shopper.mixer.timeScale = THREE.MathUtils.clamp(speed / 0.9, 0.35, 1.2);
      } else {
        shopper.mixer.timeScale = 1;
      }
      shopper.update(delta);
    });
  }

  function tick(): void {
    if (disposed) return;
    const now = performance.now();
    if (contextLost || paused || document.hidden) {
      lastLoopTime = now;
      statFrames = 0;
      statWindowStart = now;
      return;
    }
    if (batterySaving && now - lastRenderTime < 31) return;
    const rawDelta = (now - lastLoopTime) / 1000;
    lastLoopTime = now;
    const delta = Math.max(0.001, Math.min(0.06, rawDelta));
    lastRenderTime = now;
    residentTime += delta;
    crowdTime.value = residentTime;
    fxTime.value = residentTime;
    if (mode === 'atelier') {
      stepAtelierWalk(delta);
      atelierCharacter?.update(delta);
      for (const guest of atelierSpectators) guest.update(delta);
      controls.update();
    } else if (mode === 'boutique') {
      updateShoppers(delta, residentTime);
      for (const model of boutiqueModels) model.character.update(delta);
      controls.update();
    } else {
      updateRunway(delta);
    }
    // Shared garden runtime for the active stage: ripples, water time, koi, sky dome, particles
    if (rippleSimulation) rippleSimulation.update(delta, true);
    const activeSky = skyDomes[mode];
    if (activeSky) activeSky.mesh.position.copy(camera.position);
    koiSchools[mode]?.update(residentTime);
    const particlePixelHeight = renderer.domElement.height || 800;
    for (const system of particleSystems) {
      const uniform = (system.material as THREE.ShaderMaterial).uniforms.uPixelHeight;
      if (uniform) uniform.value = particlePixelHeight;
    }
    if (mode === 'atelier') {
      if (atelierWaterMaterial) atelierWaterMaterial.uniforms.uTime.value = residentTime;
      ambientRippleTimer -= delta;
      if (ambientRippleTimer <= 0 && rippleSimulation) {
        ambientRippleTimer = 0.24 + runwayRandom() * 0.3;
        const angle = runwayRandom() * Math.PI * 2;
        const radius = 3.15 + runwayRandom() * 0.85;
        const wx = Math.cos(angle) * radius;
        const wz = Math.sin(angle) * radius;
        const u = (wx / ATELIER_MOAT_OUTER + 1) / 2;
        const v = (-wz / ATELIER_MOAT_OUTER + 1) / 2;
        rippleSimulation.drop(u, v, 0.24 + runwayRandom() * 0.2, 1.8);
      }
    } else if (mode === 'boutique') {
      if (boutiqueWaterMaterial) boutiqueWaterMaterial.uniforms.uTime.value = residentTime;
      // Ripples where the palace spouts pour into the koi pond
      waterfallDropTimer -= delta;
      if (waterfallDropTimer <= 0 && rippleSimulation) {
        waterfallDropTimer = 0.055 + runwayRandom() * 0.05;
        const side = runwayRandom() < 0.5 ? -1 : 1;
        const u = 0.5 + side * 0.186 + (runwayRandom() - 0.5) * 0.06;
        const v = 0.865 + runwayRandom() * 0.07;
        rippleSimulation.drop(u, v, 0.4 + runwayRandom() * 0.3, 2.3);
      }
    } else {
      if (waterMaterial) waterMaterial.uniforms.uTime.value = residentTime;
      // Churning ripples where the two palace spouts pour into the koi rills
      waterfallDropTimer -= delta;
      if (waterfallDropTimer <= 0 && rippleSimulation) {
        waterfallDropTimer = 0.045 + runwayRandom() * 0.05;
        rippleSimulation.drop(0.22 + runwayRandom() * 0.56, 0.955 + runwayRandom() * 0.025, 0.42 + runwayRandom() * 0.3, 2.5);
      }
      for (const smoke of smokeVolumes) {
        smoke.material.uniforms.uTime.value = residentTime;
        smoke.mesh.updateMatrixWorld();
        smoke.inverse.copy(smoke.mesh.matrixWorld).invert();
        (smoke.material.uniforms.uCamLocal.value as THREE.Vector3).copy(camera.position).applyMatrix4(smoke.inverse);
      }
    }
    cascadedShadows?.sync();
    const useStagePost = runwayPostFX !== null && !batterySaving && qualityPreset !== 'low';
    if (useStagePost && runwayPostFX) {
      const config = stagePostConfigs[mode];
      const godStrength = mode === 'runway' && runwayShowTime < 1.6 ? 0.32 + 0.18 * (runwayShowTime / 1.6) : config.god;
      runwayPostFX.render({
        delta,
        time: residentTime,
        heat: config.heat,
        god: godStrength,
        blur: config.blur,
        godAnchors: config.godAnchors,
      });
    } else {
      for (const material of waterMaterials) material.uniforms.uHasRefraction.value = 0;
      renderer.render(scene, camera);
    }
    statFrames++;
    const windowSeconds = (now - statWindowStart) / 1000;
    if (windowSeconds >= 0.5) {
      lastFps = statFrames / windowSeconds;
      lastFrameMs = (windowSeconds / Math.max(1, statFrames)) * 1000;
      statFrames = 0;
      statWindowStart = now;
      if (qualityPreset !== 'high') {
        const lowFpsTarget = mobileLite ? 32 : 27;
        const minAdaptive = mobileLite ? 0.5 : 0.6;
        if (lastFps < lowFpsTarget) {
          lowFpsTimer += windowSeconds;
          highFpsTimer = 0;
          if (lowFpsTimer >= (mobileLite ? 0.5 : 1.0) && adaptiveScale > minAdaptive) {
            adaptiveScale = Math.max(minAdaptive, adaptiveScale - 0.1);
            lowFpsTimer = 0;
            applyQualitySettings();
          }
        } else if (lastFps > 56) {
          highFpsTimer += windowSeconds;
          lowFpsTimer = 0;
          if (highFpsTimer >= 3 && adaptiveScale < 1) {
            adaptiveScale = Math.min(1, adaptiveScale + 0.05);
            highFpsTimer = 0;
            applyQualitySettings();
          }
        } else {
          lowFpsTimer = 0;
          highFpsTimer = 0;
        }
      }
    }
    if (now - lastStatsPublish >= 1000) {
      lastStatsPublish = now;
      callbacks.onStats?.(currentStats());
    }
  }

  const resize = (): void => {
    const width = host.clientWidth;
    const height = host.clientHeight;
    if (!width || !height) return;
    renderer.setSize(width, height, false);
    camera.aspect = width / height;
    camera.updateProjectionMatrix();
    syncPostFXSize();
    if (!userInteracted) {
      if (mode === 'atelier') applyAtelierCamera();
      else if (mode === 'boutique') applyBoutiqueCamera();
    }
  };
  const resizeObserver = new ResizeObserver(resize);
  resizeObserver.observe(host);
  resize();

  const onContextLost = (event: Event): void => {
    event.preventDefault();
    contextLost = true;
    callbacks.onContextLost?.();
  };
  const onContextRestored = (): void => {
    contextLost = false;
    lastLoopTime = performance.now();
    applyQualitySettings();
    resize();
    callbacks.onContextRestored?.();
  };
  canvas.addEventListener('webglcontextlost', onContextLost, false);
  canvas.addEventListener('webglcontextrestored', onContextRestored, false);
  const backendDevice = (renderer as unknown as { backend?: { device?: { lost?: Promise<unknown> } } }).backend?.device;
  if (backendDevice?.lost && typeof backendDevice.lost.then === 'function') {
    void backendDevice.lost.then(() => {
      if (!disposed && backend === 'webgpu') {
        contextLost = true;
        callbacks.onContextLost?.();
      }
    });
  }

  renderer.setAnimationLoop(tick);
  applyQualitySettings();
  applyLightingForMode();
  applyAtelierCamera();
  csmify(scene);
  boutiqueGroup.visible = false;
  runwayGroup.visible = false;
  syncAtelierSetVisibility();
  applyStageForMode(mode);

  // Warm the shader programs of all three stages in the background (KHR_parallel_shader_compile)
  // so switching to Boutique/Runway does not stall the WebView compiling pipelines on mobile.
  if (webglRenderer && typeof webglRenderer.compileAsync === 'function') {
    const warmShaders = (): void => {
      if (disposed) return;
      try {
        void webglRenderer.compileAsync(scene, camera).catch(() => {});
      } catch {
        /* shader warm-up is best-effort */
      }
    };
    const idleWindow = window as unknown as { requestIdleCallback?: (callback: () => void, options?: { timeout: number }) => number };
    if (typeof idleWindow.requestIdleCallback === 'function') idleWindow.requestIdleCallback(warmShaders, { timeout: 3500 });
    else window.setTimeout(warmShaders, 1500);
  }

  const api: FashionScene = {
    get mode() { return mode; },
    backend,
    update(state: GameState) {
      if (mode === 'boutique') updateBoutique(state);
    },
    setMode(nextMode) {
      if (nextMode !== 'atelier' && nextMode !== 'boutique' && nextMode !== 'runway') return;
      if (mode === nextMode) return;
      setModeInternal(nextMode);
    },
    setAtelier(options) {
      applyAtelierOptions(options);
      if (mode !== 'atelier') setModeInternal('atelier');
    },
    setRunway(products, appearances, collectionName) {
      configureRunway(products, appearances, collectionName);
      if (mode === 'runway') startRunwayShow();
    },
    playRunway() {
      if (!runwayRuntimes.length) return;
      startRunwayShow();
      runwayCameraMode = 'auto';
      if (mode !== 'runway') setModeInternal('runway');
      controls.enabled = false;
    },
    setRunwayCameraMode(nextMode) {
      if (nextMode !== 'auto' && nextMode !== 'manual') return;
      runwayCameraMode = nextMode;
      if (mode === 'runway') {
        if (nextMode === 'manual') {
          controls.enabled = true;
          controls.target.copy(runwayLookTarget);
          controls.update();
        } else {
          controls.enabled = false;
        }
      }
    },
    setCameraView(view) {
      if (!['front', 'side', 'rear', 'orbit', 'portrait', 'detail'].includes(view)) return;
      atelierCameraView = view;
      if (mode === 'atelier') applyAtelierCamera();
    },
    setAutoRotate(enabled) {
      atelierAutoRotate = enabled;
      if (mode === 'atelier') applyAtelierCamera();
    },
    setBackground(preset) {
      if (!atelierBackdrops[preset]) return;
      atelierBackground = preset;
      if (mode === 'atelier') {
        backdropMaterial.map = atelierPhotoMode ? atelierBackdrops.ivory : atelierBackdrops[preset];
        backdropMaterial.needsUpdate = true;
        applyLightingForMode();
      }
    },
    setLighting(preset) {
      if (preset !== 'softbox' && preset !== 'golden' && preset !== 'editorial' && preset !== 'cool') return;
      atelierLighting = preset;
      if (mode === 'atelier') applyLightingForMode();
    },
    setQuality(preset) {
      if (preset !== 'auto' && preset !== 'high' && preset !== 'medium' && preset !== 'low') return;
      qualityPreset = preset;
      adaptiveScale = 1;
      lowFpsTimer = 0;
      highFpsTimer = 0;
      applyQualitySettings();
    },
    setBatterySaving(enabled) {
      batterySaving = enabled;
      applyQualitySettings();
    },
    setPaused(nextPaused) {
      paused = nextPaused;
      if (!paused) lastLoopTime = performance.now();
    },
    resetCamera() {
      if (mode === 'atelier') applyAtelierCamera();
      else if (mode === 'boutique') applyBoutiqueCamera();
      else if (runwayCameraMode === 'auto') {
        runwayShowTime = 0;
      } else {
        camera.position.set(0, 3.4, 9.2);
        controls.target.set(0, 1.4, -2);
        controls.update();
        userInteracted = false;
      }
    },
    stats() { return currentStats(); },
    dispose() {
      if (disposed) return;
      disposed = true;
      renderer.setAnimationLoop(null);
      resizeObserver.disconnect();
      window.removeEventListener('keydown', onAtelierKeyDown);
      window.removeEventListener('keyup', onAtelierKeyUp);
      window.removeEventListener('blur', resetAtelierKeys);
      canvas.removeEventListener('webglcontextlost', onContextLost);
      canvas.removeEventListener('webglcontextrestored', onContextRestored);
      canvas.removeEventListener('pointerdown', onCanvasPointerDown);
      controls.dispose();
      disposeAtelierCharacter();
      runwayPostFX?.dispose();
      runwayPostFX = null;
      disposeRunwayModels();
      for (const school of Object.values(koiSchools)) school?.dispose();
      for (const dome of Object.values(skyDomes)) dome?.dispose();
      runwaySkyEnv?.dispose();
      atelierSkyEnv?.dispose();
      for (const shopper of boutiqueShoppers) shopper.dispose();
      boutiqueShoppers.length = 0;
      for (const guest of atelierSpectators) guest.dispose();
      atelierSpectators.length = 0;
      clearBoutiqueDisplay();
      cascadedShadows?.dispose();
      cascadedShadows = null;
      runwayReflector?.dispose();
      runwayReflector = null;
      atelierReflector?.dispose();
      atelierReflector = null;
      boutiqueReflector?.dispose();
      boutiqueReflector = null;
      rippleSimulation?.texture.dispose();
      runwayScans?.marble.dispose();
      runwayScans?.metal.dispose();
      runwayScans?.granite.dispose();
      runwayScans = null;
      for (const groupTarget of [atelierGroup, boutiqueGroup, runwayGroup]) {
        groupTarget.traverse((object) => {
          if (object instanceof THREE.Mesh || object instanceof THREE.InstancedMesh) object.geometry.dispose();
        });
        groupTarget.clear();
      }
      scene.remove(atelierGroup, boutiqueGroup, runwayGroup);
      scene.environment = null;
      scene.background = null;
      envTexture.dispose();
      studioEnv?.dispose();
      for (const texture of ownedTextures) texture.dispose();
      for (const material of ownedMaterials) material.dispose();
      materialCache.clear();
      renderer.dispose();
      canvas.remove();
    },
  };
  return api;
}
