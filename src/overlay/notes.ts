import type { PlayerNote } from '../shared/types';
import { STORAGE_KEYS } from '../shared/constants';
import { setPlayerNote } from '../shared/storage';

// Your own notes on players, keyed by PokerNow player id so they follow a
// player across name changes and tables. Kept in memory for the players at the
// table; storage stays the source of truth (another tab may write too).

const cache = new Map<string, PlayerNote | null>();
let onChange: () => void = () => {};

const keyOf = (playerId: string): string => STORAGE_KEYS.PLAYER_NOTE_PREFIX + playerId;

export function watchNotes(changed: () => void): void {
  onChange = changed;
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== 'local') return;
    let any = false;
    for (const [key, change] of Object.entries(changes)) {
      if (!key.startsWith(STORAGE_KEYS.PLAYER_NOTE_PREFIX)) continue;
      cache.set(key.slice(STORAGE_KEYS.PLAYER_NOTE_PREFIX.length), (change.newValue as PlayerNote | undefined) ?? null);
      any = true;
    }
    if (any) onChange();
  });
}

/** Loads the notes of these players that are not cached yet; true if it had to load any. */
export async function ensureNotes(playerIds: string[]): Promise<boolean> {
  const missing = playerIds.filter(id => id && !cache.has(id));
  if (missing.length === 0) return false;
  const result = await chrome.storage.local.get(missing.map(keyOf));
  for (const id of missing) cache.set(id, (result[keyOf(id)] as PlayerNote | undefined) ?? null);
  return true;
}

export function noteText(playerId: string): string {
  return cache.get(playerId)?.text ?? '';
}

export function hasNote(playerId: string): boolean {
  return noteText(playerId).trim() !== '';
}

export async function saveNote(playerId: string, displayName: string, text: string): Promise<void> {
  const prev = cache.get(playerId) ?? null;
  const note: PlayerNote = {
    playerId,
    displayName,
    text,
    colorHex: prev?.colorHex,
    autoTags: prev?.autoTags ?? [],
    updatedAt: Date.now(),
  };
  cache.set(playerId, note);
  await setPlayerNote(note);
}
