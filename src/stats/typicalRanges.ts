import type { PositionBucket, RingSize } from '../shared/types';

// What counts as normal for each stat, by table size, and what a number
// outside that range means at the table. One table, so it can be tuned in one
// place.
//
// These are starting values for a solid, regular game. PokerNow home games
// play looser, so plenty of players will fall outside them, which is exactly
// what the markers are for.

export type StatKey =
  | 'VPIP' | 'PFR' | '3B' | 'F3B' | 'Limp' | 'RFI' | 'BBF'
  | 'CB' | 'FCB' | 'FvB' | 'AGG' | 'WTSD' | 'W$SD';

/** Percent, inclusive. */
export type Range = readonly [lo: number, hi: number];

/** One direction of a stat: what it says, what to do, and the few words for a badge. */
export interface Side { title: string; advice: string; edge: string }

export interface StatMeaning {
  /** Short label as poker tools write it. */
  label: string;
  /** What is counted. */
  measures: string;
  high: Side;
  low: Side;
}

export const STAT_MEANING: Record<StatKey, StatMeaning> = {
  VPIP: {
    label: 'VPIP',
    measures: 'Put money in voluntarily before the flop (a call or a raise, not a blind posted)',
    high: { title: 'Plays too many hands', advice: 'Value-bet thinner and bluff less; isolate them with good hands.', edge: 'Isolate, value-bet thin' },
    low: { title: 'Plays very few hands', advice: 'Steal their blinds; when they do put money in, give them credit.', edge: 'Steal their blinds' },
  },
  PFR: {
    label: 'PFR',
    measures: 'Raised before the flop',
    high: { title: 'Raises a lot before the flop', advice: '3-bet them lighter for value and call their opens wider.', edge: '3-bet them for value' },
    low: { title: 'Rarely raises before the flop', advice: 'When they do raise it is strong; isolate their limps and calls.', edge: 'Their raise = strong' },
  },
  '3B': {
    label: '3B',
    measures: '3-bet: re-raised when facing exactly one raise',
    high: { title: '3-bets a lot', advice: 'Open a bit tighter in front of them and 4-bet your strong hands.', edge: '4-bet your strong hands' },
    low: { title: 'Rarely 3-bets', advice: 'A 3-bet from them is strong; open wider in front of them.', edge: 'Their 3-bet = strong' },
  },
  F3B: {
    label: 'F3B',
    measures: 'Fold to 3-bet: opened, got re-raised, and folded',
    high: { title: 'Folds to 3-bets a lot', advice: '3-bet them more, bluffs included.', edge: '3-bet them light' },
    low: { title: 'Rarely folds to a 3-bet', advice: '3-bet them for value only, not as a bluff.', edge: '3-bet for value only' },
  },
  Limp: {
    label: 'Limp',
    measures: 'Called into a pot nobody had raised, or completed from the small blind',
    high: { title: 'Limps a lot', advice: 'Raise to isolate them and take the pot after the flop.', edge: 'Raise their limps' },
    low: { title: 'Hardly ever limps', advice: 'Nothing to adjust: limping little is normal.', edge: 'Nothing to adjust' },
  },
  RFI: {
    label: 'RFI',
    measures: 'Raised first in: opened a pot nobody had entered, from this seat',
    high: { title: 'Opens a lot from here', advice: '3-bet their opens from this seat lighter, and defend wider.', edge: '3-bet their opens' },
    low: { title: 'Opens little from here', advice: 'Respect an open from this seat; steal when they fold.', edge: 'Respect their opens' },
  },
  BBF: {
    label: 'BB fold',
    measures: 'In the big blind facing an open: folded',
    high: { title: 'Folds the big blind to opens a lot', advice: 'Open wider when only they are left behind you.', edge: 'Steal from their BB' },
    low: { title: 'Defends the big blind very wide', advice: 'Open a little tighter and bet your good hands after the flop.', edge: 'Value-bet vs their BB' },
  },
  CB: {
    label: 'CB',
    measures: 'C-bet: raised before the flop, then bet the flop with the first chance to',
    high: { title: 'C-bets almost every flop', advice: 'Their c-bets are often air: call or raise them more.', edge: 'Float and raise c-bets' },
    low: { title: 'Rarely c-bets', advice: 'A c-bet from them means a hand; take the pot when they check.', edge: 'Their c-bet = a hand' },
  },
  FCB: {
    label: 'FCB',
    measures: 'Fold to c-bet: folded to the preflop raiser\'s first flop bet',
    high: { title: 'Folds to c-bets a lot', advice: 'C-bet them often, with weak hands too.', edge: 'C-bet them often' },
    low: { title: 'Rarely folds to a c-bet', advice: 'C-bet them for value and give up your bluffs.', edge: 'C-bet for value only' },
  },
  FvB: {
    label: 'FvB',
    measures: 'Fold to a bet: folded when facing a bet or raise after the flop, any street',
    high: { title: 'Folds to bets a lot after the flop', advice: 'Bet when they check; bluff them more.', edge: 'Bet, bluff them more' },
    low: { title: 'Rarely folds to a bet', advice: 'Value-bet thinner and stop bluffing them.', edge: 'No bluffs, thin value' },
  },
  AGG: {
    label: 'Aggr',
    measures: 'Postflop aggression: bets and raises out of bets, raises and calls',
    high: { title: 'Very aggressive after the flop', advice: 'Call down lighter and let them bluff into your good hands.', edge: 'Call down lighter' },
    low: { title: 'Passive after the flop', advice: 'Their bets and raises mean strength; bet your own hands for value.', edge: 'Their bets = strong' },
  },
  WTSD: {
    label: 'WTSD',
    measures: 'Went to showdown: of the flops they saw, how many reached a showdown',
    high: { title: 'Goes to showdown a lot', advice: 'Value-bet more streets; bluff less.', edge: 'Value-bet, no bluffs' },
    low: { title: 'Rarely goes to showdown', advice: 'Keep betting: they give up before the river.', edge: 'Keep betting' },
  },
  'W$SD': {
    label: 'W$SD',
    measures: 'Won money at showdown: of their showdowns, how many they won',
    high: { title: 'Usually has it at showdown', advice: 'Respect their river bets and raises.', edge: 'Respect river bets' },
    low: { title: 'Often loses at showdown', advice: 'They call or bluff with weak hands: value-bet thinner.', edge: 'Value-bet thinner' },
  },
};

