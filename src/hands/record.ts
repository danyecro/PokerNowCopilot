import type { Action, Card, Hand, Street } from '../shared/types';
import {
  RECORD_VERSION, type DecisionRec, type DecisionSnapshot, type HandActionRec, type HandPlayerRec,
  type HandRecord, type Verdict,
} from './types';

// A parsed hand → the record the hand database keeps, with hero's decisions
// put next to what he did and judged by the pot odds. Pure: the content script
// builds the record, the service worker only stores it.

export const cardsKey = (cards: readonly Card[]): string => cards.map(c => c.rank + c.suit).join('');

const STREETS: Street[] = ['preflop', 'flop', 'turn', 'river'];

export interface BuildContext {
  gameId: string;
  heroId?: string | null;
  heroName?: string | null;
  /** Start and end of the hand from the log, when the log API gave them. */
  time?: { start: number; end?: number };
  /** Hero's turns captured at the table during this hand. */
  decisions: DecisionSnapshot[];
  now: number;
}

/** The log reference of hero in this hand, if he was dealt in. */
export function heroRef(hand: Hand, heroId?: string | null, heroName?: string | null): string | undefined {
  const refs = Object.keys(hand.seats);
  return refs.find(r => heroId && hand.identities[r]?.playerId === heroId)
    ?? refs.find(r => heroName && hand.identities[r]?.displayName === heroName);
}

export function buildHandRecord(hand: Hand, ctx: BuildContext): HandRecord {
  const idOf = (ref: string): string => hand.identities[ref]?.playerId || hand.identities[ref]?.displayName || ref;
  const nameOf = (ref: string): string => hand.identities[ref]?.displayName || ref;
  const net = (ref: string): number | undefined =>
    hand.invested && hand.collected ? (hand.collected[ref] ?? 0) - (hand.invested[ref] ?? 0) : undefined;

  const players: HandPlayerRec[] = Object.keys(hand.seats)
    .sort((a, b) => hand.seats[a] - hand.seats[b])
    .map(ref => {
      const p: HandPlayerRec = { id: idOf(ref), name: nameOf(ref), seat: hand.seats[ref], stack: hand.stacks[ref] ?? 0 };
      if (hand.positions[ref]) p.pos = hand.positions[ref];
      if (hand.showdownCards[ref]?.length) p.shown = hand.showdownCards[ref];
      const n = net(ref);
      if (n !== undefined) p.net = n;
      return p;
    });

  const actions: HandActionRec[] = hand.actions.map(a => {
    const r: HandActionRec = { p: idOf(a.player), st: a.street, t: a.type };
    if (a.amount !== undefined) r.a = a.amount;
    if (a.isAllIn) r.ai = true;
    return r;
  });

  const hero = heroRef(hand, ctx.heroId, ctx.heroName);
  const heroActions = hero ? hand.actions.filter(a => a.player === hero && a.type !== 'post') : [];
  const decisions = hero
    ? matchDecisions(dedupeSnapshots(ctx.decisions), heroActions).map(d => {
        const verdict = judgeDecision(d);
        return verdict ? { ...d, verdict } : d;
      })
    : [];

  const rec: HandRecord = {
    v: RECORD_VERSION,
    key: `${ctx.gameId}:${hand.handNum}`,
    gameId: ctx.gameId,
    handNumber: hand.handNum,
    handId: hand.handId,
    startedAt: ctx.time?.start ?? ctx.now,
    timeFromLog: Boolean(ctx.time),
    sb: hand.smallBlind,
    bb: hand.bigBlind,
    players,
    board: hand.board,
    actions,
    pot: hand.pot,
    winners: [...new Set(hand.winner.map(idOf))],
    decisions,
    savedAt: ctx.now,
  };
  if (ctx.time?.end) rec.endedAt = ctx.time.end;
  if (hand.ante) rec.ante = hand.ante;
  if (hand.dealer) rec.dealer = idOf(hand.dealer);
  if (hero) {
    rec.heroId = idOf(hero);
    rec.by = rec.heroId;
    const n = net(hero);
    if (n !== undefined) rec.heroNet = n;
  }
  if (hand.heroCards) rec.heroCards = hand.heroCards;
  return rec;
}

