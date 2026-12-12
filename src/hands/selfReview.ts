import type { PlayerStats, RingSize, Street } from '../shared/types';
import type { HandRecord } from './types';
import { heroVpip, isQuestionable } from './record';
import { overallCells } from '../ui/statGrid';
import { markCell, wilson, type CellMark } from '../stats/reads';
import { typicalRange, type Range, type StatKey } from '../stats/typicalRanges';

// Hero's own game: where his numbers sit against the normal range, how his
// calls and folds held up against the pot odds per street and seat, and how
// that changed from session to session. Pure: stats and hands in, figures out.

/** Chances before a number in range counts as a strength rather than luck. */
export const SOLID_SAMPLE = 30;
/** Judged decisions on a street, or hands in a seat, before it is called good or bad. */
export const MIN_SPOT = 10;
export const MIN_SEAT_HANDS = 30;
/**
 * Hands in a seat before its result is called a strength or a leak: one
 * tournament all-in moves 40 hands by thousands of BB per 100.
 * shortcut: a fixed count, not a confidence interval on BB/100; replace once seats get a few hundred hands.
 */
export const SEAT_VERDICT_HANDS = 200;

const STAT_OF: Record<string, StatKey> = {
  VPIP: 'VPIP', PFR: 'PFR', '3B': '3B', F3B: 'F3B', Limp: 'Limp',
  CB: 'CB', FCB: 'FCB', FvB: 'FvB', AF: 'AGG', WTSD: 'WTSD', 'W$SD': 'W$SD',
};

export interface StatBar {
  label: string;
  tip: string;
  num: number;
  den: number;
  /** Percent; AF is shown as its share form, aggression out of aggression plus calls. */
  value: number | null;
  /** 90% interval around the value, percent. */
  ci: [number, number] | null;
  typical: Range | null;
  mark: CellMark | null;
  state: 'leak' | 'solid' | 'ok' | 'thin';
}

export function statBars(hero: PlayerStats, ring: RingSize): StatBar[] {
  const out: StatBar[] = [];
  for (const cell of overallCells(hero)) {
    const stat = STAT_OF[cell.label];
    if (!stat) continue; // RFI only has ranges per seat
    const num = cell.num;
    const den = cell.label === 'AF' ? cell.num + cell.den : cell.den;
    const typical = typicalRange(stat, ring);
    const mark = markCell(cell.label, cell.num, cell.den, ring);
    const value = den > 0 ? (num / den) * 100 : null;
    const [lo, hi] = wilson(num, den);
    const state = den < 5 ? 'thin' : mark ? 'leak' : den >= SOLID_SAMPLE ? 'solid' : 'ok';
    out.push({
      label: cell.label === 'AF' ? 'AGG' : cell.label,
      tip: cell.label === 'AF' ? 'Aggression after the flop: bets and raises out of bets, raises and calls' : cell.tip,
      num, den, value, ci: den > 0 ? [lo * 100, hi * 100] : null, typical, mark, state,
    });
  }
  return out;
}

// ── Decisions by the odds ────────────────────────────────────────────────────

export interface SpotReview {
  /** Calls and folds facing a bet (and folds when checking was free) that were judged. */
  judged: number;
  good: number;
  close: number;
  looseCalls: number;
  tightFolds: number;
  /** Big blinds given up by the clear mistakes. */
  evLossBB: number;
}

const emptySpot = (): SpotReview => ({ judged: 0, good: 0, close: 0, looseCalls: 0, tightFolds: 0, evLossBB: 0 });

function addDecisions(s: SpotReview, h: HandRecord, street?: Street): void {
  for (const d of h.decisions) {
    if (street && d.street !== street) continue;
    const k = d.verdict?.kind;
    if (k !== 'good' && k !== 'close' && k !== 'loose-call' && k !== 'tight-fold') continue;
    s.judged++;
    if (k === 'good') s.good++;
    else if (k === 'close') s.close++;
    else if (k === 'loose-call') s.looseCalls++;
    else s.tightFolds++;
    if (isQuestionable(d) && h.bb > 0) s.evLossBB += Math.max(0, d.verdict?.evLoss ?? 0) / h.bb;
  }
}

