import * as THREE from 'three';
import { addShaderHook, fxTime, lowPowerRendering } from './effects.ts';

// ---------------------------------------------------------------------------
// Sky dome with volumetric cloud deck + golden-hour sun
// ---------------------------------------------------------------------------

const SKY_VERTEX = /* glsl */ `
  varying vec3 vDir;
  void main() {
    vDir = normalize( position );
    vec4 mvPosition = modelViewMatrix * vec4( position, 1.0 );
    gl_Position = projectionMatrix * mvPosition;
  }
`;

const skyFbmOctaves = lowPowerRendering ? 2 : 4;
const skyFbmNormalise = lowPowerRendering ? 1.25 : 1.0;

const SKY_FRAGMENT = /* glsl */ `
  uniform vec3 uSunDir;
  uniform float uTime;
  uniform float uCloudCover;
  uniform vec3 uZenith;
  uniform vec3 uMid;
  uniform vec3 uHorizon;
  uniform vec3 uGround;
  uniform vec3 uSunColor;
  uniform vec3 uCloudShade;
  uniform vec3 uCloudLit;
  varying vec3 vDir;

  float fxSkyHash( vec2 p ) { return fract( sin( dot( p, vec2( 127.1, 311.7 ) ) ) * 43758.5453 ); }
  float fxSkyNoise( vec2 p ) {
    vec2 i = floor( p );
    vec2 f = fract( p );
    f = f * f * ( 3.0 - 2.0 * f );
    return mix( mix( fxSkyHash( i ), fxSkyHash( i + vec2( 1.0, 0.0 ) ), f.x ),
                mix( fxSkyHash( i + vec2( 0.0, 1.0 ) ), fxSkyHash( i + vec2( 1.0, 1.0 ) ), f.x ), f.y );
  }
  float fxSkyFbm( vec2 p ) {
    float value = 0.0;
    float amplitude = 0.55;
    for ( int i = 0; i < ${skyFbmOctaves}; i ++ ) {
      value += amplitude * fxSkyNoise( p );
      p = p * 2.03 + vec2( 13.7, 7.1 );
      amplitude *= 0.5;
    }
    return value * ${skyFbmNormalise.toFixed(3)};
  }

  vec3 fxSkyBase( vec3 dir, vec3 sunDir ) {
    float h = dir.y;
    vec3 sky = mix( uHorizon, uMid, smoothstep( 0.0, 0.3, h ) );
    sky = mix( sky, uZenith, smoothstep( 0.24, 0.88, h ) );
    if ( h < 0.0 ) sky = mix( uHorizon * 0.5, uGround, smoothstep( 0.0, -0.22, h ) );
    float cosSun = max( dot( dir, sunDir ), 0.0 );
    float disc = smoothstep( 0.9992, 0.99972, cosSun );
    float halo = pow( cosSun, 200.0 ) * 2.4 + pow( cosSun, 26.0 ) * 0.32 + pow( cosSun, 6.0 ) * 0.1;
    return sky + uSunColor * ( disc * 9.0 + halo );
  }

  float fxCloudField( vec2 p ) {
    float base = fxSkyFbm( p * 0.85 );
    float detail = fxSkyFbm( p * 2.9 + vec2( 11.3, 4.7 ) );
    ${lowPowerRendering ? 'float billow = 0.0;' : 'float billow = fxSkyFbm( p * 6.1 + vec2( 3.1, 9.2 ) );'}
    return base * 0.62 + detail * 0.28 + billow * ${lowPowerRendering ? '0.0' : '0.10'};
  }

  void main() {
    vec3 dir = normalize( vDir );
    vec3 sunDir = normalize( uSunDir );
    vec3 color = fxSkyBase( dir, sunDir );
    float cosSun = max( dot( dir, sunDir ), 0.0 );
    if ( dir.y > 0.012 ) {
      float wind = uTime * 0.009;
      vec2 p = dir.xz / max( dir.y + 0.17, 0.05 ) * 1.2 + vec2( wind, wind * 0.42 );
      float field = fxCloudField( p );
      float threshold = 0.62 - uCloudCover * 0.3;
      float density = smoothstep( threshold, threshold + 0.055, field );
      float thick = smoothstep( threshold + 0.04, threshold + 0.17, field );
      vec2 sunXZ = normalize( sunDir.xz + vec2( 0.0001, 0.0001 ) );
      float towardSun = fxCloudField( p + sunXZ * 0.16 );
      ${lowPowerRendering ? 'float awaySun = field;' : 'float awaySun = fxCloudField( p - sunXZ * 0.16 );'}
      float lit = clamp( 0.3 + ( field - towardSun ) * 11.0 + ( awaySun - field ) * 2.5 + pow( cosSun, 3.0 ) * 0.28, 0.0, 1.0 );
      lit *= 1.0 - thick * 0.32;
      vec3 cloudCol = mix( uCloudShade, uCloudLit, lit );
      cloudCol += uSunColor * pow( cosSun, 6.0 ) * 1.5 * ( 0.25 + 0.75 * lit );
      float fade = smoothstep( 0.012, 0.075, dir.y );
      color = mix( color, cloudCol, density * fade * 0.96 );
    }
    gl_FragColor = vec4( max( color, vec3( 0.0 ) ), 1.0 );
  }
`;

export interface SkyPalette {
  zenith: [number, number, number];
  mid: [number, number, number];
  horizon: [number, number, number];
  ground: [number, number, number];
  sunColor: [number, number, number];
  cloudShade: [number, number, number];
  cloudLit: [number, number, number];
}

