import * as THREE from 'three';
import { CSM } from 'three/addons/csm/CSM.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { GTAOPass } from 'three/addons/postprocessing/GTAOPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

/** Shared animation clock for shader hooks (wind sway, banners, foliage). */
export const fxTime = { value: 0 };

/**
 * Mobile / low-power rendering profile. True on phones and tablets (or with ?lowpower=1):
 * lighter shadow/cloud shaders, smaller render targets, fewer particles and no extra
 * GTAO / bloom / refraction scene passes, so the WebView stays responsive on mobile GPUs.
 */
export const lowPowerRendering = (() => {
  if (typeof navigator === 'undefined') return false;
  try {
    if (typeof window !== 'undefined') {
      const params = new URLSearchParams(window.location.search);
      if (params.get('lowpower') === '1') return true;
      if (params.get('lowpower') === '0') return false;
    }
    const ua = navigator.userAgent || '';
    if (/Android|iPhone|iPad|iPod|Mobile/i.test(ua)) return true;
    const coarse = typeof window !== 'undefined' && typeof window.matchMedia === 'function' && window.matchMedia('(pointer: coarse)').matches;
    const screenMin = typeof window !== 'undefined' && window.screen ? Math.min(window.screen.width || 9999, window.screen.height || 9999) : 9999;
    return coarse && screenMin <= 1024;
  } catch {
    return false;
  }
})();

// ---------------------------------------------------------------------------
// PCSS soft shadows (contact-hardening percentage-closer soft shadows)
//
// Three's directional shadow lookup is patched once at module load so every
// shadowed material (including the CSM cascade shaders) uses a blocker search
// to estimate penumbra width, then filters with a Vogel-disk kernel. Contact
// shadows stay crisp while shadows soften with distance.
// ---------------------------------------------------------------------------

let pcssInstalled = false;

export function installSoftShadows(): void {
  if (pcssInstalled) return;
  pcssInstalled = true;
  const chunks = THREE.ShaderChunk as unknown as Record<string, string>;
  const source = chunks.shadowmap_pars_fragment;
  if (!source) return;
  const pcfStart = source.indexOf('#if defined( SHADOWMAP_TYPE_PCF )');
  const vsmStart = source.indexOf('#elif defined( SHADOWMAP_TYPE_VSM )', pcfStart);
  if (pcfStart < 0 || vsmStart < 0) return;
  const replacement = `#if defined( SHADOWMAP_TYPE_PCF ) || defined( SHADOWMAP_TYPE_PCF_SOFT )

			shadow = fxPCSS( shadowMap, shadowMapSize, shadowRadius, shadowCoord.xy, shadowCoord.z );

		`;
  let patched = source.slice(0, pcfStart) + replacement + source.slice(vsmStart);
  const blockerTaps = lowPowerRendering ? 5 : 12;
  const filterTaps = lowPowerRendering ? 8 : 16;
  const helper = `float fxPCSS( sampler2D shadowMap, vec2 shadowMapSize, float shadowRadius, vec2 uv, float receiverDepth ) {
		vec2 texel = 1.0 / shadowMapSize;
		float rotation = 6.2831853 * fract( sin( dot( gl_FragCoord.xy, vec2( 12.9898, 78.233 ) ) ) * 43758.5453 );
		float cosR = cos( rotation );
		float sinR = sin( rotation );
		mat2 rot = mat2( cosR, -sinR, sinR, cosR );
		float searchRadius = clamp( shadowRadius * 2.4, 2.0, ${lowPowerRendering ? '7.0' : '10.0'} );
		float blockers = 0.0;
		float blockerSum = 0.0;
		for ( int i = 0; i < ${blockerTaps}; i ++ ) {
			float fi = float( i ) + 0.5;
			float radius = sqrt( fi / ${blockerTaps}.0 );
			float angle = fi * 2.39996323;
			vec2 offset = rot * ( vec2( cos( angle ), sin( angle ) ) * radius ) * searchRadius * texel;
			float depth = unpackRGBAToDepth( texture2D( shadowMap, uv + offset ) );
			if ( depth < receiverDepth - 0.003 ) {
				blockers += 1.0;
				blockerSum += depth;
			}
		}
		if ( blockers < 0.5 ) return 1.0;
		float blockerDepth = blockerSum / blockers;
		float penumbra = clamp( ( receiverDepth - blockerDepth - 0.002 ) * 28.0, 0.0, 1.0 );
		float shadow = 1.0;
		if ( penumbra < 0.03 ) {
			shadow = texture2DCompare( shadowMap, uv, receiverDepth );
		} else {
			float filterRadius = mix( 1.25, 1.0 + shadowRadius * 2.2, penumbra );
			float taps = ${filterTaps}.0;
			shadow = 0.0;
			for ( int i = 0; i < ${filterTaps}; i ++ ) {
				float fi = float( i ) + 0.5;
				float radius = sqrt( fi / taps ) * filterRadius;
				float angle = fi * 2.39996323;
				vec2 offset = rot * ( vec2( cos( angle ), sin( angle ) ) * radius ) * texel;
				shadow += texture2DCompare( shadowMap, uv + offset, receiverDepth );
			}
			shadow /= taps;
		}
		return shadow;
	}

	float getShadow( sampler2D shadowMap`;
  const getShadowAt = patched.indexOf('float getShadow( sampler2D shadowMap');
  if (getShadowAt >= 0) {
    patched = patched.slice(0, getShadowAt) + helper + patched.slice(getShadowAt + 'float getShadow( sampler2D shadowMap'.length);
  }
  chunks.shadowmap_pars_fragment = patched;
}

installSoftShadows();

// ---------------------------------------------------------------------------
// Material hook pipeline
//
// Three.js lets a material own a single onBeforeCompile callback, while several
// runway features need to patch the same shader (clearcoat flakes, parallax
// occlusion, planar reflections, crowd animation, face skin matching, cascaded
// shadows...). This pipeline keeps the original callback as the base and runs
// every registered hook in order, with a cache key that names all of them.
// ---------------------------------------------------------------------------

type ShaderLike = {
  uniforms: Record<string, THREE.IUniform>;
  vertexShader: string;
  fragmentShader: string;
};

type HookRun = (shader: ShaderLike, renderer: THREE.WebGLRenderer) => void;
type BaseRun = (this: THREE.Material, shader: ShaderLike, renderer: THREE.WebGLRenderer) => void;

interface HookPart {
  key: string;
  run: HookRun;
}

interface CompositeRecord {
  base?: BaseRun;
  baseKey: string;
  parts: HookPart[];
}

const composites = new WeakMap<THREE.Material, CompositeRecord>();

function installComposite(material: THREE.Material, record: CompositeRecord): void {
  const composite = function (this: THREE.Material, shader: ShaderLike, renderer: THREE.WebGLRenderer): void {
    if (record.base) record.base.call(material, shader, renderer);
    for (const part of record.parts) part.run.call(material, shader, renderer);
  };
  material.onBeforeCompile = composite as unknown as THREE.Material['onBeforeCompile'];
  material.customProgramCacheKey = () => `${record.baseKey}|${record.parts.map((part) => part.key).join(',')}`;
}

function ensureComposite(material: THREE.Material): CompositeRecord {
  const existing = composites.get(material);
  if (existing) return existing;
  const current = material.onBeforeCompile;
  const prototypeHook = THREE.Material.prototype.onBeforeCompile;
  const hasBase = typeof current === 'function' && current !== prototypeHook;
  const cacheKeyFn = material.customProgramCacheKey;
  const hasCustomKey = typeof cacheKeyFn === 'function' && cacheKeyFn !== THREE.Material.prototype.customProgramCacheKey;
  let baseKey = '';
  if (hasCustomKey) {
    try {
      baseKey = String(cacheKeyFn.call(material));
    } catch {
      baseKey = 'custom';
    }
  }
  const record: CompositeRecord = {
    base: hasBase ? (current.bind(material) as BaseRun) : undefined,
    baseKey,
    parts: [],
  };
  composites.set(material, record);
  installComposite(material, record);
  return record;
}

export function addShaderHook(material: THREE.Material, key: string, run: HookRun): void {
  const record = ensureComposite(material);
  record.parts.push({ key, run });
  installComposite(material, record);
  material.needsUpdate = true;
}

const nonCSMClones = new WeakMap<THREE.Material, THREE.Material>();

/** Clone a material for the standalone thumbnail renderer, dropping CSM defines/hooks. */
export function getNonCSMClone(material: THREE.Material): THREE.Material {
  const cached = nonCSMClones.get(material);
  if (cached) return cached;
  const clone = material.clone();
  const record = composites.get(material);
  if (record) {
    const kept = record.parts.filter((part) => !part.key.startsWith('csm-'));
    const cloneRecord: CompositeRecord = {
      base: record.base ? (shader, renderer) => record.base!.call(clone, shader, renderer) : undefined,
      baseKey: record.baseKey,
      parts: kept.map((part) => ({ key: part.key, run: part.run })),
    };
    composites.set(clone, cloneRecord);
    installComposite(clone, cloneRecord);
  }
  clone.needsUpdate = true;
  nonCSMClones.set(material, clone);
  return clone;
}

// ---------------------------------------------------------------------------
// Cascaded shadow maps
// ---------------------------------------------------------------------------

export interface CascadedShadowsOptions {
  camera: THREE.PerspectiveCamera;
  parent: THREE.Object3D;
  cascades?: number;
  maxFar?: number;
  shadowMapSize?: number;
  lightDirection?: THREE.Vector3 | [number, number, number];
  lightIntensity?: number;
}

export class CascadedShadows {
  readonly csm: CSM;
  private readonly camera: THREE.PerspectiveCamera;
  private readonly enabledMaterials = new Set<THREE.Material>();
  private readonly lastProjection = new Float32Array(16);

  constructor(options: CascadedShadowsOptions) {
    this.camera = options.camera;
    const dirInput = options.lightDirection ?? new THREE.Vector3(0.5, -0.8, -0.5);
    const direction = Array.isArray(dirInput) ? new THREE.Vector3(...dirInput) : dirInput.clone();
    this.csm = new CSM({
      camera: options.camera,
      parent: options.parent,
      cascades: options.cascades ?? 3,
      maxFar: options.maxFar ?? 28,
      mode: 'practical',
      shadowMapSize: options.shadowMapSize ?? 1024,
      lightDirection: direction.normalize(),
      lightIntensity: options.lightIntensity ?? 2.9,
      lightNear: 0.4,
      lightFar: 44,
      lightMargin: 12,
    });
    // Fade between cascades so the shadow hand-off is invisible while a model walks the runway.
    this.csm.fade = true;
    for (const light of this.csm.lights) {
      light.shadow.bias = -0.00035;
      light.shadow.normalBias = 0.022;
      light.shadow.radius = 2;
    }
    this.camera.updateProjectionMatrix();
    this.csm.updateFrustums();
    this.lastProjection.set(this.camera.projectionMatrix.elements);
  }

