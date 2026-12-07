import type { GameState } from '../shared/types';

// Who made the last raise before the flop in the hand being played, followed
// from the bets in front of the seats as the table changes. The log only
// arrives once a hand is over, so this is read off the screen: a seat whose
// bet goes above the highest bet so far has raised. Pure, so it can be tested
// on constructed snapshots.

export interface PreflopRaise {
  /** PokerNow seat number (`table-player-N`). */
  seat: number;
  /** 1 = open, 2 = 3-bet, 3 = 4-bet or more. */
  raises: number;
  amount: number;
}

export interface RaiseState {
  /** The dealer seat of the hand this belongs to. */
  button?: number;
  /** Highest bet seen before the flop. */
  max: number;
  raise: PreflopRaise | null;
}

export const NO_RAISE: RaiseState = { max: 0, raise: null };

/**
 * Order of play before the flop: the first seat after the big blind starts,
 * the blinds close. Used only to tell an opener from the players who called
 * it when both appear in the same snapshot.
 */
function preflopOrder(label: string | undefined): number {
  switch (label) {
    case undefined: return 50;
    case 'BTN/SB': return 0;
    case 'UTG': return 0;
    case 'UTG+1': return 1;
    case 'HJ': return 20;
    case 'CO': return 21;
    case 'BTN': return 22;
    case 'SB': return 23;
    case 'BB': return 24;
    default: {
      const m = /^MP(?:\+(\d+))?$/.exec(label);
      return m ? 2 + Number(m[1] ?? 0) : 50;
    }
  }
}

export function nextRaiseState(prev: RaiseState, gs: GameState): RaiseState {
  const bb = gs.bigBlind || 0;
  // A new hand: the button has moved.
  const base = prev.button !== gs.buttonSeat ? { ...NO_RAISE, button: gs.buttonSeat } : prev;
  // After the flop the preflop raise keeps its meaning for the rest of the hand.
  if (gs.street !== 'preflop') return base;
  if (bb <= 0) return base;

  const bets = gs.seats.map(s => ({ seat: s.seatIndex, bet: s.currentBet || 0, pos: s.position }));
  const top = bets.reduce((m, b) => Math.max(m, b.bet), 0);
  // Blinds only: nobody has raised yet (or the hand ended before the flop and a new one is dealt).
  if (top <= bb) return base.raise ? { ...NO_RAISE, button: gs.buttonSeat } : base;
  if (top <= base.max) return base;

  // Raise levels above what was seen before: one, unless a snapshot missed a raise.
  const floor = Math.max(base.max, bb);
  const levels = new Set(bets.filter(b => b.bet > floor).map(b => b.bet)).size;
  const raises = (base.raise?.raises ?? 0) + levels;

  // Several seats at the new top level: one raised, the others called it.
  // The raiser acted first, unless it is the previous raiser calling a re-raise.
  const atTop = bets.filter(b => b.bet === top);
  const candidates = atTop.length > 1 && base.raise
    ? atTop.filter(b => b.seat !== base.raise!.seat)
    : atTop;
  const raiser = (candidates.length ? candidates : atTop)
    .slice()
    .sort((a, b) => preflopOrder(a.pos) - preflopOrder(b.pos))[0];

  return { button: gs.buttonSeat, max: top, raise: { seat: raiser.seat, raises, amount: top } };
}
