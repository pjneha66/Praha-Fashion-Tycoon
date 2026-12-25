import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  GARMENTS,
  GARMENT_IDS,
  FABRICS,
  FABRIC_IDS,
  PATTERNS,
  PATTERN_IDS,
  defaultDesign,
  normalizeDesign,
  summarizeDesign,
  materialCost,
  recommendedRetailPrice,
  productionMinutes,
  manufacturingComplexity,
  maxProductionBatch,
  designDemandMultiplier,
  returnRate,
  runwayLookScore,
  fabricYardage,
  validDesign,
  brandPositioning,
} from '../src/fashion.ts';

test('defines 18 distinct garments, 13 fabrics and 10 patterns with complete attributes', () => {
  assert.equal(GARMENT_IDS.length, 18);
  assert.equal(Object.keys(GARMENTS).length, 18);
  assert.equal(new Set(GARMENT_IDS).size, 18);
  assert.equal(new Set(GARMENT_IDS.map((id) => GARMENTS[id].label)).size, 18);
  assert.equal(new Set(GARMENT_IDS.map((id) => GARMENTS[id].silhouette)).size, 18);

  for (const id of GARMENT_IDS) {
    const garment = GARMENTS[id];
    assert.equal(garment.id, id);
    assert.ok(garment.costFactor > 0);
    assert.ok(garment.priceFactor > 0);
    assert.ok(garment.demandFactor > 0);
    assert.ok(garment.complexity >= 1 && garment.complexity <= 5);
    assert.ok(garment.minutes > 0);
    assert.ok(garment.yardage > 0);
    assert.ok(garment.demographic.length > 0);
    assert.ok(garment.description.length > 0);
    const defaults = defaultDesign(id);
    assert.equal(defaults.garment, id);
    assert.equal(validDesign(defaults), true);
  }

  assert.equal(FABRIC_IDS.length, 13);
  assert.equal(Object.keys(FABRICS).length, 13);
  const fabricTuples = new Set(FABRIC_IDS.map((id) => {
    const fabric = FABRICS[id];
    return `${fabric.weight}|${fabric.roughness}|${fabric.sheen}|${fabric.costFactor}`;
  }));
  assert.equal(fabricTuples.size, 13);
  for (const id of FABRIC_IDS) {
    const fabric = FABRICS[id];
    assert.equal(fabric.id, id);
    assert.ok(fabric.weight > 0);
    assert.ok(fabric.roughness >= 0 && fabric.roughness <= 1);
    assert.ok(fabric.sheen >= 0 && fabric.sheen <= 1);
    assert.ok(fabric.durability >= 1 && fabric.durability <= 5);
    assert.ok(fabric.comfort >= 1 && fabric.comfort <= 5);
    assert.ok(fabric.flexibility >= 1 && fabric.flexibility <= 5);
    assert.ok(fabric.costFactor > 0);
    assert.ok(fabric.perceivedQuality > 0);
    assert.ok(fabric.colors.length > 0);
  }

  assert.equal(PATTERN_IDS.length, 10);
  assert.equal(Object.keys(PATTERNS).length, 10);
  assert.equal(new Set(PATTERN_IDS.map((id) => PATTERNS[id].appeal)).size > 4, true);
});