  setLight(color: THREE.Color, intensity: number, position: [number, number, number]): void {
    // CSM expects the direction the light travels (from fixture toward the scene).
    this.csm.lightDirection.set(-position[0], -position[1], -position[2]).normalize();
    this.csm.lightIntensity = intensity;
    for (const light of this.csm.lights) {
      light.color.copy(color);
      light.intensity = intensity;
    }
  }

  enable(material: THREE.Material): void {
    if (!(material instanceof THREE.MeshStandardMaterial)) return;
    if (material.userData && (material.userData as { noCascadedShadows?: boolean }).noCascadedShadows) return;
    if (this.enabledMaterials.has(material)) return;
    const record = ensureComposite(material);
    this.csm.setupMaterial(material);
    const csmHandler = material.onBeforeCompile as unknown as (shader: ShaderLike, renderer: THREE.WebGLRenderer) => void;
    record.parts.unshift({
      key: `csm-${this.csm.cascades}-${this.csm.fade ? 'f' : 's'}`,
      run: (shader, renderer) => csmHandler.call(material, shader, renderer),
    });
    installComposite(material, record);
    this.enabledMaterials.add(material);
    material.needsUpdate = true;
  }

  applyTo(root: THREE.Object3D): void {
    root.traverse((object) => {
      const mesh = object as THREE.Mesh;
      if (!mesh.isMesh) return;
      const material = mesh.material;
      if (Array.isArray(material)) {
        for (const entry of material) if (entry) this.enable(entry);
      } else if (material) {
        this.enable(material);
      }
    });
  }

  setShadowQuality(enabled: boolean, size: number): void {
    this.csm.shadowMapSize = size;
    for (const light of this.csm.lights) {
      light.castShadow = enabled;
      if (light.shadow.mapSize.x !== size) {
        light.shadow.mapSize.set(size, size);
        light.shadow.map?.dispose();
        (light.shadow as unknown as { map: THREE.WebGLRenderTarget | null }).map = null;
      }
    }
  }

  /** Refresh cascade frustums when the camera lens changes, then move cascade lights. */
  sync(): void {
    const elements = this.camera.projectionMatrix.elements;
    let changed = false;
    for (let i = 0; i < 16; i++) {
      if (elements[i] !== this.lastProjection[i]) {
        changed = true;
        break;
      }
    }
    if (changed) {
      this.lastProjection.set(elements);
      this.csm.updateFrustums();
    }
    this.camera.updateMatrixWorld();
    this.csm.update();
  }

  dispose(): void {
    for (const material of this.enabledMaterials) {
      const record = composites.get(material);
      if (record) {
        record.parts = record.parts.filter((part) => !part.key.startsWith('csm-'));
        installComposite(material, record);
      }
      const defines = (material as unknown as { defines?: Record<string, unknown> }).defines;
      if (defines) {
        delete defines.USE_CSM;
        delete defines.CSM_CASCADES;
        delete defines.CSM_FADE;
      }
      material.needsUpdate = true;
    }
    this.enabledMaterials.clear();
    this.csm.shaders.clear();
    for (const light of this.csm.lights) {
      light.shadow.map?.dispose();
      (light.shadow as unknown as { map: THREE.WebGLRenderTarget | null }).map = null;
    }
    this.csm.remove();
  }
}

// ---------------------------------------------------------------------------
// Shared shader helpers
// ---------------------------------------------------------------------------

function ensureWorldVaryings(shader: ShaderLike): void {
  if (shader.vertexShader.includes('vFxWorldPos')) return;
  shader.vertexShader = shader.vertexShader
    .replace(
      '#include <common>',
      `#include <common>
varying vec3 vFxWorldPos;
varying vec3 vFxWorldNormal;`,
    )
    .replace(
      '#include <beginnormal_vertex>',
      `#include <beginnormal_vertex>
#ifdef USE_INSTANCING
  vFxWorldNormal = normalize( mat3( modelMatrix ) * mat3( instanceMatrix ) * objectNormal );
#else
  vFxWorldNormal = normalize( mat3( modelMatrix ) * objectNormal );
#endif`,
    )
    .replace(
      '#include <project_vertex>',
      `#include <project_vertex>
vec4 fxWorldPosition = vec4( transformed, 1.0 );
#ifdef USE_INSTANCING
  fxWorldPosition = instanceMatrix * fxWorldPosition;
#endif
fxWorldPosition = modelMatrix * fxWorldPosition;
vFxWorldPos = fxWorldPosition.xyz;`,
    );
  shader.fragmentShader = shader.fragmentShader.replace(
    '#include <common>',
    `#include <common>
varying vec3 vFxWorldPos;
varying vec3 vFxWorldNormal;`,
  );
}

// ---------------------------------------------------------------------------
// Photoscanned texture loading
// ---------------------------------------------------------------------------

export interface PhotoscannedSet {
  name: string;
  map: THREE.Texture | null;
  normalMap: THREE.Texture | null;
  roughnessMap: THREE.Texture | null;
  heightMap: THREE.Texture | null;
  dispose(): void;
}

export async function loadPhotoscannedSet(assetBase: string, name: string, anisotropy: number): Promise<PhotoscannedSet> {
  const loader = new THREE.TextureLoader();
  const loaded: THREE.Texture[] = [];
  const load = async (suffix: string, srgb: boolean): Promise<THREE.Texture | null> => {
    try {
      const texture = await loader.loadAsync(`${assetBase}textures/${name}_${suffix}.jpg`);
      texture.wrapS = THREE.RepeatWrapping;
      texture.wrapT = THREE.RepeatWrapping;
      texture.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
      texture.anisotropy = anisotropy;
      texture.needsUpdate = true;
      loaded.push(texture);
      return texture;
    } catch (error) {
      console.warn(`Could not load photoscanned texture ${name}_${suffix}.jpg`, error);
      return null;
    }
  };
  const [map, normalMap, roughnessMap, heightMap] = await Promise.all([
    load('diff', true),
    load('nor_gl', false),
    load('rough', false),
    load('disp', false),
  ]);
  return {
    name,
    map,
    normalMap,
    roughnessMap,
    heightMap,
    dispose() {
      for (const texture of loaded) texture.dispose();
      loaded.length = 0;
    },
  };
}

export function tileSource(source: THREE.Texture | null, repeatX: number, repeatY: number, offsetX = 0, offsetY = 0): THREE.Texture | null {
  if (!source) return null;
  const copy = source.clone();
  copy.wrapS = THREE.RepeatWrapping;
  copy.wrapT = THREE.RepeatWrapping;
  copy.repeat.set(repeatX, repeatY);
  copy.offset.set(offsetX, offsetY);
  copy.colorSpace = source.colorSpace;
  copy.anisotropy = source.anisotropy;
  copy.needsUpdate = true;
  return copy;
}

// ---------------------------------------------------------------------------
// Clearcoat flake shader (polished resin / terrazzo sparkle)
// ---------------------------------------------------------------------------

export interface FlakeOptions {
  scale?: number;
  strength?: number;
  sparkle?: number;
  tint?: THREE.ColorRepresentation;
  lightDirection?: [number, number, number];
}

export function addClearcoatFlakes(material: THREE.Material, options: FlakeOptions = {}): void {
  const light = options.lightDirection ?? [-0.35, 0.8, 0.45];
  const lightLength = Math.hypot(light[0], light[1], light[2]) || 1;
  const uniforms = {
    uFxFlakeScale: { value: options.scale ?? 96 },
    uFxFlakeStrength: { value: options.strength ?? 0.34 },
    uFxFlakeSparkle: { value: options.sparkle ?? 0.9 },
    uFxFlakeTint: { value: new THREE.Color(options.tint ?? '#ffe7c2') },
    uFxFlakeLight: { value: new THREE.Vector3(light[0] / lightLength, light[1] / lightLength, light[2] / lightLength) },
  };
  addShaderHook(material, 'fx-clearcoat-flakes', (shader) => {
    ensureWorldVaryings(shader);
    Object.assign(shader.uniforms, uniforms);
    if (shader.fragmentShader.includes('uFxFlakeScale')) return;
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
uniform float uFxFlakeScale;
uniform float uFxFlakeStrength;
uniform float uFxFlakeSparkle;
uniform vec3 uFxFlakeTint;
uniform vec3 uFxFlakeLight;
float fxFlakeCell( vec2 p ) { return fract( sin( dot( p, vec2( 127.1, 311.7 ) ) ) * 43758.5453123 ); }
vec3 fxFlakeNormal( vec2 p ) {
  vec3 r = vec3(
    fract( sin( dot( p, vec2( 12.9898, 78.233 ) ) ) * 43758.5453 ),
    fract( sin( dot( p, vec2( 39.346, 11.135 ) ) ) * 24634.6345 ),
    fract( sin( dot( p, vec2( 73.156, 52.235 ) ) ) * 39875.275 )
  );
  return normalize( vec3( r.x - 0.5, r.y - 0.5, 0.55 + r.z * 0.5 ) );
}`,
      )
      .replace(
        '#include <clearcoat_normal_fragment_maps>',
        `#include <clearcoat_normal_fragment_maps>
vec2 fxFlakeCoord = floor( vFxWorldPos.xz * uFxFlakeScale );
vec3 fxFlakeAxis = fxFlakeNormal( fxFlakeCoord + 3.7 ) - vec3( 0.0, 0.0, 1.0 );
clearcoatNormal = normalize( clearcoatNormal + fxFlakeAxis * uFxFlakeStrength * 1.8 );`,
      )
      .replace(
        '#include <opaque_fragment>',
        `{
  vec3 fxFlakeView = normalize( cameraPosition - vFxWorldPos );
  vec3 fxFlakeWorldN = normalize( vFxWorldNormal + fxFlakeAxis * 0.35 );
  float fxFlakeTone = fxFlakeCell( fxFlakeCoord + 11.3 );
  float fxFlakeGlint = pow( max( dot( reflect( -fxFlakeView, fxFlakeWorldN ), uFxFlakeLight ), 0.0 ), 22.0 );
  float fxFlakeMask = smoothstep( 0.78, 0.98, fxFlakeTone );
  outgoingLight += uFxFlakeTint * fxFlakeGlint * fxFlakeMask * uFxFlakeSparkle * 1.6;
}
#include <opaque_fragment>`,
      );
  });
}

