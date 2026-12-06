import type {
  Hand, PlayerStats, PositionBucket, PositionCounters, PostflopCounters,
} from '../shared/types';
import { analyzeHand, showdownRecord, type HandFacts } from './handFacts';

/** Showdown records kept per player; older ones are dropped first. */
export const SHOWDOWN_RECORDS_LIMIT = 60;

function ratio(numerator: number, denominator: number): number {
  if (denominator === 0) return 0;
  return Math.round((numerator / denominator) * 1000) / 1000;
}

const n = (v: number | undefined): number => v ?? 0;

export function createEmptyStats(playerId: string, displayName: string): PlayerStats {
  return {
    playerId,
    displayName,
    handsSeen: 0,
    vpip: 0, pfr: 0, threeBet: 0, foldToCbet: 0, af: 0,
    counters: {
      vpipOpp: 0, vpipAct: 0,
      pfrOpp: 0,  pfrAct: 0,
      threeBetOpp: 0, threeBetAct: 0,
      cbetOpp: 0, cbetFold: 0,
      bets: 0, raises: 0, calls: 0,
      rfiOpp: 0, rfiAct: 0, limp: 0,
      fourBetOpp: 0, fourBetAct: 0,
      foldTo3betOpp: 0, foldTo3betAct: 0,
      cbetMadeOpp: 0, cbetMade: 0,
      sawFlop: 0, showdowns: 0, showdownWins: 0,
    },
    positional: {},
    postflop: {},
    showdowns: [],
    showdownRanges: [],
    tags: [],
    lastUpdated: Date.now(),
  };
}

export function emptyPositionCounters(): PositionCounters {
  return {
    hands: 0, vpip: 0, pfr: 0, limp: 0, rfiOpp: 0, rfi: 0, vsOpen: {},
    vs3betOpp: 0, vs3betFold: 0, vs3betCall: 0, vs3bet4bet: 0,
  };
}

export function emptyPostflopCounters(): PostflopCounters {
  return {
    bets: 0, raises: 0, calls: 0, checks: 0, folds: 0, facingBet: 0, foldToBet: 0,
    cbetOpp: 0, cbet: 0, foldToCbetOpp: 0, foldToCbet: 0,
  };
}

/**
 * Brings stats stored by an earlier build up to the current shape.
 *
 * VPIP, PFR and the hand count mean the same thing as before and carry over. The
 * 3-bet, c-bet and aggression counters do not: the old 3-bet counted anyone who
 * raised after another raise (4-bets included, folded players included), the
 * c-bet counter flagged any flop bet, and aggression mixed preflop raises and
 * calls in with the flop. Their history would only skew the corrected numbers
 * that now get added on top, so those counters start over.
 */
export function normalizeStats(stats: PlayerStats): PlayerStats {
  const fresh = createEmptyStats(stats.playerId, stats.displayName);
  const legacy = stats.positional === undefined;
  const counters = { ...fresh.counters, ...stats.counters };
  if (legacy) {
    counters.threeBetOpp = 0; counters.threeBetAct = 0;
    counters.cbetOpp = 0; counters.cbetFold = 0;
    counters.bets = 0; counters.raises = 0; counters.calls = 0;
  }
  return recomputeRatios({
    ...fresh,
    ...stats,
    counters,
    positional: stats.positional ?? {},
    postflop: stats.postflop ?? {},
    showdowns: stats.showdowns ?? [],
    showdownRanges: stats.showdownRanges ?? [],
  });
}

export function recomputeRatios(stats: PlayerStats): PlayerStats {
  const c = stats.counters;
  return {
    ...stats,
    vpip: ratio(c.vpipAct, c.vpipOpp),
    pfr: ratio(c.pfrAct, c.pfrOpp),
    threeBet: ratio(c.threeBetAct, c.threeBetOpp),
    foldToCbet: ratio(c.cbetFold, c.cbetOpp),
    // Postflop only: bets and raises per call.
    af: c.calls === 0 ? c.bets + c.raises : ratio(c.bets + c.raises, c.calls),
    lastUpdated: Date.now(),
  };
}

