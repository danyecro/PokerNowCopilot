import type { DecisionSnapshot } from './types';

// Hero's turns wait here until their hand comes in from the log, which is only
// read once the hand is over. Matched by hero's cards and by time: the log
// gives every hand its start and end, the snapshot its own moment.

const MAX_PENDING = 150;
const MAX_AGE_MS = 60 * 60_000;
/** Clock difference allowed between this computer and PokerNow's server. */
const SKEW_MS = 15_000;

let pending: DecisionSnapshot[] = [];

export function noteDecision(s: DecisionSnapshot): void {
  const cutoff = s.at - MAX_AGE_MS;
  pending = pending.filter(p => p.at >= cutoff);
  pending.push(s);
  if (pending.length > MAX_PENDING) pending = pending.slice(-MAX_PENDING);
}

/**
 * Takes out the snapshots of one hand: the same hole cards, and within the
 * hand's time when the log gave it. With no cards to go by, time alone.
 */
export function takeDecisions(cards: string | undefined, start?: number, end?: number): DecisionSnapshot[] {
  if (!cards && start === undefined) return [];
  const from = start !== undefined ? start - SKEW_MS : -Infinity;
  const to = end !== undefined ? end + SKEW_MS : Infinity;
  const mine = (p: DecisionSnapshot) => (!cards || p.cards === cards) && p.at >= from && p.at <= to;
  const taken = pending.filter(mine);
  pending = pending.filter(p => !mine(p));
  return taken.sort((a, b) => a.at - b.at);
}

/** For tests. */
export function pendingCount(): number {
  return pending.length;
}

export function clearPending(): void {
  pending = [];
}