// ---------------------------------------------------------------------------
// Parallax occlusion mapping (steep parallax + tangent-space normal mapping)
// ---------------------------------------------------------------------------

export interface ParallaxOptions {
  heightMap: THREE.Texture;
  scale?: number;
  steps?: number;
}

export function addParallaxOcclusion(material: THREE.Material, options: ParallaxOptions): void {
  const uniforms = {
    uFxPomMap: { value: options.heightMap },
    uFxPomScale: { value: options.scale ?? 0.03 },
    uFxPomSteps: { value: options.steps ?? 8 },
  };
  addShaderHook(material, 'fx-pom', (shader) => {
    Object.assign(shader.uniforms, uniforms);
    if (shader.fragmentShader.includes('uFxPomScale')) return;
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
varying vec3 vFxPomNormal;`,
      )
      .replace(
        '#include <beginnormal_vertex>',
        `#include <beginnormal_vertex>
vFxPomNormal = normalize( normalMatrix * objectNormal );`,
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
uniform sampler2D uFxPomMap;
uniform float uFxPomScale;
uniform int uFxPomSteps;
varying vec3 vFxPomNormal;
vec2 fxPomUv( vec2 uv ) {
  vec3 vn = normalize( vFxPomNormal );
  vec3 dp1 = dFdx( vViewPosition );
  vec3 dp2 = dFdy( vViewPosition );
  vec2 duv1 = dFdx( uv );
  vec2 duv2 = dFdy( uv );
  vec3 dp2perp = cross( dp2, vn );
  vec3 dp1perp = cross( vn, dp1 );
  vec3 T = dp2perp * duv1.x + dp1perp * duv2.x;
  vec3 B = dp2perp * duv1.y + dp1perp * duv2.y;
  float invmax = inversesqrt( max( dot( T, T ), dot( B, B ) ) );
  mat3 pomTbn = mat3( T * invmax, B * invmax, vn );
  vec3 viewDir = normalize( transpose( pomTbn ) * normalize( vViewPosition ) );
  const int MAX_POM_STEPS = 12;
  int steps = min( max( uFxPomSteps, 1 ), MAX_POM_STEPS );
  float layerDepth = 1.0 / float( steps );
  vec2 stepDir = ( viewDir.xy / max( abs( viewDir.z ), 0.3 ) ) * uFxPomScale / float( steps );
  vec2 p = uv;
  float currentDepth = 0.0;
  float mapDepth = 1.0 - texture2D( uFxPomMap, p ).r;
  for ( int i = 0; i < MAX_POM_STEPS; i ++ ) {
    if ( i >= steps || currentDepth >= mapDepth ) break;
    p -= stepDir;
    mapDepth = 1.0 - texture2D( uFxPomMap, p ).r;
    currentDepth += layerDepth;
  }
  vec2 prevP = p + stepDir;
  float prevDepth = max( currentDepth - layerDepth, 0.0 );
  float prevMap = 1.0 - texture2D( uFxPomMap, prevP ).r;
  float after = mapDepth - currentDepth;
  float before = max( prevMap - prevDepth, 0.0 );
  float blend = ( after + before > 0.0001 ) ? clamp( after / ( after + before ), 0.0, 1.0 ) : 0.0;
  return mix( p, prevP, blend );
}`,
      )
      .replace(
        '#include <map_fragment>',
        `vec2 fxPomSampleUv = fxPomUv( vMapUv );
#ifdef USE_MAP
  vec4 sampledDiffuseColor = texture2D( map, fxPomSampleUv );
  #ifdef DECODE_VIDEO_TEXTURE
    sampledDiffuseColor = sRGBTransferEOTF( sampledDiffuseColor );
  #endif
  diffuseColor *= sampledDiffuseColor;
#endif`,
      )
      .replace(
        '#include <roughnessmap_fragment>',
        `float roughnessFactor = roughness;
#ifdef USE_ROUGHNESSMAP
  vec4 texelRoughness = texture2D( roughnessMap, fxPomSampleUv );
  roughnessFactor *= texelRoughness.g;
#endif`,
      )
      .replace(
        '#include <metalnessmap_fragment>',
        `float metalnessFactor = metalness;
#ifdef USE_METALNESSMAP
  vec4 texelMetalness = texture2D( metalnessMap, fxPomSampleUv );
  metalnessFactor *= texelMetalness.b;
#endif`,
      )
      .replace(
        '#include <normal_fragment_maps>',
        `#ifdef USE_NORMALMAP_OBJECTSPACE
  normal = texture2D( normalMap, fxPomSampleUv ).xyz * 2.0 - 1.0;
  #ifdef FLIP_SIDED
    normal = - normal;
  #endif
  #ifdef DOUBLE_SIDED
    normal = normal * faceDirection;
  #endif
  normal = normalize( normalMatrix * normal );
#elif defined( USE_NORMALMAP_TANGENTSPACE )
  vec3 mapN = texture2D( normalMap, fxPomSampleUv ).xyz * 2.0 - 1.0;
  mapN.xy *= normalScale;
  normal = normalize( tbn * mapN );
#elif defined( USE_BUMPMAP )
  normal = perturbNormalArb( - vViewPosition, normal, dHdxy_fwd(), faceDirection );
#endif`,
      );
  });
}

// ---------------------------------------------------------------------------
// Planar dynamic reflection (samples the Reflector render target)
// ---------------------------------------------------------------------------

export interface PlanarReflectionOptions {
  texture: THREE.Texture;
  matrix: THREE.Matrix4;
  strength?: number;
  tint?: THREE.ColorRepresentation;
}

export function addPlanarReflection(material: THREE.Material, options: PlanarReflectionOptions): void {
  const uniforms = {
    uFxReflectionMap: { value: options.texture },
    uFxReflectionMatrix: { value: options.matrix },
    uFxReflectionStrength: { value: options.strength ?? 0.72 },
    uFxReflectionTint: { value: new THREE.Color(options.tint ?? '#ffffff') },
  };
  addShaderHook(material, 'fx-planar-reflection', (shader) => {
    ensureWorldVaryings(shader);
    Object.assign(shader.uniforms, uniforms);
    if (shader.fragmentShader.includes('uFxReflectionStrength')) return;
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
uniform sampler2D uFxReflectionMap;
uniform mat4 uFxReflectionMatrix;
uniform float uFxReflectionStrength;
uniform vec3 uFxReflectionTint;`,
      )
      .replace(
        '#include <opaque_fragment>',
        `{
  vec4 fxReflectCoord = uFxReflectionMatrix * vec4( vFxWorldPos, 1.0 );
  vec2 fxReflectUv = fxReflectCoord.xy / max( fxReflectCoord.w, 0.0001 );
  vec3 fxReflectView = normalize( cameraPosition - vFxWorldPos );
  vec3 fxReflectNormal = normalize( vFxWorldNormal );
  float fxReflectFresnel = pow( 1.0 - clamp( dot( fxReflectView, fxReflectNormal ), 0.0, 1.0 ), 2.0 );
  float fxReflectAmount = mix( 0.11, 1.0, fxReflectFresnel ) * uFxReflectionStrength;
  vec3 fxReflected = texture2D( uFxReflectionMap, clamp( fxReflectUv, vec2( 0.002 ), vec2( 0.998 ) ) ).rgb;
  outgoingLight = mix( outgoingLight, fxReflected * uFxReflectionTint + outgoingLight * 0.18, fxReflectAmount );
}
#include <opaque_fragment>`,
      );
  });
}

// ---------------------------------------------------------------------------
// Ripple simulation (CPU heightfield -> RGBA8 normal/height texture)
// ---------------------------------------------------------------------------

interface PendingDrop {
  x: number;
  y: number;
  radius: number;
  strength: number;
}

export class RippleSimulation {
  readonly width: number;
  readonly height: number;
  readonly texture: THREE.DataTexture;
  readonly texel: THREE.Vector2;
  private current: Float32Array;
  private previous: Float32Array;
  private next: Float32Array;
  private readonly data: Uint8Array;
  private pending: PendingDrop[] = [];
  private accumulator = 0;
  private ambientTimer = 0;
  private readonly weightX: number;
  private readonly weightY: number;
  private dirty = true;

  constructor(width = 64, height = 320) {
    this.width = width;
    this.height = height;
    const count = width * height;
    this.current = new Float32Array(count);
    this.previous = new Float32Array(count);
    this.next = new Float32Array(count);
    this.data = new Uint8Array(count * 4);
    for (let i = 0; i < count; i++) {
      this.data[i * 4] = 128;
      this.data[i * 4 + 1] = 128;
      this.data[i * 4 + 2] = 128;
      this.data[i * 4 + 3] = 255;
    }
    // Rills are long and narrow, so cells are not square; compensate the laplacian weights
    // to keep wavefronts circular in world space.
    const cellX = 0.78 / width;
    const cellY = 13.6 / height;
    const ratio = cellX / cellY;
    this.weightX = 1;
    this.weightY = ratio * ratio;
    this.texel = new THREE.Vector2(1 / width, 1 / height);
    this.texture = new THREE.DataTexture(this.data, width, height, THREE.RGBAFormat, THREE.UnsignedByteType);
    this.texture.minFilter = THREE.LinearFilter;
    this.texture.magFilter = THREE.LinearFilter;
    this.texture.wrapS = THREE.ClampToEdgeWrapping;
    this.texture.wrapT = THREE.ClampToEdgeWrapping;
    this.texture.colorSpace = THREE.NoColorSpace;
    this.texture.needsUpdate = true;
  }

  drop(u: number, v: number, strength = 0.85, radius = 2.6): void {
    if (!Number.isFinite(u) || !Number.isFinite(v)) return;
    this.pending.push({
      x: Math.max(2, Math.min(this.width - 3, u * (this.width - 1))),
      y: Math.max(2, Math.min(this.height - 3, v * (this.height - 1))),
      radius,
      strength,
    });
    if (this.pending.length > 24) this.pending.shift();
  }

  reset(): void {
    this.current.fill(0);
    this.previous.fill(0);
    this.next.fill(0);
    this.pending.length = 0;
    this.accumulator = 0;
    this.ambientTimer = 0;
    this.dirty = true;
  }

