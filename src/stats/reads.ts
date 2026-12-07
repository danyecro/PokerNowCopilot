import type { PlayerStats, PositionBucket, PositionCounters, PostflopCounters, RingSize } from '../shared/types';
import { STAT_MEANING, typicalRange, type Range, type StatKey } from './typicalRanges';

// Stand-out numbers: where a player's stats leave the normal range, said in
// plain words with what to do about it.
//
// A number is only called out when the sample backs it. Every rate gets a
// Wilson interval (90%): if the whole interval lies outside the normal range
// the read is "notable"; if only the number itself does, it is a "tendency",
// worth watching but not yet sure. That way an extreme number needs few hands
// (8 of 8 is enough to call a button VPIP of 100% loose) and a borderline one
// needs many.
//
// Pure: stats in, reads out.

export type ReadLevel = 'notable' | 'tendency';
export type ReadDir = 'high' | 'low';

export interface StatRead {
  /** Stable within one player and table size. */
  id: string;
  kind: 'combo' | 'stat' | 'self';
  level: ReadLevel;
  dir?: ReadDir;
  stat?: StatKey;
  /** Short label, e.g. "FvB" or "RFI BTN". */
  label: string;
  /** Where it was counted, e.g. "all seats", "from BTN", "in position". */
  scope: string;
  num?: number;
  den?: number;
  typical?: Range;
  /** The value(s) behind a combined or self read, as text. */
  detail?: string;
  title: string;
  advice: string;
  /** A few words for under the seat badge. */
  edge: string;
  measures?: string;
}

/** z for a two-sided 90% interval. */
const Z = 1.645;
/** Chances before a number outside the range is shown as a tendency at all. */
export const MIN_TENDENCY = 5;
/**
 * Percentage points a number must sit outside the range to count as a
 * tendency; 29% against a floor of 30% is noise, not a lean.
 */
const TENDENCY_MARGIN = 2;
/** Chances on each side before one seat or role is compared with the rest. */
const SELF_MIN = 8;
/** How far one seat or role has to sit from the rest, beyond the noise. */
const SELF_MARGIN = 0.1;

const n = (v: number | undefined): number => v ?? 0;
const pct = (num: number, den: number): number => (den > 0 ? Math.round((num / den) * 100) : 0);

/** Wilson score interval for num/den, as fractions. */
export function wilson(num: number, den: number): [number, number] {
  if (den <= 0) return [0, 1];
  const p = num / den;
  const z2 = Z * Z;
  const centre = p + z2 / (2 * den);
  const spread = Z * Math.sqrt((p * (1 - p)) / den + z2 / (4 * den * den));
  const scale = 1 + z2 / den;
  return [Math.max(0, (centre - spread) / scale), Math.min(1, (centre + spread) / scale)];
}

/** Whether num/den leaves the range, and how surely. */
export function judge(num: number, den: number, range: Range | null): { level: ReadLevel; dir: ReadDir } | null {
  if (!range || den < MIN_TENDENCY) return null;
  const lo = range[0] / 100, hi = range[1] / 100;
  const p = num / den;
  const [wLo, wHi] = wilson(num, den);
  if (wLo > hi) return { level: 'notable', dir: 'high' };
  if (wHi < lo) return { level: 'notable', dir: 'low' };
  const margin = TENDENCY_MARGIN / 100;
  if (p > hi + margin) return { level: 'tendency', dir: 'high' };
  if (p < lo - margin) return { level: 'tendency', dir: 'low' };
  return null;
}

// ── Summing the split counters for one table size ────────────────────────────

const SEATS: PositionBucket[] = ['EP', 'MP', 'CO', 'BTN', 'SB', 'BB'];

interface RingTotals {
  seats: Array<{ seat: PositionBucket; c: PositionCounters }>;
  hands: number; vpip: number; pfr: number; limp: number;
  rfi: number; rfiOpp: number;
  vsOpenOpp: number; threeBet: number;
  vs3betOpp: number; vs3betFold: number;
  bbOpp: number; bbFold: number;
  roles: Partial<Record<'ip' | 'oop', PostflopCounters>>;
  post: { cbet: number; cbetOpp: number; fcb: number; fcbOpp: number; fvb: number; facing: number; aggr: number; calls: number };
}

