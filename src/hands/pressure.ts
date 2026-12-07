import type { BlindLevel, SeenLevel, TableRecord, TournamentRecord } from './types';

// How hard the blinds push. Two layers:
//  - the structure: how deep a starting stack begins and how fast the big
//    blind grows, the same for everyone in the tournament;
//  - the spot: how deep hero is right now, in big blinds and in M, and what
//    the next level will do to that.
// Pure functions; the database view runs them over stored hands, so a
// structure linked later still applies to hands played before.

export type Speed = 'hyper' | 'turbo' | 'regular' | 'slow';

/** Doubling time of the big blind (minutes) → speed. */
export function speedOf(doublingMin: number): Speed {
  if (doublingMin <= 8) return 'hyper';
  if (doublingMin <= 16) return 'turbo';
  if (doublingMin <= 35) return 'regular';
  return 'slow';
}

export const SPEED_TEXT: Record<Speed, string> = {
  hyper: 'Hyper: the blinds double every few minutes; there is no time to wait for hands.',
  turbo: 'Turbo: the blinds double in about a quarter of an hour; chips won early matter.',
  regular: 'Regular: room to play post-flop for a while.',
  slow: 'Slow: deep for a long time.',
};

/** Players assumed at a table for M in the structure overview. */
const DEFAULT_TABLE = 9;

export interface LevelDepth {
  /** 1-based. */
  level: number;
  /** Minutes from the start when it begins; null once a level has no length. */
  startMin: number | null;
  sb: number;
  bb: number;
  ante?: number;
  minutes: number | null;
  /** A starting stack in big blinds at this level. */
  bbDepth: number;
  /** And in M: the stack over one orbit of blinds and antes. */
  m: number;
}

export interface StructurePressure {
  startingStack: number;
  /** A starting stack in big blinds at level 1. */
  startBB: number;
  /** Minutes for the big blind to double, fitted over the levels with a length. */
  doublingMin: number | null;
  speed: Speed | null;
  /** When a starting stack is down to 20 BB if it does not grow. */
  at20bb: { level: number; startMin: number | null } | null;
  /** And down to 10 BB. */
  at10bb: { level: number; startMin: number | null } | null;
  levels: LevelDepth[];
}

/** One orbit of blinds and antes. */
export function orbitCost(sb: number, bb: number, ante = 0, players = DEFAULT_TABLE): number {
  return sb + bb + ante * players;
}

/**
 * Least-squares slope of log2(big blind) over the level start times — how many
 * doublings a minute — inverted to minutes per doubling. Uses up to the first
 * ten levels with a length: the early levels are the ones a player can still
 * do something about, and late levels are often flattened.
 */
export function doublingMinutes(levels: BlindLevel[]): number | null {
  const pts: Array<[number, number]> = [];
  let t = 0;
  for (const l of levels) {
    if (l.bb <= 0) break;
    pts.push([t, Math.log2(l.bb)]);
    if (l.minutes == null || pts.length >= 10) break;
    t += l.minutes;
  }
  if (pts.length < 2) return null;
  const n = pts.length;
  const mx = pts.reduce((s, p) => s + p[0], 0) / n;
  const my = pts.reduce((s, p) => s + p[1], 0) / n;
  let num = 0, den = 0;
  for (const [x, y] of pts) { num += (x - mx) * (y - my); den += (x - mx) ** 2; }
  if (den === 0 || num <= 0) return null;
  return den / num;
}

export function structurePressure(startingStack: number, levels: BlindLevel[], players = DEFAULT_TABLE): StructurePressure | null {
  if (!levels.length || startingStack <= 0 || levels[0].bb <= 0) return null;
  const depth: LevelDepth[] = [];
  let t: number | null = 0;
  levels.forEach((l, i) => {
    depth.push({
      level: i + 1, startMin: t, sb: l.sb, bb: l.bb, ante: l.ante, minutes: l.minutes,
      bbDepth: startingStack / l.bb,
      m: startingStack / orbitCost(l.sb, l.bb, l.ante ?? 0, players),
    });
    t = t === null || l.minutes == null ? null : t + l.minutes;
  });
  const doubling = doublingMinutes(levels);
  const first = (limit: number) => {
    const d = depth.find(x => x.bbDepth <= limit);
    return d ? { level: d.level, startMin: d.startMin } : null;
  };
  return {
    startingStack,
    startBB: startingStack / levels[0].bb,
    doublingMin: doubling,
    speed: doubling == null ? null : speedOf(doubling),
    at20bb: first(20),
    at10bb: first(10),
    levels: depth,
  };
}

