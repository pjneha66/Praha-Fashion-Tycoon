export type Gender = 'female' | 'male';

export const HAIR_STYLES = ['short', 'bob', 'long', 'bun', 'ponytail', 'curly', 'braid', 'fade'] as const;
export type HairStyleId = (typeof HAIR_STYLES)[number];
export const HAIR_STYLE_LABELS: Record<HairStyleId, string> = {
  short: 'Textured Short', bob: 'Sculpted Bob', long: 'Long Layers', bun: 'Top Knot',
  ponytail: 'High Ponytail', curly: 'Voluminous Curls', braid: 'Side Braid', fade: 'Clean Fade',
};

export const FOOTWEAR_IDS = ['sneakers', 'heels', 'boots', 'sandals', 'loafers'] as const;
export type FootwearId = (typeof FOOTWEAR_IDS)[number];
export const FOOTWEAR_LABELS: Record<FootwearId, string> = {
  sneakers: 'Sneakers', heels: 'Heels', boots: 'Boots', sandals: 'Sandals', loafers: 'Loafers',
};

export const ACCESSORY_IDS = ['none', 'handbag', 'tote', 'sunglasses', 'hat', 'necklace'] as const;
export type AccessoryId = (typeof ACCESSORY_IDS)[number];
export const ACCESSORY_LABELS: Record<AccessoryId, string> = {
  none: 'None', handbag: 'Handbag', tote: 'Shopping Tote', sunglasses: 'Sunglasses',
  hat: 'Wide-brim Hat', necklace: 'Gold Necklace',
};

export const EXPRESSION_IDS = ['neutral', 'smile', 'confident', 'surprised', 'serious'] as const;
export type ExpressionId = (typeof EXPRESSION_IDS)[number];

export const SKIN_TONES = ['#f0cdb4', '#dfb090', '#c88f6c', '#a86f4f', '#83543c', '#62402f', '#4b3026', '#f6dcc8'] as const;
export const HAIR_COLORS = ['#241b17', '#3d2a20', '#5b3a26', '#8a5a35', '#b98e5e', '#1b1d22', '#6f4a3a', '#d4c4a8'] as const;
export const EYE_COLORS = ['#4a3428', '#3c5c72', '#4f6e53', '#6d6259', '#5d7a8c', '#7b5836'] as const;

export const ANIMATION_CLIPS = [
  'idle', 'walk', 'run', 'sit', 'turn', 'shop', 'holdBags', 'examine', 'pose', 'runway',
] as const;
export type AnimationClipId = (typeof ANIMATION_CLIPS)[number];

export const ANIMATION_LABELS: Record<AnimationClipId, string> = {
  idle: 'Idle Breathing', walk: 'Walking', run: 'Running', sit: 'Sitting', turn: 'Turning',
  shop: 'Shopping', holdBags: 'Holding Bags', examine: 'Examining Clothes', pose: 'Fashion Pose',
  runway: 'Runway Walk',
};

export const CHARACTER_ANCHORS = [
  'root', 'pelvis', 'spine', 'chest', 'neck', 'head',
  'shoulderL', 'elbowL', 'wristL', 'shoulderR', 'elbowR', 'wristR',
  'hipL', 'kneeL', 'ankleL', 'hipR', 'kneeR', 'ankleR',
] as const;
export type AnchorId = (typeof CHARACTER_ANCHORS)[number];

export interface CharacterAppearance {
  gender: Gender;
  height: number;
  shoulders: number;
  bust: number;
  waist: number;
  hips: number;
  legs: number;
  skinTone: number;
  hairStyle: HairStyleId;
  hairColor: string;
  eyeColor: string;
  footwear: FootwearId;
  accessory: AccessoryId;
}

export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

export interface BodyFrame {
  rootScale: number;
  anchor: Record<AnchorId, Vec3>;
  hipHalfX: number;
  hipZ: number;
  hipJointX: number;
  hipJointY: number;
  waistHalfX: number;
  waistZ: number;
  chestHalfX: number;
  chestZ: number;
  shoulderHalf: number;
  upperArmLength: number;
  lowerArmLength: number;
  upperArmRadius: number;
  lowerArmRadius: number;
  thighRadius: number;
  calfRadius: number;
  headRadiusX: number;
  headRadiusY: number;
  headRadiusZ: number;
  pelvisY: number;
  waistY: number;
  chestY: number;
  shoulderY: number;
  neckY: number;
  headY: number;
  topY: number;
  kneeY: number;
  ankleY: number;
  footZ: number;
}