function ringTotals(stats: PlayerStats, ring: RingSize): RingTotals {
  const t: RingTotals = {
    seats: [], hands: 0, vpip: 0, pfr: 0, limp: 0, rfi: 0, rfiOpp: 0,
    vsOpenOpp: 0, threeBet: 0, vs3betOpp: 0, vs3betFold: 0, bbOpp: 0, bbFold: 0,
    roles: {}, post: { cbet: 0, cbetOpp: 0, fcb: 0, fcbOpp: 0, fvb: 0, facing: 0, aggr: 0, calls: 0 },
  };
  for (const seat of SEATS) {
    const c = stats.positional?.[`${ring}:${seat}`];
    if (!c) continue;
    t.seats.push({ seat, c });
    t.hands += n(c.hands); t.vpip += n(c.vpip); t.pfr += n(c.pfr); t.limp += n(c.limp);
    t.rfi += n(c.rfi); t.rfiOpp += n(c.rfiOpp);
    t.vs3betOpp += n(c.vs3betOpp); t.vs3betFold += n(c.vs3betFold);
    for (const v of Object.values(c.vsOpen ?? {})) {
      t.vsOpenOpp += n(v?.opp); t.threeBet += n(v?.threeBet);
      if (seat === 'BB') { t.bbOpp += n(v?.opp); t.bbFold += n(v?.fold); }
    }
  }
  for (const role of ['ip', 'oop'] as const) {
    const c = stats.postflop?.[`${ring}:${role}`];
    if (!c) continue;
    t.roles[role] = c;
    t.post.cbet += n(c.cbet); t.post.cbetOpp += n(c.cbetOpp);
    t.post.fcb += n(c.foldToCbet); t.post.fcbOpp += n(c.foldToCbetOpp);
    t.post.fvb += n(c.foldToBet); t.post.facing += n(c.facingBet);
    t.post.aggr += n(c.bets) + n(c.raises); t.post.calls += n(c.calls);
  }
  return t;
}

// ── Building the reads ───────────────────────────────────────────────────────

function statRead(
  id: string, stat: StatKey, scope: string, num: number, den: number, ring: RingSize,
  seat?: PositionBucket,
): StatRead | null {
  const range = typicalRange(stat, ring, seat);
  const verdict = judge(num, den, range);
  if (!verdict || !range) return null;
  const meaning = STAT_MEANING[stat];
  const side = verdict.dir === 'high' ? meaning.high : meaning.low;
  return {
    id, kind: 'stat', level: verdict.level, dir: verdict.dir, stat,
    label: seat ? `${meaning.label} ${seat}` : meaning.label,
    scope, num, den, typical: range,
    title: side.title, advice: side.advice, edge: side.edge, measures: meaning.measures,
  };
}

/** One-sided two-proportion test: is a/an clearly above b/bn, by more than the margin? */
function clearlyAbove(a: number, an: number, b: number, bn: number): boolean {
  if (an < SELF_MIN || bn < SELF_MIN) return false;
  const p1 = a / an, p2 = b / bn;
  if (p1 - p2 < SELF_MARGIN) return false;
  const p = (a + b) / (an + bn);
  const se = Math.sqrt(p * (1 - p) * (1 / an + 1 / bn));
  return se > 0 && (p1 - p2) / se >= Z;
}