export const SKY_PALETTES = {
  golden: {
    zenith: [0.035, 0.06, 0.19],
    mid: [0.38, 0.24, 0.42],
    horizon: [1.28, 0.55, 0.2],
    ground: [0.11, 0.075, 0.07],
    sunColor: [1.0, 0.6, 0.3],
    cloudShade: [0.13, 0.1, 0.24],
    cloudLit: [2.1, 1.18, 0.74],
  },
  ivory: {
    zenith: [0.06, 0.13, 0.34],
    mid: [0.24, 0.39, 0.64],
    horizon: [0.98, 0.8, 0.58],
    ground: [0.16, 0.15, 0.13],
    sunColor: [1.0, 0.86, 0.68],
    cloudShade: [0.24, 0.28, 0.44],
    cloudLit: [1.5, 1.44, 1.36],
  },
  rose: {
    zenith: [0.12, 0.05, 0.22],
    mid: [0.52, 0.22, 0.38],
    horizon: [1.15, 0.5, 0.4],
    ground: [0.12, 0.07, 0.07],
    sunColor: [1.0, 0.58, 0.4],
    cloudShade: [0.22, 0.1, 0.24],
    cloudLit: [1.6, 0.86, 0.68],
  },
  midnight: {
    zenith: [0.008, 0.012, 0.04],
    mid: [0.03, 0.045, 0.12],
    horizon: [0.12, 0.15, 0.26],
    ground: [0.02, 0.025, 0.04],
    sunColor: [0.85, 0.9, 1.0],
    cloudShade: [0.02, 0.03, 0.06],
    cloudLit: [0.22, 0.26, 0.38],
  },
  garden: {
    zenith: [0.04, 0.12, 0.36],
    mid: [0.2, 0.46, 0.74],
    horizon: [1.0, 0.86, 0.64],
    ground: [0.1, 0.14, 0.09],
    sunColor: [1.0, 0.9, 0.72],
    cloudShade: [0.24, 0.3, 0.46],
    cloudLit: [1.5, 1.46, 1.38],
  },
} satisfies Record<string, SkyPalette>;

export type SkyPaletteId = keyof typeof SKY_PALETTES;

function applyPaletteUniforms(uniforms: Record<string, { value: unknown }>, palette: SkyPalette): void {
  const vec = (key: string, value: [number, number, number]): void => {
    const uniform = uniforms[key];
    if (uniform && uniform.value instanceof THREE.Color) uniform.value.setRGB(value[0], value[1], value[2]);
    else if (uniform) uniform.value = new THREE.Color(value[0], value[1], value[2]);
  };
  vec('uZenith', palette.zenith);
  vec('uMid', palette.mid);
  vec('uHorizon', palette.horizon);
  vec('uGround', palette.ground);
  vec('uSunColor', palette.sunColor);
  vec('uCloudShade', palette.cloudShade);
  vec('uCloudLit', palette.cloudLit);
}

export interface SkyDomeHandle {
  mesh: THREE.Mesh;
  material: THREE.ShaderMaterial;
  setSunDirection(direction: THREE.Vector3): void;
  setPalette(palette: SkyPalette, cloudCover?: number): void;
  dispose(): void;
}

export function createSkyDome(
  sunDirection: THREE.Vector3,
  cloudCover = 0.5,
  palette: SkyPalette = SKY_PALETTES.golden,
): SkyDomeHandle {
  const uniforms = {
    uSunDir: { value: sunDirection.clone().normalize() },
    uTime: fxTime,
    uCloudCover: { value: cloudCover },
    uZenith: { value: new THREE.Color() },
    uMid: { value: new THREE.Color() },
    uHorizon: { value: new THREE.Color() },
    uGround: { value: new THREE.Color() },
    uSunColor: { value: new THREE.Color() },
    uCloudShade: { value: new THREE.Color() },
    uCloudLit: { value: new THREE.Color() },
  };
  applyPaletteUniforms(uniforms as unknown as Record<string, { value: unknown }>, palette);
  const material = new THREE.ShaderMaterial({
    name: 'sky-dome-volumetric-clouds',
    uniforms,
    vertexShader: SKY_VERTEX,
    fragmentShader: SKY_FRAGMENT,
    side: THREE.BackSide,
    depthWrite: false,
    depthTest: false,
    fog: false,
  });
  const geometry = new THREE.SphereGeometry(72, lowPowerRendering ? 28 : 48, lowPowerRendering ? 14 : 24);
  const mesh = new THREE.Mesh(geometry, material);
  mesh.name = 'sky-dome';
  mesh.renderOrder = -1000;
  mesh.frustumCulled = false;
  return {
    mesh,
    material,
    setSunDirection(direction: THREE.Vector3) {
      uniforms.uSunDir.value.copy(direction).normalize();
    },
    setPalette(nextPalette: SkyPalette, nextCloudCover?: number) {
      applyPaletteUniforms(uniforms as unknown as Record<string, { value: unknown }>, nextPalette);
      if (nextCloudCover !== undefined) uniforms.uCloudCover.value = nextCloudCover;
    },
    dispose() {
      geometry.dispose();
      material.dispose();
    },
  };
}

