import type { GameState, MetaState } from '../domain/types';

/** IndexedDBへの版付きセーブ。移行処理はここに集約する。 */
const DB = 'akuochi-strategy';
const STORE = 'save';

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function idb<T>(mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const req = fn(db.transaction(STORE, mode).objectStore(STORE));
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export interface SaveData { game: GameState; meta: MetaState }

export async function saveGame(data: SaveData): Promise<void> {
  await idb('readwrite', (s) => s.put(JSON.parse(JSON.stringify(data)), 'main'));
}

export async function loadGame(): Promise<SaveData | null> {
  const raw = await idb<SaveData | undefined>('readonly', (s) => s.get('main'));
  if (!raw || raw.game?.version !== 1 || raw.meta?.version !== 1) return null;
  return raw;
}

export async function clearSave(): Promise<void> {
  await idb('readwrite', (s) => s.delete('main'));
}
