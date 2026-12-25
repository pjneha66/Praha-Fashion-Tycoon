import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { KTX2Loader } from 'three/addons/loaders/KTX2Loader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';

export interface FaceTemplate {
  headGeometry: THREE.BufferGeometry;
  eyeGeometries: THREE.BufferGeometry[];
  teethGeometry: THREE.BufferGeometry | null;
  texture: THREE.Texture | null;
  /** Mean linear luminance of the scanned skin texture (used to match the body skin tone). */
  textureLuma: number;
  morphNames: string[];
  bounds: { min: THREE.Vector3; max: THREE.Vector3 };
  /** Distance between the two eye centres in the normalised model. */
  eyeDistance: number;
  /** Eyeball centres in the normalised head space. */
  eyeCenters: THREE.Vector3[];
  /** Approximate eyeball radius in metres. */
  eyeRadius: number;
  /** Eye midpoint relative to the head origin (metres). */
  eyeOffset: THREE.Vector3;
}

let template: FaceTemplate | null = null;
let loading: Promise<FaceTemplate | null> | null = null;

export function getFaceTemplate(): FaceTemplate | null {
  return template;
}

function dequantize(geometry: THREE.BufferGeometry): THREE.BufferGeometry {
  const convert = (attribute: THREE.BufferAttribute | THREE.InterleavedBufferAttribute): THREE.BufferAttribute => {
    const out = new Float32Array(attribute.count * attribute.itemSize);
    for (let i = 0; i < attribute.count; i++) {
      out[i * attribute.itemSize] = attribute.getX(i);
      if (attribute.itemSize > 1) out[i * attribute.itemSize + 1] = attribute.getY(i);
      if (attribute.itemSize > 2) out[i * attribute.itemSize + 2] = attribute.getZ(i);
      if (attribute.itemSize > 3) out[i * attribute.itemSize + 3] = attribute.getW(i);
    }
    return new THREE.BufferAttribute(out, attribute.itemSize);
  };
  for (const name of Object.keys(geometry.attributes)) {
    geometry.setAttribute(name, convert(geometry.attributes[name]!));
  }
  const morphs = geometry.morphAttributes as unknown as Record<string, Array<THREE.BufferAttribute | THREE.InterleavedBufferAttribute>>;
  for (const name of Object.keys(morphs)) {
    morphs[name] = (morphs[name] ?? []).map(convert) as THREE.BufferAttribute[];
  }
  return geometry;
}

function findTemplate(gltf: { scene: THREE.Object3D }): FaceTemplate | null {
  const root = gltf.scene;
  root.updateMatrixWorld(true);
  const meshOf = (name: string): THREE.Mesh | null => {
    const node = root.getObjectByName(name);
    if (!node) return null;
    let found: THREE.Mesh | null = null;
    node.traverse((child) => {
      const mesh = child as THREE.Mesh;
      if (!found && mesh.isMesh) found = mesh;
    });
    return found;
  };
  let headMesh = meshOf('head');
  if (!headMesh) {
    root.traverse((object) => {
      const mesh = object as THREE.Mesh;
      if (!headMesh && mesh.isMesh && (mesh.geometry.morphAttributes.position?.length ?? 0) > 0) headMesh = mesh;
    });
  }
  if (!headMesh) return null;
  const eyes: THREE.Mesh[] = [];
  const leftEye = meshOf('eyeLeft');
  const rightEye = meshOf('eyeRight');
  if (leftEye) eyes.push(leftEye);
  if (rightEye) eyes.push(rightEye);
  const teethMesh = meshOf('teeth');
  const ordered: THREE.Mesh[] = [headMesh, ...eyes, ...(teethMesh ? [teethMesh] : [])];
  const morphSource = headMesh.geometry.morphAttributes.position?.length ?? 0;
  const prepared = ordered.map((mesh) => {
    const geometry = dequantize(mesh.geometry.clone());
    geometry.applyMatrix4(mesh.matrixWorld);
    return { mesh, geometry };
  });
  const headEntry = prepared[0]!;
  const eyeEntries = prepared.slice(1, 1 + eyes.length);
  const teethEntry = teethMesh ? prepared[prepared.length - 1]! : null;
  // Normalise around the eye midpoint so the face fits the character rig.
  const eyeCenters = eyeEntries.map((entry) => {
    entry.geometry.computeBoundingBox();
    return entry.geometry.boundingBox!.getCenter(new THREE.Vector3());
  });
  let eyeDistance = 0.063;
  let eyeMid = new THREE.Vector3();
  if (eyeCenters.length >= 2) {
    eyeDistance = eyeCenters[0]!.distanceTo(eyeCenters[1]!);
    eyeMid = eyeCenters[0]!.clone().add(eyeCenters[1]!).multiplyScalar(0.5);
  } else {
    headEntry.geometry.computeBoundingBox();
    eyeMid = headEntry.geometry.boundingBox!.getCenter(new THREE.Vector3());
  }
  const scale = 0.063 / Math.max(0.0001, eyeDistance);
  const normalize = new THREE.Matrix4()
    .makeScale(scale, scale, scale)
    .multiply(new THREE.Matrix4().makeTranslation(-eyeMid.x, -eyeMid.y, -eyeMid.z));
  for (const entry of prepared) entry.geometry.applyMatrix4(normalize);
  for (const entry of prepared) entry.geometry.computeBoundingBox();
  const bounds = {
    min: headEntry.geometry.boundingBox!.min.clone(),
    max: headEntry.geometry.boundingBox!.max.clone(),
  };
  const material = (headMesh.material as THREE.MeshStandardMaterial);
  const texture = material.map ?? null;
  if (texture) {
    texture.colorSpace = THREE.SRGBColorSpace;
  }
  const morphNames: string[] = [];
  const dictionary = headMesh.morphTargetDictionary;
  if (dictionary) {
    for (const [name, index] of Object.entries(dictionary)) morphNames[index] = name;
  }
  for (let i = 0; i < morphSource; i++) if (!morphNames[i]) morphNames[i] = String(i);
  const normalizedEyeCenters = eyeEntries.map((entry) => entry.geometry.boundingBox!.getCenter(new THREE.Vector3()));
  const eyeRadius = eyeEntries.length
    ? Math.min(0.016, Math.max(0.009, eyeEntries.reduce((sum, entry) => {
      const size = entry.geometry.boundingBox!.getSize(new THREE.Vector3());
      return sum + Math.min(size.x, size.y, size.z) * 0.5;
    }, 0) / eyeEntries.length))
    : 0.0125;
  return {
    headGeometry: headEntry.geometry,
    eyeGeometries: eyeEntries.map((entry) => entry.geometry),
    teethGeometry: teethEntry ? teethEntry.geometry : null,
    texture,
    textureLuma: 0.5,
    morphNames,
    bounds,
    eyeDistance: 0.063,
    eyeCenters: normalizedEyeCenters,
    eyeRadius,
    eyeOffset: new THREE.Vector3(0, 0, 0),
  };
}