export function createSkyEnvironment(
  renderer: THREE.WebGLRenderer,
  sunDirection: THREE.Vector3,
  palette: SkyPalette = SKY_PALETTES.golden,
  cloudCover = 0.4,
): { texture: THREE.Texture; dispose(): void } | null {
  try {
    const pmrem = new THREE.PMREMGenerator(renderer);
    const envScene = new THREE.Scene();
    const geometry = new THREE.SphereGeometry(10, 32, 16);
    const uniforms = {
      uSunDir: { value: sunDirection.clone().normalize() },
      uTime: { value: 0 },
      uCloudCover: { value: cloudCover },
      uZenith: { value: new THREE.Color() },
      uMid: { value: new THREE.Color() },
      uHorizon: { value: new THREE.Color() },
      uGround: { value: new THREE.Color() },
      uSunColor: { value: new THREE.Color() },
      uCloudShade: { value: new THREE.Color() },
      uCloudLit: { value: new THREE.Color() },
    };
    applyPaletteUniforms(uniforms as unknown as Record<string, { value: unknown }>, palette);
    const material = new THREE.ShaderMaterial({
      uniforms,
      vertexShader: SKY_VERTEX,
      fragmentShader: SKY_FRAGMENT,
      side: THREE.BackSide,
      depthWrite: false,
    });
    const mesh = new THREE.Mesh(geometry, material);
    envScene.add(mesh);
    const target = pmrem.fromScene(envScene, 0.04, 0.1, 50);
    geometry.dispose();
    material.dispose();
    pmrem.dispose();
    return {
      texture: target.texture,
      dispose() {
        target.dispose();
      },
    };
  } catch (error) {
    console.warn('Sky environment generation failed; using the studio environment instead.', error);
    return null;
  }
}

// ---------------------------------------------------------------------------
// Wind sway & cloth wave hooks
// ---------------------------------------------------------------------------

export function addWindSway(
  material: THREE.Material,
  options: { strength?: number; speed?: number; heightWeight?: number; anchorTop?: boolean } = {},
): void {
  const strength = options.strength ?? 0.04;
  const speed = options.speed ?? 1.2;
  const heightWeight = options.heightWeight ?? 1;
  const anchorTop = options.anchorTop ?? false;
  addShaderHook(material, `fx-wind-${strength}-${speed}-${heightWeight}-${anchorTop ? 't' : 'b'}`, (shader) => {
    if (shader.vertexShader.includes('fxWindSway')) return;
    shader.uniforms.uFxWindTime = fxTime;
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
uniform float uFxWindTime;`,
      )
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
{
  vec4 fxSwayWorld = modelMatrix * vec4( transformed, 1.0 );
  #ifdef USE_INSTANCING
    fxSwayWorld = modelMatrix * instanceMatrix * vec4( transformed, 1.0 );
  #endif
  float fxSwayPhase = fxSwayWorld.x * 0.7 + fxSwayWorld.z * 0.9;
  float fxSwayWeight = pow( clamp( ${anchorTop ? '1.0 - uv.y' : 'uv.y'}, 0.0, 1.0 ), 1.2 ) * ${heightWeight.toFixed(2)};
  float fxSway = sin( uFxWindTime * ${speed.toFixed(2)} + fxSwayPhase ) * ${strength.toFixed(3)};
  float fxSway2 = sin( uFxWindTime * ${(speed * 2.3).toFixed(2)} + fxSwayPhase * 1.9 ) * ${(strength * 0.35).toFixed(3)};
  transformed.x += ( fxSway + fxSway2 ) * fxSwayWeight;
  transformed.z += ( fxSway * 0.6 - fxSway2 ) * fxSwayWeight;
}`,
      );
  });
}

export function addClothWave(material: THREE.Material, options: { strength?: number; speed?: number; hang?: boolean } = {}): void {
  const strength = options.strength ?? 0.13;
  const speed = options.speed ?? 2.1;
  const hang = options.hang ?? true;
  addShaderHook(material, `fx-cloth-wave-${strength}-${speed}-${hang ? 'hang' : 'free'}`, (shader) => {
    if (shader.vertexShader.includes('fxClothWave')) return;
    shader.uniforms.uFxClothTime = fxTime;
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
uniform float uFxClothTime;`,
      )
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
{
  float fxClothAnchor = ${hang ? '( uv.y )' : '( 1.0 - uv.y )'};
  float fxClothWeight = pow( clamp( 1.0 - fxClothAnchor, 0.0, 1.0 ), 1.35 );
  vec4 fxClothWorld = modelMatrix * vec4( position, 1.0 );
  float fxClothPhase = fxClothWorld.x * 1.3 + fxClothWorld.z * 1.1;
  float fxClothWave = sin( uFxClothTime * ${speed.toFixed(2)} + uv.y * 4.2 + fxClothPhase );
  float fxClothRipple = sin( uFxClothTime * ${(speed * 1.9).toFixed(2)} + uv.x * 6.0 + uv.y * 2.0 + fxClothPhase * 0.5 );
  transformed.z += ( fxClothWave * 0.7 + fxClothRipple * 0.3 ) * ${strength.toFixed(3)} * fxClothWeight;
  transformed.x += fxClothWave * ${(strength * 0.25).toFixed(3)} * fxClothWeight;
}`,
      );
  });
}

// ---------------------------------------------------------------------------
// GPU particle systems (mist / spray, drifting petals, embers)
// ---------------------------------------------------------------------------

export type ParticleKind = 'mist' | 'petal' | 'ember';