function selfReads(t: RingTotals): StatRead[] {
  const out: StatRead[] = [];
  // Looser from early seats, or tighter from late ones, than from the rest of
  // the table: the opposite of how position should shape a range.
  for (const { seat, c } of t.seats) {
    const restHands = t.hands - n(c.hands), restVpip = t.vpip - n(c.vpip);
    if ((seat === 'EP' || seat === 'MP') && clearlyAbove(n(c.vpip), n(c.hands), restVpip, restHands)) {
      out.push({
        id: `self:vpip:${seat}`, kind: 'self', level: 'notable', label: `VPIP ${seat}`, scope: `from ${seat}`,
        num: n(c.vpip), den: n(c.hands),
        detail: `${pct(n(c.vpip), n(c.hands))}% from ${seat} vs ${pct(restVpip, restHands)}% elsewhere`,
        title: `Looser from ${seat} than from later seats`,
        advice: `Their ${seat} hands are weaker than an ${seat} range should be: isolate and value-bet them there.`,
        edge: `Isolate their ${seat} entries`,
      });
    }
    if ((seat === 'CO' || seat === 'BTN') && clearlyAbove(restVpip, restHands, n(c.vpip), n(c.hands))) {
      out.push({
        id: `self:vpip:${seat}`, kind: 'self', level: 'notable', label: `VPIP ${seat}`, scope: `from ${seat}`,
        num: n(c.vpip), den: n(c.hands),
        detail: `${pct(n(c.vpip), n(c.hands))}% from ${seat} vs ${pct(restVpip, restHands)}% elsewhere`,
        title: `Tighter from ${seat} than from earlier seats`,
        advice: `They do not use position: when they play from ${seat}, give them credit.`,
        edge: `Respect their ${seat} entries`,
      });
    }
  }
  const ip = t.roles.ip, oop = t.roles.oop;
  if (ip && oop) {
    const a = n(ip.foldToBet), an = n(ip.facingBet), b = n(oop.foldToBet), bn = n(oop.facingBet);
    if (clearlyAbove(a, an, b, bn)) {
      out.push({
        id: 'self:fvb:ip', kind: 'self', level: 'notable', label: 'FvB IP', scope: 'in vs out of position',
        num: a, den: an, detail: `${pct(a, an)}% in position vs ${pct(b, bn)}% out of position`,
        title: 'Folds to bets far more in position',
        advice: 'Lead into them when you are out of position; they let go when they act last.',
        edge: 'Lead into them',
      });
    } else if (clearlyAbove(b, bn, a, an)) {
      out.push({
        id: 'self:fvb:oop', kind: 'self', level: 'notable', label: 'FvB OOP', scope: 'out of vs in position',
        num: b, den: bn, detail: `${pct(b, bn)}% out of position vs ${pct(a, an)}% in position`,
        title: 'Folds to bets far more out of position',
        advice: 'Bet when you have position on them.',
        edge: 'Bet in position on them',
      });
    }
  }
  return out;
}