  private applyDrops(): void {
    for (const drop of this.pending) {
      const radius = drop.radius;
      const extent = Math.ceil(radius * 2.4);
      const minX = Math.max(1, Math.floor(drop.x - extent));
      const maxX = Math.min(this.width - 2, Math.ceil(drop.x + extent));
      const minY = Math.max(1, Math.floor(drop.y - extent));
      const maxY = Math.min(this.height - 2, Math.ceil(drop.y + extent));
      const falloff = 1 / (2 * radius * radius);
      for (let y = minY; y <= maxY; y++) {
        for (let x = minX; x <= maxX; x++) {
          const dx = x - drop.x;
          const dy = y - drop.y;
          const value = Math.exp(-(dx * dx + dy * dy) * falloff) * drop.strength;
          const index = y * this.width + x;
          this.current[index] += value;
          this.previous[index] += value * 0.35;
        }
      }
    }
    this.pending.length = 0;
  }

  private step(): void {
    const { width, height, current, previous, next, weightX, weightY } = this;
    const damping = 0.986;
    const speed = 0.3;
    for (let y = 1; y < height - 1; y++) {
      const row = y * width;
      for (let x = 1; x < width - 1; x++) {
        const i = row + x;
        const c = current[i]!;
        const lap =
          (current[i - 1]! + current[i + 1]! - 2 * c) * weightX +
          (current[i - width]! + current[i + width]! - 2 * c) * weightY;
        next[i] = (2 * c - previous[i]! + speed * lap) * damping;
      }
    }
    // Absorbing edge so ripples fade instead of reflecting back from the pool walls.
    for (let x = 0; x < width; x++) {
      next[x] = 0;
      next[(height - 1) * width + x] = 0;
    }
    for (let y = 0; y < height; y++) {
      next[y * width] = 0;
      next[y * width + width - 1] = 0;
    }
    this.previous.set(current);
    this.current.set(next);
  }

  private encode(): void {
    const { width, height, current, data } = this;
    const normalScale = 7.5;
    for (let y = 1; y < height - 1; y++) {
      const row = y * width;
      for (let x = 1; x < width - 1; x++) {
        const i = row + x;
        const h = current[i]!;
        const dx = (current[i + 1]! - current[i - 1]!) * normalScale;
        const dy = (current[i + width]! - current[i - width]!) * normalScale;
        const o = i * 4;
        data[o] = Math.max(0, Math.min(255, Math.round((h * 0.5 + 0.5) * 255)));
        data[o + 1] = Math.max(0, Math.min(255, Math.round((0.5 - Math.max(-1, Math.min(1, dx)) * 0.5) * 255)));
        data[o + 2] = Math.max(0, Math.min(255, Math.round((0.5 - Math.max(-1, Math.min(1, dy)) * 0.5) * 255)));
        data[o + 3] = 255;
      }
    }
    this.texture.needsUpdate = true;
  }

  update(delta: number, ambient = true): void {
    const clamped = Math.max(0, Math.min(0.08, delta));
    this.accumulator += clamped;
    const fixedStep = 1 / 60;
    let stepped = false;
    let guard = 0;
    while (this.accumulator >= fixedStep && guard < 4) {
      this.accumulator -= fixedStep;
      guard++;
      stepped = true;
    }
    if (!stepped && !this.dirty) return;
    if (ambient) {
      this.ambientTimer -= clamped;
      if (this.ambientTimer <= 0) {
        this.ambientTimer = 0.16 + Math.random() * 0.32;
        this.pending.push({
          x: 6 + Math.random() * (this.width - 12),
          y: 8 + Math.random() * (this.height - 16),
          radius: 2.1 + Math.random() * 1.8,
          strength: 0.22 + Math.random() * 0.24,
        });
      }
    }
    this.applyDrops();
    if (stepped) {
      for (let i = 0; i < guard; i++) this.step();
    }
    this.encode();
    this.dirty = false;
  }
}

// ---------------------------------------------------------------------------
// Water rill shader: ripples + distorted planar reflection + glints
// ---------------------------------------------------------------------------

export interface WaterMaterialOptions {
  reflectionTexture: THREE.Texture;
  reflectionMatrix: THREE.Matrix4;
  rippleTexture: THREE.Texture;
  rippleTexel: THREE.Vector2;
  color?: THREE.ColorRepresentation;
  tint?: THREE.ColorRepresentation;
  rippleStrength?: number;
  refractionTexture?: THREE.Texture | null;
  flowMap?: THREE.Texture | null;
  foamColor?: THREE.ColorRepresentation;
}

export function createWaterMaterial(options: WaterMaterialOptions): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    name: 'runway-water-rill',
    uniforms: {
      tReflection: { value: options.reflectionTexture },
      uReflectionMatrix: { value: options.reflectionMatrix },
      tRipple: { value: options.rippleTexture },
      uRippleTexel: { value: options.rippleTexel },
      uRippleStrength: { value: options.rippleStrength ?? 0.15 },
      uColor: { value: new THREE.Color(options.color ?? '#06141b') },
      uTint: { value: new THREE.Color(options.tint ?? '#c9e7f1') },
      uTime: { value: 0 },
      tRefraction: { value: options.refractionTexture ?? null as THREE.Texture | null },
      uViewProjection: { value: new THREE.Matrix4() },
      uHasRefraction: { value: 0 },
      tFlowMap: { value: options.flowMap ?? null as THREE.Texture | null },
      uHasFlow: { value: options.flowMap ? 1 : 0 },
      uFoamColor: { value: new THREE.Color(options.foamColor ?? '#e9f4f2') },
    },
    vertexShader: /* glsl */ `
      varying vec3 vFxWorldPos;
      varying vec2 vUv;
      void main() {
        vUv = uv;
        vec4 world = modelMatrix * vec4( position, 1.0 );
        vFxWorldPos = world.xyz;
        gl_Position = projectionMatrix * viewMatrix * world;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform sampler2D tReflection;
      uniform mat4 uReflectionMatrix;
      uniform sampler2D tRipple;
      uniform vec2 uRippleTexel;
      uniform float uRippleStrength;
      uniform vec3 uColor;
      uniform vec3 uTint;
      uniform float uTime;
      uniform sampler2D tRefraction;
      uniform mat4 uViewProjection;
      uniform float uHasRefraction;
      uniform sampler2D tFlowMap;
      uniform float uHasFlow;
      uniform vec3 uFoamColor;
      varying vec3 vFxWorldPos;
      varying vec2 vUv;

      float fxWaterHash( vec2 p ) { return fract( sin( dot( p, vec2( 127.1, 311.7 ) ) ) * 43758.5453 ); }
      float fxWaterNoise( vec2 p ) {
        vec2 i = floor( p );
        vec2 f = fract( p );
        f = f * f * ( 3.0 - 2.0 * f );
        return mix( mix( fxWaterHash( i ), fxWaterHash( i + vec2( 1.0, 0.0 ) ), f.x ),
                    mix( fxWaterHash( i + vec2( 0.0, 1.0 ) ), fxWaterHash( i + vec2( 1.0, 1.0 ) ), f.x ), f.y );
      }

      void main() {
        vec4 ripple = texture2D( tRipple, vUv );
        vec2 rippleNormal = ripple.gb * 2.0 - 1.0;
        float height = ripple.r;
        float t = uTime * 0.5;
        vec2 flowDir = vec2( 0.0, -1.0 );
        float flowSpeed = 0.0;
        if ( uHasFlow > 0.5 ) {
          vec2 fuv = vUv * vec2( 1.0, 3.0 );
          vec4 flowSample = texture2D( tFlowMap, fuv );
          flowDir = flowSample.rg * 2.0 - 1.0;
          flowSpeed = flowSample.b;
        }
        vec2 micro = vec2(
          sin( vUv.y * 34.0 - t * 2.3 * ( 1.0 + flowSpeed ) ) * 0.5 + sin( ( vUv.x * 1.8 + vUv.y ) * 22.0 - t * 1.5 ) * 0.5,
          cos( vUv.x * 26.0 - t * 1.9 ) * 0.5 + sin( ( vUv.x * 2.2 - vUv.y ) * 19.0 + t * 1.2 ) * 0.5
        ) * 0.1;
        // Streamlines advected along the flow map current (foam streaks + ripple drift)
        float foam = 0.0;
        if ( flowSpeed > 0.01 ) {
          vec2 advect = flowDir * flowSpeed * uTime;
          float streamA = fxWaterNoise( vec2( vUv.x * 11.0, vUv.y * 34.0 ) - advect * vec2( 7.0, 16.0 ) );
          float streamB = fxWaterNoise( vec2( vUv.x * 21.0 + 4.0, vUv.y * 58.0 ) - advect * vec2( 12.0, 24.0 ) );
          foam = smoothstep( 0.64, 0.92, streamA * 0.6 + streamB * 0.4 ) * flowSpeed;
          micro += flowDir * flowSpeed * 0.25;
        }
        vec2 normal = rippleNormal * 2.1 + micro;
        vec2 distort = normal * uRippleStrength;

        vec4 rc = uReflectionMatrix * vec4( vFxWorldPos, 1.0 );
        vec2 reflUv = rc.xy / max( rc.w, 0.0001 );
        vec3 reflection = texture2D( tReflection, clamp( reflUv + distort, vec2( 0.002 ), vec2( 0.998 ) ) ).rgb;

        vec3 viewDir = normalize( cameraPosition - vFxWorldPos );
        float ndv = clamp( viewDir.y, 0.0, 1.0 );
        vec3 waterN = normalize( vec3( normal.x * 0.75, 1.0, normal.y * 0.75 ) );
        vec3 lightDir = normalize( vec3( 0.1, 0.92, -0.38 ) );
        vec3 halfV = normalize( lightDir + viewDir );
        float spec = pow( max( dot( waterN, halfV ), 0.0 ), 260.0 ) * 2.6 + pow( max( dot( waterN, halfV ), 0.0 ), 36.0 ) * 0.16;
        float crest = smoothstep( 0.56, 0.95, height ) * 0.1;

        vec3 color;
        if ( uHasRefraction > 0.5 ) {
          float fresnel = 0.055 + 0.945 * pow( 1.0 - ndv, 3.0 );
          vec4 clip = uViewProjection * vec4( vFxWorldPos, 1.0 );
          vec2 screenUv = clip.xy / max( clip.w, 0.0001 ) * 0.5 + 0.5;
          vec2 refrUv = clamp( screenUv + normal * vec2( 0.045, 0.028 ), vec2( 0.002 ), vec2( 0.998 ) );
          vec3 refracted = texture2D( tRefraction, refrUv ).rgb;
          // Absorption: deeper colours win at grazing angles; clear view when looking down into the koi pool.
          float clarity = clamp( ( 1.0 - fresnel ) * ( 0.58 + 0.52 * ndv ) + 0.07, 0.0, 1.0 );
          vec3 waterBody = mix( uColor, refracted * vec3( 0.74, 0.94, 0.9 ) * uTint, clarity );
          color = mix( waterBody, reflection * uTint, clamp( fresnel * 1.04, 0.0, 1.0 ) );
          color += reflection * 0.04;
        } else {
          float fresnel = 0.18 + 0.82 * pow( 1.0 - ndv, 2.4 );
          color = mix( uColor, reflection * uTint, clamp( fresnel * 0.95 + 0.2, 0.0, 1.0 ) );
          color += reflection * 0.08;
        }
        color += uFoamColor * foam * 0.55;
        color += vec3( 1.0, 0.93, 0.8 ) * ( spec + crest );
        gl_FragColor = vec4( color, 1.0 );
      }
    `,
  });
}