export interface ParticleSystemOptions {
  kind: ParticleKind;
  count: number;
  texture: THREE.Texture;
  origin?: [number, number, number];
  area?: [number, number, number];
  color?: THREE.ColorRepresentation;
  size?: number;
  opacity?: number;
  speed?: number;
  seed?: number;
}

const PARTICLE_VERTEX = /* glsl */ `
  attribute vec4 aSeed;
  attribute float aSize;
  uniform float uTime;
  uniform float uPixelHeight;
  uniform vec3 uOrigin;
  uniform vec3 uArea;
  uniform float uSize;
  uniform float uOpacity;
  uniform float uSpeed;
  uniform int uKind;
  varying float vAlpha;
  varying vec4 vSeed;

  void main() {
    vec3 pos = uOrigin;
    float alpha = uOpacity;
    float sizeMul = aSize;
    if ( uKind == 0 ) {
      // Mist / spray: rising, expanding, drifting with the breeze.
      float life = fract( uTime * uSpeed * ( 0.35 + aSeed.x * 0.3 ) + aSeed.y );
      vec3 offset = vec3(
        ( aSeed.z - 0.5 ) * uArea.x * ( 0.25 + life * 1.1 ) + life * uArea.x * 0.12,
        life * uArea.y * ( 0.6 + aSeed.w * 0.6 ),
        ( aSeed.w - 0.5 ) * uArea.z * ( 0.4 + life * 0.6 ) + life * uArea.z * 0.1
      );
      pos += offset;
      sizeMul *= 0.55 + life * 1.6;
      alpha *= smoothstep( 0.0, 0.18, life ) * ( 1.0 - smoothstep( 0.55, 1.0, life ) );
    } else if ( uKind == 1 ) {
      // Falling petals: tumble slowly through the courtyard with side-to-side sway.
      float life = fract( uTime * uSpeed * ( 0.35 + aSeed.x * 0.25 ) + aSeed.y );
      float phase = aSeed.z * 6.28318;
      float sway = sin( uTime * ( 0.8 + aSeed.w * 0.7 ) + phase ) * ( 0.45 + life * 0.8 );
      pos.x += ( aSeed.w - 0.5 ) * uArea.x + sway + life * 0.9;
      pos.y += uArea.y * ( 0.25 + 0.75 * ( 1.0 - life ) ) * 0.9;
      pos.z += ( aSeed.z - 0.5 ) * uArea.z + cos( uTime * 0.7 + phase ) * 0.55;
      alpha *= smoothstep( 0.0, 0.08, life ) * ( 1.0 - smoothstep( 0.86, 1.0, life ) );
    } else {
      // Embers / fireflies: lazily orbiting around lanterns and branches.
      float phase = aSeed.x * 6.28318 + uTime * uSpeed * ( 0.22 + aSeed.y * 0.25 );
      float radius = 0.25 + aSeed.z * 0.75;
      pos += vec3(
        cos( phase ) * radius * ( 0.6 + aSeed.w * 0.5 ),
        sin( uTime * ( 0.5 + aSeed.w * 0.6 ) + aSeed.y * 6.28 ) * 0.35 + aSeed.z * uArea.y,
        sin( phase * 0.9 ) * radius * ( 0.6 + aSeed.w * 0.4 )
      );
      float pulse = 0.55 + 0.45 * sin( uTime * ( 1.4 + aSeed.x ) + aSeed.w * 9.0 );
      alpha *= pulse;
    }
    vec4 mvPosition = modelViewMatrix * vec4( pos, 1.0 );
    gl_Position = projectionMatrix * mvPosition;
    float pointScale = uPixelHeight * projectionMatrix[ 1 ][ 1 ] * 0.5;
    gl_PointSize = clamp( uSize * sizeMul * pointScale / max( -mvPosition.z, 0.1 ), 1.0, 180.0 );
    vAlpha = alpha;
    vSeed = aSeed;
  }
`;

const PARTICLE_FRAGMENT = /* glsl */ `
  uniform sampler2D uMap;
  uniform vec3 uColor;
  uniform float uTime;
  varying float vAlpha;
  varying vec4 vSeed;
  void main() {
    vec2 p = gl_PointCoord - 0.5;
    float angle = vSeed.x * 6.28318 + uTime * ( 0.6 + vSeed.y * 2.2 );
    float c = cos( angle );
    float s = sin( angle );
    vec2 rotated = vec2( p.x * c - p.y * s, p.x * s + p.y * c ) + 0.5;
    vec4 tex = texture2D( uMap, rotated );
    float alpha = tex.a * vAlpha;
    if ( alpha < 0.01 ) discard;
    gl_FragColor = vec4( tex.rgb * uColor, alpha );
  }
`;