function comboReads(t: RingTotals): StatRead[] {
  const out: StatRead[] = [];
  const vpip = t.hands > 0 ? t.vpip / t.hands : 0;
  const raiseShare = t.vpip > 0 ? t.pfr / t.vpip : 0;
  const fvb = t.post.facing > 0 ? t.post.fvb / t.post.facing : 0;
  const actions = t.post.aggr + t.post.calls;
  const aggr = actions > 0 ? t.post.aggr / actions : 0;
  const vpipSure = wilson(t.vpip, t.hands)[0];
  const fvbText = `FvB ${pct(t.post.fvb, t.post.facing)}% (${t.post.fvb}/${t.post.facing})`;

  if (t.hands >= 15 && vpip >= 0.4 && raiseShare < 0.35 && t.post.facing >= MIN_TENDENCY && fvb >= 0.5) {
    out.push({
      id: 'combo:loose-folder', kind: 'combo',
      level: vpipSure >= 0.4 && wilson(t.post.fvb, t.post.facing)[0] >= 0.4 ? 'notable' : 'tendency',
      label: 'Style', scope: 'all seats',
      detail: `VPIP ${pct(t.vpip, t.hands)}%, PFR ${pct(t.pfr, t.hands)}%, ${fvbText}`,
      title: 'Calls a lot before the flop, then folds to bets',
      advice: 'C-bet and bet when they check; do not slowplay against them.',
      edge: 'Bet when they check',
    });
  }
  if (t.hands >= 15 && vpip >= 0.4 && t.post.facing >= SELF_MIN && fvb <= 0.3 && actions >= 10 && aggr <= 0.45) {
    out.push({
      id: 'combo:station', kind: 'combo',
      level: vpipSure >= 0.4 && wilson(t.post.fvb, t.post.facing)[1] <= 0.4 ? 'notable' : 'tendency',
      label: 'Style', scope: 'all seats',
      detail: `VPIP ${pct(t.vpip, t.hands)}%, ${fvbText}, aggression ${pct(t.post.aggr, actions)}%`,
      title: 'Calls a lot and rarely folds to a bet',
      advice: 'Value-bet thin over several streets; never bluff them.',
      edge: 'Thin value, no bluffs',
    });
  }
  if (t.hands >= 15 && vpip >= 0.35 && actions >= 12 && aggr >= 0.75) {
    out.push({
      id: 'combo:maniac', kind: 'combo',
      level: wilson(t.post.aggr, actions)[0] >= 0.65 ? 'notable' : 'tendency',
      label: 'Style', scope: 'all seats',
      detail: `VPIP ${pct(t.vpip, t.hands)}%, aggression ${pct(t.post.aggr, actions)}% (${t.post.aggr}/${actions})`,
      title: 'Plays many hands and bets or raises most of them',
      advice: 'Call down lighter and trap with strong hands; do not bluff into them.',
      edge: 'Trap, call down light',
    });
  }
  // A seat they play almost every hand from, but rarely with a raise: the
  // button limper. Replaces the plain "opens little from here" read for that seat.
  for (const { seat, c } of t.seats) {
    const hands = n(c.hands), played = n(c.vpip), raised = n(c.pfr);
    if (seat === 'BB' || hands < MIN_TENDENCY || played / hands < 0.6 || raised / Math.max(played, 1) >= 0.25) continue;
    out.push({
      id: `seat-loose:${seat}`, kind: 'combo',
      level: wilson(played, hands)[0] >= 0.5 ? 'notable' : 'tendency',
      label: `VPIP ${seat}`, scope: `from ${seat}`, num: played, den: hands,
      detail: `VPIP ${pct(played, hands)}% (${played}/${hands}), PFR ${pct(raised, hands)}% from ${seat}`,
      title: `Plays almost every hand from ${seat}, rarely with a raise`,
      advice: `Raise to isolate them when they limp or call from ${seat}; that range is wide and weak.`,
      edge: `Isolate their ${seat} limps`,
    });
  }

  const rfi = t.rfiOpp > 0 ? t.rfi / t.rfiOpp : 0;
  const f3b = t.vs3betOpp > 0 ? t.vs3betFold / t.vs3betOpp : 0;
  if (t.rfiOpp >= 10 && rfi >= 0.3 && t.vs3betOpp >= MIN_TENDENCY && f3b >= 0.65) {
    out.push({
      id: 'combo:open-fold', kind: 'combo',
      level: wilson(t.vs3betFold, t.vs3betOpp)[0] >= 0.55 ? 'notable' : 'tendency',
      label: 'Style', scope: 'all seats',
      detail: `RFI ${pct(t.rfi, t.rfiOpp)}%, F3B ${pct(t.vs3betFold, t.vs3betOpp)}% (${t.vs3betFold}/${t.vs3betOpp})`,
      title: 'Opens wide but gives up to 3-bets',
      advice: '3-bet their opens, light too.',
      edge: '3-bet their opens',
    });
  }
  return out;
}

/** Distance of the number outside its range, for sorting the strongest first. */
function outside(r: StatRead): number {
  if (r.num === undefined || !r.den || !r.typical) return 0;
  const p = (r.num / r.den) * 100;
  return p > r.typical[1] ? p - r.typical[1] : r.typical[0] - p;
}