const clamp = (value: number, min: number, max: number): number => Math.max(min, Math.min(max, value));
const clampNumber = (value: unknown, min: number, max: number, fallback: number): number =>
  typeof value === 'number' && Number.isFinite(value) ? clamp(value, min, max) : fallback;

export function defaultAppearance(gender: Gender = 'female'): CharacterAppearance {
  return {
    gender,
    height: gender === 'female' ? 1.72 : 1.82,
    shoulders: gender === 'female' ? 0.94 : 1.08,
    bust: gender === 'female' ? 1.0 : 1.04,
    waist: gender === 'female' ? 0.92 : 1.0,
    hips: gender === 'female' ? 1.02 : 0.94,
    legs: 1,
    skinTone: 2,
    hairStyle: gender === 'female' ? 'long' : 'short',
    hairColor: HAIR_COLORS[1],
    eyeColor: EYE_COLORS[0],
    footwear: gender === 'female' ? 'heels' : 'loafers',
    accessory: 'none',
  };
}

export function normalizeAppearance(input: Partial<CharacterAppearance> | undefined): CharacterAppearance {
  const base = defaultAppearance(input?.gender === 'male' ? 'male' : 'female');
  return {
    gender: input?.gender === 'male' ? 'male' : 'female',
    height: clampNumber(input?.height, 1.5, 2.02, base.height),
    shoulders: clampNumber(input?.shoulders, 0.76, 1.28, base.shoulders),
    bust: clampNumber(input?.bust, 0.76, 1.34, base.bust),
    waist: clampNumber(input?.waist, 0.74, 1.36, base.waist),
    hips: clampNumber(input?.hips, 0.76, 1.36, base.hips),
    legs: clampNumber(input?.legs, 0.84, 1.16, base.legs),
    skinTone: Math.round(clampNumber(input?.skinTone, 0, SKIN_TONES.length - 1, base.skinTone)),
    hairStyle: input?.hairStyle && HAIR_STYLES.includes(input.hairStyle) ? input.hairStyle : base.hairStyle,
    hairColor: validHexColor(input?.hairColor) ? input!.hairColor! : base.hairColor,
    eyeColor: validHexColor(input?.eyeColor) ? input!.eyeColor! : base.eyeColor,
    footwear: input?.footwear && FOOTWEAR_IDS.includes(input.footwear) ? input.footwear : base.footwear,
    accessory: input?.accessory && ACCESSORY_IDS.includes(input.accessory) ? input.accessory : base.accessory,
  };
}

export function appearanceSignature(appearance: CharacterAppearance): string {
  return [
    appearance.gender, appearance.height.toFixed(2), appearance.shoulders.toFixed(2),
    appearance.bust.toFixed(2), appearance.waist.toFixed(2), appearance.hips.toFixed(2),
    appearance.legs.toFixed(2), appearance.skinTone, appearance.hairStyle, appearance.hairColor,
    appearance.eyeColor, appearance.footwear, appearance.accessory,
  ].join('|');
}