test('default designs preserve legacy costs, pricing, demand and batch limits', () => {
  const design = defaultDesign('Casual', '#771122');
  assert.equal(design.color, '#771122');
  assert.equal(materialCost(design, 2, 22), Math.round(22 * 1.45));
  assert.equal(recommendedRetailPrice(design, 2, 62), 78);
  assert.equal(designDemandMultiplier(design, 2), 1);
  assert.equal(fabricYardage(design), 1.35);
  assert.equal(productionMinutes(design), 32);
  assert.equal(maxProductionBatch(design, 2), 30);
  assert.equal(manufacturingComplexity(design), 1.1);

  const normalized = normalizeDesign({
    garment: 'dress',
    patternScale: 99,
    pockets: -4,
    embroidery: 500,
    garmentLength: 0.01,
    color: 'not-a-colour',
    logo: '   A VERY LONG BRAND NAME   ',
  });
  assert.equal(validDesign(normalized), true);
  assert.equal(normalized.patternScale, 3);
  assert.equal(normalized.pockets, 0);
  assert.equal(normalized.embroidery, 100);
  assert.equal(normalized.garmentLength, 0.55);
  assert.equal(normalized.color, GARMENTS.dress.palette);
  assert.equal(normalized.logo, 'A VERY LONG');
  assert.ok(normalized.logo.length <= 12);
  assert.equal(normalized.logo, normalized.logo.trim());
  assert.equal(validDesign({ ...normalized, garment: 'cape' }), false);
  assert.equal(validDesign({ ...normalized, fabric: 'plastic' }), false);
});

test('fabric, garment, pattern and detailing choices change business outcomes', () => {
  const plain = defaultDesign('Casual');
  const luxury = normalizeDesign({
    garment: 'lehenga',
    fabric: 'silk',
    color: '#9c2f3a',
    pattern: 'traditional',
    patternScale: 1.4,
    embroidery: 80,
    pockets: 1,
    thickness: 1.3,
    garmentLength: 1.2,
    logo: 'PRAHA',
  });
  const plainSummary = summarizeDesign(plain, 2, 22, 62);
  const luxurySummary = summarizeDesign(luxury, 3, 78, 230);

  assert.ok(luxurySummary.materialCost > plainSummary.materialCost);
  assert.ok(luxurySummary.recommendedPrice > plainSummary.recommendedPrice);
  assert.ok(luxurySummary.fabricUnits > plainSummary.fabricUnits);
  assert.ok(luxurySummary.productionMinutes > plainSummary.productionMinutes);
  assert.ok(luxurySummary.manufacturingComplexity > plainSummary.manufacturingComplexity);
  assert.ok(luxurySummary.demandMultiplier > plainSummary.demandMultiplier);
  assert.ok(luxurySummary.returnRate > plainSummary.returnRate);
  assert.ok(luxurySummary.runwayAppeal > plainSummary.runwayAppeal);
  assert.equal(luxurySummary.brandPositioning, 'Avant-Garde');
  assert.equal(luxurySummary.targetDemographic, GARMENTS.lehenga.demographic);
  assert.ok(brandPositioning(luxury, 3).tier > brandPositioning(plain, 1).tier);

  const cottonDress = defaultDesign('dress');
  const silkDress = normalizeDesign({ ...cottonDress, fabric: 'silk' });
  assert.ok(materialCost(silkDress, 2, 78) > materialCost(cottonDress, 2, 78));
  assert.ok(runwayLookScore(silkDress, 2) > runwayLookScore(cottonDress, 2));
  assert.ok(returnRate(silkDress, 2) > returnRate(cottonDress, 2));

  const withDetails = normalizeDesign({
    ...plain,
    embroidery: 60,
    pockets: 2,
    buttons: true,
    zipper: true,
    belt: true,
    fit: 'relaxed',
  });
  assert.ok(materialCost(withDetails, 2, 22) > materialCost(plain, 2, 22));
  assert.ok(productionMinutes(withDetails) > productionMinutes(plain));
  assert.ok(maxProductionBatch(withDetails, 8) < maxProductionBatch(plain, 8));
  assert.ok(runwayLookScore(withDetails, 2) > runwayLookScore(plain, 2));
});

test('pattern placement and logo options produce valid normalized designs', () => {
  const base = defaultDesign('hoodie');
  for (const placement of ['all', 'chest', 'back', 'sleeves', 'hem'] as const) {
    const design = normalizeDesign({ ...base, pattern: 'geometric', patternPlacement: placement, logo: 'PRAHA', logoPlacement: placement });
    assert.equal(validDesign(design), true);
    assert.equal(design.patternPlacement, placement);
    assert.equal(design.logoPlacement, placement);
  }
});
