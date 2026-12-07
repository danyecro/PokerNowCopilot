import type { HudSettings, PlayerNote, PlayerStats, Settings } from './types';
import {
  DEFAULT_MODEL, HAND_CURSOR_GAMES_LIMIT, MANUAL_LOG_PULL_HANDS, RETIRED_MODELS,
  SEEN_HAND_IDS_LIMIT, STORAGE_KEYS, isKnownModel,
} from './constants';

export const DEFAULT_HUD: HudSettings = {
  scale: 1,
  theme: 'blue',
  marks: true,
  edge: true,
  type: true,
  exploit: false,
  spot: true,
  streetStats: false,
  raiseRange: true,
};

const DEFAULT_SETTINGS: Settings = {
  apiKey: '',
  model: DEFAULT_MODEL,
  autoAnalyze: false,
  showOverlays: true,
  showSidePanel: true,
  // Never auto-acts unless you switch it on in the side panel, and it resets
  // to 'off' the moment you touch the table again.
  afkMode: 'off',
  goodHandAlert: false,
  alertEquity: 0.6,
  alertPairs: true,
  alertVolume: 0.25,
  hud: DEFAULT_HUD,
  logPullHands: MANUAL_LOG_PULL_HANDS,
  agentEngineResource: '',
  agentEngineMode: 'exploit',
};

/**
 * Migrates a stored model id that has since been retired or removed.
 *
 * A vendor-prefixed id this build merely does not list is kept — it may well be
 * a valid OpenRouter slug, and resetting it would silently undo the choice. An
 * id with no vendor prefix cannot be an OpenRouter slug at all: it is a leftover
 * from the Gemini ("gemini-2.5-flash") or Naga ("sonar:free") providers, which
 * are gone, so it falls back to the default instead of failing with a 404.
 */
function migrateModel(model: string): string {
  if (!model) return DEFAULT_MODEL;
  if (isKnownModel(model)) return model;
  const retired = RETIRED_MODELS[model];
  if (retired) return retired;
  return model.includes('/') ? model : DEFAULT_MODEL;
}

export async function getSettings(): Promise<Settings> {
  const result = await chrome.storage.local.get(STORAGE_KEYS.SETTINGS);
  return normalizeSettings(result[STORAGE_KEYS.SETTINGS]);
}

/**
 * Stored settings with every missing field at its default; also what a
 * `storage.onChanged` listener should run the new value through.
 */
export function normalizeSettings(raw: unknown): Settings {
  const stored = (raw && typeof raw === 'object' ? raw : {}) as Partial<Settings> & { openRouterApiKey?: string };
  const settings: Settings = { ...DEFAULT_SETTINGS, ...stored };
  return {
    ...settings,
    // The key field used to be named after the only provider there was.
    apiKey: settings.apiKey || stored.openRouterApiKey || '',
    model: migrateModel(settings.model),
    // Merged field by field, so a badge option added later gets its default.
    hud: { ...DEFAULT_HUD, ...(stored.hud ?? {}) },
  };
}
export async function setSettings(settings: Settings): Promise<void> {
  await chrome.storage.local.set({ [STORAGE_KEYS.SETTINGS]: settings });
}

/** Changes some settings and keeps the rest as they are stored now. */
export async function updateSettings(patch: Partial<Settings>): Promise<Settings> {
  const next = { ...(await getSettings()), ...patch };
  await setSettings(next);
  return next;
}

// Stats use chrome.storage.local (accessible from content scripts + persists across sessions)
export async function getAllPlayerStats(): Promise<Record<string, PlayerStats>> {
  const result = await chrome.storage.local.get(STORAGE_KEYS.ALL_PLAYER_STATS);
  return result[STORAGE_KEYS.ALL_PLAYER_STATS] ?? {};
}
export async function saveAllPlayerStats(stats: Record<string, PlayerStats>): Promise<void> {
  await chrome.storage.local.set({ [STORAGE_KEYS.ALL_PLAYER_STATS]: stats });
}