// ── Decisions ────────────────────────────────────────────────────────────────

/**
 * The turn watcher can fire more than once for one decision (the action bar
 * redrawn). Snapshots of the same street, price and pot a few seconds apart
 * are one decision; the later one is kept.
 */
export function dedupeSnapshots(snaps: DecisionSnapshot[]): DecisionSnapshot[] {
  const sorted = [...snaps].sort((a, b) => a.at - b.at);
  return sorted.filter((s, i) => {
    const next = sorted[i + 1];
    return !(next && next.street === s.street && next.toCall === s.toCall
      && next.potTotal === s.potTotal && next.at - s.at < 5000);
  });
}

/** Could hero have taken this action from this spot? Keeps a missed turn from shifting the pairs. */
function fits(s: DecisionSnapshot, a: Action): boolean {
  if (a.type === 'check' || a.type === 'bet') return s.toCall === 0;
  if (a.type === 'call') return s.toCall > 0;
  return true;   // fold, raise, all-in
}

/** Pairs each snapshot with the action hero took next on that street. */
export function matchDecisions(snaps: DecisionSnapshot[], heroActions: Action[]): DecisionRec[] {
  const out: DecisionRec[] = [];
  for (const st of STREETS) {
    const acts = heroActions.filter(a => a.street === st);
    let i = 0;
    for (const s of snaps.filter(x => x.street === st)) {
      while (i < acts.length && !fits(s, acts[i])) i++;
      if (i >= acts.length) break;
      const a = acts[i++];
      const d: DecisionRec = { ...s, action: a.type };
      if (a.amount !== undefined) d.amount = a.amount;
      out.push(d);
    }
  }
  return out;
}

/** Equity more than this far from the price is a clear call or fold; closer is "close". */
export const VERDICT_MARGIN = 0.05;

const pct = (x: number): string => `${Math.round(x * 100)}%`;

/** The equity a decision is judged by: against the raiser's range when known, else the table's figure. */
export function judgedEquity(d: DecisionSnapshot): number {
  return d.vsRange ? d.vsRange.equity : d.equity;
}

function basisText(d: DecisionSnapshot): string {
  if (d.vsRange) return `against ${d.vsRange.name}'s likely ${d.vsRange.kind.toLowerCase()} range (${d.vsRange.text})`;
  if (d.street === 'preflop') return 'against a random hand';
  return `against ${d.opponents} random hand${d.opponents === 1 ? '' : 's'}`;
}

/**
 * The decision by the pot odds, apart from how the hand ended. Calls and folds
 * against a bet are judged: the equity against the price, with chips given up
 * when it is clearly off. Bets and checks only get a note: what they are worth
 * depends on folds and later streets, which the odds alone do not see.
 * Implied odds are not counted, so a close fold with a draw can still be fine.
 */