type ByRing = Record<RingSize, Range | null>;

/** Normal range per stat and table size; null where the stat says nothing at that size. */
export const TYPICAL: Record<Exclude<StatKey, 'RFI'>, ByRing> = {
  VPIP:   { full: [14, 30], short: [20, 34], hu: [45, 80] },
  PFR:    { full: [9, 22],  short: [14, 27], hu: [35, 75] },
  '3B':   { full: [3, 9],   short: [4, 11],  hu: [8, 22] },
  F3B:    { full: [40, 70], short: [40, 70], hu: [35, 65] },
  Limp:   { full: [0, 10],  short: [0, 10],  hu: null },
  BBF:    { full: [30, 60], short: [25, 55], hu: [15, 45] },
  CB:     { full: [45, 75], short: [45, 75], hu: [45, 80] },
  FCB:    { full: [30, 60], short: [30, 60], hu: [25, 55] },
  FvB:    { full: [30, 60], short: [30, 60], hu: [25, 55] },
  AGG:    { full: [45, 75], short: [45, 75], hu: [45, 78] },
  WTSD:   { full: [22, 35], short: [22, 35], hu: [25, 40] },
  'W$SD': { full: [44, 60], short: [44, 60], hu: [44, 60] },
};

/** Opening ranges by seat. The big blind never opens; heads-up the button is the small blind. */
export const TYPICAL_RFI: Record<RingSize, Partial<Record<PositionBucket, Range>>> = {
  full:  { EP: [8, 18],  MP: [12, 24], CO: [20, 35], BTN: [30, 55], SB: [20, 45] },
  short: { EP: [12, 24], MP: [16, 28], CO: [22, 38], BTN: [35, 60], SB: [25, 50] },
  hu:    {},
};

export function typicalRange(stat: StatKey, ring: RingSize, seat?: PositionBucket): Range | null {
  if (stat === 'RFI') return seat ? TYPICAL_RFI[ring][seat] ?? null : null;
  return TYPICAL[stat][ring];
}
