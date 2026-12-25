import * as THREE from 'three';
import { WebGPURenderer } from 'three/webgpu';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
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
import {
  createCharacter,
  type CharacterInstance,
} from './character.ts';
import {
  buildGarment,
  buildStaticGarmentGroup,
  type BuiltGarment,
} from './garments.ts';

export type SceneMode = 'atelier' | 'boutique' | 'runway';
export type CameraView = 'front' | 'side' | 'rear' | 'orbit';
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

const PEDESTAL_TOP = 0.125;
const RUNWAY_TOP = 0.35;
const THUMB_WIDTH = 320;
const THUMB_HEIGHT = 400;

// ---------------------------------------------------------------------------
// Procedural textures and environment helpers
// ---------------------------------------------------------------------------

function makeCanvas(width: number, height: number): { canvas: HTMLCanvasElement; ctx: CanvasRenderingContext2D } {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas 2D is unavailable.');
  return { canvas, ctx };
}

function gradientTexture(stops: Array<[number, string]>, width = 512, height = 512): THREE.CanvasTexture {
  const { canvas, ctx } = makeCanvas(width, height);
  const gradient = ctx.createLinearGradient(0, 0, 0, height);
  for (const [offset, color] of stops) gradient.addColorStop(offset, color);
  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, width, height);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.needsUpdate = true;
  return texture;
}

function contactShadowTexture(): THREE.CanvasTexture {
  const { canvas, ctx } = makeCanvas(256, 256);
  const gradient = ctx.createRadialGradient(128, 128, 8, 128, 128, 126);
  gradient.addColorStop(0, 'rgba(20,17,14,0.62)');
  gradient.addColorStop(0.55, 'rgba(20,17,14,0.28)');
  gradient.addColorStop(1, 'rgba(20,17,14,0)');
  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, 256, 256);
  const texture = new THREE.CanvasTexture(canvas);
  texture.needsUpdate = true;
  return texture;
}

function checkerTexture(base: string, alt: string): THREE.CanvasTexture {
  const { canvas, ctx } = makeCanvas(512, 512);
  const tile = 64;
  for (let y = 0; y < 512 / tile; y++) {
    for (let x = 0; x < 512 / tile; x++) {
      ctx.fillStyle = (x + y) % 2 === 0 ? base : alt;
      ctx.fillRect(x * tile, y * tile, tile, tile);
    }
  }
  ctx.strokeStyle = 'rgba(80,70,58,0.12)';
  ctx.lineWidth = 1;
  for (let i = 0; i <= 512 / tile; i++) {
    ctx.beginPath();
    ctx.moveTo(i * tile, 0);
    ctx.lineTo(i * tile, 512);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(0, i * tile);
    ctx.lineTo(512, i * tile);
    ctx.stroke();
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  texture.repeat.set(6, 5.5);
  texture.needsUpdate = true;
  return texture;
}

function signTexture(title: string, subtitle: string, background: string, foreground: string, accent: string): THREE.CanvasTexture {
  const { canvas, ctx } = makeCanvas(1024, 320);
  ctx.fillStyle = background;
  ctx.fillRect(0, 0, 1024, 320);
  ctx.strokeStyle = accent;
  ctx.lineWidth = 5;
  ctx.strokeRect(22, 22, 980, 276);
  ctx.fillStyle = foreground;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = '112px Georgia, "Times New Roman", serif';
  ctx.fillText(title, 512, 132);
  ctx.fillStyle = accent;
  ctx.fillRect(340, 206, 344, 4);
  ctx.fillStyle = foreground;
  ctx.font = '600 32px Inter, system-ui, sans-serif';
  ctx.fillText(subtitle, 512, 248);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.needsUpdate = true;
  return texture;
}

function flashTexture(): THREE.CanvasTexture {
  const { canvas, ctx } = makeCanvas(128, 128);
  const gradient = ctx.createRadialGradient(64, 64, 0, 64, 64, 64);
  gradient.addColorStop(0, 'rgba(255,255,255,1)');
  gradient.addColorStop(0.25, 'rgba(255,247,220,0.95)');
  gradient.addColorStop(0.55, 'rgba(255,232,180,0.35)');
  gradient.addColorStop(1, 'rgba(255,232,180,0)');
  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, 128, 128);
  ctx.fillStyle = 'rgba(255,255,255,0.9)';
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

function rugTexture(): THREE.CanvasTexture {
  const { canvas, ctx } = makeCanvas(512, 512);
  ctx.fillStyle = '#d8cdbd';
  ctx.fillRect(0, 0, 512, 512);
  ctx.strokeStyle = '#bfb09c';
  ctx.lineWidth = 2;
  for (let i = 0; i < 512; i += 16) {
    ctx.beginPath();
    ctx.moveTo(0, i);
    ctx.lineTo(512, i + 8);
    ctx.stroke();
  }
  ctx.strokeStyle = '#a9927a';
  ctx.lineWidth = 10;
  ctx.strokeRect(24, 24, 464, 464);
  ctx.strokeStyle = '#c4b39e';
  ctx.lineWidth = 3;
  ctx.strokeRect(42, 42, 428, 428);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.needsUpdate = true;
  return texture;
}

function environmentTexture(): THREE.CanvasTexture {
  const { canvas, ctx } = makeCanvas(128, 64);
  const gradient = ctx.createLinearGradient(0, 0, 0, 64);
  gradient.addColorStop(0, '#fff8ea');
  gradient.addColorStop(0.45, '#d8d2c8');
  gradient.addColorStop(0.6, '#8b837a');
  gradient.addColorStop(1, '#3e3934');
  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, 128, 64);
  const texture = new THREE.CanvasTexture(canvas);
  texture.mapping = THREE.EquirectangularReflectionMapping;
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.needsUpdate = true;
  return texture;
}