/** Every read for one player at one table size, strongest first. */
export function computeReads(stats: PlayerStats, ring: RingSize): StatRead[] {
  const t = ringTotals(stats, ring);
  const c = stats.counters;
  const stat: Array<StatRead | null> = [
    statRead('vpip', 'VPIP', 'all seats', t.vpip, t.hands, ring),
    statRead('pfr', 'PFR', 'all seats', t.pfr, t.hands, ring),
    statRead('3b', '3B', 'all seats', t.threeBet, t.vsOpenOpp, ring),
    statRead('f3b', 'F3B', 'all seats', t.vs3betFold, t.vs3betOpp, ring),
    statRead('limp', 'Limp', 'all seats', t.limp, t.hands, ring),
    statRead('bbf', 'BBF', 'in the big blind', t.bbFold, t.bbOpp, ring),
    ...t.seats.map(({ seat, c: s }) => statRead(`rfi:${seat}`, 'RFI', `from ${seat}`, n(s.rfi), n(s.rfiOpp), ring, seat)),
    statRead('cb', 'CB', 'flop', t.post.cbet, t.post.cbetOpp, ring),
    statRead('fcb', 'FCB', 'flop', t.post.fcb, t.post.fcbOpp, ring),
    statRead('fvb', 'FvB', 'after the flop', t.post.fvb, t.post.facing, ring),
    statRead('agg', 'AGG', 'after the flop', t.post.aggr, t.post.aggr + t.post.calls, ring),
    // Showdowns are not split by table size; judged against this size's range.
    statRead('wtsd', 'WTSD', 'all tables', n(c.showdowns), n(c.sawFlop), ring),
    statRead('wsd', 'W$SD', 'all tables', n(c.showdownWins), n(c.showdowns), ring),
  ];
  const reads = stat.filter((r): r is StatRead => r !== null);

  // In or out of position on its own, when the whole-street number does not already say it.
  for (const role of ['ip', 'oop'] as const) {
    const cell = t.roles[role];
    if (!cell) continue;
    const scope = role === 'ip' ? 'in position' : 'out of position';
    for (const r of [
      statRead(`fvb:${role}`, 'FvB', scope, n(cell.foldToBet), n(cell.facingBet), ring),
      statRead(`cb:${role}`, 'CB', scope, n(cell.cbet), n(cell.cbetOpp), ring),
    ]) {
      if (!r) continue;
      const whole = reads.find(x => x.kind === 'stat' && x.stat === r.stat && x.scope !== scope && !x.scope.includes('position'));
      if (whole && whole.dir === r.dir && (whole.level === 'notable' || r.level === 'tendency')) continue;
      r.label = `${r.label} ${role.toUpperCase()}`;
      reads.push(r);
    }
  }

  // Loose everywhere already shows as a high VPIP: then a loose seat is only
  // worth its own line when it is sure.
  const looseOverall = reads.some(r => r.id === 'vpip' && r.dir === 'high');
  const combos = comboReads(t).filter(r =>
    !(looseOverall && r.id.startsWith('seat-loose:') && r.level === 'tendency'));
  const looseSeats = new Set(combos.filter(r => r.id.startsWith('seat-loose:')).map(r => r.id.slice('seat-loose:'.length)));
  const kept = reads.filter(r => !(r.id.startsWith('rfi:') && r.dir === 'low' && looseSeats.has(r.id.slice(4))));

  const rank = (r: StatRead): number =>
    (r.level === 'notable' ? 0 : 10) + (r.kind === 'combo' ? 0 : r.kind === 'stat' ? 1 : 2);
  return [...combos, ...kept, ...selfReads(t)]
    .sort((a, b) => rank(a) - rank(b) || outside(b) - outside(a));
}

/** Hands split by seat at each table size. */
export function handsByRing(stats: PlayerStats): Partial<Record<RingSize, number>> {
  const out: Partial<Record<RingSize, number>> = {};
  for (const [key, cell] of Object.entries(stats.positional ?? {})) {
    const ring = key.split(':')[0] as RingSize;
    out[ring] = n(out[ring]) + n(cell.hands);
  }
  return out;
}