function computeTextureLuma(renderer: THREE.WebGLRenderer, texture: THREE.Texture): number {
  let target: THREE.WebGLRenderTarget | null = null;
  let geometry: THREE.BufferGeometry | null = null;
  let material: THREE.MeshBasicMaterial | null = null;
  try {
    target = new THREE.WebGLRenderTarget(32, 32, { depthBuffer: false, stencilBuffer: false });
    const scene = new THREE.Scene();
    const camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
    geometry = new THREE.PlaneGeometry(2, 2);
    material = new THREE.MeshBasicMaterial({ map: texture, toneMapped: false });
    scene.add(new THREE.Mesh(geometry, material));
    const previousTarget = renderer.getRenderTarget();
    renderer.setRenderTarget(target);
    renderer.render(scene, camera);
    const pixels = new Uint8Array(32 * 32 * 4);
    renderer.readRenderTargetPixels(target, 0, 0, 32, 32, pixels);
    renderer.setRenderTarget(previousTarget);
    // The atlas contains unused black regions and eye/teeth/mouth interiors, so a plain
    // average is far too dark. Use the interquartile mean of the skin pixels instead so
    // the calibrated mid-tone matches the character's body skin colour.
    const lumas: number[] = [];
    for (let i = 0; i < pixels.length; i += 4) {
      const luma = (0.2126 * (pixels[i] ?? 0) + 0.7152 * (pixels[i + 1] ?? 0) + 0.0722 * (pixels[i + 2] ?? 0)) / 255;
      if (luma > 0.12) lumas.push(luma);
    }
    if (!lumas.length) return 0.45;
    lumas.sort((a, b) => a - b);
    const from = Math.floor(lumas.length * 0.25);
    const to = Math.max(from + 1, Math.floor(lumas.length * 0.75));
    let sum = 0;
    for (let i = from; i < to; i++) sum += lumas[i]!;
    return Math.min(0.85, Math.max(0.1, sum / (to - from)));
  } catch {
    return 0.45;
  } finally {
    geometry?.dispose();
    material?.dispose();
    target?.dispose();
  }
}

export function loadFaceTemplate(renderer?: THREE.WebGLRenderer): Promise<FaceTemplate | null> {
  if (template) return Promise.resolve(template);
  if (loading) return loading;
  if (typeof document === 'undefined') return Promise.resolve(null);
  const base = typeof import.meta !== 'undefined' && import.meta.env ? import.meta.env.BASE_URL : './';
  loading = new Promise((resolve) => {
    try {
      const loader = new GLTFLoader();
      loader.setMeshoptDecoder(MeshoptDecoder);
      if (renderer) {
        try {
          const ktx2 = new KTX2Loader();
          ktx2.setTranscoderPath(`${base}basis/`);
          ktx2.detectSupport(renderer);
          loader.setKTX2Loader(ktx2);
        } catch {
          // If KTX2 support cannot be detected the texture stays compressed and is skipped.
        }
      }
      loader.load(
        `${base}models/facecap.glb`,
        (gltf) => {
          try {
            const found = findTemplate(gltf);
            if (found && found.texture && renderer instanceof THREE.WebGLRenderer) {
              found.textureLuma = computeTextureLuma(renderer, found.texture);
            }
            template = found;
          } catch {
            template = null;
          }
          resolve(template);
        },
        undefined,
        () => {
          template = null;
          resolve(null);
        },
      );
    } catch {
      template = null;
      resolve(null);
    }
  });
  return loading;
}
