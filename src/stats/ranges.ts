import type { PlayerStats, PositionBucket, RingSize } from '../shared/types';

// A player's likely raising range, estimated from how often they raise: a
// player who opens 15% of hands from a seat is taken to open the strongest 15%
// of starting hands. A first guess, not a read of their actual cards; showdowns
// will refine it later.

/**
 * The 169 starting hands, strongest first: the average of their rank by
 * equity against one random hand and against three (Monte Carlo, 40,000 runs
 * each), so pairs and suited hands that play well multiway are not ranked as
 * low as heads-up equity alone would put them.
 */
export const HAND_ORDER = [
  'AA', 'KK', 'QQ', 'JJ', 'TT', '99', 'AKs', 'AQs', '88', 'AKo', 'AJs', 'KQs', 'ATs', 'AQo', 'AJo', '77', 'KJs', 'KTs',
  'A9s', 'ATo', 'KQo', 'QJs', 'A8s', '66', 'KJo', 'A7s', 'QTs', 'K9s', 'A5s', 'KTo', 'A9o', 'A6s', 'QJo', 'JTs', 'A4s',
  'Q9s', 'A8o', 'A3s', '55', 'QTo', 'K8s', 'K9o', 'A7o', 'J9s', 'K7s', 'A2s', 'Q8s', 'K6s', 'JTo', 'A5o', 'T9s', 'A6o',
  'A4o', 'K5s', 'Q9o', 'J8s', 'K8o', '44', 'K4s', 'Q7s', 'A3o', 'J9o', 'T8s', 'K3s', 'T9o', 'K7o', '98s', 'Q6s', 'A2o',
  'K2s', 'K6o', 'Q8o', 'J7s', 'Q5s', 'T7s', '97s', 'K5o', 'J8o', '33', 'Q4s', 'J6s', 'Q3s', '87s', 'Q7o', 'T8o', 'K4o',
  'J5s', 'K3o', 'Q2s', 'T6s', 'Q6o', '98o', 'J4s', '96s', 'J3s', 'T7o', 'J7o', '86s', 'K2o', '76s', '22', 'Q5o', 'T5s',
  '95s', 'Q4o', 'J2s', '97o', 'T4s', '65s', '87o', '75s', 'J6o', '85s', 'T3s', 'Q3o', 'T6o', 'J5o', 'T2s', 'Q2o', '86o',
  '96o', '54s', '94s', '64s', 'J4o', '76o', '74s', '93s', '84s', 'J3o', '92s', 'T5o', 'J2o', 'T4o', '83s', '53s', '73s',
  '95o', '85o', '63s', '65o', '43s', '75o', '82s', 'T3o', 'T2o', '52s', '94o', '54o', '42s', '62s', '72s', '93o', '84o',
  '74o', '64o', '92o', '32s', '53o', '83o', '73o', '63o', '82o', '43o', '52o', '62o', '72o', '42o', '32o',
] as const;

const RANKS = 'AKQJT98765432';
const combos = (h: string): number => (h.length === 2 ? 6 : h[2] === 's' ? 4 : 12);
const rankAt = (r: string): number => RANKS.indexOf(r);

/** The strongest hands that make up `share` (0–1) of all 1,326 two-card combinations. */
export function topHands(share: number): string[] {
  const want = Math.max(0, Math.min(1, share)) * 1326;
  const out: string[] = [];
  let have = 0;
  for (const h of HAND_ORDER) {
    if (have >= want - 0.5 * combos(h)) break;   // stop at the hand that would overshoot most
    out.push(h);
    have += combos(h);
  }
  return out;
}

/**
 * Writes a set of hands the way players do: "77+, A9s+, KTs+, QJs, AJo+".
 * Pairs and each high card's suited and offsuit kickers are run together where
 * they are contiguous.
 */
