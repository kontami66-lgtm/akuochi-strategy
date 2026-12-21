import { enemyInit } from '../domain/state';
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
  // 敵ヒロインのレベル導入前のセーブを移行する（HP割合は維持）
  for (const h of Object.values(raw.game.heroines)) {
    if (h.kind !== 'enemy') continue;
    const init = enemyInit(h.id);
    if (h.level >= init.level && h.maxHp === init.maxHp) continue;
    const ratio = h.maxHp > 0 ? h.hp / h.maxHp : 1;
    h.level = init.level;
    h.stats = init.stats;
    h.maxHp = init.maxHp;
    h.hp = Math.max(1, Math.round(init.maxHp * ratio));
  }
  return raw;
}

export async function clearSave(): Promise<void> {
  await idb('readwrite', (s) => s.delete('main'));
}
