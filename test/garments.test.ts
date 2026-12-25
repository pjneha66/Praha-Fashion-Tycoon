import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as THREE from 'three';
import {
  buildGarment,
  geometryFingerprint,
  garmentBounds,
  designPriceSuggestion,
} from '../src/garments.ts';
import {
  GARMENT_IDS,
  FABRIC_IDS,
  defaultDesign,
  normalizeDesign,
  type GarmentId,
} from '../src/fashion.ts';
import { defaultAppearance, normalizeAppearance } from '../src/body.ts';
import { fabricMaterial } from '../src/fabrics.ts';

function verticesAreFinite(built: ReturnType<typeof buildGarment>): boolean {
  for (const part of built.parts) {
    const object = part.object;
    if (object instanceof THREE.Mesh || object instanceof THREE.InstancedMesh) {
      const position = object.geometry.getAttribute('position');
      if (!position) continue;
      for (let i = 0; i < position.count; i++) {
        if (!Number.isFinite(position.getX(i)) || !Number.isFinite(position.getY(i)) || !Number.isFinite(position.getZ(i))) return false;
      }
    }
  }
  return true;
}

test('all 18 garment categories build distinct procedural geometry', () => {
  const appearance = defaultAppearance('female');
  const fingerprints = new Set<string>();
  const triangleCounts: number[] = [];
  for (const id of GARMENT_IDS) {
    const built = buildGarment(defaultDesign(id), appearance);
    assert.ok(built.parts.length >= 3, `${id} should have multiple construction parts`);
    assert.ok(built.triangles > 200, `${id} should have real geometry`);
    assert.ok(built.vertices > 150, `${id} should have real vertices`);
    assert.equal(verticesAreFinite(built), true, `${id} geometry must be finite`);
    const bounds = garmentBounds(built);
    assert.ok(bounds.min.x > -1.3 && bounds.max.x < 1.3, `${id} width bounds`);
    assert.ok(bounds.min.y > -0.25 && bounds.max.y < 1.9, `${id} height bounds`);
    assert.ok(bounds.min.z > -1.5 && bounds.max.z < 1.5, `${id} depth bounds`);
    fingerprints.add(geometryFingerprint(built));
    triangleCounts.push(built.triangles);
    built.dispose();
  }
  assert.equal(fingerprints.size, GARMENT_IDS.length, 'every garment category must have a unique geometry fingerprint');
  assert.ok(new Set(triangleCounts).size >= 15, 'garment silhouettes should differ meaningfully in triangle structure');
});

test('garments fit male and female body proportions and scale with measurements', () => {
  const narrow = normalizeAppearance({ ...defaultAppearance('female'), shoulders: 0.8, bust: 0.85, waist: 0.8, hips: 0.82 });
  const broad = normalizeAppearance({ ...defaultAppearance('male'), shoulders: 1.25, bust: 1.25, waist: 1.2, hips: 1.2 });
  const narrowShirt = buildGarment(defaultDesign('t-shirt'), narrow);
  const broadShirt = buildGarment(defaultDesign('t-shirt'), broad);
  const narrowBounds = garmentBounds(narrowShirt);
  const broadBounds = garmentBounds(broadShirt);
  assert.ok(broadBounds.max.x - broadBounds.min.x > narrowBounds.max.x - narrowBounds.min.x + 0.04);
  assert.ok(broadBounds.max.z - broadBounds.min.z > narrowBounds.max.z - narrowBounds.min.z + 0.01);
  narrowShirt.dispose();
  broadShirt.dispose();

  for (const gender of ['female', 'male'] as const) {
    const appearance = defaultAppearance(gender);
    for (const id of GARMENT_IDS) {
      const built = buildGarment(defaultDesign(id), appearance);
      assert.equal(verticesAreFinite(built), true, `${id} on ${gender}`);
      built.dispose();
    }
  }
});

