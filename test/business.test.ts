import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  apply,
  money,
  newGame,
  normalizeSave,
  migrateSave,
  TYPES,
  unitCost,
  validSave,
  type GameAction,
  type GameState,
} from '../src/sim.ts';
import {
  defaultDesign,
  materialCost,
  maxProductionBatch,
  normalizeDesign,
  recommendedRetailPrice,
  runwayLookScore,
  type GarmentDesign,
} from '../src/fashion.ts';

function applyOk(state: GameState, action: GameAction): GameState {
  const result = apply(state, action);
  if (!result.ok) throw new Error(result.error);
  return result.state;
}

test('rich design choices flow into design, launch, production cost and catalogue pricing', () => {
  const design = normalizeDesign({
    garment: 't-shirt',
    fabric: 'silk',
    color: '#9c2f3a',
    pattern: 'floral',
    embroidery: 40,
    pockets: 1,
    buttons: true,
    zipper: true,
  });
  let state = { ...newGame(), cash: 20000, staff: 6 };
  state = applyOk(state, { type: 'design', name: 'Silk Bloom', quality: 2, design });
  const product = state.products[0]!;
  assert.ok(product);
  assert.equal(product.design.fabric, 'silk');
  assert.equal(product.design.pattern, 'floral');
  assert.equal(product.color, '#9c2f3a');
  assert.equal(product.price, recommendedRetailPrice(design, 2, TYPES.Casual.price));
  assert.equal(unitCost(product), materialCost(design, 2, TYPES.Casual.cost));
  assert.equal(state.cash, 20000 - 360);

  const produced = applyOk(state, { type: 'produce', id: product.id, quantity: 25 });
  assert.equal(produced.products[0]!.stock, 25);
  assert.equal(produced.cash, state.cash - 25 * unitCost(product));

  const launchedState = { ...newGame(), cash: 30000, staff: 8 };
  const launched = applyOk(launchedState, {
    type: 'launch',
    name: 'Launch Bloom',
    quality: 3,
    design,
    quantity: 12,
  });
  const launchedProduct = launched.products[0]!;
  assert.equal(launchedProduct.stock, 12);
  assert.equal(launchedProduct.quality, 3);
  assert.equal(launched.cash, 30000 - 540 - 12 * unitCost(launchedProduct));

  const tooMany = apply(launchedState, {
    type: 'launch', name: 'Too Many', quality: 3, design, quantity: maxProductionBatch(design, 8) + 1,
  });
  assert.equal(tooMany.ok, false);
  assert.deepEqual(launchedState, { ...newGame(), cash: 30000, staff: 8 });
});

test('redesign updates quality and design, duplicate creates an independent collection', () => {
  let state = { ...newGame(), cash: 12000 };
  state = applyOk(state, {
    type: 'design',
    name: 'Base Tee',
    quality: 2,
    category: 'Casual',
    color: '#771122',
  });
  const before = structuredClone(state);
  const updatedDesign = normalizeDesign({ ...state.products[0]!.design, fabric: 'linen', pattern: 'stripes', garment: 'polo-shirt' });
  const redesigned = applyOk(state, { type: 'redesign', id: 1, design: updatedDesign, quality: 3 });
  assert.equal(redesigned.products[0]!.quality, 3);
  assert.equal(redesigned.products[0]!.design.fabric, 'linen');
  assert.equal(redesigned.products[0]!.design.garment, 'polo-shirt');
  assert.equal(redesigned.products[0]!.color, updatedDesign.color);
  assert.equal(redesigned.cash, state.cash - 270);
  assert.deepEqual(state, before, 'state must remain immutable');

  const duplicated = applyOk(redesigned, { type: 'duplicate', id: 1 });
  assert.equal(duplicated.products.length, 2);
  const copy = duplicated.products[1]!;
  assert.equal(copy.name, 'Base Tee Copy');
  assert.equal(copy.stock, 0);
  assert.equal(copy.sold, 0);
  assert.deepEqual(copy.design, redesigned.products[0]!.design);
  assert.notEqual(copy.id, redesigned.products[0]!.id);
  assert.equal(duplicated.cash, redesigned.cash - 120 * 3);
});

test('customer demand responds to design appeal, fabric and brand positioning', () => {
  const baseState = { ...newGame(), fame: 35, staff: 12 };
  const plainDesign = defaultDesign('t-shirt', '#6d7f75');
  const premiumDesign = normalizeDesign({
    garment: 't-shirt',
    fabric: 'silk',
    color: '#7a3045',
    pattern: 'floral',
    embroidery: 60,
    logo: 'PRAHA',
    fit: 'tailored',
  });

  const runDay = (design: typeof plainDesign): GameState => {
    let state = { ...baseState, cash: 40000 };
    state = applyOk(state, { type: 'launch', name: 'Test Look', quality: 3, design, quantity: 40 });
    state = applyOk(state, { type: 'price', id: 1, price: 90 });
    return applyOk(state, { type: 'day' });
  };
  const plain = runDay(plainDesign);
  const premium = runDay(premiumDesign);
  const plainReport = plain.history.at(-1)!;
  const premiumReport = premium.history.at(-1)!;
  assert.ok(plainReport.sold > 0);
  assert.ok(premiumReport.sold > plainReport.sold, 'stronger design appeal must increase demand');
  assert.ok(premiumReport.revenue > plainReport.revenue);
  assert.ok(premium.totalRevenue > plain.totalRevenue);
  assert.equal(plainReport.expenses, premiumReport.expenses);
});

