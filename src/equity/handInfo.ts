import type { Card, GameState } from '../shared/types';
import { calcEquity } from './equityCalc';
import { currentNuts, type NutsInfo } from './nuts';
import { preflopEquity } from './preflopTable';

// Everything the hero chips show, worked out from one table snapshot: equity,
// what a call needs, stack-to-pot ratio and the nuts. Pure apart from the
// Monte Carlo draw inside calcEquity.

/** Equity from which a hand counts as strong enough to ping you. */
export const GOOD_EQUITY = 0.6;

export interface HandInfo {
  heroCards: [Card, Card];
  /** 0–1. Before the flop against one random hand; after it against everyone still in. */
  equity: number;
  /** Opponents the equity was run against. */
  opponents: number;
  preflop: boolean;
  /** Chips hero has to add to call; 0 when checking is free. */
  toCall: number;
  /** Everything in the middle, bets on this street included. */
  potTotal: number;
  /** Share of the final pot a call has to win to break even; undefined with nothing to call. */
  needed?: number;
  /** Effective stack over the pot, after the flop. */
  spr?: number;
  nuts: NutsInfo | null;
  pocketPair: boolean;
}

/** Hero's chips and what the table shows, or null when hero has no cards. */
export function computeHandInfo(
  gs: GameState,
  equityOf: (hero: [Card, Card], board: Card[], opponents: number) => number = calcEquity,
): HandInfo | null {
  const hero = gs.seats.find(s => s.isHero);
  if (!gs.heroCards || !hero || hero.hasFolded) return null;

  const preflop = gs.board.length === 0;
  const active = gs.seats.filter(s => !s.isHero && !s.hasFolded);
  const opponents = preflop ? 1 : Math.max(1, active.length);
  // Before the flop from the fixed table, so the same hand always reads the same.
  const equity = preflop ? preflopEquity(gs.heroCards) : equityOf(gs.heroCards, gs.board, opponents);

  const bets = gs.seats.reduce((sum, s) => sum + (s.currentBet || 0), 0);
  const potTotal = (gs.pot || 0) + bets;
  const maxBet = gs.seats.reduce((m, s) => Math.max(m, s.currentBet || 0), 0);
  const toCall = Math.max(0, Math.min(maxBet - (hero.currentBet || 0), hero.stack || Infinity));
  const needed = toCall > 0 ? toCall / (potTotal + toCall) : undefined;

  let spr: number | undefined;
  if (!preflop && potTotal > 0 && hero.stack > 0) {
    const deepest = active.reduce((m, s) => Math.max(m, s.stack + (s.currentBet || 0)), 0);
    const effective = Math.min(hero.stack + (hero.currentBet || 0), deepest || hero.stack);
    spr = effective / potTotal;
  }

  return {
    heroCards: gs.heroCards,
    equity, opponents, preflop, toCall, potTotal, needed, spr,
    nuts: currentNuts(gs.board, gs.heroCards),
    pocketPair: gs.heroCards[0].rank === gs.heroCards[1].rank,
  };
}

export interface AlertRules {
  /** Equity (0–1) from which a hand rings. */
  equity: number;
  /** A pocket pair before the flop rings whatever its equity. */
  pairs: boolean;
}

/** Why this hand deserves a ping, or null when it does not. */
export function goodHandReason(info: HandInfo, rules: AlertRules = { equity: GOOD_EQUITY, pairs: true }): string | null {
  if (info.nuts?.heroHasNuts) return 'you hold the nuts';
  if (info.equity >= rules.equity) {
    return `${Math.round(info.equity * 100)}% equity${info.preflop ? '' : ` vs ${info.opponents}`}`;
  }
  if (rules.pairs && info.pocketPair && info.preflop) return 'pocket pair';
  return null;
}