test('customization updates the real 3D garment geometry and parts', () => {
  const appearance = defaultAppearance('female');
  const base = buildGarment(defaultDesign('t-shirt'), appearance);
  const baseFingerprint = geometryFingerprint(base);
  const baseVerts = base.vertices;
  const baseParts = base.parts.length;

  const vNeck = buildGarment(normalizeDesign({ ...defaultDesign('t-shirt'), neckline: 'v-neck' }), appearance);
  assert.notEqual(geometryFingerprint(vNeck), baseFingerprint);
  vNeck.dispose();

  const longSleeve = buildGarment(normalizeDesign({ ...defaultDesign('t-shirt'), sleeve: 'long', fit: 'relaxed' }), appearance);
  assert.ok(longSleeve.parts.length > baseParts);
  assert.ok(longSleeve.vertices > baseVerts);
  longSleeve.dispose();

  const detailed = buildGarment(normalizeDesign({
    ...defaultDesign('t-shirt'),
    pockets: 2,
    embroidery: 70,
    buttons: true,
    zipper: true,
    belt: true,
    pattern: 'stripes',
    patternPlacement: 'chest',
    logo: 'PRAHA',
    logoPlacement: 'chest',
  }), appearance);
  const kinds = new Set(detailed.parts.map((part) => part.kind));
  assert.ok(kinds.has('logo'));
  assert.ok(kinds.has('embroidery'));
  assert.ok(kinds.has('hardware'));
  assert.ok(kinds.has('detail'));
  assert.ok(detailed.parts.length > baseParts + 5);
  assert.notEqual(geometryFingerprint(detailed), baseFingerprint);
  detailed.dispose();

  const embroidered = buildGarment(normalizeDesign({ ...defaultDesign('jacket'), embroidery: 80 }), appearance);
  assert.ok(embroidered.parts.some((part) => part.kind === 'embroidery'));
  embroidered.dispose();

  base.dispose();
});

test('fabric material engine exposes distinct PBR materials for all 13 fabrics', () => {
  const appearance = defaultAppearance('female');
  const signatures = new Set<string>();
  const materials = new Map<string, THREE.MeshPhysicalMaterial>();
  for (const fabric of FABRIC_IDS) {
    const design = normalizeDesign({ ...defaultDesign('dress'), fabric });
    const material = fabricMaterial(design, false);
    assert.ok(material instanceof THREE.MeshPhysicalMaterial, `${fabric} should return PBR material`);
    assert.equal(material.userData.fabric, fabric);
    signatures.add(`${material.roughness.toFixed(3)}|${material.sheen.toFixed(3)}|${material.clearcoat.toFixed(3)}`);
    materials.set(fabric, material);
  }
  assert.equal(signatures.size, FABRIC_IDS.length, 'every fabric must have a distinct material signature');
  assert.notEqual(materials.get('denim')!.roughness, materials.get('silk')!.roughness);
  assert.notEqual(materials.get('leather')!.clearcoat, materials.get('cotton')!.clearcoat);
  assert.notEqual(materials.get('velvet')!.sheen, materials.get('linen')!.sheen);

  const silkPattern = normalizeDesign({ ...defaultDesign('dress'), fabric: 'silk', pattern: 'floral' });
  const patternMaterial = fabricMaterial(silkPattern, true);
  assert.equal(patternMaterial.userData.appearance, 'Floral');
  assert.notEqual(patternMaterial, materials.get('silk'));

  const silkDress = buildGarment(silkPattern, appearance);
  const cottonDress = buildGarment(defaultDesign('dress'), appearance);
  const silkBody = silkDress.parts.find((part) => part.kind === 'body')?.object as THREE.Mesh | undefined;
  const cottonBody = cottonDress.parts.find((part) => part.kind === 'body')?.object as THREE.Mesh | undefined;
  assert.ok(silkBody && cottonBody);
  assert.notEqual(silkBody.material, cottonBody.material);
  silkDress.dispose();
  cottonDress.dispose();

  assert.equal(designPriceSuggestion(defaultDesign('dress'), 2, 230), 288);
});

test('garment builders create recognizable special silhouettes', () => {
  const appearance = defaultAppearance('female');
  const findPart = (id: GarmentId, kind: string): number => {
    const built = buildGarment(defaultDesign(id), appearance);
    const count = built.parts.filter((part) => part.kind === kind).length;
    built.dispose();
    return count;
  };
  assert.ok(findPart('suit', 'leg') > 0 && findPart('suit', 'collar') > 0, 'suit includes tailored trousers and lapels');
  assert.ok(findPart('saree', 'drape') >= 2, 'saree includes draped pallu layers');
  assert.ok(findPart('lehenga', 'skirt') >= 2, 'lehenga includes layered skirt geometry');
  assert.ok(findPart('hoodie', 'collar') > 0, 'hoodie includes a hood collar');
  assert.ok(findPart('jeans', 'leg') > 2, 'jeans include articulated leg panels');
});