export function bodyFrame(appearanceInput: CharacterAppearance): BodyFrame {
  const appearance = normalizeAppearance(appearanceInput);
  const legs = appearance.legs;
  const ankleY = 0.07;
  const kneeY = 0.49 + (legs - 1) * 0.07;
  const hipJointY = 0.94 + (legs - 1) * 0.16;
  const pelvisY = hipJointY + 0.06;
  const waistY = pelvisY + 0.16;
  const chestY = waistY + 0.21;
  const shoulderY = chestY + 0.09;
  const neckY = shoulderY + 0.09;
  const headY = neckY + 0.13;
  const headRadiusY = 0.112;
  const topY = headY + headRadiusY;

  const shoulderHalf = 0.198 * appearance.shoulders;
  const chestHalfX = 0.162 * (appearance.shoulders * 0.45 + appearance.bust * 0.55);
  const chestZ = 0.106 * (0.35 + appearance.bust * 0.65);
  const waistHalfX = 0.125 * appearance.waist;
  const waistZ = 0.086 * appearance.waist;
  const hipHalfX = 0.168 * appearance.hips;
  const hipZ = 0.114 * appearance.hips;
  const hipJointX = hipHalfX * 0.5;

  const shoulderX = shoulderHalf * 0.92;
  const shoulderJointY = shoulderY - 0.028;
  const upperArmLength = 0.3;
  const lowerArmLength = 0.262;
  const upperArmOut = 0.042 + (appearance.shoulders - 0.94) * 0.028;
  const elbowOut = 0.024;
  const shoulderL: Vec3 = { x: -shoulderX, y: shoulderJointY, z: 0 };
  const elbowL: Vec3 = { x: shoulderL.x - upperArmOut, y: shoulderL.y - upperArmLength, z: 0.006 };
  const wristL: Vec3 = { x: elbowL.x - elbowOut, y: elbowL.y - lowerArmLength, z: 0.022 };
  const shoulderR: Vec3 = { x: shoulderX, y: shoulderJointY, z: 0 };
  const elbowR: Vec3 = { x: shoulderR.x + upperArmOut, y: shoulderR.y - upperArmLength, z: 0.006 };
  const wristR: Vec3 = { x: elbowR.x + elbowOut, y: elbowR.y - lowerArmLength, z: 0.022 };

  const hipL: Vec3 = { x: -hipJointX, y: hipJointY, z: 0 };
  const kneeL: Vec3 = { x: -hipJointX * 0.94, y: kneeY, z: 0.01 };
  const ankleL: Vec3 = { x: -hipJointX * 0.92, y: ankleY, z: 0 };
  const hipR: Vec3 = { x: hipJointX, y: hipJointY, z: 0 };
  const kneeR: Vec3 = { x: hipJointX * 0.94, y: kneeY, z: 0.01 };
  const ankleR: Vec3 = { x: hipJointX * 0.92, y: ankleY, z: 0 };

  const anchor: Record<AnchorId, Vec3> = {
    root: { x: 0, y: 0, z: 0 },
    pelvis: { x: 0, y: pelvisY, z: 0 },
    spine: { x: 0, y: waistY, z: 0 },
    chest: { x: 0, y: chestY, z: 0 },
    neck: { x: 0, y: neckY, z: 0 },
    head: { x: 0, y: headY, z: 0 },
    shoulderL, elbowL, wristL, shoulderR, elbowR, wristR,
    hipL, kneeL, ankleL, hipR, kneeR, ankleR,
  };

  return {
    rootScale: appearance.height / 1.8,
    anchor,
    hipHalfX, hipZ, hipJointX, hipJointY,
    waistHalfX, waistZ,
    chestHalfX, chestZ,
    shoulderHalf,
    upperArmLength, lowerArmLength,
    upperArmRadius: 0.044 + (appearance.shoulders - 0.94) * 0.014,
    lowerArmRadius: 0.034 + (appearance.shoulders - 0.94) * 0.008,
    thighRadius: 0.079 + (appearance.hips - 0.94) * 0.032,
    calfRadius: 0.052 + (appearance.hips - 0.94) * 0.012,
    headRadiusX: 0.088,
    headRadiusY,
    headRadiusZ: 0.098,
    pelvisY, waistY, chestY, shoulderY, neckY, headY, topY,
    kneeY, ankleY,
    footZ: 0.095,
  };
}

/**
 * Deterministic background shopper/audience appearance generator.
 * Uses the same character system as the player's model.
 */
export function seededAppearance(seed: number): CharacterAppearance {
  let state = (Math.floor(Math.abs(seed)) + 1) * 2654435761;
  const next = (): number => {
    state = (state * 1664525 + 1013904223) >>> 0;
    return state / 0x100000000;
  };
  const gender: Gender = next() > 0.5 ? 'female' : 'male';
  const base = defaultAppearance(gender);
  return normalizeAppearance({
    ...base,
    height: 1.6 + next() * 0.28,
    shoulders: 0.84 + next() * 0.34,
    bust: 0.84 + next() * 0.3,
    waist: 0.82 + next() * 0.3,
    hips: 0.84 + next() * 0.3,
    legs: 0.9 + next() * 0.2,
    skinTone: Math.floor(next() * SKIN_TONES.length),
    hairStyle: HAIR_STYLES[Math.floor(next() * HAIR_STYLES.length)]!,
    hairColor: HAIR_COLORS[Math.floor(next() * HAIR_COLORS.length)]!,
    eyeColor: EYE_COLORS[Math.floor(next() * EYE_COLORS.length)]!,
    footwear: FOOTWEAR_IDS[Math.floor(next() * FOOTWEAR_IDS.length)]!,
    accessory: next() > 0.62 ? ACCESSORY_IDS[1 + Math.floor(next() * (ACCESSORY_IDS.length - 1))]! : 'none',
  });
}

export function validHexColor(value: unknown): value is string {
  return typeof value === 'string' && /^#[0-9a-f]{6}$/i.test(value);
}