export function createParticleSystem(options: ParticleSystemOptions): THREE.Points {
  const count = lowPowerRendering ? Math.max(6, Math.round(options.count * 0.45)) : options.count;
  const seeds = new Float32Array(count * 4);
  const sizes = new Float32Array(count);
  const positions = new Float32Array(count * 3);
  let state = (Math.floor(Math.abs(options.seed ?? 1)) + 11) * 2654435761;
  const rand = (): number => {
    state = (state * 1664525 + 1013904223) >>> 0;
    return state / 0x100000000;
  };
  for (let i = 0; i < count; i++) {
    seeds[i * 4] = rand();
    seeds[i * 4 + 1] = rand();
    seeds[i * 4 + 2] = rand();
    seeds[i * 4 + 3] = rand();
    sizes[i] = options.kind === 'petal' ? 0.7 + rand() * 0.6 : 0.6 + rand() * 0.7;
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geometry.setAttribute('aSeed', new THREE.BufferAttribute(seeds, 4));
  geometry.setAttribute('aSize', new THREE.BufferAttribute(sizes, 1));
  const origin = options.origin ?? [0, 0, 0];
  const area = options.area ?? [4, 2, 4];
  const kindIndex = options.kind === 'mist' ? 0 : options.kind === 'petal' ? 1 : 2;
  const material = new THREE.ShaderMaterial({
    name: `fx-particles-${options.kind}`,
    uniforms: {
      uMap: { value: options.texture },
      uTime: fxTime,
      uPixelHeight: { value: 800 },
      uOrigin: { value: new THREE.Vector3(origin[0], origin[1], origin[2]) },
      uArea: { value: new THREE.Vector3(area[0], area[1], area[2]) },
      uColor: { value: new THREE.Color(options.color ?? '#ffffff') },
      uSize: { value: options.size ?? (options.kind === 'petal' ? 0.085 : options.kind === 'ember' ? 0.075 : 0.55) },
      uOpacity: { value: options.opacity ?? (options.kind === 'petal' ? 0.95 : 0.55) },
      uSpeed: { value: options.speed ?? (options.kind === 'petal' ? 0.075 : options.kind === 'ember' ? 0.45 : 0.42) },
      uKind: { value: kindIndex },
    },
    vertexShader: PARTICLE_VERTEX,
    fragmentShader: PARTICLE_FRAGMENT,
    transparent: true,
    depthWrite: false,
    depthTest: true,
    blending: options.kind === 'ember' ? THREE.AdditiveBlending : THREE.NormalBlending,
    fog: false,
  });
  const points = new THREE.Points(geometry, material);
  points.name = `fx-particles-${options.kind}`;
  points.frustumCulled = false;
  points.renderOrder = options.kind === 'ember' ? 8 : 7;
  points.layers.set(1);
  return points;
}

// ---------------------------------------------------------------------------
// Flow-mapped waterfall sheet
// ---------------------------------------------------------------------------

const FLOW_NOISE_GLSL = /* glsl */ `
float fxFlowHash( vec2 p ) { return fract( sin( dot( p, vec2( 127.1, 311.7 ) ) ) * 43758.5453 ); }
float fxFlowNoise( vec2 p ) {
  vec2 i = floor( p );
  vec2 f = fract( p );
  f = f * f * ( 3.0 - 2.0 * f );
  return mix( mix( fxFlowHash( i ), fxFlowHash( i + vec2( 1.0, 0.0 ) ), f.x ),
              mix( fxFlowHash( i + vec2( 0.0, 1.0 ) ), fxFlowHash( i + vec2( 1.0, 1.0 ) ), f.x ), f.y );
}
float fxFlowFbm( vec2 p ) {
  float value = 0.0;
  float amplitude = 0.55;
  for ( int i = 0; i < 3; i ++ ) {
    value += amplitude * fxFlowNoise( p );
    p = p * 2.07 + vec2( 9.3, 4.1 );
    amplitude *= 0.5;
  }
  return value;
}
`;

export interface WaterfallMaterialOptions {
  flowMap: THREE.Texture;
  color?: THREE.ColorRepresentation;
  foamColor?: THREE.ColorRepresentation;
  speed?: number;
  opacity?: number;
  sunDirection?: THREE.Vector3;
}

export function createWaterfallMaterial(options: WaterfallMaterialOptions): THREE.ShaderMaterial {
  const sunDir = (options.sunDirection ?? new THREE.Vector3(-0.4, 0.35, -0.85)).clone().normalize();
  return new THREE.ShaderMaterial({
    name: 'fx-waterfall-flowmap',
    uniforms: {
      tFlowMap: { value: options.flowMap },
      uTime: fxTime,
      uColor: { value: new THREE.Color(options.color ?? '#16323d') },
      uFoamColor: { value: new THREE.Color(options.foamColor ?? '#f4f6ef') },
      uSpeed: { value: options.speed ?? 1.0 },
      uOpacity: { value: options.opacity ?? 0.94 },
      uSunDir: { value: sunDir },
    },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4( position, 1.0 );
      }
    `,
    fragmentShader: /* glsl */ `
      uniform sampler2D tFlowMap;
      uniform float uTime;
      uniform vec3 uColor;
      uniform vec3 uFoamColor;
      uniform float uSpeed;
      uniform float uOpacity;
      uniform vec3 uSunDir;
      varying vec2 vUv;
      ${FLOW_NOISE_GLSL}

      float fxStreaks( vec2 uv ) {
        float warped = uv.x * 9.0 + sin( uv.y * 7.0 + uv.x * 4.0 ) * 0.6;
        float body = fxFlowFbm( vec2( warped, uv.y * 2.1 ) );
        float fine = fxFlowNoise( vec2( uv.x * 26.0 + uv.y * 3.0, uv.y * 8.0 ) );
        return body * 0.7 + fine * 0.3;
      }

      void main() {
        vec2 flowSampleUv = vec2( vUv.x * 2.0, vUv.y * 2.0 );
        vec2 flow = texture2D( tFlowMap, flowSampleUv ).rg * 2.0 - 1.0;
        float flowSpeed = texture2D( tFlowMap, flowSampleUv ).b;
        float tPhase = uTime * uSpeed * 0.75;
        // Two-phase flow-map advection hides the visible tiling reset.
        float phaseA = fract( tPhase );
        float phaseB = fract( tPhase + 0.5 );
        float blend = 1.0 - abs( 2.0 * fract( tPhase ) - 1.0 );
        vec2 baseUv = vec2( vUv.x, vUv.y );
        float sampleA = fxStreaks( baseUv + flow * flowSpeed * phaseA * 0.55 );
        float sampleB = fxStreaks( baseUv + flow * flowSpeed * phaseB * 0.55 + vec2( 0.0, 1.37 ) );
        float streaks = mix( sampleB, sampleA, blend );
        float foam = smoothstep( 0.42, 0.82, streaks );
        // Churn at the top lip and splash at the bottom.
        float lip = smoothstep( 0.9, 1.0, vUv.y ) * 0.75;
        float splash = smoothstep( 0.12, 0.0, vUv.y ) * 0.9;
        foam = clamp( foam + lip + splash, 0.0, 1.0 );
        float edges = smoothstep( 0.0, 0.12, vUv.x ) * smoothstep( 1.0, 0.88, vUv.x );
        float fadeBottom = smoothstep( 0.0, 0.05, vUv.y );
        vec3 waterCol = mix( uColor, uFoamColor, foam * 0.88 );
        float lightCatch = pow( max( foam, 0.0 ), 2.0 ) * 0.8 + 0.2;
        vec3 sunTint = vec3( 1.0, 0.78, 0.55 ) * lightCatch;
        vec3 color = waterCol * ( 0.55 + 0.45 * sunTint ) + sunTint * 0.12 * foam;
        float alpha = edges * fadeBottom * ( 0.35 + foam * 0.65 ) * uOpacity;
        if ( alpha < 0.004 ) discard;
        gl_FragColor = vec4( color, alpha );
      }
    `,
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.NormalBlending,
    fog: false,
  });
}

// ---------------------------------------------------------------------------
// Caustics overlay hook for the koi channel floors
// ---------------------------------------------------------------------------

export function addCaustics(material: THREE.Material, options: { strength?: number; color?: THREE.ColorRepresentation } = {}): void {
  const uniforms = {
    uFxCausticStrength: { value: options.strength ?? 0.65 },
    uFxCausticColor: { value: new THREE.Color(options.color ?? '#ffd9a0') },
    uFxCausticTime: fxTime,
  };
  addShaderHook(material, 'fx-caustics', (shader) => {
    if (shader.fragmentShader.includes('uFxCausticStrength')) return;
    shader.uniforms.uFxCausticStrength = uniforms.uFxCausticStrength;
    shader.uniforms.uFxCausticColor = uniforms.uFxCausticColor;
    shader.uniforms.uFxCausticTime = uniforms.uFxCausticTime;
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
varying vec3 vFxCausticWorld;`,
      )
      .replace(
        '#include <project_vertex>',
        `#include <project_vertex>
vFxCausticWorld = ( modelMatrix * vec4( transformed, 1.0 ) ).xyz;`,
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
uniform float uFxCausticStrength;
uniform vec3 uFxCausticColor;
uniform float uFxCausticTime;
varying vec3 vFxCausticWorld;
float fxCausticHash( vec2 p ) { return fract( sin( dot( p, vec2( 127.1, 311.7 ) ) ) * 43758.5453 ); }
float fxCausticNoise( vec2 p ) {
  vec2 i = floor( p );
  vec2 f = fract( p );
  f = f * f * ( 3.0 - 2.0 * f );
  return mix( mix( fxCausticHash( i ), fxCausticHash( i + vec2( 1.0, 0.0 ) ), f.x ),
              mix( fxCausticHash( i + vec2( 0.0, 1.0 ) ), fxCausticHash( i + vec2( 1.0, 1.0 ) ), f.x ), f.y );
}
float fxCausticLayer( vec2 p, float time ) {
  vec2 q = p * 3.2;
  q += vec2( sin( q.y * 1.6 + time * 0.9 ), cos( q.x * 1.3 - time * 0.8 ) ) * 0.65;
  float n = fxCausticNoise( q ) * 0.62 + fxCausticNoise( q * 2.1 + vec2( 3.7, 1.3 ) ) * 0.38;
  float ridge = 1.0 - abs( n * 2.0 - 1.0 );
  return pow( clamp( ridge, 0.0, 1.0 ), 5.0 );
}`,
      )
      .replace(
        '#include <opaque_fragment>',
        `{
  vec2 cPos = vec2( vFxCausticWorld.x, vFxCausticWorld.z + vFxCausticWorld.y * 0.35 );
  float caustic = fxCausticLayer( cPos, uFxCausticTime * 0.9 );
  caustic += fxCausticLayer( cPos * 1.37 + vec2( 4.1, 2.3 ), uFxCausticTime * 1.13 + 2.0 ) * 0.7;
  outgoingLight += uFxCausticColor * caustic * uFxCausticStrength * 0.75;
  outgoingLight += diffuseColor.rgb * caustic * uFxCausticStrength * 0.35;
}
#include <opaque_fragment>`,
      );
  });
}