export function judgeDecision(d: DecisionRec): Verdict | undefined {
  if (!d.action) return undefined;
  const eq = judgedEquity(d);
  const basis = basisText(d);

  // Before the flop, one random hand says little about a raiser or a multiway
  // pot: calls and folds are judged only against the raiser's range.
  if (d.street === 'preflop' && d.toCall > 0 && !d.vsRange && (d.action === 'call' || d.action === 'fold')) {
    return {
      kind: 'info',
      text: `${d.action === 'call' ? 'Called' : 'Folded'} with ${pct(eq)} against a random hand; not judged, because before the flop only a raiser's range says what that is worth.`,
    };
  }

  if (d.toCall > 0) {
    const needed = d.toCall / (d.potTotal + d.toCall);
    const evCall = eq * (d.potTotal + d.toCall) - d.toCall;
    if (d.action === 'call') {
      if (eq < needed - VERDICT_MARGIN) {
        return { kind: 'loose-call', text: `Called with ${pct(eq)} ${basis}; the price needed ${pct(needed)}.`, evLoss: -evCall };
      }
      if (eq < needed) return { kind: 'close', text: `Called with ${pct(eq)}, just under the ${pct(needed)} the price needed.`, evLoss: -evCall };
      return { kind: 'good', text: `Called with ${pct(eq)} ${basis}; the price needed ${pct(needed)}.` };
    }
    if (d.action === 'fold') {
      if (eq > needed + VERDICT_MARGIN) {
        return { kind: 'tight-fold', text: `Folded ${pct(eq)} ${basis}; a call needed only ${pct(needed)}.`, evLoss: evCall };
      }
      if (eq > needed) return { kind: 'close', text: `Folded ${pct(eq)}, a little over the ${pct(needed)} a call needed.`, evLoss: evCall };
      return { kind: 'good', text: `Folded ${pct(eq)} ${basis}; a call needed ${pct(needed)}.` };
    }
    return {
      kind: 'info',
      text: eq >= needed
        ? `Raised with ${pct(eq)} ${basis}; a call alone needed ${pct(needed)}.`
        : `Raised with ${pct(eq)} ${basis}, less than the ${pct(needed)} a call needed: a bluff that needs folds.`,
    };
  }

  if (d.action === 'fold') {
    return { kind: 'tight-fold', text: `Folded when checking was free, giving up ${pct(eq)} of the pot.`, evLoss: eq * d.potTotal };
  }
  if (d.action === 'check') {
    return { kind: 'info', text: eq >= 0.7 ? `Checked ${pct(eq)} ${basis}: strong enough to bet for value, unless trapping.` : `Checked with ${pct(eq)} ${basis}.` };
  }
  const what = eq >= 0.6 ? 'for value' : eq >= 0.4 ? 'thin' : 'as a bluff';
  return { kind: 'info', text: `Bet ${what} with ${pct(eq)} ${basis}.` };
}

/** The hand with its decisions judged by today's rules, so hands kept earlier follow rule changes. */
export function rejudged(rec: HandRecord): HandRecord {
  if (!rec.decisions.length) return rec;
  return {
    ...rec,
    decisions: rec.decisions.map(d => {
      const { verdict: _old, ...rest } = d;
      const verdict = judgeDecision(rest);
      return verdict ? { ...rest, verdict } : rest;
    }),
  };
}

export const isQuestionable = (d: DecisionRec): boolean =>
  d.verdict?.kind === 'loose-call' || d.verdict?.kind === 'tight-fold';

/** Chips the hand's clear mistakes gave up by the odds. */
export function evLossOf(rec: HandRecord): number {
  return rec.decisions.filter(isQuestionable).reduce((s, d) => s + Math.max(0, d.verdict?.evLoss ?? 0), 0);
}

export type HeroResult = 'won' | 'lost' | 'folded' | 'even' | 'out';

/** How the hand went for hero: not dealt in, folded without a result, or by chips. */
export function heroResult(rec: HandRecord): HeroResult {
  if (!rec.heroId) return 'out';
  const folded = rec.actions.some(a => a.p === rec.heroId && a.t === 'fold');
  const net = rec.heroNet;
  if (net === undefined) return folded ? 'folded' : 'even';
  if (net > 0) return 'won';
  if (folded && net <= 0) return net < 0 ? 'lost' : 'folded';
  return net < 0 ? 'lost' : 'even';
}

/** Hero put chips in voluntarily before the flop. */
export function heroVpip(rec: HandRecord): boolean {
  return rec.actions.some(a => a.p === rec.heroId && a.st === 'preflop' && (a.t === 'call' || a.t === 'raise' || a.t === 'bet' || a.t === 'allin'));
}