// ── The spot ─────────────────────────────────────────────────────────────────

/** Harrington's zones by M. */
export type Zone = 'green' | 'yellow' | 'orange' | 'red' | 'dead';

export function zoneOf(m: number): Zone {
  if (m >= 20) return 'green';
  if (m >= 10) return 'yellow';
  if (m >= 6) return 'orange';
  if (m >= 1) return 'red';
  return 'dead';
}

export const ZONE_TEXT: Record<Zone, string> = {
  green: 'deep enough to play every kind of hand',
  yellow: 'speculative hands lose value; raise rather than limp',
  orange: 'a push or fold player soon; first in, raise to win the blinds',
  red: 'push or fold: one double-up decides',
  dead: 'all in with any two that play, before the blinds take the rest',
};

export interface SpotPressure {
  bbDepth: number;
  m: number;
  zone: Zone;
  /** 1-based level, when the structure is known. */
  level?: number;
  /** Minutes until the next level, when its start is known. */
  nextInMin?: number;
  /** The same stack after the next level. */
  bbDepthNext?: number;
  mNext?: number;
}

export function spotPressure(
  stack: number, sb: number, bb: number, ante: number, players: number,
  timing?: { level: number; levels: BlindLevel[]; levelStart?: number; at: number },
): SpotPressure | null {
  if (bb <= 0 || stack <= 0) return null;
  const m = stack / orbitCost(sb, bb, ante, Math.max(2, players));
  const out: SpotPressure = { bbDepth: stack / bb, m, zone: zoneOf(m) };
  if (timing && timing.level >= 1) {
    out.level = timing.level;
    const cur = timing.levels[timing.level - 1];
    const next = timing.levels[timing.level];
    if (next) {
      out.bbDepthNext = stack / next.bb;
      out.mNext = stack / orbitCost(next.sb, next.bb, next.ante ?? 0, Math.max(2, players));
    }
    if (cur?.minutes != null && timing.levelStart != null) {
      out.nextInMin = Math.max(0, (timing.levelStart + cur.minutes * 60_000 - timing.at) / 60_000);
    }
  }
  return out;
}

// ── Levels ───────────────────────────────────────────────────────────────────

/** 1-based level with these blinds, or 0. */
export function levelOf(levels: BlindLevel[], sb: number, bb: number): number {
  const exact = levels.findIndex(l => l.bb === bb && l.sb === sb);
  if (exact >= 0) return exact + 1;
  const byBig = levels.findIndex(l => l.bb === bb);
  return byBig >= 0 ? byBig + 1 : 0;
}

/** When a level began: from the tournament start when known, else from the earliest hand seen at it. */
export function levelStartAt(t: TournamentRecord | null, level: number, earliestSeen?: number): number | undefined {
  const start = t?.startedAt;
  if (t && start) {
    let ms = start;
    for (let i = 0; i < level - 1; i++) {
      const min = t.levels[i]?.minutes;
      if (min == null) return earliestSeen;
      ms += min * 60_000;
    }
    return ms;
  }
  return earliestSeen;
}

/**
 * A structure read off the table itself, for a game whose lobby was never
 * opened: the blind levels in the order they came, each lasting until the next
 * one was first seen. Needs two levels; the last has no known length.
 */
export function inferredLevels(table: TableRecord): BlindLevel[] | null {
  const seen = table.levels;
  if (seen.length < 2) return null;
  return seen.map((l: SeenLevel, i) => ({
    sb: l.sb, bb: l.bb,
    minutes: i + 1 < seen.length ? Math.max(1, Math.round((seen[i + 1].first - l.first) / 60_000)) : null,
  }));
}

/** "8 min", "1 h 05", "—". */
export function minutesText(min: number | null | undefined): string {
  if (min == null || !Number.isFinite(min)) return '—';
  if (min < 60) return `${Math.round(min)} min`;
  const h = Math.floor(min / 60);
  return `${h} h ${String(Math.round(min - h * 60)).padStart(2, '0')}`;
}