// ---------------------------------------------------------------------------
// SDF raymarched guardian statue (signed distance field -> smooth sculpture)
// ---------------------------------------------------------------------------

export interface SdfStatueOptions {
  sunDirection: THREE.Vector3;
  stoneColor?: THREE.ColorRepresentation;
  sunColor?: THREE.ColorRepresentation;
  ambientColor?: THREE.ColorRepresentation;
  scale?: number;
}

export function createSdfStatue(options: SdfStatueOptions): THREE.Mesh {
  const sunDir = options.sunDirection.clone().normalize();
  const uniforms = {
    uSunDir: { value: sunDir },
    uSunColor: { value: new THREE.Color(options.sunColor ?? '#ffb46e') },
    uAmbientColor: { value: new THREE.Color(options.ambientColor ?? '#5b6a9a') },
    uStoneColor: { value: new THREE.Color(options.stoneColor ?? '#cfc6b8') },
    uInvModel: { value: new THREE.Matrix4() },
    uModelWorld: { value: new THREE.Matrix4() },
    uModelViewProjection: { value: new THREE.Matrix4() },
  };
  const material = new THREE.ShaderMaterial({
    name: 'fx-sdf-guardian-statue',
    uniforms,
    vertexShader: /* glsl */ `
      varying vec3 vLocal;
      varying vec3 vWorldPos;
      void main() {
        vLocal = position;
        vec4 world = modelMatrix * vec4( position, 1.0 );
        vWorldPos = world.xyz;
        gl_Position = projectionMatrix * viewMatrix * world;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 uSunDir;
      uniform vec3 uSunColor;
      uniform vec3 uAmbientColor;
      uniform vec3 uStoneColor;
      uniform mat4 uInvModel;
      uniform mat4 uModelWorld;
      uniform mat4 uModelViewProjection;
      varying vec3 vLocal;
      varying vec3 vWorldPos;

      float fxSdfHash( vec3 p ) {
        p = fract( p * 0.3183099 + vec3( 0.1, 0.2, 0.3 ) );
        p *= 17.0;
        return fract( p.x * p.y * p.z * ( p.x + p.y + p.z ) );
      }
      float fxSdfNoise( vec3 x ) {
        vec3 i = floor( x );
        vec3 f = fract( x );
        f = f * f * ( 3.0 - 2.0 * f );
        return mix(
          mix( mix( fxSdfHash( i ), fxSdfHash( i + vec3( 1.0, 0.0, 0.0 ) ), f.x ),
               mix( fxSdfHash( i + vec3( 0.0, 1.0, 0.0 ) ), fxSdfHash( i + vec3( 1.0, 1.0, 0.0 ) ), f.x ), f.y ),
          mix( mix( fxSdfHash( i + vec3( 0.0, 0.0, 1.0 ) ), fxSdfHash( i + vec3( 1.0, 0.0, 1.0 ) ), f.x ),
               mix( fxSdfHash( i + vec3( 0.0, 1.0, 1.0 ) ), fxSdfHash( i + vec3( 1.0, 1.0, 1.0 ) ), f.x ), f.y ),
          f.z
        );
      }
      float sdEllipsoid( vec3 p, vec3 r ) {
        float k0 = length( p / r );
        float k1 = length( p / ( r * r ) );
        return k0 * ( k0 - 1.0 ) / k1;
      }
      float sdCapsule( vec3 p, vec3 a, vec3 b, float r ) {
        vec3 pa = p - a;
        vec3 ba = b - a;
        float h = clamp( dot( pa, ba ) / dot( ba, ba ), 0.0, 1.0 );
        return length( pa - ba * h ) - r;
      }
      float sdBox( vec3 p, vec3 b ) {
        vec3 q = abs( p ) - b;
        return length( max( q, 0.0 ) ) + min( max( q.x, max( q.y, q.z ) ), 0.0 );
      }
      float smin( float a, float b, float k ) {
        float h = clamp( 0.5 + 0.5 * ( b - a ) / k, 0.0, 1.0 );
        return mix( b, a, h ) - k * h * ( 1.0 - h );
      }
      float fxSdfMap( vec3 p ) {
        float d = sdEllipsoid( p - vec3( 0.0, 0.02, -0.14 ), vec3( 0.27, 0.35, 0.33 ) );
        d = smin( d, sdEllipsoid( p - vec3( 0.0, 0.3, 0.15 ), vec3( 0.24, 0.3, 0.22 ) ), 0.08 );
        d = smin( d, sdEllipsoid( p - vec3( 0.0, 0.58, 0.2 ), vec3( 0.21, 0.2, 0.22 ) ), 0.06 );
        d = smin( d, sdBox( p - vec3( 0.0, 0.54, 0.4 ), vec3( 0.11, 0.08, 0.13 ) ), 0.05 );
        d = smin( d, sdEllipsoid( p - vec3( 0.0, 0.71, 0.33 ), vec3( 0.17, 0.1, 0.1 ) ), 0.05 );
        d = smin( d, sdEllipsoid( p - vec3( 0.0, 0.4, -0.05 ), vec3( 0.28, 0.21, 0.19 ) ), 0.08 );
        d = smin( d, sdCapsule( p, vec3( 0.0, 0.08, -0.4 ), vec3( 0.12, 0.4, -0.35 ), 0.05 ), 0.05 );
        d = smin( d, sdEllipsoid( p - vec3( 0.16, 0.48, -0.31 ), vec3( 0.06, 0.09, 0.06 ) ), 0.04 );
        for ( int s = 0; s < 2; s ++ ) {
          float side = s == 0 ? -1.0 : 1.0;
          d = smin( d, sdEllipsoid( p - vec3( side * 0.17, -0.24, 0.2 ), vec3( 0.12, 0.3, 0.17 ) ), 0.07 );
          d = smin( d, sdCapsule( p, vec3( side * 0.15, -0.24, 0.3 ), vec3( side * 0.15, -0.5, 0.36 ), 0.07 ), 0.04 );
          d = smin( d, sdEllipsoid( p - vec3( side * 0.15, -0.52, 0.41 ), vec3( 0.09, 0.06, 0.13 ) ), 0.04 );
          d = smin( d, sdEllipsoid( p - vec3( side * 0.22, -0.22, -0.22 ), vec3( 0.15, 0.28, 0.24 ) ), 0.1 );
          d = smin( d, sdEllipsoid( p - vec3( side * 0.16, 0.75, 0.22 ), vec3( 0.06, 0.08, 0.05 ) ), 0.04 );
          d = smin( d, sdEllipsoid( p - vec3( side * 0.24, 0.5, 0.13 ), vec3( 0.08, 0.16, 0.1 ) ), 0.06 );
          d = smin( d, sdEllipsoid( p - vec3( side * 0.1, 0.64, 0.42 ), vec3( 0.045, 0.035, 0.035 ) ), 0.025 );
        }
        d = min( d, sdBox( p - vec3( 0.0, -0.54, 0.03 ), vec3( 0.32, 0.035, 0.42 ) ) - 0.004 );
        d += ( fxSdfNoise( p * 11.0 ) - 0.5 ) * 0.01;
        return d * 0.82;
      }
      vec3 fxSdfNormal( vec3 p ) {
        const float e = 0.0022;
        return normalize( vec3(
          fxSdfMap( p + vec3( e, 0.0, 0.0 ) ) - fxSdfMap( p - vec3( e, 0.0, 0.0 ) ),
          fxSdfMap( p + vec3( 0.0, e, 0.0 ) ) - fxSdfMap( p - vec3( 0.0, e, 0.0 ) ),
          fxSdfMap( p + vec3( 0.0, 0.0, e ) ) - fxSdfMap( p - vec3( 0.0, 0.0, e ) )
        ) );
      }

      void main() {
        vec3 ro = ( uInvModel * vec4( cameraPosition, 1.0 ) ).xyz;
        vec3 rd = normalize( vLocal - ro );
        float tMax = length( vLocal - ro );
        float t = 0.0;
        bool hit = false;
        for ( int i = 0; i < 72; i ++ ) {
          vec3 p = ro + rd * t;
          float d = fxSdfMap( p );
          if ( d < 0.0014 ) {
            hit = true;
            break;
          }
          t += max( d, 0.0015 );
          if ( t > tMax ) break;
        }
        if ( !hit ) discard;
        vec3 localHit = ro + rd * t;
        vec3 localNormal = fxSdfNormal( localHit );
        vec3 worldNormal = normalize( mat3( uModelWorld ) * localNormal );
        vec3 sunDir = normalize( uSunDir );
        vec3 viewDir = normalize( cameraPosition - vWorldPos );
        float ndl = max( dot( worldNormal, sunDir ), 0.0 );
        float wrap = clamp( dot( worldNormal, sunDir ) * 0.5 + 0.5, 0.0, 1.0 );
        float grain = fxSdfNoise( localHit * 16.0 );
        vec3 albedo = uStoneColor * ( 0.74 + 0.26 * grain );
        // Cheap SDF ambient occlusion: look along the normal for nearby stone.
        float occlusion = clamp( fxSdfMap( localHit + localNormal * 0.07 ) / 0.07, 0.0, 1.0 );
        float ambientFactor = 0.5 + 0.5 * occlusion;
        vec3 color = albedo * ( uSunColor * ( ndl * 0.95 + wrap * 0.16 ) + uAmbientColor * ambientFactor );
        float spec = pow( max( dot( reflect( -viewDir, worldNormal ), sunDir ), 0.0 ), 28.0 ) * 0.32;
        float rim = pow( 1.0 - max( dot( viewDir, worldNormal ), 0.0 ), 3.0 ) * 0.22;
        color += uSunColor * spec + vec3( 1.0, 0.72, 0.48 ) * rim;
        vec4 clip = uModelViewProjection * vec4( localHit, 1.0 );
        gl_FragDepth = clamp( clip.z / clip.w * 0.5 + 0.5, 0.0, 1.0 );
        gl_FragColor = vec4( color, 1.0 );
      }
    `,
  });
  // Tight bounding box around the SDF sculpture: x[-0.38,0.38], y[-0.6,0.94], z[-0.5,0.58]
  const geometry = new THREE.BoxGeometry(0.76, 1.54, 1.08);
  geometry.translate(0, 0.17, 0.04);
  const mesh = new THREE.Mesh(geometry, material);
  mesh.name = 'sdf-guardian-statue';
  const scale = options.scale ?? 1;
  mesh.scale.setScalar(scale);
  mesh.updateMatrixWorld(true);
  mesh.onBeforeRender = (_renderer, _scene, camera) => {
    mesh.updateMatrixWorld();
    const u = material.uniforms;
    (u.uInvModel!.value as THREE.Matrix4).copy(mesh.matrixWorld).invert();
    (u.uModelWorld!.value as THREE.Matrix4).copy(mesh.matrixWorld);
    (u.uModelViewProjection!.value as THREE.Matrix4).multiplyMatrices(
      camera.projectionMatrix,
      camera.matrixWorldInverse,
    ).multiply(mesh.matrixWorld);
  };
  mesh.castShadow = false;
  mesh.receiveShadow = false;
  return mesh;
}