// ---------------------------------------------------------------------------
// Volumetric smoke (raymarched box, 3D fbm density)
// ---------------------------------------------------------------------------

export interface SmokeVolumeOptions {
  width: number;
  height: number;
  depth: number;
  color?: THREE.ColorRepresentation;
  edgeColor?: THREE.ColorRepresentation;
  density?: number;
  seed?: number;
  speed?: number;
  steps?: number;
}

export function createSmokeVolume(options: SmokeVolumeOptions): THREE.Mesh {
  const half = new THREE.Vector3(options.width / 2, options.height / 2, options.depth / 2);
  const uniforms = {
    uTime: { value: 0 },
    uSeed: { value: options.seed ?? 1.7 },
    uDensity: { value: options.density ?? 0.62 },
    uSteps: { value: options.steps ?? 9 },
    uSpeed: { value: options.speed ?? 0.32 },
    uColor: { value: new THREE.Color(options.color ?? '#a9b8d6') },
    uEdge: { value: new THREE.Color(options.edgeColor ?? '#141926') },
    uHalf: { value: half },
    uCamLocal: { value: new THREE.Vector3() },
  };
  const material = new THREE.ShaderMaterial({
    name: 'runway-volumetric-smoke',
    uniforms,
    transparent: true,
    depthWrite: false,
    depthTest: true,
    side: THREE.BackSide,
    blending: THREE.NormalBlending,
    vertexShader: /* glsl */ `
      varying vec3 vLocal;
      void main() {
        vLocal = position;
        gl_Position = projectionMatrix * modelViewMatrix * vec4( position, 1.0 );
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform float uSeed;
      uniform float uDensity;
      uniform int uSteps;
      uniform float uSpeed;
      uniform vec3 uColor;
      uniform vec3 uEdge;
      uniform vec3 uHalf;
      uniform vec3 uCamLocal;
      varying vec3 vLocal;

      float fxSmokeHash( vec3 p ) {
        p = fract( p * 0.3183099 + vec3( 0.1, 0.2, 0.3 ) );
        p *= 17.0;
        return fract( p.x * p.y * p.z * ( p.x + p.y + p.z ) );
      }
      float fxSmokeNoise( vec3 x ) {
        vec3 i = floor( x );
        vec3 f = fract( x );
        f = f * f * ( 3.0 - 2.0 * f );
        return mix(
          mix( mix( fxSmokeHash( i ), fxSmokeHash( i + vec3( 1.0, 0.0, 0.0 ) ), f.x ),
               mix( fxSmokeHash( i + vec3( 0.0, 1.0, 0.0 ) ), fxSmokeHash( i + vec3( 1.0, 1.0, 0.0 ) ), f.x ), f.y ),
          mix( mix( fxSmokeHash( i + vec3( 0.0, 0.0, 1.0 ) ), fxSmokeHash( i + vec3( 1.0, 0.0, 1.0 ) ), f.x ),
               mix( fxSmokeHash( i + vec3( 0.0, 1.0, 1.0 ) ), fxSmokeHash( i + vec3( 1.0, 1.0, 1.0 ) ), f.x ), f.y ),
          f.z
        );
      }
      float fxSmokeFbm( vec3 p ) {
        float value = 0.0;
        float amplitude = 0.55;
        for ( int i = 0; i < 2; i ++ ) {
          value += amplitude * fxSmokeNoise( p );
          p = p * 2.07 + vec3( 1.7, 9.2, 3.1 );
          amplitude *= 0.5;
        }
        return value;
      }
      float fxSmokeDensity( vec3 p ) {
        float time = uTime * uSpeed;
        vec3 q = p * vec3( 1.7, 1.15, 1.7 ) + vec3( uSeed * 3.1, -time * 0.4, uSeed * 1.7 + time * 0.1 );
        float n = fxSmokeFbm( q + vec3( 0.0, -time * 0.6, 0.0 ) );
        float n2 = fxSmokeNoise( q * 2.4 + vec3( time * 0.25, 0.0, 0.0 ) );
        float body = smoothstep( 0.34, 0.86, n * 0.78 + n2 * 0.22 );
        vec3 edge = 1.0 - abs( p );
        float soft = smoothstep( 0.0, 0.38, edge.x ) * smoothstep( 0.0, 0.38, edge.y ) * smoothstep( 0.0, 0.38, edge.z );
        float lower = smoothstep( 1.0, -0.5, p.y );
        return body * soft * mix( 0.5, 1.0, lower ) * uDensity;
      }

      void main() {
        vec3 ro = uCamLocal / uHalf;
        vec3 exitPoint = clamp( vLocal / uHalf, -1.0, 1.0 );
        vec3 rd = normalize( exitPoint - ro );
        vec3 inv = 1.0 / rd;
        vec3 t0 = ( vec3( -1.0 ) - ro ) * inv;
        vec3 t1 = ( vec3( 1.0 ) - ro ) * inv;
        vec3 tmin = min( t0, t1 );
        vec3 tmax = max( t0, t1 );
        float tNear = max( max( tmin.x, tmin.y ), tmin.z );
        float tFar = min( min( tmax.x, tmax.y ), tmax.z );
        tFar = min( tFar, length( exitPoint - ro ) );
        float tStart = max( tNear, 0.0 );
        float rayLength = tFar - tStart;
        if ( rayLength <= 0.0005 ) discard;

        int steps = clamp( uSteps, 4, 14 );
        float stepLength = rayLength / float( steps );
        float jitter = fract( sin( dot( gl_FragCoord.xy, vec2( 12.9898, 78.233 ) ) + uTime * 3.1 + uSeed ) * 43758.5453 );
        vec3 accum = vec3( 0.0 );
        float transmittance = 1.0;
        for ( int i = 0; i < 14; i ++ ) {
          if ( i >= steps ) break;
          float t = tStart + ( float( i ) + jitter ) * stepLength;
          vec3 p = ro + rd * t;
          float d = fxSmokeDensity( p );
          if ( d > 0.002 ) {
            float light = 0.32 + 0.68 * smoothstep( -1.0, 0.95, p.y );
            float alpha = 1.0 - exp( -d * stepLength * 4.6 );
            vec3 smokeColor = mix( uEdge, uColor, clamp( d * 1.45 + light * 0.3, 0.0, 1.0 ) ) * ( 0.42 + light * 0.85 );
            accum += transmittance * alpha * smokeColor;
            transmittance *= ( 1.0 - alpha );
            if ( transmittance < 0.025 ) break;
          }
        }
        float alphaOut = 1.0 - transmittance;
        if ( alphaOut < 0.004 ) discard;
        gl_FragColor = vec4( accum / max( alphaOut, 0.0001 ), alphaOut );
      }
    `,
  });
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(options.width, options.height, options.depth), material);
  mesh.name = 'volumetric-smoke';
  mesh.frustumCulled = false;
  mesh.renderOrder = 6;
  return mesh;
}

// ---------------------------------------------------------------------------
// Leaf translucency & photoreal foliage cards
// ---------------------------------------------------------------------------

export function addLeafTranslucency(
  material: THREE.Material,
  options: { color?: THREE.ColorRepresentation; strength?: number; lightDirection?: THREE.Vector3 } = {},
): void {
  const direction = (options.lightDirection ?? new THREE.Vector3(0.1, 0.85, -0.5)).clone().normalize();
  const uniforms = {
    uFxLeafColor: { value: new THREE.Color(options.color ?? '#a8d86a') },
    uFxLeafStrength: { value: options.strength ?? 0.95 },
    uFxLeafLightDir: { value: direction },
  };
  addShaderHook(material, 'fx-leaf-translucency', (shader) => {
    ensureWorldVaryings(shader);
    Object.assign(shader.uniforms, uniforms);
    if (shader.fragmentShader.includes('uFxLeafStrength')) return;
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
uniform vec3 uFxLeafColor;
uniform float uFxLeafStrength;
uniform vec3 uFxLeafLightDir;`,
      )
      .replace(
        '#include <opaque_fragment>',
        `{
  vec3 leafView = normalize( cameraPosition - vFxWorldPos );
  vec3 leafNormal = normalize( vFxWorldNormal );
  float leafBack = pow( clamp( dot( -leafView, uFxLeafLightDir ), 0.0, 1.0 ), 2.2 );
  float leafWrap = clamp( dot( leafNormal, uFxLeafLightDir ) * 0.5 + 0.5, 0.0, 1.0 );
  float leafThin = 0.25 + 0.75 * ( 1.0 - abs( dot( leafNormal, leafView ) ) );
  outgoingLight += diffuseColor.rgb * uFxLeafColor * ( leafBack * 0.85 + leafWrap * 0.22 ) * leafThin * uFxLeafStrength;
}
#include <opaque_fragment>`,
      );
  });
}