export const mistakes = (s: SpotReview): number => s.looseCalls + s.tightFolds;
/** Share of judged decisions that were not clear mistakes, 0–1. */
export const cleanRate = (s: SpotReview): number => (s.judged ? 1 - mistakes(s) / s.judged : 0);

export const STREETS: Street[] = ['preflop', 'flop', 'turn', 'river'];

export function byStreet(heroHands: HandRecord[]): Record<string, SpotReview> {
  const out: Record<string, SpotReview> = {};
  for (const st of STREETS) {
    out[st] = emptySpot();
    for (const h of heroHands) addDecisions(out[st], h, st);
  }
  return out;
}

export function overall(heroHands: HandRecord[]): SpotReview {
  const s = emptySpot();
  for (const h of heroHands) addDecisions(s, h);
  return s;
}

// ── Seats ────────────────────────────────────────────────────────────────────

export interface SeatReview {
  pos: string;
  hands: number;
  played: number;
  netBB: number;
}

const SEAT_ORDER = ['UTG', 'UTG+1', 'UTG+2', 'EP', 'LJ', 'MP', 'HJ', 'CO', 'BTN', 'SB', 'BB'];

export function bySeat(heroHands: HandRecord[]): SeatReview[] {
  const m = new Map<string, SeatReview>();
  for (const h of heroHands) {
    const pos = h.players.find(p => p.id === h.heroId)?.pos;
    if (!pos || h.bb <= 0) continue;
    const s = m.get(pos) ?? { pos, hands: 0, played: 0, netBB: 0 };
    s.hands++;
    if (heroVpip(h)) s.played++;
    s.netBB += (h.heroNet ?? 0) / h.bb;
    m.set(pos, s);
  }
  const rank = (p: string) => { const i = SEAT_ORDER.indexOf(p); return i < 0 ? 99 : i; };
  return [...m.values()].sort((a, b) => rank(a.pos) - rank(b.pos) || a.pos.localeCompare(b.pos));
}

export const bbPer100 = (s: { hands: number; netBB: number }): number => (s.hands ? (s.netBB / s.hands) * 100 : 0);

// ── Sessions ─────────────────────────────────────────────────────────────────

export interface SessionReview extends SpotReview {
  /** Local calendar day, YYYY-MM-DD. */
  day: string;
  hands: number;
  netBB: number;
}

function dayOf(ms: number): string {
  const d = new Date(ms);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

/** One entry per day played, oldest first. */
export function bySession(heroHands: HandRecord[]): SessionReview[] {
  const m = new Map<string, SessionReview>();
  for (const h of heroHands) {
    const day = dayOf(h.startedAt);
    const s = m.get(day) ?? { day, hands: 0, netBB: 0, ...emptySpot() };
    s.hands++;
    if (h.bb > 0) s.netBB += (h.heroNet ?? 0) / h.bb;
    addDecisions(s, h);
    m.set(day, s);
  }
  return [...m.values()].sort((a, b) => a.day.localeCompare(b.day));
}

/**
 * Clean-decision rate of the latest sessions against the ones before, when
 * both sides have enough judged decisions to compare.
 */
export function trend(sessions: SessionReview[], recent = 3): { before: number; after: number } | null {
  const after = sessions.slice(-recent);
  const before = sessions.slice(0, -recent);
  const sum = (list: SessionReview[]) => list.reduce((s, x) => ({ judged: s.judged + x.judged, bad: s.bad + mistakes(x) }), { judged: 0, bad: 0 });
  const a = sum(after), b = sum(before);
  if (a.judged < MIN_SPOT || b.judged < MIN_SPOT) return null;
  return { before: 1 - b.bad / b.judged, after: 1 - a.bad / a.judged };
}
