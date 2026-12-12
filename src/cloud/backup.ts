import { collection, doc, getDocs, serverTimestamp, setDoc, writeBatch, type Firestore } from 'firebase/firestore/lite';
import { STORAGE_KEYS } from '../shared/constants';
import { allHands, allTables, allTournaments } from '../hands/handDb';

// The private cloud copy of everything the extension keeps, in the signed-in
// account's own users/{uid} tree. Service worker only.
//
// One document per player, note, hand, table and tournament, plus one for the
// rest (your own numbers, tags, names, hands already counted). Each document
// holds its record as JSON: Firestore takes no nested arrays and no undefined
// fields, and the backup is only ever read back whole.
//
// What changed is found by a hash of each document kept locally, so the first
// backup uploads everything, later ones only what differs, and a backup that
// broke off goes on where it stopped. The settings, with the API key, are
// never uploaded.
//
// shortcut: deleting locally does not delete in the cloud, so a restore brings
// deleted players and notes back; add tombstones if that ever matters.

const HASH_KEY = 'copilot_cloud_hashes';
/** Firestore allows 500 writes per batch. */
const BATCH = 400;
/** Firestore's document limit is 1 MiB; stay clear of it. */
const MAX_DOC = 900_000;

interface Hashes { uid: string; h: Record<string, string> }
export interface BackupProgress { done: number; total: number }

/** Two FNV-1a passes with different seeds: 64 bits, plenty to notice a change. */
function hash(s: string): string {
  let a = 0x811c9dc5, b = 0x01000193 ^ 0x5bd1e995;
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    a = Math.imul(a ^ c, 0x01000193);
    b = Math.imul(b ^ c, 0x5bd1e995);
  }
  return (a >>> 0).toString(36) + (b >>> 0).toString(36);
}

const id = (s: string): string => encodeURIComponent(s);

/** Every document of the backup as path → JSON, built from what is stored here now. */
async function localDocs(): Promise<Map<string, string>> {
  const all = await chrome.storage.local.get(null);
  const docs = new Map<string, string>();
  const put = (path: string, value: unknown) => docs.set(path, JSON.stringify(value));

  for (const [pid, s] of Object.entries((all[STORAGE_KEYS.ALL_PLAYER_STATS] ?? {}) as Record<string, unknown>)) put(`players/${id(pid)}`, s);
  for (const [key, note] of Object.entries(all)) {
    if (key.startsWith(STORAGE_KEYS.PLAYER_NOTE_PREFIX)) put(`notes/${id(key.slice(STORAGE_KEYS.PLAYER_NOTE_PREFIX.length))}`, note);
  }
  put('meta/main', {
    hero: all[STORAGE_KEYS.HERO_STATS] ?? null,
    tags: all[STORAGE_KEYS.TAGS] ?? null,
    nameMap: all[STORAGE_KEYS.SESSION_NAME_MAP] ?? {},
    seenHandIds: all[STORAGE_KEYS.SEEN_HAND_IDS] ?? [],
  });
  const [hands, tables, tournaments] = await Promise.all([allHands(), allTables(), allTournaments()]);
  for (const h of hands) put(`hands/${id(h.key)}`, h);
  for (const t of tables) put(`tables/${id(t.gameId)}`, t);
  for (const t of tournaments) put(`tournaments/${id(t.slug)}`, t);
  return docs;
}

/**
 * Uploads what changed since the last backup of this account. Returns how many
 * documents went up.
 */
export async function backUp(db: Firestore, uid: string, onProgress: (p: BackupProgress) => void): Promise<number> {
  const docs = await localDocs();
  const stored = (await chrome.storage.local.get(HASH_KEY))[HASH_KEY] as Hashes | undefined;
  const hashes: Hashes = stored?.uid === uid ? stored : { uid, h: {} };

  const changed: Array<[string, string, string]> = [];
  for (const [path, json] of docs) {
    const hsh = hash(json);
    if (hashes.h[path] === hsh) continue;
    if (json.length > MAX_DOC) throw new Error(`${path} is too big for one cloud document (${Math.round(json.length / 1024)} KB).`);
    changed.push([path, json, hsh]);
  }

  onProgress({ done: 0, total: changed.length });
  for (let i = 0; i < changed.length; i += BATCH) {
    const part = changed.slice(i, i + BATCH);
    const batch = writeBatch(db);
    for (const [path, json] of part) batch.set(doc(db, 'users', uid, ...path.split('/')), { j: json });
    await batch.commit();
    for (const [path, , hsh] of part) hashes.h[path] = hsh;
    // Saved after every batch, so a backup that breaks off goes on from here.
    await chrome.storage.local.set({ [HASH_KEY]: hashes });
    onProgress({ done: Math.min(i + BATCH, changed.length), total: changed.length });
  }
  await setDoc(doc(db, 'users', uid), { lastBackupAt: serverTimestamp() }, { merge: true });
  return changed.length;
}

/**
 * The whole cloud copy as one backup file's JSON, the same format as
 * "Export to a file", so the Data tab's import reads it.
 */
export async function download(db: Firestore, uid: string, lastBackupAt: number | null): Promise<string> {
  const read = async (name: string): Promise<Array<{ key: string; value: any }>> => {
    const snap = await getDocs(collection(db, 'users', uid, name));
    return snap.docs.map(d => ({ key: decodeURIComponent(d.id), value: JSON.parse(String(d.data().j)) }));
  };
  const [players, notes, meta, hands, tables, tournaments] = await Promise.all(
    ['players', 'notes', 'meta', 'hands', 'tables', 'tournaments'].map(read));
  const main = meta.find(m => m.key === 'main')?.value ?? {};
  const map = (list: Array<{ key: string; value: unknown }>) => Object.fromEntries(list.map(x => [x.key, x.value]));
  return JSON.stringify({
    app: 'pokernow-copilot', version: 2, exportedAt: lastBackupAt ?? Date.now(),
    stats: map(players),
    hero: main.hero ?? null,
    notes: map(notes),
    tags: main.tags ?? undefined,
    nameMap: main.nameMap ?? {},
    seenHandIds: main.seenHandIds ?? [],
    hands: hands.map(x => x.value),
    tables: tables.map(x => x.value),
    tournaments: tournaments.map(x => x.value),
  });
}

export const BACKUP_HASH_KEY = HASH_KEY;

/** Whether this browser has backed up to this account before. */
export async function hasBackedUpHere(uid: string): Promise<boolean> {
  const stored = (await chrome.storage.local.get(HASH_KEY))[HASH_KEY] as Hashes | undefined;
  return stored?.uid === uid;
}
