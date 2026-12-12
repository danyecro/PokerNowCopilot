import type { ActionType, Card, Street } from '../shared/types';

// What the hand database keeps. Plain JSON throughout, keyed the way the crew
// sync will key it: a hand is `gameId:handNumber`, the same for everyone who
// saw it, so the same hand stored by two friends is one hand.

export const RECORD_VERSION = 1;

export interface HandPlayerRec {
  /** Stable PokerNow id; the name when the log gave none. */
  id: string;
  name: string;
  seat: number;
  /** BTN, SB, BB, UTG, … when the log gave enough to tell. */
  pos?: string;
  /** Chips at the start of the hand. */
  stack: number;
  /** Cards shown at showdown. */
  shown?: Card[];
  /** Chips won minus chips put in; undefined when the betting could not be followed. */
  net?: number;
}

export interface HandActionRec {
  /** Player id (as in `players`). */
  p: string;
  st: Street;
  t: ActionType;
  /** As the log writes it: the street total for calls, bets and raises; the blind for posts. */
  a?: number;
  ai?: boolean;
}

/** The last raiser's likely range when hero decided, and hero's equity against it. */
export interface RangeSeen {
  id: string;
  name: string;
  /** Open, 3-bet or 4-bet. */
  kind: string;
  share: number;
  sample: number;
  basis: string;
  text: string;
  equity: number;
}

/** What hero knew about an opponent still in the hand. */
export interface OpponentSeen {
  id: string;
  name: string;
  n: number;
  vpip: number;
  pfr: number;
  type?: string;
  /** The strongest read at the time, as the badge showed it. */
  read?: string;
  readAdvice?: string;
}

/** The table at hero's turn: everything known when the decision was made. */
export interface DecisionSnapshot {
  at: number;
  /** Hero's cards, "AhKd". */
  cards: string;
  street: Street;
  board: Card[];
  /** 0–1: before the flop against one random hand, after it against everyone still in. */
  equity: number;
  opponents: number;
  toCall: number;
  potTotal: number;
  needed?: number;
  spr?: number;
  /** Hero's chips: behind plus what he already has in front of him on this street. */
  stack: number;
  sb: number;
  bb: number;
  /** Players at the table, for M. */
  seated: number;
  vsRange?: RangeSeen;
  reads: OpponentSeen[];
}

/**
 * How a decision looks by the numbers, kept apart from how the hand ended:
 * a call the pot odds did not pay is loose even when it won.
 */
export type VerdictKind = 'good' | 'close' | 'loose-call' | 'tight-fold' | 'info';

export interface Verdict {
  kind: VerdictKind;
  text: string;
  /** Chips given up by the pot odds (positive = given up); undefined when not judged. */
  evLoss?: number;
}

export interface DecisionRec extends DecisionSnapshot {
  /** What hero did, from the log. */
  action?: ActionType;
  amount?: number;
  verdict?: Verdict;
}

export interface HandRecord {
  v: number;
  key: string;
  gameId: string;
  handNumber: number;
  handId: string;
  startedAt: number;
  endedAt?: number;
  /** True when the times came from the log; false = when the hand was read. */
  timeFromLog: boolean;
  sb: number;
  bb: number;
  ante?: number;
  /** Player id of the dealer. */
  dealer?: string;
  players: HandPlayerRec[];
  heroId?: string;
  heroCards?: Card[];
  board: Card[];
  actions: HandActionRec[];
  pot: number;
  /** Player ids. */
  winners: string[];
  /** Hero's result in chips. */
  heroNet?: number;
  decisions: DecisionRec[];
  /** Who stored it (hero's id). */
  by?: string;
  /** Shared by a crew member: their name. Such a hand has no hero part and is never shared again. */
  from?: string;
  savedAt: number;
}

export interface BlindLevel {
  sb: number;
  bb: number;
  ante?: number;
  /** Null for the last level, which runs until the end. */
  minutes: number | null;
}

/** A tournament's structure, from its lobby. */
export interface TournamentRecord {
  slug: string;
  id?: string;
  name?: string;
  club?: string;
  startingStack: number;
  levels: BlindLevel[];
  scheduledStart?: number;
  startedAt?: number;
  buyIn?: number;
  rebuys?: number;
  /** Last level with late registration, 1-based. */
  lateRegLevel?: number;
  decisionSeconds?: number;
  maxPerTable?: number;
  status?: string;
  fetchedAt: number;
}

/** A blind level as seen at one table. */
export interface SeenLevel {
  sb: number;
  bb: number;
  /** Start of the first and last hand seen at it. */
  first: number;
  last: number;
  hands: number;
}

export interface TableRecord {
  gameId: string;
  firstSeen: number;
  lastSeen: number;
  hands: number;
  /** Blind levels seen at this table, in the order they came. */
  levels: SeenLevel[];
  /** Biggest stack in hand #1, when hand #1 was read: the starting stack. */
  startStack?: number;
  heroId?: string;
  tournament?: string;
  linkedBy?: 'lobby' | 'moved' | 'blinds' | 'manual';
}