function createFrondTexture(): THREE.CanvasTexture | null {
  if (typeof document === 'undefined') return null;
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 512;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  ctx.clearRect(0, 0, 256, 512);
  const centerX = 128;
  // Curved rachis
  const rachis = (t: number): [number, number] => [centerX + Math.sin(t * 1.35) * 16, 496 - t * 470];
  ctx.strokeStyle = '#3c5a2c';
  ctx.lineCap = 'round';
  ctx.lineWidth = 5;
  ctx.beginPath();
  for (let i = 0; i <= 24; i++) {
    const [x, y] = rachis(i / 24);
    if (i === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  }
  ctx.stroke();
  // Leaflets along the rachis
  const pairs = 17;
  for (let i = 0; i < pairs; i++) {
    const t = 0.06 + (i / (pairs - 1)) * 0.86;
    const [cx, cy] = rachis(t);
    const length = (1 - Math.pow(t, 1.7)) * 102 + 18;
    for (const side of [-1, 1]) {
      const angle = -Math.PI / 2 + side * (0.92 - t * 0.26) - side * 0.12;
      const tipX = cx + Math.cos(angle) * length;
      const tipY = cy + Math.sin(angle) * length;
      const midX = cx + Math.cos(angle) * length * 0.52;
      const midY = cy + Math.sin(angle) * length * 0.52;
      const normalX = -Math.sin(angle);
      const normalY = Math.cos(angle);
      const width = 7.5 + (1 - t) * 5.5;
      const gradient = ctx.createLinearGradient(cx, cy, tipX, tipY);
      const tone = i / pairs;
      gradient.addColorStop(0, `rgb(${38 + Math.round(tone * 24)}, ${86 + Math.round(tone * 34)}, ${30 + Math.round(tone * 14)})`);
      gradient.addColorStop(0.55, `rgb(${58 + Math.round(tone * 30)}, ${118 + Math.round(tone * 38)}, ${42 + Math.round(tone * 18)})`);
      gradient.addColorStop(1, `rgb(${92 + Math.round(tone * 36)}, ${152 + Math.round(tone * 34)}, ${56 + Math.round(tone * 20)})`);
      ctx.fillStyle = gradient;
      ctx.beginPath();
      ctx.moveTo(cx, cy);
      ctx.quadraticCurveTo(midX + normalX * width, midY + normalY * width, tipX, tipY);
      ctx.quadraticCurveTo(midX - normalX * width, midY - normalY * width, cx, cy);
      ctx.fill();
      ctx.strokeStyle = 'rgba(190, 220, 130, 0.38)';
      ctx.lineWidth = 1.3;
      ctx.beginPath();
      ctx.moveTo(cx, cy);
      ctx.quadraticCurveTo(midX, midY, tipX, tipY);
      ctx.stroke();
    }
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 4;
  texture.needsUpdate = true;
  return texture;
}

let sharedLeafMaterial: THREE.MeshPhysicalMaterial | null = null;
let sharedStemMaterial: THREE.MeshStandardMaterial | null = null;

export function getLeafCardMaterial(): THREE.MeshPhysicalMaterial {
  if (sharedLeafMaterial) return sharedLeafMaterial;
  const map = createFrondTexture();
  const material = new THREE.MeshPhysicalMaterial({
    map: map ?? undefined,
    color: '#ffffff',
    roughness: 0.46,
    metalness: 0,
    sheen: 0.35,
    sheenColor: new THREE.Color('#d7efac'),
    sheenRoughness: 0.6,
    clearcoat: 0.18,
    clearcoatRoughness: 0.42,
    side: THREE.DoubleSide,
    alphaTest: 0.36,
    envMapIntensity: 0.7,
  });
  material.name = 'foliage-leaf-cards';
  addLeafTranslucency(material, { color: '#a8d86a', strength: 0.95 });
  sharedLeafMaterial = material;
  return material;
}

export function getStemMaterial(): THREE.MeshStandardMaterial {
  if (sharedStemMaterial) return sharedStemMaterial;
  const material = new THREE.MeshStandardMaterial({ color: '#3b4d2c', roughness: 0.82, metalness: 0.02 });
  material.name = 'foliage-stems';
  sharedStemMaterial = material;
  return material;
}

function frondSeed(seed: number): () => number {
  let value = (Math.floor(Math.abs(seed)) + 7) * 2654435761;
  return () => {
    value = (value * 1664525 + 1013904223) >>> 0;
    return value / 0x100000000;
  };
}

/** Build a potted-plant canopy: merged leaf-card fronds and stems ready to sit on a planter. */
export function createFoliage(seed: number, height = 1.05, spread = 0.42): THREE.Group {
  const random = frondSeed(seed);
  const group = new THREE.Group();
  group.name = 'foliage';
  const leaf = getLeafCardMaterial();
  const stem = getStemMaterial();
  const cards: THREE.BufferGeometry[] = [];
  const frondCount = 20;
  const matrix = new THREE.Matrix4();
  const quaternion = new THREE.Quaternion();
  const euler = new THREE.Euler();
  const position = new THREE.Vector3();
  const scale = new THREE.Vector3();
  for (let i = 0; i < frondCount; i++) {
    const angle = (i / frondCount) * Math.PI * 2 + random() * 0.5;
    const tier = 0.3 + random() * 0.7;
    const cardHeight = 0.56 + random() * 0.24;
    const cardWidth = 0.3 + random() * 0.1;
    const geometry = new THREE.PlaneGeometry(cardWidth, cardHeight, 1, 2);
    // Slight forward arc so cards read as curved fronds from every angle.
    const pos = geometry.attributes.position;
    if (pos) {
      for (let v = 0; v < pos.count; v++) {
        const y = pos.getY(v)!;
        const t = (y + cardHeight / 2) / cardHeight;
        pos.setZ(v, pos.getZ(v)! - Math.sin(t * Math.PI) * 0.09);
      }
      pos.needsUpdate = true;
      geometry.computeVertexNormals();
    }
    const lean = 0.5 + (1 - tier) * 0.55 + random() * 0.2;
    const yaw = angle;
    const baseR = 0.04 + tier * 0.06;
    position.set(Math.cos(angle) * baseR, height * (0.28 + tier * 0.34) + cardHeight * 0.34, Math.sin(angle) * baseR);
    euler.set(-lean, -yaw - Math.PI / 2, (random() - 0.5) * 0.55, 'YXZ');
    quaternion.setFromEuler(euler);
    const stretch = 0.9 + random() * 0.35;
    scale.set(stretch, stretch, stretch);
    matrix.compose(position, quaternion, scale);
    geometry.applyMatrix4(matrix);
    cards.push(geometry);
  }
  const merged = cards.length ? mergeGeometries(cards, false) : null;
  for (const geometry of cards) if (geometry !== merged) geometry.dispose();
  if (merged) {
    const leafMesh = new THREE.Mesh(merged, leaf);
    leafMesh.name = 'foliage-fronds';
    leafMesh.castShadow = true;
    leafMesh.receiveShadow = false;
    group.add(leafMesh);
  }
  const stems = new THREE.Group();
  for (let i = 0; i < 5; i++) {
    const angle = (i / 5) * Math.PI * 2 + random();
    const stemHeight = height * (0.55 + random() * 0.3);
    const geometry = new THREE.CylinderGeometry(0.012, 0.024, stemHeight, 6);
    const mesh = new THREE.Mesh(geometry, stem);
    mesh.position.set(Math.cos(angle) * 0.05, stemHeight / 2, Math.sin(angle) * 0.05);
    mesh.rotation.set(Math.sin(angle) * 0.22, 0, -Math.cos(angle) * 0.22);
    mesh.castShadow = true;
    stems.add(mesh);
  }
  group.add(stems);
  void spread;
  return group;
}

// ---------------------------------------------------------------------------
// Runway post-processing: per-object motion blur, heat haze and god rays
// ---------------------------------------------------------------------------

const CINEMATIC_SHADER = {
  uniforms: {
    tDiffuse: { value: null as THREE.Texture | null },
    tVelocity: { value: null as THREE.Texture | null },
    uTime: { value: 0 },
    uAspect: { value: 1 },
    uHeat: { value: 0 },
    uGod: { value: 0 },
    uBlur: { value: 1 },
    uResolution: { value: new THREE.Vector2(1, 1) },
    uGodPos: { value: [new THREE.Vector3(-2, -2, 0), new THREE.Vector3(-2, -2, 0), new THREE.Vector3(-2, -2, 0)] },
    uGodColor: { value: new THREE.Color('#ffd9a4') },
  },
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4( position, 1.0 );
    }
  `,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse;
    uniform sampler2D tVelocity;
    uniform float uTime;
    uniform float uAspect;
    uniform float uHeat;
    uniform float uGod;
    uniform float uBlur;
    uniform vec2 uResolution;
    uniform vec3 uGodPos[ 3 ];
    uniform vec3 uGodColor;
    varying vec2 vUv;

    float fxPostHash( vec2 p ) { return fract( sin( dot( p, vec2( 127.1, 311.7 ) ) ) * 43758.5453 ); }
    float fxPostNoise( vec2 p ) {
      vec2 i = floor( p );
      vec2 f = fract( p );
      f = f * f * ( 3.0 - 2.0 * f );
      return mix( mix( fxPostHash( i ), fxPostHash( i + vec2( 1.0, 0.0 ) ), f.x ),
                  mix( fxPostHash( i + vec2( 0.0, 1.0 ) ), fxPostHash( i + vec2( 1.0, 1.0 ) ), f.x ), f.y );
    }

    vec2 fxHeatOffset( vec2 uv ) {
      float rise = uTime * 0.85;
      float band = 1.0 - smoothstep( 0.05, 0.74, uv.y );
      float center = 1.0 - smoothstep( 0.24, 0.68, abs( uv.x - 0.5 ) );
      float n1 = fxPostNoise( vec2( uv.x * 24.0, uv.y * 58.0 - rise * 3.4 ) );
      float n2 = fxPostNoise( vec2( uv.x * 48.0 + 11.0, uv.y * 104.0 - rise * 5.4 ) );
      vec2 offset = vec2( ( n1 - 0.5 ) + ( n2 - 0.5 ) * 0.5, ( n2 - 0.5 ) * 0.42 );
      float mask = band * mix( 0.25, 1.0, center ) * uHeat;
      return offset * 0.0032 * mask;
    }

    vec3 fxScene( vec2 uv, vec2 heat ) {
      return texture2D( tDiffuse, clamp( uv + heat, vec2( 0.001 ), vec2( 0.999 ) ) ).rgb;
    }

    void main() {
      vec2 heat = fxHeatOffset( vUv );
      vec4 motion = texture2D( tVelocity, vUv );
      vec2 velocity = vec2( 0.0 );
      float speed = 0.0;
      if ( motion.a > 0.5 ) {
        velocity = ( vUv - motion.rg ) * uBlur;
        speed = length( velocity );
      }
      vec3 color;
      if ( speed > 0.0024 ) {
        vec2 vel = velocity * min( 1.0, 0.01 / speed );
        vec3 accum = vec3( 0.0 );
        float weightSum = 0.0;
        for ( int i = 0; i < 12; i ++ ) {
          float t = float( i ) / 11.0 - 0.5;
          float weight = 1.0 - abs( t ) * 1.35;
          accum += fxScene( vUv + vel * t, heat ) * weight;
          weightSum += weight;
        }
        color = accum / max( weightSum, 0.0001 );
      } else {
        color = fxScene( vUv, heat );
      }

      if ( uGod > 0.001 ) {
        vec3 rays = vec3( 0.0 );
        for ( int l = 0; l < 3; l ++ ) {
          vec3 source = uGodPos[ l ];
          if ( source.z <= 0.001 ) continue;
          vec2 delta = ( source.xy - vUv ) * ( 0.82 / 9.0 );
          vec2 sampleUv = vUv;
          float decay = 1.0;
          vec3 accum = vec3( 0.0 );
          for ( int i = 0; i < 9; i ++ ) {
            sampleUv += delta;
            vec2 suv = clamp( sampleUv + heat * 0.35, vec2( 0.002 ), vec2( 0.998 ) );
            vec3 s = texture2D( tDiffuse, suv ).rgb;
            float luminance = dot( s, vec3( 0.2126, 0.7152, 0.0722 ) );
            accum += s * smoothstep( 0.95, 2.5, luminance ) * decay;
            decay *= 0.88;
          }
          rays += accum * source.z;
        }
        color += rays * uGodColor * ( uGod / 9.0 ) * 0.72;
      }

      vec2 vignette = ( vUv - 0.5 ) * vec2( uAspect * 0.82, 1.0 );
      color *= 1.0 - 0.22 * smoothstep( 0.42, 0.98, length( vignette ) );
      gl_FragColor = vec4( max( color, vec3( 0.0 ) ), 1.0 );
    }
  `,
};

interface MotionState {
  prevWorld: THREE.Matrix4;
  material: THREE.MeshBasicMaterial;
  prevModelUniform: { value: THREE.Matrix4 };
}

export interface RunwayPostFrame {
  delta: number;
  time: number;
  heat: number;
  god: number;
  blur: number;
  godAnchors: Array<{ position: THREE.Vector3; intensity: number }>;
}

export interface RunwayPostOptions {
  renderer: THREE.WebGLRenderer;
  scene: THREE.Scene;
  camera: THREE.PerspectiveCamera;
  modelsRoot: THREE.Group;
  width: number;
  height: number;
  pixelRatio: number;
  reflector?: THREE.Object3D | null;
  waterMaterial?: THREE.ShaderMaterial | null;
  gtaoHidden?: THREE.Object3D[];
  refractionEnabled?: boolean;
}

export class RunwayPostFX {
  readonly composer: EffectComposer;
  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene: THREE.Scene;
  private readonly camera: THREE.PerspectiveCamera;
  private modelsRoot: THREE.Group | null;
  private readonly renderPass: RenderPass;
  private readonly gtaoPass: GTAOPass;
  private readonly cinematicPass: ShaderPass;
  private readonly bloomPass: UnrealBloomPass;
  private readonly outputPass: OutputPass;
  private readonly velocityTarget: THREE.WebGLRenderTarget;
  private readonly refractionTarget: THREE.WebGLRenderTarget | null;
  private readonly refractionCamera = new THREE.PerspectiveCamera();
  private reflector: THREE.Object3D | null;
  private waterMaterial: THREE.ShaderMaterial | null;
  private gtaoHidden: THREE.Object3D[];
  private readonly refractionEnabled: boolean;
  private readonly maskScene = new THREE.Scene();
  private readonly maskCamera = new THREE.PerspectiveCamera();
  private readonly motionStates = new Map<THREE.Object3D, MotionState>();
  private readonly prevViewProjection = new THREE.Matrix4();
  private readonly currentViewProjection = new THREE.Matrix4();
  private readonly godPositions = [new THREE.Vector3(-2, -2, 0), new THREE.Vector3(-2, -2, 0), new THREE.Vector3(-2, -2, 0)];
  private readonly scratchVector = new THREE.Vector3();
  private hasPreviousFrame = false;
  private effectivePixelRatio: number;

  constructor(options: RunwayPostOptions) {
    this.renderer = options.renderer;
    this.scene = options.scene;
    this.camera = options.camera;
    this.modelsRoot = options.modelsRoot;
    this.reflector = options.reflector ?? null;
    this.waterMaterial = options.waterMaterial ?? null;
    this.gtaoHidden = options.gtaoHidden ?? [];
    this.refractionEnabled = !lowPowerRendering && (options.refractionEnabled ?? Boolean(options.waterMaterial));
    this.effectivePixelRatio = options.pixelRatio;
    this.composer = new EffectComposer(options.renderer);
    this.renderPass = new RenderPass(options.scene, options.camera);
    this.composer.addPass(this.renderPass);

    // GTAO (ground-truth ambient occlusion) runs at 60% resolution and multiplies subtle contact
    // occlusion into the HDR buffer before the cinematic pass.
    this.gtaoPass = new GTAOPass(options.scene, options.camera, Math.max(2, Math.round(options.width * 0.6)), Math.max(2, Math.round(options.height * 0.6)));
    if (lowPowerRendering) this.gtaoPass.enabled = false;
    this.gtaoPass.output = GTAOPass.OUTPUT.Default;
    this.gtaoPass.blendIntensity = 0.48;
    this.gtaoPass.updateGtaoMaterial({ radius: 0.32, distanceExponent: 1.2, thickness: 0.9, distanceFallOff: 1.0, scale: 1.0, samples: 8, screenSpaceRadius: false });
    this.gtaoPass.updatePdMaterial({ lumaPhi: 10, depthPhi: 2, normalPhi: 3, radius: 6, rings: 2, radiusExponent: 2, samples: 8 });
    {
      const gtao = this.gtaoPass as unknown as {
        setSize: (width: number, height: number) => void;
        _renderOverride: (renderer: THREE.WebGLRenderer, overrideMaterial: THREE.Material, renderTarget: THREE.WebGLRenderTarget, clearColor?: number, clearAlpha?: number) => void;
      };
      const originalSetSize = gtao.setSize.bind(this.gtaoPass);
      gtao.setSize = (width: number, height: number) => originalSetSize(Math.max(2, Math.round(width * 0.5)), Math.max(2, Math.round(height * 0.5)));
      const originalOverride = gtao._renderOverride.bind(this.gtaoPass);
      gtao._renderOverride = (renderer, overrideMaterial, renderTarget, clearColor, clearAlpha) => {
        const hidden: Array<{ object: THREE.Object3D; visible: boolean }> = [];
        for (const object of this.gtaoHidden) {
          if (!object) continue;
          hidden.push({ object, visible: object.visible });
          object.visible = false;
        }
        if (this.reflector) {
          hidden.push({ object: this.reflector, visible: this.reflector.visible });
          this.reflector.visible = false;
        }
        try {
          originalOverride(renderer, overrideMaterial, renderTarget, clearColor, clearAlpha);
        } finally {
          for (const entry of hidden) entry.object.visible = entry.visible;
        }
      };
    }
    this.composer.addPass(this.gtaoPass);

    this.cinematicPass = new ShaderPass(CINEMATIC_SHADER);
    this.cinematicPass.uniforms!.uGodPos.value = this.godPositions;
    this.composer.addPass(this.cinematicPass);

    this.bloomPass = new UnrealBloomPass(new THREE.Vector2(options.width, options.height), 0.19, 0.32, 1.25);
    if (lowPowerRendering) this.bloomPass.enabled = false;
    this.composer.addPass(this.bloomPass);

    this.outputPass = new OutputPass();
    this.composer.addPass(this.outputPass);
    const maskWidth = Math.max(2, Math.round(options.width * options.pixelRatio * 0.5));
    const maskHeight = Math.max(2, Math.round(options.height * options.pixelRatio * 0.5));
    this.velocityTarget = new THREE.WebGLRenderTarget(maskWidth, maskHeight, {
      type: THREE.HalfFloatType,
      minFilter: THREE.LinearFilter,
      magFilter: THREE.LinearFilter,
      depthBuffer: true,
      stencilBuffer: false,
    });
    this.velocityTarget.texture.name = 'RunwayVelocityMask';
    this.velocityTarget.texture.colorSpace = THREE.NoColorSpace;
    this.cinematicPass.uniforms!.tVelocity.value = this.velocityTarget.texture;
    this.maskCamera.matrixAutoUpdate = false;
    this.maskCamera.matrixWorldAutoUpdate = false;
    this.maskScene.matrixWorldAutoUpdate = true;
    if (this.refractionEnabled && this.waterMaterial) {
      const refractionWidth = Math.max(2, Math.round(options.width * options.pixelRatio * 0.4));
      const refractionHeight = Math.max(2, Math.round(options.height * options.pixelRatio * 0.4));
      this.refractionTarget = new THREE.WebGLRenderTarget(refractionWidth, refractionHeight, {
        type: THREE.HalfFloatType,
        minFilter: THREE.LinearFilter,
        magFilter: THREE.LinearFilter,
        depthBuffer: true,
        stencilBuffer: false,
      });
      this.refractionTarget.texture.name = 'RunwayRefraction';
      this.refractionTarget.texture.colorSpace = THREE.NoColorSpace;
      this.refractionCamera.matrixAutoUpdate = false;
      this.refractionCamera.matrixWorldAutoUpdate = false;
    } else {
      this.refractionTarget = null;
    }
    this.setSize(options.width, options.height, options.pixelRatio);
  }

  /** Switch the reflector, water shader, hidden GTAO list and motion-blur model root for another stage. */
  setStage(stage: {
    modelsRoot: THREE.Group | null;
    reflector: THREE.Object3D | null;
    waterMaterial: THREE.ShaderMaterial | null;
    gtaoHidden: THREE.Object3D[];
  }): void {
    const sameModels = this.modelsRoot === stage.modelsRoot;
    this.modelsRoot = stage.modelsRoot;
    this.reflector = stage.reflector;
    this.waterMaterial = stage.waterMaterial;
    this.gtaoHidden = stage.gtaoHidden;
    if (this.refractionTarget && this.waterMaterial) {
      const uniforms = this.waterMaterial.uniforms;
      if (uniforms.tRefraction && this.refractionTarget.texture) uniforms.tRefraction.value = this.refractionTarget.texture;
    }
    if (!sameModels) this.resetMotion();
  }

  setSize(width: number, height: number, pixelRatio: number): void {
    const safeWidth = Math.max(1, Math.round(width));
    const safeHeight = Math.max(1, Math.round(height));
    const clampedRatio = Math.max(0.5, Math.min(pixelRatio, 1.5));
    this.effectivePixelRatio = clampedRatio;
    this.composer.setPixelRatio(clampedRatio);
    this.composer.setSize(safeWidth, safeHeight);
    const maskWidth = Math.max(2, Math.round(safeWidth * clampedRatio * 0.5));
    const maskHeight = Math.max(2, Math.round(safeHeight * clampedRatio * 0.5));
    this.velocityTarget.setSize(maskWidth, maskHeight);
    if (this.refractionTarget) {
      this.refractionTarget.setSize(
        Math.max(2, Math.round(safeWidth * clampedRatio * 0.32)),
        Math.max(2, Math.round(safeHeight * clampedRatio * 0.32)),
      );
    }
    this.cinematicPass.uniforms!.uAspect.value = safeWidth / safeHeight;
    this.cinematicPass.uniforms!.uResolution.value.set(maskWidth, maskHeight);
  }

  /** Render the scene from the main camera (layer 0 only) into the refraction buffer for the koi pools. */
  private captureRefraction(): void {
    const material = this.waterMaterial;
    const target = this.refractionTarget;
    if (!material || !target) return;
    const camera = this.camera;
    camera.updateMatrixWorld();
    const cam = this.refractionCamera;
    cam.projectionMatrix.copy(camera.projectionMatrix);
    cam.projectionMatrixInverse.copy(camera.projectionMatrixInverse);
    cam.matrixWorld.copy(camera.matrixWorld);
    cam.matrixWorldInverse.copy(camera.matrixWorldInverse);
    cam.layers.set(0);
    const reflectorVisible = this.reflector ? this.reflector.visible : false;
    if (this.reflector) this.reflector.visible = false;
    const previousTarget = this.renderer.getRenderTarget();
    const previousShadowAuto = this.renderer.shadowMap.autoUpdate;
    this.renderer.shadowMap.autoUpdate = false;
    this.renderer.setRenderTarget(target);
    this.renderer.clear(true, true, true);
    this.renderer.render(this.scene, cam);
    this.renderer.setRenderTarget(previousTarget);
    this.renderer.shadowMap.autoUpdate = previousShadowAuto;
    if (this.reflector && reflectorVisible) this.reflector.visible = true;
    const uniforms = material.uniforms;
    if (uniforms.tRefraction) uniforms.tRefraction.value = target.texture;
    if (uniforms.uViewProjection) {
      const uniform = uniforms.uViewProjection.value as THREE.Matrix4;
      uniform.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    }
    if (uniforms.uHasRefraction) uniforms.uHasRefraction.value = 1;
  }

  resetMotion(): void {
    for (const state of this.motionStates.values()) state.material.dispose();
    this.motionStates.clear();
    this.hasPreviousFrame = false;
  }

  private ensureMotionState(root: THREE.Object3D): MotionState {
    const existing = this.motionStates.get(root);
    if (existing) return existing;
    const prevViewProjection = { value: this.prevViewProjection };
    const prevModelUniform = { value: new THREE.Matrix4() };
    const material = new THREE.MeshBasicMaterial({ color: 0xffffff, toneMapped: false, fog: false });
    material.name = 'fx-velocity-mask';
    material.onBeforeCompile = (shader) => {
      shader.uniforms.uFxPrevViewProj = prevViewProjection;
      shader.uniforms.uFxPrevModel = prevModelUniform;
      shader.vertexShader = shader.vertexShader
        .replace(
          '#include <common>',
          `#include <common>
uniform mat4 uFxPrevViewProj;
uniform mat4 uFxPrevModel;
varying vec2 vFxPrevUv;`,
        )
        .replace(
          '#include <project_vertex>',
          `#include <project_vertex>
vec4 fxPrevPosition = uFxPrevModel * vec4( transformed, 1.0 );
vec4 fxPrevClip = uFxPrevViewProj * fxPrevPosition;
vFxPrevUv = fxPrevClip.w > 0.0001 ? ( fxPrevClip.xy / fxPrevClip.w * 0.5 + 0.5 ) : vec2( 0.5 );`,
        );
      shader.fragmentShader = shader.fragmentShader
        .replace(
          '#include <common>',
          `#include <common>
varying vec2 vFxPrevUv;`,
        )
        .replace('#include <opaque_fragment>', 'gl_FragColor = vec4( vFxPrevUv, 1.0, 1.0 );')
        .replace('#include <colorspace_fragment>', '');
    };
    material.customProgramCacheKey = () => 'fx-velocity-mask-v1';
    const state: MotionState = {
      prevWorld: new THREE.Matrix4().copy(root.matrixWorld),
      material,
      prevModelUniform,
    };
    this.motionStates.set(root, state);
    return state;
  }

  private renderVelocityMask(): void {
    const camera = this.camera;
    camera.updateMatrixWorld();
    this.maskCamera.projectionMatrix.copy(camera.projectionMatrix);
    this.maskCamera.projectionMatrixInverse.copy(camera.projectionMatrixInverse);
    this.maskCamera.matrixWorld.copy(camera.matrixWorld);
    this.maskCamera.matrixWorldInverse.copy(camera.matrixWorldInverse);
    this.currentViewProjection.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    if (!this.hasPreviousFrame) {
      this.prevViewProjection.copy(this.currentViewProjection);
      this.hasPreviousFrame = true;
    }
    const models = this.modelsRoot;
    const hadParent = models?.parent ?? null;
    let renderedAny = false;
    if (models && models.visible && models.children.length) {
      // Make sure every model root has a motion state and world matrices are current.
      models.updateMatrixWorld(true);
      const entries: Array<{
        root: THREE.Object3D;
        state: MotionState;
        currentWorld: THREE.Matrix4;
        restores: Array<{ mesh: THREE.Mesh; material: THREE.Material | THREE.Material[]; onBeforeRender: THREE.Object3D['onBeforeRender'] }>;
      }> = [];
      let anyVisible = false;
      for (const child of models.children) {
        const state = this.ensureMotionState(child);
        const currentWorld = new THREE.Matrix4().copy(child.matrixWorld);
        if (!child.visible) {
          state.prevWorld.copy(currentWorld);
          continue;
        }
        anyVisible = true;
        entries.push({ root: child, state, currentWorld, restores: [] });
      }
      if (anyVisible) {
        // Reparent the models group into the mask scene so only models are rasterised.
        if (hadParent) hadParent.remove(models);
        this.maskScene.add(models);
        models.updateMatrixWorld(true);
        for (const entry of entries) {
          const { root, state, currentWorld } = entry;
          // prevMeshWorld = prevRootWorld * inverse(currentRootWorld) * currentMeshWorld
          const inverseRoot = new THREE.Matrix4().copy(currentWorld).invert();
          root.traverse((object) => {
            const mesh = object as THREE.Mesh;
            if (!mesh.isMesh) return;
            const prevMeshWorld = new THREE.Matrix4().copy(state.prevWorld).multiply(inverseRoot).multiply(mesh.matrixWorld);
            entry.restores.push({ mesh, material: mesh.material, onBeforeRender: mesh.onBeforeRender });
            mesh.material = state.material;
            mesh.onBeforeRender = () => {
              state.prevModelUniform.value.copy(prevMeshWorld);
            };
          });
        }
        const previousTarget = this.renderer.getRenderTarget();
        const previousClearColor = this.renderer.getClearColor(new THREE.Color());
        const previousClearAlpha = this.renderer.getClearAlpha();
        this.renderer.setRenderTarget(this.velocityTarget);
        this.renderer.setClearColor(0x000000, 0);
        this.renderer.clear(true, true, true);
        this.renderer.render(this.maskScene, this.maskCamera);
        this.renderer.setRenderTarget(previousTarget);
        this.renderer.setClearColor(previousClearColor, previousClearAlpha);
        for (const entry of entries) {
          for (const restore of entry.restores) {
            restore.mesh.material = restore.material;
            restore.mesh.onBeforeRender = restore.onBeforeRender;
          }
          entry.state.prevWorld.copy(entry.currentWorld);
        }
        this.maskScene.remove(models);
        if (hadParent) hadParent.add(models);
        renderedAny = true;
      }
    }
    if (!renderedAny) {
      const previousTarget = this.renderer.getRenderTarget();
      const previousClearColor = this.renderer.getClearColor(new THREE.Color());
      const previousClearAlpha = this.renderer.getClearAlpha();
      this.renderer.setRenderTarget(this.velocityTarget);
      this.renderer.setClearColor(0x000000, 0);
      this.renderer.clear(true, true, true);
      this.renderer.setRenderTarget(previousTarget);
      this.renderer.setClearColor(previousClearColor, previousClearAlpha);
    }
    this.prevViewProjection.copy(this.currentViewProjection);
  }

  render(frame: RunwayPostFrame): void {
    this.renderVelocityMask();
    this.captureRefraction();
    this.camera.updateMatrixWorld();
    const uniforms = this.cinematicPass.uniforms!;
    uniforms.uTime.value = frame.time;
    uniforms.uHeat.value = frame.heat;
    uniforms.uGod.value = frame.god;
    uniforms.uBlur.value = frame.blur;
    for (let i = 0; i < 3; i++) {
      const target = this.godPositions[i]!;
      const anchor = frame.godAnchors[i];
      if (!anchor) {
        target.set(-2, -2, 0);
        continue;
      }
      this.scratchVector.copy(anchor.position).project(this.camera);
      const inFront = this.scratchVector.z > -1 && this.scratchVector.z < 1;
      const u = this.scratchVector.x * 0.5 + 0.5;
      const v = this.scratchVector.y * 0.5 + 0.5;
      if (!inFront || u < -0.35 || u > 1.35 || v < -0.35 || v > 1.35) {
        target.set(-2, -2, 0);
        continue;
      }
      const edge = Math.max(1 - Math.max(0, -u, u - 1) * 1.4, 0) * Math.max(1 - Math.max(0, -v, v - 1) * 1.4, 0);
      target.set(u, v, anchor.intensity * edge);
    }
    this.composer.render(frame.delta);
  }

  dispose(): void {
    this.resetMotion();
    this.velocityTarget.dispose();
    this.refractionTarget?.dispose();
    this.bloomPass.dispose();
    this.gtaoPass.dispose?.();
    this.outputPass.dispose();
    this.cinematicPass.dispose();
    this.renderPass.dispose();
    this.composer.dispose();
  }
}
