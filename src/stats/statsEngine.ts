import type { Hand, PlayerIdentity, PlayerStats } from '../shared/types';
import { createEmptyStats, ingestHandForPlayer, mergeStats, normalizeStats } from './metrics';
import { analyzeHand } from './handFacts';
import { computeTags } from './patternTagger';
import {
  getAllPlayerStats, saveAllPlayerStats, getHeroStats, saveHeroStats,
  getSeenHandIds, saveSeenHandIds, getSessionNameMap, setSessionNameMap,
} from '../shared/storage';

// Survives reloads: see saveSeenHandIds. A backfill re-reads hands the stats
// already contain by design, so this set is the only thing standing between a
// second pull and double-counted stats.
const seenHandIds = new Set<string>();
let statsCache: Record<string, PlayerStats> = {};
let heroStats: PlayerStats | null = null;
let heroPlayerId: string | null = null;
/** Hero's name as the table shows it; stands in until the id is known. */
let heroName: string | null = null;

// displayName → playerId. Learned from the log (every player there is written
// `Name @ id`) and, on older tables, from the profile links in the seats.
let nameToIdMap: Record<string, string> = {};

/** Names remembered across sessions; the least recently seen drop out first. */
const NAME_MAP_LIMIT = 600;
let nameMapSaveTimer: ReturnType<typeof setTimeout> | null = null;

export function updateNameMap(map: Record<string, string>): void {
  nameToIdMap = { ...nameToIdMap, ...map };
  sweepLegacyKeys();
}

/**
 * Id of the player using this name, as far as the log has shown — undefined when
 * unknown. The seats on screen show only the name, so this is how a seat is
 * turned into the key its stats are filed under.
 *
 * A name the table shortens still resolves, if exactly one known name starts the
 * same way; a guess between several would attach stats to the wrong player.
 */
export function lookupPlayerId(displayName: string): string | undefined {
  const exact = nameToIdMap[displayName];
  if (exact && exact !== displayName) return exact;

  if (displayName.length < 6) return undefined;
  const hits = Object.keys(nameToIdMap).filter(
    known => known !== displayName && nameToIdMap[known] !== known
      && (known.startsWith(displayName) || displayName.startsWith(known)) && Math.min(known.length, displayName.length) >= 6,
  );
  return hits.length === 1 ? nameToIdMap[hits[0]] : undefined;
}

/** Remembers who is behind each name in this hand. Runs for hands already counted too. */
function learnIdentities(hand: Hand): void {
  let changed = false;
  for (const ref of hand.players) {
    const identity = hand.identities[ref];
    if (!identity || identity.playerId === identity.displayName) continue;
    if (nameToIdMap[identity.displayName] !== identity.playerId) changed = true;
    // Re-insert so insertion order is recency order.
    delete nameToIdMap[identity.displayName];
    nameToIdMap[identity.displayName] = identity.playerId;
  }
  if (changed) scheduleNameMapSave();
}

function scheduleNameMapSave(): void {
  if (nameMapSaveTimer) return;
  nameMapSaveTimer = setTimeout(() => {
    nameMapSaveTimer = null;
    const entries = Object.entries(nameToIdMap);
    setSessionNameMap(Object.fromEntries(entries.slice(-NAME_MAP_LIMIT))).catch(() => {});
  }, 1500);
}

/** Hero's name from the seat marked as his; lets hero be told apart before any id is known. */
export function setHeroName(name: string): void {
  heroName = name.trim() || null;
}

function isHeroPlayer(playerId: string, displayName: string): boolean {
  if (heroPlayerId !== null && playerId === heroPlayerId) return true;
  if (heroName !== null && displayName === heroName) {
    if (playerId !== displayName) setHeroPlayerId(playerId);   // ids are stable: remember it
    return true;
  }
  return false;
}

/**
 * Migrates every legacy name-keyed entry whose id we now know, not just the ones
 * appearing in the current hand — so a table full of previously-tracked players
 * gets cleaned up on the first snapshot instead of one player at a time.
 */
function sweepLegacyKeys(): void {
  let changed = false;
  for (const [name, id] of Object.entries(nameToIdMap)) {
    if (name === id || !statsCache[name]) continue;
    if (heroPlayerId !== null && id === heroPlayerId) {
      // Hero's history belongs in heroStats, never in the opponent cache.
      const base = heroStats ?? createEmptyStats(id, name);
      heroStats = { ...absorbLegacy(base, name, id) };
      heroStats.tags = computeTags(heroStats);
      saveHeroStats(heroStats).catch(() => {});
    } else {
      const base = statsCache[id] ?? createEmptyStats(id, name);
      statsCache[id] = absorbLegacy(base, name, id);
    }
    changed = true;
  }
  if (changed) saveAllPlayerStats(statsCache).catch(() => {});
}

/** How many legacy name-keyed entries have been folded in this session. */
export function getMigratedCount(): number {
  return migratedCount;
}

export function resolvePlayerId(displayName: string): string {
  return nameToIdMap[displayName] ?? displayName;
}

export function setHeroPlayerId(id: string): void {
  if (!id) return;
  heroPlayerId = id;
  // Hands read before hero was known filed him with the opponents; take him out.
  const stray = statsCache[id];
  if (stray) {
    heroStats = heroStats ? mergeStats(heroStats, stray) : stray;
    delete statsCache[id];
    saveHeroStats(heroStats).catch(() => {});
    saveAllPlayerStats(statsCache).catch(() => {});
  }
}

/**
 * Drops the stats held in memory and reads them again: the player database
 * imported or deleted players, and this page must not write its older copy
 * back over that. Hand ids already counted stay counted.
 */
