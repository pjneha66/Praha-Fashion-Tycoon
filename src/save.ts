import { migrateSave, newGame, normalizeSave, validSave, type GameState } from './sim.ts';

export const CURRENT_SAVE_KEY = 'praha-fashion-tycoon-v2';
export const LEGACY_SAVE_KEY = 'praha-fashion-tycoon-v1';
const DATABASE_NAME = 'praha-fashion-tycoon';
const DATABASE_VERSION = 1;
const STORE_NAME = 'saves';

export interface SaveStorage {
  read(key: string): Promise<unknown>;
  write(key: string, value: GameState): Promise<void>;
}

export interface SaveRepository {
  load(): Promise<GameState>;
  save(value: GameState): Promise<void>;
}

export function createSaveRepository(
  primary: SaveStorage | null,
  fallback: SaveStorage | null,
): SaveRepository {
  let writes = Promise.resolve();

  async function read(storage: SaveStorage | null, key: string): Promise<unknown> {
    if (!storage) return undefined;
    try {
      return await storage.read(key);
    } catch {
      return undefined;
    }
  }

  async function persist(value: GameState): Promise<void> {
    const failures: unknown[] = [];
    for (const storage of [primary, fallback]) {
      if (!storage) continue;
      try {
        await storage.write(CURRENT_SAVE_KEY, value);
        return;
      } catch (error) {
        failures.push(error);
      }
    }
    throw new AggregateError(failures, 'Unable to save game data to IndexedDB or local storage.');
  }

  return {
    async load() {
      for (const storage of [primary, fallback]) {
        const current = normalizeSave(await read(storage, CURRENT_SAVE_KEY));
        if (current) return current;
      }

      for (const storage of [fallback, primary]) {
        const legacy = migrateSave(await read(storage, LEGACY_SAVE_KEY));
        if (!legacy) continue;
        try {
          await this.save(legacy);
        } catch {
          // Keep the migrated state playable; a later save can retry persistence.
        }
        return legacy;
      }

      return newGame();
    },

    save(value) {
      if (!validSave(value)) return Promise.reject(new TypeError('Refusing to persist an invalid game state.'));
      const snapshot = structuredClone(value);
      const operation = writes.then(() => persist(snapshot));
      writes = operation.then(() => undefined, () => undefined);
      return operation;
    },
  };
}

function createLocalStorage(storage: Storage): SaveStorage {
  return {
    async read(key) {
      const serialized = storage.getItem(key);
      return serialized === null ? undefined : JSON.parse(serialized) as unknown;
    },
    async write(key, value) {
      storage.setItem(key, JSON.stringify(value));
    },
  };
}

function createIndexedDB(factory: IDBFactory): SaveStorage {
  let databasePromise: Promise<IDBDatabase> | undefined;

  function openDatabase(): Promise<IDBDatabase> {
    if (databasePromise) return databasePromise;

    const opening = new Promise<IDBDatabase>((resolve, reject) => {
      const request = factory.open(DATABASE_NAME, DATABASE_VERSION);
      request.onupgradeneeded = () => {
        if (!request.result.objectStoreNames.contains(STORE_NAME)) {
          request.result.createObjectStore(STORE_NAME);
        }
      };
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error ?? new Error('IndexedDB could not be opened.'));
      request.onblocked = () => reject(new Error('IndexedDB upgrade is blocked by another page.'));
    }).catch((error: unknown) => {
      databasePromise = undefined;
      throw error;
    });
    databasePromise = opening;
    return opening;
  }

  return {
    async read(key) {
      const database = await openDatabase();
      return new Promise((resolve, reject) => {
        const request = database.transaction(STORE_NAME, 'readonly').objectStore(STORE_NAME).get(key);
        request.onsuccess = () => resolve(request.result as unknown);
        request.onerror = () => reject(request.error ?? new Error('IndexedDB read failed.'));
      });
    },
    async write(key, value) {
      const database = await openDatabase();
      await new Promise<void>((resolve, reject) => {
        const transaction = database.transaction(STORE_NAME, 'readwrite');
        transaction.oncomplete = () => resolve();
        transaction.onerror = () => reject(transaction.error ?? new Error('IndexedDB write failed.'));
        transaction.onabort = () => reject(transaction.error ?? new Error('IndexedDB write was aborted.'));
        transaction.objectStore(STORE_NAME).put(value, key);
      });
    },
  };
}

function createBrowserRepository(): SaveRepository {
  let primary: SaveStorage | null = null;
  let fallback: SaveStorage | null = null;
  try {
    if (typeof indexedDB !== 'undefined') primary = createIndexedDB(indexedDB);
  } catch {
    primary = null;
  }
  try {
    if (typeof localStorage !== 'undefined') fallback = createLocalStorage(localStorage);
  } catch {
    fallback = null;
  }
  return createSaveRepository(primary, fallback);
}

const browserRepository = createBrowserRepository();

export const loadGame = (): Promise<GameState> => browserRepository.load();
export const saveGame = (state: GameState): Promise<void> => browserRepository.save(state);