async function createRenderer(): Promise<{ renderer: Renderer; backend: 'webgpu' | 'webgl2' }> {
  const hasWebGPU =
    typeof navigator !== 'undefined' &&
    'gpu' in navigator &&
    typeof VideoFrame !== 'undefined';
  if (hasWebGPU) {
    try {
      const candidate = new WebGPURenderer({ antialias: true, alpha: false });
      await candidate.init();
      return { renderer: candidate, backend: 'webgpu' };
    } catch (error) {
      console.warn('WebGPU initialization failed; using WebGL2 fallback.', error);
    }
  }
  const fallback = new THREE.WebGLRenderer({
    antialias: true,
    alpha: false,
    powerPreference: 'high-performance',
  });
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

function disposeGroup(group: THREE.Object3D): void {
  group.traverse((object) => {
    if (object instanceof THREE.Mesh || object instanceof THREE.InstancedMesh) {
      object.geometry.dispose();
    }
  });
}

// ---------------------------------------------------------------------------
// Product thumbnails (actual locally rendered garments)
// ---------------------------------------------------------------------------

let thumbnailRenderer: THREE.WebGLRenderer | null = null;
const thumbnailCache = new Map<string, string>();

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
      thumbnailRenderer = new THREE.WebGLRenderer({
        antialias: true,
        alpha: false,
        preserveDrawingBuffer: true,
        powerPreference: 'low-power',
      });
      thumbnailRenderer.setPixelRatio(1);
      thumbnailRenderer.outputColorSpace = THREE.SRGBColorSpace;
      thumbnailRenderer.toneMapping = THREE.ACESFilmicToneMapping;
      thumbnailRenderer.toneMappingExposure = 1.05;
      thumbnailRenderer.shadowMap.enabled = true;
      thumbnailRenderer.shadowMap.type = THREE.PCFSoftShadowMap;
    }
    const renderer = thumbnailRenderer;
    renderer.setSize(width, height, false);
    const scene = new THREE.Scene();
    scene.background = new THREE.Color('#e9e3d9');
    const camera = new THREE.PerspectiveCamera(30, width / height, 0.1, 30);
    camera.position.set(0.95, 1.22, 3.85);
    camera.lookAt(0, 0.93, 0);

    const hemi = new THREE.HemisphereLight(0xfff4e6, 0x70665c, 1.7);
    scene.add(hemi);
    const keyLight = new THREE.DirectionalLight(0xfff2df, 2.9);
    keyLight.position.set(-2.5, 4.6, 4.2);
    keyLight.castShadow = true;
    keyLight.shadow.mapSize.set(512, 512);
    keyLight.shadow.camera.left = -1.6;
    keyLight.shadow.camera.right = 1.6;
    keyLight.shadow.camera.top = 2.4;
    keyLight.shadow.camera.bottom = -0.2;
    keyLight.shadow.bias = -0.0008;
    scene.add(keyLight);
    const fill = new THREE.DirectionalLight(0xdbe7ff, 1.1);
    fill.position.set(3, 2.2, 2.5);
    scene.add(fill);
    const rim = new THREE.DirectionalLight(0xffe1ba, 1.6);
    rim.position.set(0.5, 3.2, -3.5);
    scene.add(rim);

    const floorMat = new THREE.MeshStandardMaterial({ color: '#d7cfc2', roughness: 0.78 });
    const floor = new THREE.Mesh(new THREE.CircleGeometry(1.9, 40), floorMat);
    floor.rotation.x = -Math.PI / 2;
    floor.receiveShadow = true;
    scene.add(floor);
    const pedestalMat = new THREE.MeshStandardMaterial({ color: '#ece5da', roughness: 0.5 });
    const pedestal = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.46, 0.1, 36), pedestalMat);
    pedestal.position.y = 0.05;
    pedestal.castShadow = true;
    pedestal.receiveShadow = true;
    scene.add(pedestal);
    const shadowTex = contactShadowTexture();
    const shadowMat = new THREE.MeshBasicMaterial({ map: shadowTex, transparent: true, opacity: 0.35, depthWrite: false });
    const shadow = new THREE.Mesh(new THREE.PlaneGeometry(1.3, 1.3), shadowMat);
    shadow.rotation.x = -Math.PI / 2;
    shadow.position.y = 0.104;
    scene.add(shadow);

    const character = createCharacter(appearance, {
      outfit: design,
      clip: 'pose',
      expression: 'confident',
      lod: 'high',
    });
    character.root.position.y = 0.1;
    scene.add(character.root);
    character.update(0.05);
    character.update(0.05);
    renderer.render(scene, camera);
    const dataUrl = renderer.domElement.toDataURL('image/jpeg', 0.86);

    character.dispose();
    scene.remove(character.root);
    floor.geometry.dispose();
    floorMat.dispose();
    pedestal.geometry.dispose();
    pedestalMat.dispose();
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
  thumbnailRenderer?.dispose();
  thumbnailRenderer = null;
  thumbnailCache.clear();
}

// ---------------------------------------------------------------------------
// Scene mount
// ---------------------------------------------------------------------------