type NumericRecord = Record<string, number | undefined>;

/** Adds every numeric field of `b` onto a copy of `a`. */
function addCounters<T extends object>(a: T, b: Partial<T>): T {
  const out = { ...a } as NumericRecord;
  for (const [k, v] of Object.entries(b as NumericRecord)) {
    if (typeof v === 'number') out[k] = n(out[k]) + v;
  }
  return out as unknown as T;
}

function addPosition(a: PositionCounters, b: PositionCounters): PositionCounters {
  const vsOpen: PositionCounters['vsOpen'] = { ...a.vsOpen };
  for (const [opener, cell] of Object.entries(b.vsOpen) as Array<[PositionBucket, NonNullable<PositionCounters['vsOpen'][PositionBucket]>]>) {
    vsOpen[opener] = addCounters(vsOpen[opener] ?? { opp: 0, fold: 0, call: 0, threeBet: 0 }, cell);
  }
  const { vsOpen: _a, ...restA } = a;
  const { vsOpen: _b, ...restB } = b;
  return { ...addCounters(restA, restB), vsOpen } as PositionCounters;
}

/**
 * `from`'s counts added onto `into`, ratios recomputed. Used when two entries
 * turn out to be the same player (legacy name-keyed stats folded into the
 * id-keyed ones).
 */
export function mergeStats(into: PlayerStats, from: PlayerStats): PlayerStats {
  const a = normalizeStats(into);
  const b = normalizeStats(from);

  const positional: Record<string, PositionCounters> = { ...a.positional };
  for (const [key, cell] of Object.entries(b.positional ?? {})) {
    positional[key] = addPosition(positional[key] ?? emptyPositionCounters(), cell);
  }
  const postflop: Record<string, PostflopCounters> = { ...a.postflop };
  for (const [key, cell] of Object.entries(b.postflop ?? {})) {
    postflop[key] = addCounters(postflop[key] ?? emptyPostflopCounters(), cell);
  }

  return recomputeRatios({
    ...a,
    handsSeen: a.handsSeen + b.handsSeen,
    counters: addCounters(a.counters, b.counters),
    positional,
    postflop,
    showdowns: [...(b.showdowns ?? []), ...(a.showdowns ?? [])].slice(-SHOWDOWN_RECORDS_LIMIT),
    showdownRanges: [...b.showdownRanges, ...a.showdownRanges].slice(-20),
  });
}

/**
 * Ingest a single hand into a player's stats counters.
 * Returns new stats (immutable update).
 *
 * `facts` is the hand's analysis; pass it in when ingesting several players of
 * the same hand so it is worked out once.
 */