export function rangeText(hands: string[]): string {
  if (hands.length === 0) return '—';
  if (hands.length === 169) return 'any two';
  const set = new Set(hands);
  const parts: string[] = [];

  // Pairs, top down: "TT+" when the run starts at aces, "99-66" otherwise.
  parts.push(...runs(
    [...RANKS].map((r, i) => ({ i, label: r + r, on: set.has(r + r) })),
    (a, b, fromTop) => (fromTop ? `${b}+` : a === b ? a : `${a}-${b}`),
  ));

  for (const kind of ['s', 'o'] as const) {
    for (let hi = 0; hi < 12; hi++) {
      const H = RANKS[hi];
      // Kickers from the card just below the high card, down to the deuce.
      const kickers = [...RANKS].slice(hi + 1).map((k, j) => ({ i: j, label: H + k + kind, on: set.has(H + k + kind) }));
      parts.push(...runs(kickers, (a, b, fromTop) => (fromTop ? `${b}+` : a === b ? a : `${a}-${b}`)));
    }
  }
  return parts.join(', ');
}

/** Contiguous runs of `on` items, written by `fmt(first, last, startsAtTop)`. */
function runs(items: Array<{ i: number; label: string; on: boolean }>,
  fmt: (first: string, last: string, fromTop: boolean) => string): string[] {
  const out: string[] = [];
  let start = -1;
  for (let k = 0; k <= items.length; k++) {
    const on = k < items.length && items[k].on;
    if (on && start < 0) start = k;
    if (!on && start >= 0) {
      const first = items[start].label, last = items[k - 1].label;
      out.push(start === 0 && k - 1 > 0 ? fmt(first, last, true) : fmt(first, last, false));
      start = -1;
    }
  }
  return out;
}

/** Rates below this many chances are too thin to turn into a range. */
export const MIN_RANGE_SAMPLE = 8;

export interface RangeEstimate {
  /** Share of hands, 0–1. */
  share: number;
  /** Chances behind the share. */
  sample: number;
  /** What the share was taken from. */
  basis: string;
  text: string;
}

/**
 * Likely opening range: from the seat's own first-in raises when there are
 * enough, otherwise from how often they raise before the flop at all.
 */
export function openingRange(stats: PlayerStats, ring?: RingSize, seat?: PositionBucket): RangeEstimate | null {
  const cell = ring && seat ? stats.positional?.[`${ring}:${seat}`] : undefined;
  if (cell && cell.rfiOpp >= MIN_RANGE_SAMPLE) {
    const share = cell.rfi / cell.rfiOpp;
    return { share, sample: cell.rfiOpp, basis: `open from ${seat}`, text: rangeText(topHands(share)) };
  }
  const c = stats.counters;
  if (c.pfrOpp >= MIN_RANGE_SAMPLE) {
    const share = c.pfrAct / c.pfrOpp;
    return { share, sample: c.pfrOpp, basis: 'raise before the flop', text: rangeText(topHands(share)) };
  }
  return null;
}

/** Likely 3-bet range: the strongest hands that make up their 3-bet share. */
export function threeBetRange(stats: PlayerStats): RangeEstimate | null {
  const c = stats.counters;
  if (c.threeBetOpp < MIN_RANGE_SAMPLE) return null;
  const share = c.threeBetAct / c.threeBetOpp;
  return { share, sample: c.threeBetOpp, basis: '3-bet', text: rangeText(topHands(share)) };
}

/**
 * Likely 4-bet range: their 4-bet share of the hands they open with, so a
 * player who opens 20% and 4-bets a quarter of the time shows the top 5%.
 */
export function fourBetRange(stats: PlayerStats, ring?: RingSize, seat?: PositionBucket): RangeEstimate | null {
  const c = stats.counters;
  const opp = c.fourBetOpp ?? 0;
  const open = openingRange(stats, ring, seat);
  if (opp < MIN_RANGE_SAMPLE || !open) return null;
  const share = open.share * ((c.fourBetAct ?? 0) / opp);
  return { share, sample: opp, basis: '4-bet', text: rangeText(topHands(share)) };
}

/** The range behind the last raise before the flop, by how many raises came before it. */
export function raiseRange(stats: PlayerStats, raises: number, ring?: RingSize, seat?: PositionBucket): RangeEstimate | null {
  if (raises <= 1) return openingRange(stats, ring, seat);
  if (raises === 2) return threeBetRange(stats);
  return fourBetRange(stats, ring, seat);
}

/** "AKs" from two ranks and suitedness, high card first. */
export function handClass(r1: string, r2: string, suited: boolean): string {
  const [a, b] = rankAt(r1) <= rankAt(r2) ? [r1, r2] : [r2, r1];
  return a === b ? a + b : a + b + (suited ? 's' : 'o');
}
