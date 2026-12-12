import type { BlindLevel, HandRecord, TableRecord, TournamentRecord } from './types';

// Tournaments and the tables they are played at. A tournament table is an
// ordinary /games/{id} page that does not name its tournament, so a table is
// linked to one by the lobby it was opened from, by the table it was moved
// from, or by its blinds following the tournament's schedule.

/** The tournament a lobby page belongs to: /clubs/mtt/lobby/{slug} or /mtt/{slug}. */
export function lobbySlug(path: string): string | null {
  const club = /^\/clubs\/mtt\/lobby\/([A-Za-z0-9_-]+)\/?$/.exec(path);
  if (club) return club[1];
  const plain = /^\/mtt\/([A-Za-z0-9_-]+)\/?$/.exec(path);
  if (plain && !['new-tournament', 'my-tournaments', 'my-participations'].includes(plain[1])) return plain[1];
  return null;
}

/** The table a game page shows: /games/{id}. */
export function gameIdOf(path: string): string | null {
  return /\/games\/([A-Za-z0-9_-]+)/.exec(path)?.[1] ?? null;
}

const num = (v: unknown): number | undefined => {
  const n = typeof v === 'string' && v.trim() !== '' ? Number(v) : typeof v === 'number' ? v : NaN;
  return Number.isFinite(n) ? n : undefined;
};

const time = (v: unknown): number | undefined => {
  if (v == null || v === '') return undefined;
  const n = num(v);
  if (n !== undefined) return n > 1e12 ? n : n > 1e9 ? n * 1000 : undefined;
  const t = Date.parse(String(v));
  return Number.isFinite(t) ? t : undefined;
};

/**
 * PokerNow writes a level as `[small, big, minutes, ante, …]`; the last level
 * has no minutes. Object entries are read too, in case the shape changes.
 */
export function parseBlindSchedule(raw: unknown): BlindLevel[] {
  if (!Array.isArray(raw)) return [];
  const out: BlindLevel[] = [];
  for (const e of raw) {
    let sb: number | undefined, bb: number | undefined, minutes: number | undefined, ante: number | undefined;
    if (Array.isArray(e)) {
      [sb, bb, minutes, ante] = [num(e[0]), num(e[1]), num(e[2]), num(e[3])];
    } else if (e && typeof e === 'object') {
      const o = e as Record<string, unknown>;
      sb = num(o.small_blind ?? o.smallBlind ?? o.sb);
      bb = num(o.big_blind ?? o.bigBlind ?? o.bb);
      minutes = num(o.duration ?? o.minutes ?? o.time);
      ante = num(o.ante);
    }
    if (!sb || !bb) continue;
    out.push({ sb, bb, minutes: minutes && minutes > 0 ? minutes : null, ...(ante ? { ante } : {}) });
  }
  return out;
}

/** The lobby's `current-configs` and `summary-info` answers → a tournament record. */
export function parseTournament(
  slug: string, cfg: Record<string, unknown>, summary: Record<string, unknown> | null, now: number,
): TournamentRecord | null {
  const levels = parseBlindSchedule(cfg.blind_schedule);
  const startingStack = num(cfg.default_stack_value) ?? 0;
  if (!levels.length || startingStack <= 0) return null;
  const buyIn = summary?.buyIn as { value?: unknown } | undefined;
  const t: TournamentRecord = { slug, startingStack, levels, fetchedAt: now };
  const set = <K extends keyof TournamentRecord>(k: K, v: TournamentRecord[K] | undefined) => { if (v !== undefined) t[k] = v; };
  set('id', typeof summary?.tournamentId === 'string' ? summary.tournamentId : undefined);
  set('name', typeof summary?.tournamentName === 'string' ? summary.tournamentName : undefined);
  set('club', typeof summary?.clubSlug === 'string' ? summary.clubSlug : undefined);
  set('startedAt', time(summary?.startedAt));
  set('scheduledStart', time(cfg.scheduled_start));
  set('buyIn', num(buyIn?.value));
  set('rebuys', num(cfg.max_rebuy_count));
  set('lateRegLevel', cfg.allow_late_reg ? num(cfg.max_blind_level_allow_late_reg) : undefined);
  set('decisionSeconds', num(cfg.decision_time_seconds));
  set('maxPerTable', num(cfg.max_players_per_table));
  const status = (summary?.tournamentStatus ?? cfg.status);
  set('status', typeof status === 'string' ? status : undefined);
  return t;
}

/** Keeps what an older read knew and a newer one left out (the start time, say). */
export function mergeTournament(old: TournamentRecord | undefined, next: TournamentRecord): TournamentRecord {
  return old ? { ...old, ...next, startedAt: next.startedAt ?? old.startedAt, name: next.name ?? old.name } : next;
}