/** Hands at the table size being played before its reads are preferred over the player's main one. */
const PREFER_TABLE_RING = 8;

/**
 * Which table size to read a player at: the one being played now when there
 * are enough hands from it, otherwise the one with the most hands.
 */
export function readRing(stats: PlayerStats, tableRing?: RingSize): RingSize | undefined {
  const byRing = handsByRing(stats);
  if (tableRing && n(byRing[tableRing]) >= PREFER_TABLE_RING) return tableRing;
  let best: RingSize | undefined, most = 0;
  for (const [ring, hands] of Object.entries(byRing) as Array<[RingSize, number]>) {
    if (hands > most) { best = ring; most = hands; }
  }
  return best;
}

/**
 * The table size that holds almost all of a player's hands, if there is one:
 * only then can the overall numbers be judged against one size's ranges.
 */
export function dominantRing(stats: PlayerStats, share = 0.8): RingSize | undefined {
  const byRing = handsByRing(stats);
  const total = Object.values(byRing).reduce((s, v) => s + n(v), 0);
  if (total === 0) return undefined;
  const ring = readRing(stats);
  return ring && n(byRing[ring]) / total >= share ? ring : undefined;
}

export interface ReadSummary {
  notable: number;
  tendency: number;
  /** The read to show under the seat badge, if any. */
  top: StatRead | null;
}

export function summarizeReads(reads: StatRead[]): ReadSummary {
  return {
    notable: reads.filter(r => r.level === 'notable').length,
    tendency: reads.filter(r => r.level === 'tendency').length,
    top: reads[0] ?? null,
  };
}

export interface Spot {
  /** Seat or role: "BTN", "BB", "IP", "OOP". */
  where: string;
  read: StatRead;
}

/**
 * The seat or role where the player is easiest to exploit: the strongest read
 * tied to one seat (opens, plays loose, defends the big blind) or to playing
 * in or out of position. Null when none of their reads is tied to one.
 */
export function vulnerableSpot(reads: StatRead[]): Spot | null {
  for (const r of reads) {
    const seat = /^(?:rfi|seat-loose|self:vpip):(\w+)$/.exec(r.id);
    if (seat) return { where: seat[1], read: r };
    if (r.id === 'bbf') return { where: 'BB', read: r };
    const role = /^(?:self:)?(?:fvb|cb):(ip|oop)$/.exec(r.id);
    if (role) return { where: role[1].toUpperCase(), read: r };
  }
  return null;
}

/** Short value text of a read: "63% (5/8)" or its detail line. */
export function readValue(r: StatRead): string {
  if (r.kind !== 'stat' || r.num === undefined || !r.den) return r.detail ?? '';
  return `${pct(r.num, r.den)}% (${r.num}/${r.den})`;
}

// ── Colouring the overall grid ───────────────────────────────────────────────

const GRID_STAT: Record<string, StatKey> = {
  VPIP: 'VPIP', PFR: 'PFR', '3B': '3B', F3B: 'F3B', Limp: 'Limp',
  CB: 'CB', FCB: 'FCB', FvB: 'FvB', WTSD: 'WTSD', 'W$SD': 'W$SD',
};

export interface CellMark {
  level: ReadLevel;
  dir: ReadDir;
  typical: Range;
  title: string;
  advice: string;
}

/**
 * Whether one cell of the overall grid is outside the normal range of the
 * player's main table size. AF is judged as its share form, aggression out of
 * aggression plus calls.
 */
export function markCell(label: string, num: number, den: number, ring: RingSize): CellMark | null {
  let stat = GRID_STAT[label];
  let a = num, b = den;
  if (label === 'AF') { stat = 'AGG'; b = num + den; }
  if (!stat) return null;
  const range = typicalRange(stat, ring);
  const verdict = judge(a, b, range);
  if (!verdict || !range) return null;
  const side = verdict.dir === 'high' ? STAT_MEANING[stat].high : STAT_MEANING[stat].low;
  return { ...verdict, typical: range, title: side.title, advice: side.advice };
}