export async function mountScene(host: HTMLElement, callbacks: SceneCallbacks = {}): Promise<FashionScene> {
  const { renderer, backend } = await createRenderer();
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5));
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.05;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  const canvas = renderer.domElement;
  canvas.style.touchAction = 'none';
  host.append(canvas);

  const scene = new THREE.Scene();
  scene.background = new THREE.Color('#e8e3db');
  const envTexture = environmentTexture();
  scene.environment = envTexture;
  scene.environmentIntensity = 0.55;

  const camera = new THREE.PerspectiveCamera(36, 1, 0.1, 80);
  camera.position.set(0, 1.3, 4.4);
  const controls = new OrbitControls(camera, canvas);
  controls.enableDamping = true;
  controls.dampingFactor = 0.075;
  controls.enablePan = true;
  controls.screenSpacePanning = true;
  controls.minDistance = 0.8;
  controls.maxDistance = 16;
  controls.maxPolarAngle = Math.PI * 0.495;
  controls.target.set(0, 0.95, 0);
  controls.addEventListener('start', () => { userInteracted = true; });

  // Lights
  const hemiLight = new THREE.HemisphereLight(0xfff6e9, 0x7a6f64, 1.15);
  scene.add(hemiLight);
  const keyLight = new THREE.DirectionalLight(0xffefd9, 2.65);
  keyLight.position.set(-4.2, 7.5, 6.2);
  keyLight.castShadow = true;
  keyLight.shadow.mapSize.set(1024, 1024);
  keyLight.shadow.camera.left = -7;
  keyLight.shadow.camera.right = 7;
  keyLight.shadow.camera.top = 8;
  keyLight.shadow.camera.bottom = -4;
  keyLight.shadow.camera.near = 1;
  keyLight.shadow.camera.far = 28;
  keyLight.shadow.bias = -0.0006;
  keyLight.shadow.normalBias = 0.02;
  scene.add(keyLight);
  const fillLight = new THREE.DirectionalLight(0xdbe8ff, 1.0);
  fillLight.position.set(5.5, 3.8, 4.5);
  scene.add(fillLight);
  const rimLight = new THREE.DirectionalLight(0xffdfb8, 1.45);
  rimLight.position.set(0.5, 4.2, -6.5);
  scene.add(rimLight);

  // Shared environment materials/textures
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
    return envMaterial(color, 0.4, 0.1, { emissive: new THREE.Color(color), emissiveIntensity: intensity });
  }

  const atelierGroup = new THREE.Group();
  atelierGroup.name = 'atelier';
  const boutiqueGroup = new THREE.Group();
  boutiqueGroup.name = 'boutique';
  const runwayGroup = new THREE.Group();
  runwayGroup.name = 'runway';
  scene.add(atelierGroup, boutiqueGroup, runwayGroup);

  // Background textures
  const backgrounds: Record<BackgroundPreset, THREE.CanvasTexture> = {
    ivory: sceneTexture(gradientTexture([[0, '#f6f3ed'], [0.55, '#e9e3d9'], [1, '#cfc5b7']])),
    rose: sceneTexture(gradientTexture([[0, '#f4e8e4'], [0.55, '#e2cbc5'], [1, '#b89891']])),
    midnight: sceneTexture(gradientTexture([[0, '#283446'], [0.55, '#17202d'], [1, '#0b1017']])),
    garden: sceneTexture(gradientTexture([[0, '#e8efe4'], [0.5, '#bfceb9'], [1, '#768c74']])),
  };
  const shadowTex = sceneTexture(contactShadowTexture());
  const shadowMat = new THREE.MeshBasicMaterial({ map: shadowTex, transparent: true, opacity: 0.38, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 });
  ownedMaterials.push(shadowMat);

  // ------------------------------- Atelier -------------------------------
  const atelierProps = new THREE.Group();
  atelierGroup.add(atelierProps);
  {
    const pedestalMat = envMaterial('#ece5da', 0.46, 0.02);
    createMesh(atelierProps, new THREE.CylinderGeometry(0.56, 0.62, 0.12, 56), pedestalMat, [0, 0.06, 0], [0, 0, 0], [1, 1, 1], true, true);
    createMesh(atelierProps, new THREE.TorusGeometry(0.605, 0.012, 12, 72), envMaterial('#c8a667', 0.3, 0.78), [0, 0.115, 0], [Math.PI / 2, 0, 0], [1, 1, 1], true, true);
    createMesh(atelierProps, new THREE.CylinderGeometry(0.53, 0.55, 0.018, 48), envMaterial('#d9cfc0', 0.75), [0, 0.121, 0], [0, 0, 0], [1, 1, 1], false, true);
    const floor = createMesh(atelierProps, new THREE.CircleGeometry(3.4, 60), envMaterial('#ddd5c8', 0.82), [0, 0.002, 0], [-Math.PI / 2, 0, 0], [1, 1, 1], false, true);
    floor.receiveShadow = true;
    const rugMat = new THREE.MeshBasicMaterial({ map: sceneTexture(rugTexture()), transparent: true, opacity: 0.34, depthWrite: false });
    ownedMaterials.push(rugMat);
    createMesh(atelierProps, new THREE.PlaneGeometry(2.4, 2.4), rugMat, [0, 0.006, 0], [-Math.PI / 2, 0, 0], [1, 1, 1], false, false);
    // Photographic softbox panels
    const softboxMat = emissiveMaterial('#fff6e8', 1.0);
    const frameMat = envMaterial('#4f4b45', 0.6);
    for (const side of [-1, 1]) {
      const box = createMesh(atelierProps, new THREE.BoxGeometry(1.05, 1.85, 0.08), softboxMat, [side * 2.05, 1.75, -1.45], [0.12, side * -0.48, side * 0.08], [1, 1, 1], false, false);
      box.name = 'softbox';
      createMesh(atelierProps, new THREE.BoxGeometry(1.16, 1.96, 0.05), frameMat, [side * 2.12, 1.75, -1.55], [0.12, side * -0.48, side * 0.08], [1, 1, 1], false, false);
      const stand = createMesh(atelierProps, new THREE.CylinderGeometry(0.025, 0.03, 2.2, 10), frameMat, [side * 2.32, 1.1, -1.68], [0, 0, side * -0.03], [1, 1, 1], true, false);
      stand.name = 'softbox-stand';
    }
    // Editorial arch
    const archMat = envMaterial('#bfae98', 0.58, 0.12);
    createMesh(atelierProps, new THREE.TorusGeometry(1.55, 0.035, 10, 60, Math.PI), archMat, [0, 0.2, -2.65], [0, 0, 0], [1, 1.15, 1], false, true);
    createMesh(atelierProps, new THREE.CylinderGeometry(0.08, 0.1, 1.15, 18), envMaterial('#b9a489', 0.66), [-1.7, 0.57, -2.45], [0, 0, 0.06], [1, 1, 1], true, true);
    createMesh(atelierProps, new THREE.CylinderGeometry(0.08, 0.1, 1.15, 18), envMaterial('#b9a489', 0.66), [1.7, 0.57, -2.45], [0, 0, -0.06], [1, 1, 1], true, true);
  }
  const atelierShadow = createMesh(atelierGroup, new THREE.PlaneGeometry(1.65, 1.65), shadowMat, [0, PEDESTAL_TOP + 0.041, 0], [-Math.PI / 2, 0, 0], [1, 1, 1], false, false);

  // ------------------------------- Boutique -------------------------------
  const boutiqueDisplay = new THREE.Group();
  boutiqueDisplay.name = 'boutique-display';
  boutiqueGroup.add(boutiqueDisplay);
  const boutiqueSlots: Array<{ x: number; z: number }> = [
    { x: -4.15, z: -0.9 },
    { x: -1.38, z: -0.9 },
    { x: 1.38, z: -0.9 },
    { x: 4.15, z: -0.9 },
  ];
  const boutiqueShoppers: CharacterInstance[] = [];
  let boutiqueModels: Array<{ character: CharacterInstance; slot: number }> = [];
  let boutiqueRacks: Array<{ group: THREE.Group; built: BuiltGarment }> = [];
  let boutiqueSignature = '';
  let boutiqueState: GameState | null = null;
  let boutiqueShopperCount = 0;

  {
    const floorTex = sceneTexture(checkerTexture('#ece3d6', '#e0d4c4'));
    createMesh(boutiqueGroup, new THREE.PlaneGeometry(12.4, 11.4), envMaterial('#ffffff', 0.74, 0, { map: floorTex }), [0, 0, 0.2], [-Math.PI / 2, 0, 0], [1, 1, 1], false, true);
    const wallMat = envMaterial('#f1ece3', 0.86);
    createMesh(boutiqueGroup, new THREE.BoxGeometry(12.4, 4.4, 0.2), wallMat, [0, 2.2, -5.15], [0, 0, 0], [1, 1, 1], false, true);
    createMesh(boutiqueGroup, new THREE.BoxGeometry(0.2, 4.4, 11.4), envMaterial('#e3dacd', 0.84), [-6.15, 2.2, 0.2], [0, 0, 0], [1, 1, 1], false, true);
    createMesh(boutiqueGroup, new THREE.BoxGeometry(0.2, 4.4, 11.4), envMaterial('#e3dacd', 0.84), [6.15, 2.2, 0.2], [0, 0, 0], [1, 1, 1], false, true);
    createMesh(boutiqueGroup, new THREE.BoxGeometry(12.4, 0.26, 0.3), envMaterial('#b69774', 0.58), [0, 0.13, -4.98], [0, 0, 0], [1, 1, 1], false, true);
    for (let x = -5.2; x <= 5.2; x += 1.3) {
      createMesh(boutiqueGroup, new THREE.BoxGeometry(0.055, 3.15, 0.04), envMaterial('#cdbb9f', 0.66), [x, 2.08, -5.02], [0, 0, 0], [1, 1, 1], false, true);
    }
    const boutiqueSign = sceneTexture(signTexture('PRAHA', 'A T E L I E R', '#f6f1e8', '#3f3a32', '#a68d6a'));
    const signMaterial = new THREE.MeshStandardMaterial({ map: boutiqueSign, roughness: 0.72, metalness: 0.02 });
    ownedMaterials.push(signMaterial);
    createMesh(boutiqueGroup, new THREE.PlaneGeometry(3.9, 1.22), signMaterial, [0, 3.02, -4.91], [0, 0, 0], [1, 1, 1], false, false);
    // Counter
    createMesh(boutiqueGroup, new THREE.BoxGeometry(2.7, 1.08, 0.95), envMaterial('#b2916d', 0.58), [4.25, 0.54, 2.85], [0, -0.12, 0], [1, 1, 1], true, true);
    createMesh(boutiqueGroup, new THREE.BoxGeometry(2.86, 0.11, 1.08), envMaterial('#f1ebe0', 0.42), [4.25, 1.13, 2.85], [0, -0.12, 0], [1, 1, 1], true, true);
    createMesh(boutiqueGroup, new THREE.BoxGeometry(0.48, 0.3, 0.32), envMaterial('#3a352f', 0.44), [4.55, 1.34, 2.78], [0, -0.12, 0], [1, 1, 1], true, true);
    // Central display table with folded fabric stacks
    createMesh(boutiqueGroup, new THREE.BoxGeometry(1.85, 0.75, 1.05), envMaterial('#c5ab88', 0.62), [0, 0.375, 2.85], [0, 0, 0], [1, 1, 1], true, true);
    const stacks = ['#a7bcb1', '#c98d79', '#6f8a9d', '#d9bf95'];
    stacks.forEach((color, index) => {
      createMesh(boutiqueGroup, new THREE.BoxGeometry(0.36, 0.09, 0.46), envMaterial(color, 0.82), [-0.62 + index * 0.41, 0.8, 2.82], [0, 0.12 * (index - 1.5), 0], [1, 1, 1], true, true);
      createMesh(boutiqueGroup, new THREE.BoxGeometry(0.34, 0.07, 0.44), envMaterial(color, 0.82), [-0.62 + index * 0.41, 0.88, 2.82], [0, -0.09 * (index - 1.5), 0], [1, 1, 1], true, true);
    });
    // Fitting room curtains
    for (const [index, color] of ['#c7a79f', '#9fafa1', '#b9a6c0'].entries()) {
      createMesh(boutiqueGroup, new THREE.BoxGeometry(1.2, 2.6, 0.09), envMaterial(color, 0.88), [-4.7 + index * 1.34, 1.36, -4.62], [0, 0, 0], [1, 1, 1], true, true);
      createMesh(boutiqueGroup, new THREE.CylinderGeometry(0.03, 0.03, 1.5, 12), envMaterial('#c4a56c', 0.35, 0.7), [-4.7 + index * 1.34, 2.72, -4.62], [0, 0, Math.PI / 2], [1, 1, 1], false, false);
    }
    // Plants
    function boutiquePlant(x: number, z: number): void {
      createMesh(boutiqueGroup, new THREE.CylinderGeometry(0.3, 0.23, 0.58, 22), envMaterial('#b78f72', 0.72), [x, 0.29, z], [0, 0, 0], [1, 1, 1], true, true);
      for (let index = 0; index < 8; index++) {
        const angle = index * 2.35;
        const leaf = createMesh(
          boutiqueGroup,
          new THREE.SphereGeometry(0.21, 14, 9),
          envMaterial(index % 2 ? '#66805f' : '#7b936d', 0.82),
          [x + Math.cos(angle) * 0.23, 0.88 + (index % 3) * 0.17, z + Math.sin(angle) * 0.23],
          [0, angle, Math.sin(angle) * 0.6],
          [0.62, 1.5, 0.5],
          true,
          true,
        );
        leaf.name = 'leaf';
      }
    }
    boutiquePlant(5.35, -3.7);
    boutiquePlant(-5.35, 3.7);
    for (const slot of boutiqueSlots) {
      createMesh(boutiqueGroup, new THREE.CylinderGeometry(0.42, 0.47, 0.26, 36), envMaterial('#ece5da', 0.5), [slot.x, 0.13, slot.z], [0, 0, 0], [1, 1, 1], true, true);
      createMesh(boutiqueGroup, new THREE.TorusGeometry(0.455, 0.009, 10, 48), envMaterial('#c7a56d', 0.32, 0.72), [slot.x, 0.255, slot.z], [Math.PI / 2, 0, 0], [1, 1, 1], false, false);
      const rackX = slot.x;
      const rackZ = -3.55;
      createMesh(boutiqueGroup, new THREE.BoxGeometry(2.2, 0.1, 0.62), envMaterial('#b3926c', 0.62), [rackX, 0.06, rackZ], [0, 0, 0], [1, 1, 1], true, true);
      for (const side of [-1, 1]) {
        createMesh(boutiqueGroup, new THREE.CylinderGeometry(0.03, 0.03, 2.0, 12), envMaterial('#c4a56c', 0.35, 0.7), [rackX + side * 0.98, 1.0, rackZ], [0, 0, 0], [1, 1, 1], false, true);
      }
      createMesh(boutiqueGroup, new THREE.CylinderGeometry(0.032, 0.032, 2.04, 12), envMaterial('#c4a56c', 0.35, 0.7), [rackX, 1.98, rackZ], [0, 0, Math.PI / 2], [1, 1, 1], false, true);
    }
  }

  function createShopperCharacters(): void {
    const designs: Array<{ garment: GarmentDesign['garment']; color: string; fabric: GarmentDesign['fabric'] }> = [
      { garment: 't-shirt', color: '#7f978b', fabric: 'cotton' },
      { garment: 'dress', color: '#b77f86', fabric: 'linen' },
      { garment: 'hoodie', color: '#b0866a', fabric: 'knit' },
      { garment: 'formal-shirt', color: '#6b8296', fabric: 'cotton' },
    ];
    designs.forEach((entry, index) => {
      const appearance = seededAppearance(430 + index * 53);
      const design = normalizeDesign({
        garment: entry.garment,
        fabric: entry.fabric,
        color: entry.color,
        pattern: index === 1 ? 'floral' : index === 3 ? 'stripes' : 'solid',
        patternColor: '#efe3d1',
      });
      appearance.accessory = index === 2 ? 'tote' : index === 1 ? 'handbag' : 'none';
      const shopper = createCharacter(appearance, {
        outfit: design,
        clip: index % 3 === 0 ? 'shop' : index % 3 === 1 ? 'walk' : 'holdBags',
        lod: 'low',
        expression: 'smile',
      });
      shopper.root.visible = false;
      boutiqueGroup.add(shopper.root);
      boutiqueShoppers.push(shopper);
    });
  }
  createShopperCharacters();

  function clearBoutiqueDisplay(): void {
    for (const { character } of boutiqueModels) character.dispose();
    boutiqueModels = [];
    for (const { group, built } of boutiqueRacks) {
      group.removeFromParent();
      disposeGroup(group);
      built.dispose();
    }
    boutiqueRacks = [];
  }

  function updateBoutique(state: GameState): void {
    boutiqueState = state;
    const totalStock = state.products.reduce((total, product) => total + product.stock, 0);
    const shopperTarget = state.products.length === 0
      ? 0
      : Math.min(boutiqueShoppers.length, Math.floor(totalStock / 14) + Math.floor(state.fame / 26));
    boutiqueShopperCount = shopperTarget;
    boutiqueShoppers.forEach((shopper, index) => {
      shopper.root.visible = index < boutiqueShopperCount;
    });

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
      boutiqueModels.push({ character, slot: slotIndex });
      if (product.stock > 0) {
        const lookAppearance = defaultAppearance(slotIndex % 2 === 0 ? 'female' : 'male');
        const built = buildGarment(product.design, lookAppearance);
        const group = buildStaticGarmentGroup(built);
        group.scale.setScalar(0.5);
        const rackX = slot.x + (slotIndex % 2 === 0 ? -0.35 : 0.35);
        group.position.set(rackX, 1.27, -3.5);
        group.rotation.y = 0;
        boutiqueGroup.add(group);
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
  const runwaySpotlights: THREE.SpotLight[] = [];
  const runwayCones: THREE.Mesh[] = [];
  let runwayRuntimes: Array<{ character: CharacterInstance; lastClip: AnimationClipId }> = [];
  let runwayShowTime = 0;
  let runwayShowActive = false;
  let runwayCameraMode: RunwayCameraMode = 'auto';
  let runwayFlashTimer = 0.4;
  const runwayRandom = seededRandom(90210);
  const flashSprites: Array<{ sprite: THREE.Sprite; life: number; maxLife: number }> = [];
  const runwayLookTarget = new THREE.Vector3(0, 1.05, 0.4);

  {
    const hallMat = envMaterial('#0c0f15', 0.86);
    createMesh(runwayGroup, new THREE.PlaneGeometry(15, 16), envMaterial('#161a22', 0.42, 0.15), [0, 0.005, -1.5], [-Math.PI / 2, 0, 0], [1, 1, 1], false, true);
    createMesh(runwayGroup, new THREE.BoxGeometry(3.5, RUNWAY_TOP, 13.2), envMaterial('#232935', 0.26, 0.22), [0, RUNWAY_TOP / 2, -2.3], [0, 0, 0], [1, 1, 1], true, true);
    createMesh(runwayGroup, new THREE.BoxGeometry(2.9, 0.02, 12.6), envMaterial('#313a49', 0.2, 0.28), [0, RUNWAY_TOP + 0.012, -2.3], [0, 0, 0], [1, 1, 1], false, true);
    for (const side of [-1, 1]) {
      createMesh(runwayGroup, new THREE.BoxGeometry(0.045, 0.035, 12.7), emissiveMaterial('#f3e2bf', 1.1), [side * 1.48, RUNWAY_TOP + 0.03, -2.3], [0, 0, 0], [1, 1, 1], false, false);
      createMesh(runwayGroup, new THREE.BoxGeometry(0.16, 3.6, 13.5), envMaterial('#0d1017', 0.88), [side * 5.2, 1.9, -1.6], [0, 0, 0], [1, 1, 1], false, false);
    }
    createMesh(runwayGroup, new THREE.BoxGeometry(13.5, 6.5, 0.2), hallMat, [0, 3.2, -9.15], [0, 0, 0], [1, 1, 1], false, true);
    createMesh(runwayGroup, new THREE.BoxGeometry(13.5, 0.24, 0.24), envMaterial('#343b48', 0.45, 0.35), [0, 5.75, -3.0], [0, 0, 0], [1, 1, 1], false, false);
    createMesh(runwayGroup, new THREE.BoxGeometry(0.24, 6.0, 0.24), envMaterial('#343b48', 0.45, 0.35), [-4.6, 3.0, -1.0], [0, 0, 0], [1, 1, 1], false, false);
    createMesh(runwayGroup, new THREE.BoxGeometry(0.24, 6.0, 0.24), envMaterial('#343b48', 0.45, 0.35), [4.6, 3.0, -1.0], [0, 0, 0], [1, 1, 1], false, false);
    for (let index = 0; index < 8; index++) {
      const x = -3.4 + index * 0.97;
      createMesh(runwayGroup, new THREE.BoxGeometry(0.82, 4.6, 0.08), envMaterial(index % 2 ? '#191d28' : '#131722', 0.92), [x, 2.55, -8.9], [0, 0, 0], [1, 1, 1], false, false);
    }
    const initialSignTexture = sceneTexture(signTexture('PRAHA', 'R U N W A Y   S H O W', '#0d1119', '#f1e7d5', '#c8a565'));
    const signMaterial = new THREE.MeshStandardMaterial({
      map: initialSignTexture,
      emissive: new THREE.Color('#ffffff'),
      emissiveMap: initialSignTexture,
      emissiveIntensity: 0.62,
      roughness: 0.68,
      metalness: 0.08,
    });
    runwaySignMaterial = signMaterial;
    ownedMaterials.push(signMaterial);
    createMesh(runwayGroup, new THREE.PlaneGeometry(7.2, 2.25), signMaterial, [0, 3.65, -8.25], [0, 0, 0], [1, 1, 1], false, false);

    // Audience seating silhouettes (instanced)
    const bodyGeo = new THREE.CapsuleGeometry(0.17, 0.38, 4, 8);
    const headGeo = new THREE.SphereGeometry(0.108, 10, 8);
    const seatGeo = new THREE.BoxGeometry(0.44, 0.07, 0.42);
    const audienceMat = envMaterial('#ffffff', 0.84);
    const seatMat = envMaterial('#1b1f28', 0.7);
    const audiencePositions: Array<{ x: number; y: number; z: number; color: THREE.Color; side: number }> = [];
    const colors = ['#2e3140', '#463b45', '#2a3d42', '#4c3f37', '#37303f', '#24343a'];
    for (const side of [-1, 1]) {
      for (let row = 0; row < 3; row++) {
        for (let seat = 0; seat < 12; seat++) {
          const x = side * (2.25 + row * 0.52);
          const z = -6.9 + seat * 0.79 + row * 0.16;
          audiencePositions.push({
            x, z,
            y: 0.92 + row * 0.045,
            color: new THREE.Color(colors[(row + seat + (side > 0 ? 2 : 0)) % colors.length]!),
            side,
          });
        }
      }
    }
    const audienceBody = new THREE.InstancedMesh(bodyGeo, audienceMat, audiencePositions.length);
    const audienceHead = new THREE.InstancedMesh(headGeo, audienceMat, audiencePositions.length);
    const audienceSeat = new THREE.InstancedMesh(seatGeo, seatMat, audiencePositions.length);
    const matrix = new THREE.Matrix4();
    const quat = new THREE.Quaternion();
    audiencePositions.forEach((seat, index) => {
      matrix.compose(new THREE.Vector3(seat.x, seat.y, seat.z), quat, new THREE.Vector3(1, 1, 1));
      audienceBody.setMatrixAt(index, matrix);
      audienceBody.setColorAt(index, seat.color);
      matrix.compose(
        new THREE.Vector3(seat.x - seat.side * 0.02, seat.y + 0.39, seat.z + 0.015),
        quat,
        new THREE.Vector3(1, 1.02, 1),
      );
      audienceHead.setMatrixAt(index, matrix);
      audienceHead.setColorAt(index, seat.color.clone().offsetHSL(0, -0.04, 0.08));
      matrix.compose(new THREE.Vector3(seat.x, 0.38, seat.z), quat, new THREE.Vector3(1, 1, 1));
      audienceSeat.setMatrixAt(index, matrix);
    });
    audienceBody.instanceColor!.needsUpdate = true;
    audienceHead.instanceColor!.needsUpdate = true;
    audienceBody.castShadow = false;
    audienceHead.castShadow = false;
    audienceSeat.receiveShadow = true;
    runwayGroup.add(audienceBody, audienceHead, audienceSeat);

    // Spotlights and visible beams
    const spotSetup = [
      { x: -2.4, z: 1.6, color: '#ffe6c2', intensity: 165, angleX: 0.35 },
      { x: 2.4, z: -0.2, color: '#d9e8ff', intensity: 150, angleX: -0.3 },
      { x: -2.1, z: -4.6, color: '#f6d2c4', intensity: 110, angleX: 0.28 },
      { x: 2.1, z: -6.8, color: '#e7e2ff', intensity: 105, angleX: -0.22 },
    ];
    spotSetup.forEach((config, index) => {
      const light = new THREE.SpotLight(new THREE.Color(config.color), config.intensity, 22, Math.PI / 7.5, 0.55, 1.15);
      light.position.set(config.x, 5.1, config.z);
      light.target.position.set(config.x * 0.12, RUNWAY_TOP + 1.0, config.z);
      light.castShadow = false;
      runwayGroup.add(light, light.target);
      runwaySpotlights.push(light);
      const coneMaterial = new THREE.MeshBasicMaterial({
        color: new THREE.Color(config.color),
        transparent: true,
        opacity: 0.048,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        side: THREE.DoubleSide,
      });
      ownedMaterials.push(coneMaterial);
      const cone = createMesh(
        runwayGroup,
        new THREE.ConeGeometry(1.0, 5.2, 24, 1, true),
        coneMaterial,
        [config.x, 2.95, config.z],
        [config.angleX, 0, 0.04 * index],
        [1, 1, 1],
        false,
        false,
      );
      runwayCones.push(cone);
    });

    // Flash pool
    const flashTex = sceneTexture(flashTexture());
    for (let index = 0; index < 10; index++) {
      const material = new THREE.SpriteMaterial({
        map: flashTex,
        color: '#ffffff',
        transparent: true,
        opacity: 0,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      });
      ownedMaterials.push(material);
      const sprite = new THREE.Sprite(material);
      sprite.position.set(0, -10, 0);
      sprite.scale.set(0.7, 0.7, 1);
      runwayFlashGroup.add(sprite);
      flashSprites.push({ sprite, life: 0, maxLife: 0.16 });
    }
  }

  function disposeRunwayModels(): void {
    for (const runtime of runwayRuntimes) runtime.character.dispose();
    runwayRuntimes = [];
  }

  function configureSign(collectionName?: string): void {
    if (!runwaySignMaterial) return;
    const subtitle = collectionName && collectionName.trim()
      ? `P R E S E N T I N G  ·  ${collectionName.trim().toUpperCase().slice(0, 20)}`
      : 'R U N W A Y   S H O W';
    const nextTexture = signTexture('PRAHA', subtitle, '#0d1119', '#f1e7d5', '#c8a565');
    ownedTextures.push(nextTexture);
    runwaySignMaterial.map = nextTexture;
    runwaySignMaterial.emissiveMap = nextTexture;
    runwaySignMaterial.needsUpdate = true;
  }

  function configureRunway(products: Product[], appearances?: CharacterAppearance[], collectionName?: string): void {
    disposeRunwayModels();
    runwayShowActive = false;
    configureSign(collectionName);
    if (!products.length) return;
    for (let index = 0; index < 4; index++) {
      const product = products[index % products.length]!;
      let appearance: CharacterAppearance;
      if (appearances?.[index]) {
        appearance = normalizeAppearance(appearances[index]);
      } else {
        const seeded = seededAppearance(220 + index * 41);
        appearance = normalizeAppearance({
          ...seeded,
          gender: index % 2 === 0 ? 'female' : 'male',
          height: 1.72 + (index % 3) * 0.055,
          hairStyle: index % 4 === 0 ? 'bun' : index % 4 === 1 ? 'short' : index % 4 === 2 ? 'ponytail' : 'long',
          accessory: index % 3 === 0 ? 'necklace' : 'none',
        });
      }
      const character = createCharacter(appearance, {
        outfit: product.design,
        clip: 'idle',
        expression: index % 2 === 0 ? 'confident' : 'serious',
        lod: 'high',
      });
      character.root.position.set((index - 1.5) * 0.68, RUNWAY_TOP, -7.55 + index * 0.32);
      character.root.rotation.y = index % 2 === 0 ? -0.1 : 0.1;
      runwayModelsGroup.add(character.root);
      runwayRuntimes.push({ character, lastClip: 'idle' });
    }
  }

  function startRunwayShow(): void {
    if (!runwayRuntimes.length) return;
    runwayShowTime = 0;
    runwayShowActive = true;
    runwayFlashTimer = 0.45;
    runwayRuntimes.forEach((runtime, index) => {
      runtime.character.setClip('examine', 0.2);
      runtime.lastClip = 'examine';
      runtime.character.root.visible = true;
      runtime.character.root.position.set((index - 1.5) * 0.68, RUNWAY_TOP, -7.55 + index * 0.32);
      runtime.character.root.rotation.y = index % 2 === 0 ? -0.1 : 0.1;
    });
  }

  function spawnFlash(): void {
    const entry = flashSprites.find((flash) => flash.life <= 0);
    if (!entry) return;
    const side = runwayRandom() > 0.5 ? 1 : -1;
    entry.sprite.position.set(
      side * (2.3 + runwayRandom() * 1.6),
      1.25 + runwayRandom() * 0.65,
      -6.2 + runwayRandom() * 6.8,
    );
    const scale = 0.55 + runwayRandom() * 0.55;
    entry.sprite.scale.set(scale, scale, 1);
    entry.life = entry.maxLife;
    (entry.sprite.material as THREE.SpriteMaterial).opacity = 1;
  }

  function updateRunway(delta: number): void {
    if (!runwayRuntimes.length) {
      if (runwayCameraMode === 'auto') {
        controls.enabled = false;
        const t = performance.now() * 0.00012;
        const desiredPos = new THREE.Vector3(Math.sin(t) * 4.6, 3.0, 8.2);
        const desiredLook = new THREE.Vector3(0, 1.15, 0.4);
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
    const cycleLength = 2.2 + runwayRuntimes.length * 1.65 + 5.2 + 2.3 + 0.95 + 4.8 + 2.8;
    runwayShowTime += delta;
    if (runwayShowTime > cycleLength) startRunwayShow();
    const showTime = runwayShowTime;
    const walkInDuration = 5.2;
    const poseDuration = 2.3;
    const turnDuration = 0.95;
    const walkBackDuration = 4.8;
    let activeIndex = -1;
    let activePhase = 'wide';
    let activeModel: CharacterInstance | null = null;

    runwayRuntimes.forEach((runtime, index) => {
      const delay = 2.2 + index * 1.65;
      const t = showTime - delay;
      const root = runtime.character.root;
      let clip: AnimationClipId = 'idle';
      let x = (index - 1.5) * 0.68;
      let z = -7.55 + index * 0.32;
      let rotY = index % 2 === 0 ? -0.1 : 0.1;
      let visible = true;
      if (t < 0) {
        clip = showTime + index * 0.45 < 1.4 ? 'examine' : 'idle';
      } else if (t < walkInDuration) {
        const p = Math.max(0, Math.min(1, t / walkInDuration));
        const eased = p * p * (3 - 2 * p);
        z = -7.55 + (2.25 + 7.55) * eased;
        x = (index - 1.5) * 0.22 * (1 - eased);
        rotY = 0;
        clip = 'runway';
        if (activeIndex < 0) { activeIndex = index; activePhase = 'walk'; activeModel = runtime.character; }
      } else if (t < walkInDuration + poseDuration) {
        z = 2.25;
        x = (index - 1.5) * 0.42;
        rotY = index % 2 === 0 ? -0.24 : 0.24;
        clip = 'pose';
        if (activeIndex < 0 || activePhase === 'walk') { activeIndex = index; activePhase = 'pose'; activeModel = runtime.character; }
      } else if (t < walkInDuration + poseDuration + turnDuration) {
        const p = Math.max(0, Math.min(1, (t - walkInDuration - poseDuration) / turnDuration));
        const eased = p * p * (3 - 2 * p);
        z = 2.25;
        x = (index - 1.5) * 0.42;
        rotY = THREE.MathUtils.lerp(index % 2 === 0 ? -0.24 : 0.24, Math.PI, eased);
        clip = 'walk';
        if (activeIndex < 0) { activeIndex = index; activePhase = 'pose'; activeModel = runtime.character; }
      } else if (t < walkInDuration + poseDuration + turnDuration + walkBackDuration) {
        const p = Math.max(0, Math.min(1, (t - walkInDuration - poseDuration - turnDuration) / walkBackDuration));
        const eased = p * p * (3 - 2 * p);
        z = 2.25 + (-7.9 - 2.25) * eased;
        x = (index - 1.5) * 0.26 * eased;
        rotY = Math.PI;
        clip = 'runway';
        if (activeIndex < 0) { activeIndex = index; activePhase = 'walk'; activeModel = runtime.character; }
      } else {
        visible = false;
      }
      runtime.character.root.visible = visible;
      if (visible) {
        root.position.set(x, RUNWAY_TOP, z);
        root.rotation.y = rotY;
        if (runtime.lastClip !== clip) {
          runtime.character.setClip(clip, 0.28);
          runtime.lastClip = clip;
        }
        runtime.character.update(delta);
      }
    });

    // Camera choreography
    if (runwayCameraMode === 'auto') {
      controls.enabled = false;
      let desiredPos: THREE.Vector3;
      let desiredLook: THREE.Vector3;
      if (showTime < 2.2) {
        desiredPos = new THREE.Vector3(-2.4, 2.35, -2.1);
        desiredLook = new THREE.Vector3(0, 1.45, -7.3);
      } else if (showTime < 4.4) {
        desiredPos = new THREE.Vector3(5.4, 3.35, 8.5);
        desiredLook = new THREE.Vector3(0, 1.35, -2.0);
      } else if (activePhase === 'walk' && activeIndex >= 0) {
        const pos = runwayRuntimes[activeIndex]?.character.root.position ?? new THREE.Vector3();
        desiredPos = new THREE.Vector3(pos.x + 2.65, 1.95, Math.min(7.4, pos.z + 4.5));
        desiredLook = new THREE.Vector3(pos.x * 0.5, 1.2, pos.z);
      } else if (activePhase === 'pose' && activeIndex >= 0) {
        const side = activeIndex % 2 === 0 ? 1 : -1;
        desiredPos = new THREE.Vector3(side * 1.15, 1.42, 5.9);
        desiredLook = new THREE.Vector3((activeIndex - 1.5) * 0.26, 1.14, 2.25);
      } else {
        desiredPos = new THREE.Vector3(Math.sin(showTime * 0.16) * 4.1, 2.85, 7.6);
        desiredLook = new THREE.Vector3(0, 1.1, 0.4);
      }
      const follow = 1 - Math.exp(-delta * 1.65);
      camera.position.lerp(desiredPos, follow);
      runwayLookTarget.lerp(desiredLook, follow);
      camera.lookAt(runwayLookTarget);
      controls.target.copy(runwayLookTarget);
    } else {
      controls.enabled = true;
      controls.update();
    }

    // Lights, beams and flashes
    const dimPhase = Math.max(0.35, Math.min(1, (showTime - 1.2) / 1.4));
    runwaySpotlights.forEach((light, index) => {
      const base = [165, 150, 110, 105][index] ?? 120;
      light.intensity = base * dimPhase * (0.9 + 0.1 * Math.sin(showTime * 1.3 + index));
      light.target.position.set(
        Math.sin(showTime * 0.4 + index * 1.4) * 0.85,
        RUNWAY_TOP + 1.0,
        -5.2 + ((showTime * 0.3 + index * 2.4) % 7.4),
      );
      light.target.updateMatrixWorld();
    });
    runwayCones.forEach((cone, index) => {
      cone.rotation.z = 0.06 * Math.sin(showTime * 0.5 + index);
      cone.rotation.x = 0.22 * Math.sin(showTime * 0.35 + index * 1.2);
      (cone.material as THREE.MeshBasicMaterial).opacity = 0.04 * dimPhase * (0.7 + 0.3 * Math.sin(showTime * 1.1 + index));
    });
    if (showTime > 2.2) {
      runwayFlashTimer -= delta;
      if (runwayFlashTimer <= 0) {
        spawnFlash();
        if (runwayRandom() > 0.78) spawnFlash();
        runwayFlashTimer = 0.16 + runwayRandom() * 0.44;
      }
    }
    for (const flash of flashSprites) {
      if (flash.life <= 0) continue;
      flash.life -= delta;
      (flash.sprite.material as THREE.SpriteMaterial).opacity = Math.max(0, flash.life / flash.maxLife);
      if (flash.life <= 0) flash.sprite.position.set(0, -10, 0);
    }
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
  let userInteracted = false;
  let paused = false;
  let contextLost = false;
  let disposed = false;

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
    const appearance = normalizeAppearance(options.appearance);
    const design = normalizeDesign(options.design);
    const appearanceSig = appearanceSignature(appearance);
    if (!atelierCharacter || appearanceSig !== atelierAppearanceSig) {
      disposeAtelierCharacter();
      atelierCharacter = createCharacter(appearance, {
        outfit: design,
        clip: options.pose ?? 'pose',
        expression: options.expression ?? 'neutral',
        lod: 'high',
      });
      atelierCharacter.root.position.set(0, PEDESTAL_TOP, 0);
      atelierGroup.add(atelierCharacter.root);
      atelierAppearanceSig = appearanceSig;
      atelierDesignSig = designSignature(design);
    } else {
      const designSig = designSignature(design);
      if (designSig !== atelierDesignSig) {
        atelierCharacter.setOutfit(design);
        atelierDesignSig = designSig;
      }
      if (options.pose && options.pose !== atelierCharacter.clip) {
        atelierCharacter.setClip(options.pose, 0.3);
      }
      if (options.expression) atelierCharacter.setExpression(options.expression);
    }
    atelierProps.visible = !atelierPhotoMode;
    if (mode === 'atelier') {
      if (previousView !== atelierCameraView || previousPhoto !== atelierPhotoMode || previousAutoRotate !== atelierAutoRotate) {
        applyAtelierCamera();
      } else {
        controls.autoRotate = atelierAutoRotate || atelierCameraView === 'orbit';
      }
      applyLightingForMode();
      scene.background = atelierPhotoMode ? backgrounds.ivory : backgrounds[atelierBackground];
    }
  }

  function applyAtelierCamera(): void {
    if (mode !== 'atelier') return;
    const width = host.clientWidth || 1;
    const height = host.clientHeight || 1;
    const aspect = width / height;
    const fit = aspect < 0.78 ? 1.34 : aspect < 1.0 ? 1.12 : 1;
    const photoZoom = atelierPhotoMode ? 0.88 : 1;
    const distance = 4.35 * fit * photoZoom;
    const lookAt = new THREE.Vector3(0, atelierPhotoMode ? 1.02 : 0.95, 0);
    let position: THREE.Vector3;
    if (atelierCameraView === 'side') position = new THREE.Vector3(distance, 1.22, 0.12);
    else if (atelierCameraView === 'rear') position = new THREE.Vector3(0, 1.28, -distance);
    else if (atelierCameraView === 'orbit') position = new THREE.Vector3(0, 1.24, distance);
    else position = new THREE.Vector3(0.08, 1.24, distance);
    if (atelierPhotoMode && atelierCameraView === 'front') position.set(distance * 0.22, 1.14, distance);
    camera.fov = aspect < 0.78 ? 38 : 34;
    camera.updateProjectionMatrix();
    camera.position.copy(position);
    controls.target.copy(lookAt);
    controls.minDistance = 1.4;
    controls.maxDistance = 9;
    controls.minPolarAngle = 0.25;
    controls.maxPolarAngle = Math.PI * 0.52;
    controls.enabled = true;
    controls.autoRotate = atelierAutoRotate || atelierCameraView === 'orbit';
    controls.autoRotateSpeed = 1.45;
    controls.update();
    userInteracted = false;
  }

  function applyBoutiqueCamera(): void {
    const width = host.clientWidth || 1;
    const height = host.clientHeight || 1;
    const aspect = width / height;
    const distance = aspect < 1 ? 11.8 : 9.2;
    camera.fov = 40;
    camera.updateProjectionMatrix();
    camera.position.set(0, aspect < 1 ? 5.4 : 4.1, distance);
    controls.target.set(0, 0.95, -0.9);
    controls.minDistance = 3;
    controls.maxDistance = 18;
    controls.minPolarAngle = 0.3;
    controls.maxPolarAngle = Math.PI * 0.49;
    controls.enabled = true;
    controls.autoRotate = false;
    controls.update();
    userInteracted = false;
  }

  function applyLightingForMode(): void {
    if (mode === 'atelier') {
      const night = atelierBackground === 'midnight' || atelierPhotoMode;
      const presets: Record<LightingPreset, {
        hemiSky: string; hemiGround: string; hemi: number;
        key: string; keyIntensity: number; keyPos: [number, number, number];
        fill: string; fillIntensity: number;
        rim: string; rimIntensity: number; exposure: number; env: number;
      }> = {
        softbox: {
          hemiSky: '#fff6e9', hemiGround: '#8b8074', hemi: 1.25,
          key: '#fff1de', keyIntensity: 2.65, keyPos: [-3.6, 6.4, 6.2],
          fill: '#e0ebff', fillIntensity: 1.1, rim: '#ffe2bd', rimIntensity: 1.45,
          exposure: night ? 1.12 : 1.05, env: 0.55,
        },
        golden: {
          hemiSky: '#ffd8a3', hemiGround: '#6a4d3b', hemi: 0.85,
          key: '#ffc985', keyIntensity: 3.15, keyPos: [-4.6, 5.3, 5.0],
          fill: '#e8b7a0', fillIntensity: 0.65, rim: '#ffbf7a', rimIntensity: 2.2,
          exposure: 1.08, env: 0.48,
        },
        editorial: {
          hemiSky: '#f0ecff', hemiGround: '#4d4658', hemi: 0.55,
          key: '#fff8ef', keyIntensity: 3.5, keyPos: [-2.8, 6.8, 4.4],
          fill: '#cabfff', fillIntensity: 0.48, rim: '#fff48a', rimIntensity: 2.4,
          exposure: 1.02, env: 0.4,
        },
        cool: {
          hemiSky: '#d9e8ff', hemiGround: '#5f6a7c', hemi: 1.0,
          key: '#e3efff', keyIntensity: 2.5, keyPos: [-3.4, 6.2, 5.8],
          fill: '#a8c7ff', fillIntensity: 1.3, rim: '#cfe4ff', rimIntensity: 1.7,
          exposure: 1.02, env: 0.5,
        },
      };
      const preset = presets[atelierLighting];
      hemiLight.color.set(preset.hemiSky);
      hemiLight.groundColor.set(preset.hemiGround);
      hemiLight.intensity = preset.hemi;
      keyLight.color.set(preset.key);
      keyLight.intensity = preset.keyIntensity;
      keyLight.position.set(...preset.keyPos);
      fillLight.color.set(preset.fill);
      fillLight.intensity = preset.fillIntensity;
      rimLight.color.set(preset.rim);
      rimLight.intensity = preset.rimIntensity;
      renderer.toneMappingExposure = preset.exposure;
      scene.environmentIntensity = preset.env;
    } else if (mode === 'boutique') {
      hemiLight.color.set('#fff7eb');
      hemiLight.groundColor.set('#8f8374');
      hemiLight.intensity = 1.28;
      keyLight.color.set('#fff0da');
      keyLight.intensity = 2.35;
      keyLight.position.set(-4.5, 7.8, 6.6);
      fillLight.color.set('#e4edff');
      fillLight.intensity = 1.15;
      rimLight.color.set('#ffe3bd');
      rimLight.intensity = 1.25;
      renderer.toneMappingExposure = 1.04;
      scene.environmentIntensity = 0.55;
    } else {
      hemiLight.color.set('#9ca8c6');
      hemiLight.groundColor.set('#12131a');
      hemiLight.intensity = 0.45;
      keyLight.color.set('#cfd9ee');
      keyLight.intensity = 0.55;
      keyLight.position.set(-2.6, 6.4, 3.4);
      fillLight.color.set('#6c7ba6');
      fillLight.intensity = 0.38;
      rimLight.color.set('#ffd9a8');
      rimLight.intensity = 0.65;
      renderer.toneMappingExposure = 1.12;
      scene.environmentIntensity = 0.25;
    }
  }

  function setModeInternal(nextMode: SceneMode): void {
    mode = nextMode;
    atelierGroup.visible = mode === 'atelier';
    boutiqueGroup.visible = mode === 'boutique';
    runwayGroup.visible = mode === 'runway';
    controls.enabled = true;
    controls.autoRotate = false;
    userInteracted = false;
    if (mode === 'atelier') {
      scene.background = atelierPhotoMode ? backgrounds.ivory : backgrounds[atelierBackground];
      applyLightingForMode();
      applyAtelierCamera();
    } else if (mode === 'boutique') {
      scene.background = new THREE.Color('#e8e3db');
      applyLightingForMode();
      applyBoutiqueCamera();
      if (boutiqueState) updateBoutique(boutiqueState);
    } else {
      scene.background = new THREE.Color('#07090c');
      applyLightingForMode();
      controls.enabled = runwayCameraMode === 'manual';
      controls.autoRotate = false;
      controls.target.set(0, 1.05, 0.4);
      controls.minDistance = 2.2;
      controls.maxDistance = 18;
      controls.minPolarAngle = 0.18;
      controls.maxPolarAngle = Math.PI * 0.5;
      if (runwayRuntimes.length && !runwayShowActive) startRunwayShow();
      if (runwayCameraMode === 'manual') controls.update();
      else {
        camera.position.set(-2.4, 2.35, -2.1);
        runwayLookTarget.set(0, 1.45, -7.3);
        camera.lookAt(runwayLookTarget);
      }
    }
  }

  // ------------------------------- Quality & loop --------------------------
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
    if (qualityPreset === 'high') cap = 2;
    else if (qualityPreset === 'medium') cap = 1.5;
    else if (qualityPreset === 'low') cap = 1;
    else cap = 1.5;
    if (batterySaving) cap = Math.min(cap, 0.85);
    return Math.max(0.55, Math.min(dpr, cap) * adaptiveScale);
  }

  function applyRendererResolution(): void {
    renderer.setPixelRatio(effectiveMaxPixelRatio());
    const width = host.clientWidth;
    const height = host.clientHeight;
    if (width > 0 && height > 0) renderer.setSize(width, height, false);
  }

  function applyShadowQuality(): void {
    const shadowsEnabled = !batterySaving && qualityPreset !== 'low' && (qualityPreset !== 'auto' || adaptiveScale > 0.76);
    keyLight.castShadow = shadowsEnabled;
    const size = qualityPreset === 'high' ? 2048 : qualityPreset === 'low' ? 512 : 1024;
    if (keyLight.shadow.mapSize.x !== size) {
      keyLight.shadow.mapSize.set(size, size);
      keyLight.shadow.map?.dispose();
      (keyLight.shadow as { map?: THREE.WebGLRenderTarget | null }).map = null;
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
      const phase = elapsed * (0.16 + index * 0.012) + index * 1.7;
      const radiusX = 2.7 + (index % 2) * 0.65;
      const radiusZ = 2.0 + (index % 3) * 0.3;
      const centerZ = 2.05;
      const x = Math.sin(phase) * radiusX + (index % 2 === 0 ? -0.6 : 0.9);
      const z = centerZ + Math.cos(phase) * radiusZ;
      shopper.root.position.set(x, 0, z);
      const tangentX = Math.cos(phase) * radiusX;
      const tangentZ = -Math.sin(phase) * radiusZ;
      shopper.root.rotation.y = Math.atan2(tangentX, tangentZ);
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

    if (mode === 'atelier') {
      atelierCharacter?.update(delta);
      controls.update();
    } else if (mode === 'boutique') {
      updateShoppers(delta, residentTime);
      for (const model of boutiqueModels) model.character.update(delta);
      controls.update();
    } else {
      updateRunway(delta);
    }

    renderer.render(scene, camera);

    statFrames++;
    const windowSeconds = (now - statWindowStart) / 1000;
    if (windowSeconds >= 0.5) {
      lastFps = statFrames / windowSeconds;
      lastFrameMs = (windowSeconds / Math.max(1, statFrames)) * 1000;
      statFrames = 0;
      statWindowStart = now;
      if (qualityPreset === 'auto' || qualityPreset === 'low' || qualityPreset === 'medium') {
        if (lastFps < 27) {
          lowFpsTimer += windowSeconds;
          highFpsTimer = 0;
          if (lowFpsTimer >= 1.0 && adaptiveScale > 0.6) {
            adaptiveScale = Math.max(0.6, adaptiveScale - 0.1);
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
  scene.background = backgrounds[atelierBackground];
  applyLightingForMode();
  applyAtelierCamera();
  boutiqueGroup.visible = false;
  runwayGroup.visible = false;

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
      if (view !== 'front' && view !== 'side' && view !== 'rear' && view !== 'orbit') return;
      atelierCameraView = view;
      if (mode === 'atelier') applyAtelierCamera();
    },
    setAutoRotate(enabled) {
      atelierAutoRotate = enabled;
      if (mode === 'atelier') controls.autoRotate = enabled || atelierCameraView === 'orbit';
    },
    setBackground(preset) {
      if (!backgrounds[preset]) return;
      atelierBackground = preset;
      if (mode === 'atelier') {
        scene.background = atelierPhotoMode ? backgrounds.ivory : backgrounds[preset];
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
      if (mode === 'atelier') {
        applyAtelierCamera();
      } else if (mode === 'boutique') {
        applyBoutiqueCamera();
      } else if (runwayCameraMode === 'auto') {
        runwayShowTime = 0;
      } else {
        camera.position.set(0, 3.2, 8.8);
        controls.target.set(0, 1.05, 0.4);
        controls.update();
        userInteracted = false;
      }
    },
    stats() {
      return currentStats();
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      renderer.setAnimationLoop(null);
      resizeObserver.disconnect();
      canvas.removeEventListener('webglcontextlost', onContextLost);
      canvas.removeEventListener('webglcontextrestored', onContextRestored);
      controls.dispose();
      disposeAtelierCharacter();
      for (const shopper of boutiqueShoppers) shopper.dispose();
      boutiqueShoppers.length = 0;
      clearBoutiqueDisplay();
      disposeRunwayModels();
      for (const groupTarget of [atelierGroup, boutiqueGroup, runwayGroup]) {
        groupTarget.traverse((object) => {
          if (object instanceof THREE.Mesh || object instanceof THREE.InstancedMesh) {
            object.geometry.dispose();
          }
        });
        groupTarget.clear();
      }
      scene.remove(atelierGroup, boutiqueGroup, runwayGroup);
      scene.environment = null;
      scene.background = null;
      envTexture.dispose();
      for (const texture of ownedTextures) texture.dispose();
      for (const material of ownedMaterials) material.dispose();
      materialCache.clear();
      renderer.dispose();
      canvas.remove();
    },
  };
  return api;
}