export async function reloadFromStorage(): Promise<void> {
  statsCache = {};
  heroStats = null;
  await loadFromStorage();
}

/** Load persisted stats from chrome.storage.local (accessible from content scripts) */
export async function loadFromStorage(): Promise<void> {
  try {
    // Entries written by an earlier build are brought up to the current shape
    // here, once, so nothing downstream has to cope with missing fields.
    const stored = await getAllPlayerStats();
    statsCache = Object.fromEntries(
      Object.entries(stored).map(([id, s]) => [id, normalizeStats(s)]),
    );
    const hero = await getHeroStats();
    heroStats = hero ? normalizeStats(hero) : null;
    if (heroStats && heroStats.playerId && heroStats.playerId !== heroStats.displayName) {
      heroPlayerId = heroStats.playerId;
    }
    nameToIdMap = { ...(await getSessionNameMap()), ...nameToIdMap };
    for (const id of await getSeenHandIds()) seenHandIds.add(id);
  } catch {
    // Storage not available in this context — continue with empty cache
    statsCache = {};
    heroStats = null;
  }
}

/**
 * Resolves a log reference to the id every consumer looks up by — the one the
 * DOM exposes as `href="/players/{id}"`.
 *
 * Two log dialects exist. Some tables write `"Name @ IqQ0nDbXKt"`, which already
 * carries the id. Others write just `Name`; there `parseLogPlayer` can only fall
 * back to the name, so stats end up keyed by name while badges, the opponent
 * list and the prompt all look up by DOM id — every lookup missed and everything
 * showed n=0. Bridge that case through nameToIdMap, which gameStateReader builds
 * from the seat links.
 */
function resolveIdentity(logRef: string, hand: Hand): PlayerIdentity {
  const fromLog = hand.identities[logRef];
  const displayName = fromLog?.displayName ?? logRef;

  // The log carried an explicit id — trust it over the DOM.
  if (fromLog && fromLog.playerId !== fromLog.displayName) return fromLog;

  const domId = nameToIdMap[displayName];
  return { displayName, playerId: domId ?? displayName };
}

// ── Legacy key migration ─────────────────────────────────────────────────────
// Builds before the identity fix keyed stats by display name on tables whose log
// omits the `@ id` suffix. Those entries are orphaned: nothing looks them up any
// more. Rather than discard that history, fold it into the id-keyed entry as soon
// as the name→id mapping becomes known, then drop the old key.

let migratedCount = 0;

/**
 * Folds a stale `statsCache[displayName]` entry into the given id-keyed bucket.
 * Returns the (possibly merged) stats. No-op when there is nothing to migrate.
 */
function absorbLegacy(target: PlayerStats, displayName: string, playerId: string): PlayerStats {
  if (displayName === playerId) return target;          // nothing to merge into
  const legacy = statsCache[displayName];
  if (!legacy) return target;

  delete statsCache[displayName];
  migratedCount++;
  console.info(
    `[Copilot] Migrated legacy stats "${displayName}" (n=${legacy.handsSeen}) → ${playerId}`,
  );
  return mergeStats(target, legacy);
}

export function ingestHand(hand: Hand): {
  opponentStats: Record<string, PlayerStats>;
  heroStats: PlayerStats | null;
  /** False when this hand id had already been counted. */
  ingested: boolean;
} {
  // Even a hand already counted still says who is behind which name.
  learnIdentities(hand);

  if (seenHandIds.has(hand.handId)) {
    return { opponentStats: { ...statsCache }, heroStats, ingested: false };
  }
  seenHandIds.add(hand.handId);
  saveSeenHandIds([...seenHandIds]).catch(() => {});

  // The hand is read once; every player's counters come out of the same facts.
  const facts = analyzeHand(hand);

  // `logRef` is the raw log string — hand.actions use the same string, so it
  // stays the key for action matching. Stats are keyed by the resolved id.
  for (const logRef of hand.players) {
    const { playerId, displayName } = resolveIdentity(logRef, hand);
    const isHero = isHeroPlayer(playerId, displayName);

    if (isHero) {
      // Hero must never sit in the opponent cache; older builds put it there
      // whenever the log carried no id, so absorb and remove that entry.
      let current = heroStats ?? createEmptyStats(playerId, displayName);
      current = absorbLegacy(current, displayName, playerId);
      const updated = ingestHandForPlayer(logRef, hand, current, facts);
      heroStats = { ...updated, playerId, displayName, tags: computeTags(updated) };
      saveHeroStats(heroStats).catch(() => {});
    } else {
      let current = statsCache[playerId] ?? createEmptyStats(playerId, displayName);
      current = absorbLegacy(current, displayName, playerId);
      const updated = ingestHandForPlayer(logRef, hand, current, facts);
      // Refresh displayName: players can rename between hands.
      statsCache[playerId] = { ...updated, playerId, displayName, tags: computeTags(updated) };
    }
  }

  saveAllPlayerStats(statsCache).catch(() => {});
  return { opponentStats: { ...statsCache }, heroStats, ingested: true };
}

export function getAllStats(): Record<string, PlayerStats> {
  return { ...statsCache };
}

export function getPlayerStats(playerId: string): PlayerStats | null {
  return statsCache[playerId] ?? null;
}

/** Who hero is, as far as the table and the log have told: id and name, each null until known. */
export function heroIdentity(): { playerId: string | null; name: string | null } {
  return { playerId: heroPlayerId, name: heroName };
}

export function getHeroStatsSnapshot(): PlayerStats | null {
  return heroStats;
}
