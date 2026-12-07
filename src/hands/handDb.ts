import type { HandRecord, TableRecord, TournamentRecord } from './types';

// The hand database: IndexedDB at the extension's own origin, so the service
// worker (which writes) and the database page (which reads) share it, and
// pokernow.com never sees it. Three stores: hands by `gameId:handNumber`,
// tournaments by lobby slug, tables by game id.

const DB_NAME = 'copilot-hands';
const DB_VERSION = 1;
export const STORES = { HANDS: 'hands', TOURNAMENTS: 'tournaments', TABLES: 'tables' } as const;
type StoreName = typeof STORES[keyof typeof STORES];

let dbPromise: Promise<IDBDatabase> | null = null;

export function openHandDb(): Promise<IDBDatabase> {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise<IDBDatabase>((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORES.HANDS)) {
        const hands = db.createObjectStore(STORES.HANDS, { keyPath: 'key' });
        hands.createIndex('gameId', 'gameId');
        hands.createIndex('startedAt', 'startedAt');
      }
      if (!db.objectStoreNames.contains(STORES.TOURNAMENTS)) db.createObjectStore(STORES.TOURNAMENTS, { keyPath: 'slug' });
      if (!db.objectStoreNames.contains(STORES.TABLES)) db.createObjectStore(STORES.TABLES, { keyPath: 'gameId' });
    };
    req.onsuccess = () => {
      const db = req.result;
      // Another page upgrading the schema: let go, and open again next time.
      db.onversionchange = () => { db.close(); dbPromise = null; };
      resolve(db);
    };
    req.onerror = () => { dbPromise = null; reject(req.error); };
  });
  return dbPromise;
}

function done<T>(req: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function store(name: StoreName, mode: IDBTransactionMode): Promise<IDBObjectStore> {
  return (await openHandDb()).transaction(name, mode).objectStore(name);
}

async function getOne<T>(name: StoreName, key: string): Promise<T | undefined> {
  return done((await store(name, 'readonly')).get(key)) as Promise<T | undefined>;
}

async function getAll<T>(name: StoreName): Promise<T[]> {
  return done((await store(name, 'readonly')).getAll()) as Promise<T[]>;
}

async function putOne<T>(name: StoreName, value: T): Promise<void> {
  await done((await store(name, 'readwrite')).put(value));
}

/** Writes many records in one transaction. */
async function putMany<T>(name: StoreName, values: T[]): Promise<void> {
  if (!values.length) return;
  const tx = (await openHandDb()).transaction(name, 'readwrite');
  const os = tx.objectStore(name);
  for (const v of values) os.put(v);
  await new Promise<void>((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error);
  });
}

// ── Hands ────────────────────────────────────────────────────────────────────

/**
 * A hand read again (after a reload, a manual pull) usually comes without the
 * decisions captured the first time — the table snapshots are gone by then. The
 * stored decisions are kept unless the new copy brings its own.
 */
export function mergeHand(old: HandRecord | undefined, next: HandRecord): HandRecord {
  if (!old) return next;
  const merged: HandRecord = { ...old, ...next };
  if (!next.decisions.length && old.decisions.length) merged.decisions = old.decisions;
  if (!next.timeFromLog && old.timeFromLog) {
    merged.startedAt = old.startedAt;
    merged.endedAt = old.endedAt;
    merged.timeFromLog = true;
  }
  if (!next.heroId && old.heroId) {
    merged.heroId = old.heroId;
    merged.heroNet = old.heroNet;
    merged.heroCards = old.heroCards;
    merged.by = old.by;
  }
  merged.savedAt = Math.min(old.savedAt, next.savedAt);
  return merged;
}

export async function saveHand(rec: HandRecord): Promise<{ isNew: boolean; saved: HandRecord }> {
  const old = await getOne<HandRecord>(STORES.HANDS, rec.key);
  const saved = mergeHand(old, rec);
  await putOne(STORES.HANDS, saved);
  return { isNew: !old, saved };
}

export const getHand = (key: string): Promise<HandRecord | undefined> => getOne<HandRecord>(STORES.HANDS, key);
export const allHands = (): Promise<HandRecord[]> => getAll<HandRecord>(STORES.HANDS);

export async function handsOfGame(gameId: string): Promise<HandRecord[]> {
  const idx = (await store(STORES.HANDS, 'readonly')).index('gameId');
  return done(idx.getAll(gameId)) as Promise<HandRecord[]>;
}

export async function countHands(): Promise<number> {
  return done((await store(STORES.HANDS, 'readonly')).count());
}

/** Adds hands from a backup; a hand already stored is merged, not replaced. */
export async function importHands(list: HandRecord[]): Promise<number> {
  const existing = new Map((await allHands()).map(h => [h.key, h]));
  const out = list.filter(h => h && typeof h.key === 'string').map(h => mergeHand(existing.get(h.key), h));
  await putMany(STORES.HANDS, out);
  return out.length;
}

// ── Tournaments and tables ───────────────────────────────────────────────────

export const getTournament = (slug: string) => getOne<TournamentRecord>(STORES.TOURNAMENTS, slug);
export const allTournaments = () => getAll<TournamentRecord>(STORES.TOURNAMENTS);
export const putTournament = (t: TournamentRecord) => putOne(STORES.TOURNAMENTS, t);
export const putTournaments = (list: TournamentRecord[]) => putMany(STORES.TOURNAMENTS, list);

export const getTable = (gameId: string) => getOne<TableRecord>(STORES.TABLES, gameId);
export const allTables = () => getAll<TableRecord>(STORES.TABLES);
export const putTable = (t: TableRecord) => putOne(STORES.TABLES, t);
export const putTables = (list: TableRecord[]) => putMany(STORES.TABLES, list);

/** Empties every store: hands, tournaments, tables. */
export async function clearHandDb(): Promise<void> {
  const tx = (await openHandDb()).transaction([STORES.HANDS, STORES.TOURNAMENTS, STORES.TABLES], 'readwrite');
  for (const s of [STORES.HANDS, STORES.TOURNAMENTS, STORES.TABLES]) tx.objectStore(s).clear();
  await new Promise<void>((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}
