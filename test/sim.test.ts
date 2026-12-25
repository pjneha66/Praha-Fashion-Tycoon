import assert from 'node:assert/strict';
import { test } from 'node:test';
import { apply, migrateSave, newGame, season, trend, unitCost, validSave, type GameAction, type GameState } from '../src/sim.ts';

function applyOk(state: GameState, action: GameAction): GameState {
  const result = apply(state, action);
  if (!result.ok) throw new Error(result.error);
  return result.state;
}

function design(state: GameState): GameState {
  return applyOk(state, { type: 'design', name: 'Linen Edit', category: 'Casual', quality: 2, color: '#771122' });
}

test('design and production charge correct costs without mutating state', () => {
  const original = newGame();
  const designed = design(original);
  const product = designed.products[0];
  assert.equal(original.products.length, 0);
  assert.equal(designed.cash, 7640);
  assert.ok(product);

  const produced = applyOk(designed, { type: 'produce', id: product.id, quantity: 30 });
  assert.equal(produced.cash, designed.cash - 30 * unitCost(product));
  assert.equal(produced.products[0].stock, 30);
  assert.equal(designed.products[0].stock, 0);
});

test('daily finance report reconciles revenue, expenses, cash and inventory', () => {
  let state = applyOk(design(newGame()), { type: 'produce', id: 1, quantity: 30 });
  const before = state;
  state = applyOk(state, { type: 'day' });
  const report = state.history.at(-1);

  assert.ok(report);
  assert.equal(state.day, 2);
  assert.ok(report.sold > 0);
  assert.equal(report.expenses, 140);
  assert.equal(state.products[0].stock, 30 - report.sold);
  assert.equal(state.products[0].sold, report.sold);
  assert.equal(state.cash, before.cash + report.revenue - report.expenses);
  assert.equal(state.totalRevenue, report.revenue);
  assert.equal(state.totalSold, report.sold);
  assert.equal(before.day, 1);
  assert.equal(before.products[0].stock, 30);
});

test('reject invalid production, low funds and duplicate campaigns without mutation', () => {
  const state = design(newGame());
  const original = structuredClone(state);
  assert.equal(apply(state, { type: 'produce', id: 1, quantity: -10 }).ok, false);
  assert.deepEqual(state, original);
  assert.equal(apply({ ...state, cash: 0 }, { type: 'hire' }).ok, false);
  const campaign = applyOk(state, { type: 'campaign' });
  assert.equal(apply(campaign, { type: 'campaign' }).ok, false);
});

test('runway and expansion enforce progression', () => {
  let state = newGame();
  assert.equal(apply(state, { type: 'runway' }).ok, false);
  assert.equal(apply(state, { type: 'expand' }).ok, false);
  state = { ...state, fame: 20 };
  assert.equal(applyOk(state, { type: 'expand' }).store, 2);
});

test('seasons, trends and strict version-two save validation', () => {
  const state = newGame();
  assert.equal(state.version, 2);
  assert.equal(trend(state), 'Casual');
  const summer = { ...state, day: 15 };
  assert.equal(season(summer), 'Summer');
  assert.equal(trend(summer), 'Formal');
  assert.equal(validSave(state), true);
  assert.equal(validSave({ version: 1 }), false);
  assert.equal(validSave({ ...state, nextId: 1, products: [{ ...state.products[0], id: 1 }] }), false);
});

test('migrates valid version-one saves without losing progress', () => {
  const current = applyOk(design(newGame()), { type: 'produce', id: 1, quantity: 15 });
  const legacy = { ...current, version: 1 };
  const migrated = migrateSave(legacy);

  assert.ok(migrated);
  assert.equal(migrated.version, 2);
  assert.equal(migrated.cash, current.cash);
  assert.deepEqual(migrated.products, current.products);
  assert.equal(migrateSave({ ...legacy, nextId: undefined }), null);
});

test('ten-year deterministic simulation preserves valid state and rolling reports', () => {
  let state = newGame();
  for (let day = 0; day < 3650; day++) {
    state = applyOk(state, { type: 'day' });
    assert.equal(validSave(state), true);
  }

  assert.equal(state.day, 3651);
  assert.equal(state.history.length, 30);
  assert.equal(state.history.at(-1)?.day, 3650);
  assert.equal(state.totalRevenue, 0);
  assert.equal(state.cash, 8000 - 3650 * 140);
});