export function ingestHandForPlayer(
  player: string,
  hand: Hand,
  current: PlayerStats,
  facts: HandFacts = analyzeHand(hand),
): PlayerStats {
  const f = facts.players[player];
  if (!f) return current;

  const base = normalizeStats(current);
  const stats: PlayerStats = {
    ...base,
    counters: { ...base.counters },
    positional: { ...base.positional },
    postflop: { ...base.postflop },
  };
  const c = stats.counters;

  // ── Preflop ────────────────────────────────────────────────────────────────
  stats.handsSeen++;
  c.vpipOpp++;
  if (f.vpip) c.vpipAct++;
  c.pfrOpp++;
  if (f.pfr) c.pfrAct++;
  if (f.limp) c.limp = n(c.limp) + 1;
  if (f.rfiOpp) {
    c.rfiOpp = n(c.rfiOpp) + 1;
    if (f.rfi) c.rfiAct = n(c.rfiAct) + 1;
  }
  // 3-bet: his first decision facing exactly one raise.
  if (f.vsOpen) {
    c.threeBetOpp++;
    if (f.vsOpen.move === 'raise') c.threeBetAct++;
  }
  // Facing a 3-bet: a 4-bet is open to anyone, folding to it is the opener's.
  if (f.vs3bet) {
    c.fourBetOpp = n(c.fourBetOpp) + 1;
    if (f.vs3bet.move === 'raise') c.fourBetAct = n(c.fourBetAct) + 1;
    if (f.vs3bet.asOpener) {
      c.foldTo3betOpp = n(c.foldTo3betOpp) + 1;
      if (f.vs3bet.move === 'fold') c.foldTo3betAct = n(c.foldTo3betAct) + 1;
    }
  }

  // ── Postflop ───────────────────────────────────────────────────────────────
  if (f.sawFlop) c.sawFlop = n(c.sawFlop) + 1;
  for (const [role, t] of Object.entries(f.postflop)) {
    c.bets += t.bets;
    c.raises += t.raises;
    c.calls += t.calls;
    if (t.cbetOpp) {
      c.cbetMadeOpp = n(c.cbetMadeOpp) + 1;
      if (t.cbet) c.cbetMade = n(c.cbetMade) + 1;
    }
    if (t.foldToCbetOpp) {
      c.cbetOpp++;
      if (t.foldToCbet) c.cbetFold++;
    }

    const key = `${f.ring}:${role}`;
    const cell = { ...(stats.postflop?.[key] ?? emptyPostflopCounters()) };
    cell.bets += t.bets; cell.raises += t.raises; cell.calls += t.calls;
    cell.checks += t.checks; cell.folds += t.folds;
    cell.facingBet += t.facingBet; cell.foldToBet += t.foldToBet;
    if (t.cbetOpp) { cell.cbetOpp++; if (t.cbet) cell.cbet++; }
    if (t.foldToCbetOpp) { cell.foldToCbetOpp++; if (t.foldToCbet) cell.foldToCbet++; }
    stats.postflop![key] = cell;
  }
  if (f.showdown) {
    c.showdowns = n(c.showdowns) + 1;
    if (f.wonPot) c.showdownWins = n(c.showdownWins) + 1;
  }

  // ── By seat ────────────────────────────────────────────────────────────────
  if (f.bucket) {
    const key = `${f.ring}:${f.bucket}`;
    const cell: PositionCounters = {
      ...(stats.positional?.[key] ?? emptyPositionCounters()),
    };
    cell.vsOpen = { ...cell.vsOpen };
    cell.hands++;
    if (f.vpip) cell.vpip++;
    if (f.pfr) cell.pfr++;
    if (f.limp) cell.limp++;
    if (f.rfiOpp) { cell.rfiOpp++; if (f.rfi) cell.rfi++; }
    if (f.vsOpen?.opener) {
      const opener = f.vsOpen.opener;
      const v = { ...(cell.vsOpen[opener] ?? { opp: 0, fold: 0, call: 0, threeBet: 0 }) };
      v.opp++;
      if (f.vsOpen.move === 'fold') v.fold++;
      else if (f.vsOpen.move === 'call') v.call++;
      else if (f.vsOpen.move === 'raise') v.threeBet++;
      cell.vsOpen[opener] = v;
    }
    if (f.vs3bet?.asOpener) {
      cell.vs3betOpp++;
      if (f.vs3bet.move === 'fold') cell.vs3betFold++;
      else if (f.vs3bet.move === 'call') cell.vs3betCall++;
      else if (f.vs3bet.move === 'raise') cell.vs3bet4bet++;
    }
    stats.positional![key] = cell;
  }

  // ── Showdown ───────────────────────────────────────────────────────────────
  const shown = hand.showdownCards[player];
  if (shown) {
    stats.showdownRanges = [...stats.showdownRanges, shown].slice(-20); // keep last 20
  }
  const record = showdownRecord(hand, f);
  if (record) {
    stats.showdowns = [...(stats.showdowns ?? []), record].slice(-SHOWDOWN_RECORDS_LIMIT);
  }

  return recomputeRatios(stats);
}