test('return rates affect sold units, restocking and net revenue without breaking accounting', () => {
  const fragileDesign = normalizeDesign({
    garment: 'wedding',
    fabric: 'chiffon',
    color: '#d8c5a2',
    pattern: 'traditional',
    fit: 'slim',
    embroidery: 20,
  });
  let state = { ...newGame(), cash: 80000, staff: 16 };
  state = applyOk(state, {
    type: 'launch',
    name: 'Fragile Gown',
    quality: 2,
    design: fragileDesign,
    quantity: 24,
  });
  state = applyOk(state, { type: 'price', id: 1, price: 180 });
  const before = state;
  const after = applyOk(state, { type: 'day' });
  const report = after.history.at(-1)!;
  assert.ok(report.returns > 0, 'high-risk design should record customer returns');
  assert.ok(report.sold > 0);
  assert.equal(after.products[0]!.stock, 24 - report.sold);
  assert.equal(after.products[0]!.sold, report.sold);
  assert.equal(report.revenue, report.sold * 180);
  assert.equal(after.cash, before.cash + report.revenue - report.expenses);
  assert.equal(after.totalSold, report.sold);
});

test('runway shows reward better designed stocked looks with more reputation and buzz', () => {
  const runShow = (design: GarmentDesign): GameState => {
    let state = { ...newGame(), cash: 80000, staff: 16 };
    state = applyOk(state, { type: 'launch', name: 'Look A', quality: 3, design: { ...design, garment: 't-shirt' }, quantity: 10 });
    state = applyOk(state, { type: 'launch', name: 'Look B', quality: 3, design: { ...design, garment: 'dress' }, quantity: 10 });
    return applyOk(state, { type: 'runway' });
  };
  const basicDesign = defaultDesign('t-shirt');
  const premiumDesign = normalizeDesign({
    ...basicDesign,
    fabric: 'silk',
    pattern: 'traditional',
    embroidery: 80,
    logo: 'PRAHA',
    belt: true,
  });
  const basic = runShow(basicDesign);
  const premium = runShow(premiumDesign);
  assert.ok(runwayLookScore(premiumDesign, 3) > runwayLookScore(basicDesign, 3));
  assert.ok(premium.fame > basic.fame, 'premium runway looks earn more reputation');
  assert.ok(premium.buzz > basic.buzz, 'premium runway looks create more customer interest');
  assert.ok(premium.fame > 8 + 14);
  assert.equal(premium.products.every((product) => product.stock === 10), true, 'runway show does not consume inventory');
});

test('legacy version-two saves are normalized with designs, buzz and returns defaults', async () => {
  let state = { ...newGame(), cash: 5000, buzz: 12 };
  state = applyOk(state, { type: 'design', name: 'Old Tee', quality: 2, category: 'Casual', color: '#771122' });
  state = applyOk(state, { type: 'produce', id: 1, quantity: 4 });
  state = applyOk(state, { type: 'day' });
  const legacy = structuredClone(state) as unknown as Record<string, unknown>;
  delete legacy.buzz;
  legacy.products = (state.products as unknown as Array<Record<string, unknown>>).map((product) => {
    const copy = { ...product };
    delete copy.design;
    return copy;
  });
  legacy.history = (state.history as unknown as Array<Record<string, unknown>>).map((entry) => {
    const copy = { ...entry };
    delete copy.returns;
    return copy;
  });
  assert.equal(validSave(legacy), false);
  const normalized = normalizeSave(legacy);
  assert.ok(normalized);
  assert.equal(normalized.version, 2);
  assert.equal(normalized.day, state.day);
  assert.equal(normalized.cash, state.cash);
  assert.equal(normalized.buzz, 0);
  assert.equal(normalized.products[0]!.name, 'Old Tee');
  assert.equal(normalized.products[0]!.design.garment, 't-shirt');
  assert.equal(normalized.products[0]!.design.color, '#771122');
  assert.equal(normalized.history[0]!.returns, 0);
  assert.equal(validSave(normalized), true);
  assert.equal(unitCost(normalized.products[0]!), unitCost({ category: 'Casual', quality: 2 }));

  const broken = structuredClone(legacy);
  broken.products = [{ ...state.products[0], design: { ...state.products[0]!.design, garment: 'cape' } }];
  assert.equal(normalizeSave(broken), null);

  const oldVersionOne = { ...normalized, version: 1 } as unknown as Record<string, unknown>;
  const migrated = migrateSave(oldVersionOne);
  assert.ok(migrated);
  assert.equal(migrated.version, 2);
  assert.equal(migrated.cash, normalized.cash);
  assert.equal(money(1234), '$1,234');
});
