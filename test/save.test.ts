import assert from 'node:assert/strict';
import { test } from 'node:test';
import { apply, newGame, type GameState } from '../src/sim.ts';
import {
  createSaveRepository,
  CURRENT_SAVE_KEY,
  LEGACY_SAVE_KEY,
  type SaveStorage,
} from '../src/save.ts';

class MemoryStorage implements SaveStorage {
  readonly values = new Map<string, unknown>();
  failReads = false;
  failWrites = false;

  async read(key: string): Promise<unknown> {
    if (this.failReads) throw new Error('Read unavailable');
    return this.values.get(key);
  }

  async write(key: string, value: GameState): Promise<void> {
    if (this.failWrites) throw new Error('Write unavailable');
    this.values.set(key, structuredClone(value));
  }
}

function makeLegacySave(): Record<string, unknown> {
  const initial = newGame();
  const design = apply(initial, {
    type: 'design', name: 'Old collection', category: 'Casual', quality: 2, color: '#771122',
  });
  if (!design.ok) throw new Error(design.error);
  const production = apply(design.state, { type: 'produce', id: 1, quantity: 20 });
  if (!production.ok) throw new Error(production.error);
  const day = apply(production.state, { type: 'day' });
  if (!day.ok) throw new Error(day.error);
  return { ...day.state, version: 1 };
}

test('loads and upgrades the existing localStorage v1 save into the current save slot', async () => {
  const indexedDB = new MemoryStorage();
  const localStorage = new MemoryStorage();
  const legacy = makeLegacySave();
  localStorage.values.set(LEGACY_SAVE_KEY, legacy);
  const repository = createSaveRepository(indexedDB, localStorage);

  const loaded = await repository.load();

  assert.equal(loaded.version, 2);
  assert.equal(loaded.day, 2);
  assert.equal(loaded.products[0]?.name, 'Old collection');
  assert.equal(loaded.products[0]?.stock, 20 - loaded.products[0]?.sold!);
  assert.deepEqual(indexedDB.values.get(CURRENT_SAVE_KEY), loaded);
  assert.equal(localStorage.values.has(LEGACY_SAVE_KEY), true);
});

test('falls back to local storage when IndexedDB reads and writes fail', async () => {
  const indexedDB = new MemoryStorage();
  const localStorage = new MemoryStorage();
  const fallbackState = newGame();
  indexedDB.failReads = true;
  indexedDB.failWrites = true;
  localStorage.values.set(CURRENT_SAVE_KEY, fallbackState);
  const repository = createSaveRepository(indexedDB, localStorage);

  assert.deepEqual(await repository.load(), fallbackState);
  const changed = { ...fallbackState, day: 2 };
  await repository.save(changed);
  assert.deepEqual(localStorage.values.get(CURRENT_SAVE_KEY), changed);
});

test('rejects invalid state before writing to either storage', async () => {
  const indexedDB = new MemoryStorage();
  const localStorage = new MemoryStorage();
  const repository = createSaveRepository(indexedDB, localStorage);

  await assert.rejects(repository.save({ ...newGame(), version: 1 } as unknown as GameState), /invalid game state/);
  assert.equal(indexedDB.values.size, 0);
  assert.equal(localStorage.values.size, 0);
});