// Hero stats stored separately
export async function getHeroStats(): Promise<PlayerStats | null> {
  const result = await chrome.storage.local.get(STORAGE_KEYS.HERO_STATS);
  return result[STORAGE_KEYS.HERO_STATS] ?? null;
}
export async function saveHeroStats(stats: PlayerStats): Promise<void> {
  await chrome.storage.local.set({ [STORAGE_KEYS.HERO_STATS]: stats });
}

export async function getPlayerNote(playerId: string): Promise<PlayerNote | null> {
  const key = STORAGE_KEYS.PLAYER_NOTE_PREFIX + playerId;
  const result = await chrome.storage.local.get(key);
  return result[key] ?? null;
}
export async function setPlayerNote(note: PlayerNote): Promise<void> {
  const key = STORAGE_KEYS.PLAYER_NOTE_PREFIX + note.playerId;
  await chrome.storage.local.set({ [key]: note });
}

/**
 * Hand ids already counted into the stats.
 *
 * Persisted because the in-memory guard dies with the page: after a reload (or
 * a second click on the manual pull) the same hands would be ingested again on
 * top of stats that already contain them, inflating handsSeen and every ratio
 * derived from it.
 */
export async function getSeenHandIds(): Promise<string[]> {
  const result = await chrome.storage.local.get(STORAGE_KEYS.SEEN_HAND_IDS);
  const ids: unknown = result[STORAGE_KEYS.SEEN_HAND_IDS];
  return Array.isArray(ids) ? ids.filter((id): id is string => typeof id === 'string') : [];
}
export async function saveSeenHandIds(ids: string[]): Promise<void> {
  await chrome.storage.local.set({
    [STORAGE_KEYS.SEEN_HAND_IDS]: ids.slice(-SEEN_HAND_IDS_LIMIT),
  });
}

/**
 * Last hand number pulled from each game's log.
 *
 * The log endpoint cannot say which hand is in play (see logApi), so the pull
 * walks forward from here instead: one request per new hand, none for hands
 * that were already counted. Survives a page reload, which would otherwise
 * mean searching for the newest hand again and re-reading the recent past.
 */
export async function getHandCursor(gameId: string): Promise<number> {
  const result = await chrome.storage.local.get(STORAGE_KEYS.HAND_CURSORS);
  const map = result[STORAGE_KEYS.HAND_CURSORS] as Record<string, unknown> | undefined;
  const n = map?.[gameId];
  return typeof n === 'number' && Number.isFinite(n) && n > 0 ? n : 0;
}
export async function setHandCursor(gameId: string, handNumber: number): Promise<void> {
  const result = await chrome.storage.local.get(STORAGE_KEYS.HAND_CURSORS);
  const map: Record<string, number> = { ...(result[STORAGE_KEYS.HAND_CURSORS] ?? {}) };
  // Never move backwards: a backfill of old hands must not undo newer progress.
  const next = Math.max(handNumber, map[gameId] ?? 0);
  delete map[gameId];          // re-insert last, so insertion order is recency
  map[gameId] = next;
  const ids = Object.keys(map);
  for (const stale of ids.slice(0, Math.max(0, ids.length - HAND_CURSOR_GAMES_LIMIT))) delete map[stale];
  await chrome.storage.local.set({ [STORAGE_KEYS.HAND_CURSORS]: map });
}

// Session name map (displayName → playerId) — content-script accessible via local
export async function getSessionNameMap(): Promise<Record<string, string>> {
  const result = await chrome.storage.local.get(STORAGE_KEYS.SESSION_NAME_MAP);
  return result[STORAGE_KEYS.SESSION_NAME_MAP] ?? {};
}
export async function setSessionNameMap(map: Record<string, string>): Promise<void> {
  await chrome.storage.local.set({ [STORAGE_KEYS.SESSION_NAME_MAP]: map });
}