// ── Tables ───────────────────────────────────────────────────────────────────

export function emptyTable(gameId: string, now: number): TableRecord {
  return { gameId, firstSeen: now, lastSeen: now, hands: 0, levels: [] };
}

/**
 * Hands and tables kept before dead small blinds were understood carry sb 0
 * and a level "0/bb" of their own: give those hands the small blind seen at the
 * same big blind on the same table, and fold the 0-levels into theirs.
 */
export function fillDeadSmallBlinds(hands: HandRecord[], tables: TableRecord[]): { hands: HandRecord[]; tables: TableRecord[] } {
  const sbAt = new Map<string, number>();
  for (const h of hands) if (h.sb > 0) sbAt.set(`${h.gameId}:${h.bb}`, h.sb);
  for (const t of tables) for (const l of t.levels) if (l.sb > 0) sbAt.set(`${t.gameId}:${l.bb}`, l.sb);
  const fixedHands = hands.map(h => {
    const sb = h.sb > 0 ? undefined : sbAt.get(`${h.gameId}:${h.bb}`);
    return sb ? { ...h, sb } : h;
  });
  const fixedTables = tables.map(t => {
    if (!t.levels.some(l => !l.sb)) return t;
    const levels: TableRecord['levels'] = [];
    for (const l of [...t.levels].sort((a, b) => a.first - b.first)) {
      const sb = l.sb || sbAt.get(`${t.gameId}:${l.bb}`) || 0;
      const same = levels.find(x => x.bb === l.bb && x.sb === sb);
      if (same) {
        same.first = Math.min(same.first, l.first);
        same.last = Math.max(same.last, l.last);
        same.hands += l.hands;
      } else levels.push({ ...l, sb });
    }
    return { ...t, levels: levels.sort((a, b) => a.first - b.first) };
  });
  return { hands: fixedHands, tables: fixedTables };
}

/** Folds a stored hand into its table: count, blind levels in time order, starting stack. */
export function noteHand(table: TableRecord, rec: HandRecord, isNew: boolean): TableRecord {
  const t: TableRecord = { ...table, levels: table.levels.map(l => ({ ...l })) };
  const at = rec.startedAt;
  if (isNew) t.hands++;
  t.firstSeen = Math.min(t.firstSeen, at);
  t.lastSeen = Math.max(t.lastSeen, at);
  if (rec.heroId) t.heroId = rec.heroId;
  if (rec.handNumber === 1 && rec.players.length) t.startStack = Math.max(...rec.players.map(p => p.stack));

  if (rec.bb > 0) {
    // sb 0 = nobody posted the small blind (dead after a bust), not a level of its own.
    const same = t.levels.find(l => l.bb === rec.bb && (l.sb === rec.sb || !l.sb || !rec.sb));
    if (same) {
      if (!same.sb) same.sb = rec.sb;
      same.first = Math.min(same.first, at);
      same.last = Math.max(same.last, at);
      if (isNew) same.hands++;
    } else {
      t.levels.push({ sb: rec.sb, bb: rec.bb, first: at, last: at, hands: 1 });
    }
    t.levels.sort((a, b) => a.first - b.first);
  }
  return t;
}

/**
 * The tournament this table most likely belongs to, from its blinds alone, or
 * null when nothing fits or more than one does. Cash tables never change their
 * blinds, so it takes two levels of one schedule seen at the table, or hand #1
 * dealt with that tournament's starting stack at its first level.
 */
export function inferTournament(table: TableRecord, tournaments: TournamentRecord[]): string | null {
  const fits: string[] = [];
  for (const t of tournaments) {
    if (t.scheduledStart && (table.lastSeen < t.scheduledStart - 3_600_000 || table.firstSeen > t.scheduledStart + 24 * 3_600_000)) continue;
    const inSchedule = (sb: number, bb: number) => t.levels.some(l => l.bb === bb && (!sb || l.sb === sb));
    const levelsFit = table.levels.length >= 2 && table.levels.every(l => inSchedule(l.sb, l.bb));
    const first = table.levels[0];
    const startFits = table.startStack === t.startingStack && first !== undefined
      && first.sb === t.levels[0].sb && first.bb === t.levels[0].bb;
    if (levelsFit || startFits) fits.push(t.slug);
  }
  return fits.length === 1 ? fits[0] : null;
}

/** The tournament a table was opened from, read off the page it was opened from. */
export function linkFromReferrer(referrer: string): { lobby?: string; fromGame?: string } {
  try {
    const u = new URL(referrer);
    if (!/(^|\.)pokernow\.com$/.test(u.hostname)) return {};
    const lobby = lobbySlug(u.pathname);
    if (lobby) return { lobby };
    const game = gameIdOf(u.pathname);
    return game ? { fromGame: game } : {};
  } catch {
    return {};
  }
}
