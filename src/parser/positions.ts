import type { PositionBucket, RingSize } from '../shared/types';

// Seat positions, shared by the log parser (which works them out per hand) and
// the DOM reader (which labels the seats on screen), so both speak one vocabulary.

/** Table-size class of a hand: heads-up, short-handed (3–6) or full ring (7+). */
export function ringSize(playersDealt: number): RingSize {
  if (playersDealt <= 2) return 'hu';
  return playersDealt <= 6 ? 'short' : 'full';
}

/**
 * Labels for the players who are neither on the button nor in the blinds, in
 * the order they act preflop — first to act first, the cutoff last.
 *
 *   1 → CO              (4 at the table: the seat before the button is the cutoff)
 *   2 → UTG, CO
 *   3 → UTG, HJ, CO
 *   4 → UTG, UTG+1, HJ, CO
 *   5 → UTG, UTG+1, MP, HJ, CO
 *   6 → UTG, UTG+1, MP, MP+1, HJ, CO
 */
export function middleLabels(count: number): string[] {
  switch (count) {
    case 0: return [];
    case 1: return ['CO'];
    case 2: return ['UTG', 'CO'];
    case 3: return ['UTG', 'HJ', 'CO'];
    case 4: return ['UTG', 'UTG+1', 'HJ', 'CO'];
    case 5: return ['UTG', 'UTG+1', 'MP', 'HJ', 'CO'];
    default: {
      // Beyond a 9-seat table: first two are UTG/UTG+1, the last three HJ/CO, the rest MP.
      const mid = Array.from({ length: Math.max(0, count - 4) }, (_, i) => (i === 0 ? 'MP' : `MP+${i}`));
      return ['UTG', 'UTG+1', ...mid, 'HJ', 'CO'];
    }
  }
}

/**
 * Label per seat for a full table, starting at the button: BTN, SB, BB, then the
 * middle seats. Used to label the seats read off the screen, where nobody has
 * posted anything yet.
 */
export function positionLabels(n: number): string[] {
  if (n <= 1) return ['BTN'];
  if (n === 2) return ['BTN/SB', 'BB'];
  return ['BTN', 'SB', 'BB', ...middleLabels(n - 3)];
}

/** Coarser, size-independent seat group — the key the stats are kept under. */
export function positionBucket(label: string): PositionBucket {
  switch (label) {
    case 'BTN': case 'BTN/SB': return 'BTN';
    case 'SB': return 'SB';
    case 'BB': return 'BB';
    case 'CO': return 'CO';
    case 'UTG': case 'UTG+1': return 'EP';
    default: return 'MP';          // MP, MP+n, HJ
  }
}

/**
 * Order of play on the flop, turn and river: small blind first, button last.
 * A higher rank acts later, so the highest rank among the players still in is
 * the one in position.
 */
export function postflopRank(label: string): number {
  switch (label) {
    case 'SB': return 0;
    case 'BB': return 1;
    case 'UTG': return 2;
    case 'UTG+1': return 3;
    case 'MP': return 4;
    case 'HJ': return 50;
    case 'CO': return 51;
    case 'BTN': case 'BTN/SB': return 52;
    default: {
      const plus = label.match(/^MP\+(\d+)$/);
      return plus ? 4 + Number(plus[1]) : 4;
    }
  }
}

export interface PositionInput {
  /** Players dealt in, with their seat numbers. */
  seats: Record<string, number>;
  /** The dealer; undefined or not among `seats` on a dead button. */
  dealer?: string;
  /** Who posted which blind, if anyone. A dead small blind has no poster. */
  smallBlindPoster?: string;
  bigBlindPoster?: string;
}

/**
 * Position label for every player dealt in, from the information the log gives:
 * seat numbers, the dealer and who posted the blinds.
 *
 * Anchoring on the posters rather than counting seats after the dealer matters
 * once players start busting. With an empty seat next to the button the small
 * blind is dead — nobody posts it, and the big blind sits two chairs on from the
 * button. Counting chairs would call that player the small blind.
 *
 * Returns {} when the blinds are missing and the dealer cannot stand in for them.
 */
export function assignHandPositions(input: PositionInput): Record<string, string> {
  const players = Object.keys(input.seats).sort((a, b) => input.seats[a] - input.seats[b]);
  const n = players.length;
  if (n < 2) return {};

  const out: Record<string, string> = {};
  const dealer = input.dealer && input.seats[input.dealer] !== undefined ? input.dealer : undefined;

  // Heads-up: the dealer is the small blind and acts first preflop.
  if (n === 2) {
    const [a, b] = players;
    const btn = dealer ?? input.smallBlindPoster ?? (input.bigBlindPoster === a ? b : a);
    out[btn] = 'BTN';
    out[btn === a ? b : a] = 'BB';
    return out;
  }

  // Find the big blind. Fall back to the seat two after the dealer when the log
  // shows no post (a hand that opens with only missed-blind posts, say).
  let bb = input.bigBlindPoster && input.seats[input.bigBlindPoster] !== undefined
    ? input.bigBlindPoster : undefined;
  let inferredSb: string | undefined;
  if (!bb && dealer) {
    const d = players.indexOf(dealer);
    inferredSb = players[(d + 1) % n];
    bb = players[(d + 2) % n];
  }
  if (!bb) return {};
  const bbIdx = players.indexOf(bb);

  // Clockwise from the player after the big blind: UTG … button, then the small
  // blind if there is one, ending just before the big blind again.
  const clockwise: string[] = [];
  for (let i = 1; i < n; i++) clockwise.push(players[(bbIdx + i) % n]);

  const sbCandidate = input.smallBlindPoster ?? inferredSb;
  const sbPoster = sbCandidate && clockwise.includes(sbCandidate) ? sbCandidate : undefined;

  out[bb] = 'BB';
  if (sbPoster) out[sbPoster] = 'SB';

  const middle = clockwise.filter(p => p !== sbPoster && p !== dealer);
  if (dealer && dealer !== bb && dealer !== sbPoster) {
    out[dealer] = 'BTN';
  } else if (!dealer && middle.length > 0) {
    // Dead button: the button seat is empty, so the player just before the
    // blinds acts last both preflop and after the flop — he plays the button.
    out[middle.pop() as string] = 'BTN';
  }

  const labels = middleLabels(middle.length);
  middle.forEach((p, i) => { out[p] = labels[i]; });
  return out;
}
