import type { Card, Rank, Suit } from '../shared/types';
import { evaluateBest } from './handEvaluator';

// The best hand anyone could hold on this board right now, found by trying
// every two cards the board leaves (at most 1,176 pairs). Pure.

const SUITS: Suit[] = ['h', 'd', 'c', 's'];
const RANKS: Rank[] = ['2', '3', '4', '5', '6', '7', '8', '9', 'T', 'J', 'Q', 'K', 'A'];
const RANK_NAME: Record<number, string> = {
  2: '2', 3: '3', 4: '4', 5: '5', 6: '6', 7: '7', 8: '8', 9: '9', 10: 'T', 11: 'J', 12: 'Q', 13: 'K', 14: 'A',
};
const PLURAL: Record<number, string> = {
  2: 'deuces', 3: 'threes', 4: 'fours', 5: 'fives', 6: 'sixes', 7: 'sevens', 8: 'eights', 9: 'nines',
  10: 'tens', 11: 'jacks', 12: 'queens', 13: 'kings', 14: 'aces',
};
export const SUIT_SYMBOL: Record<Suit, string> = { h: '♥', d: '♦', c: '♣', s: '♠' };

const B = 15;
const CAT = B ** 5;

export const CATEGORY_NAME = [
  'High card', 'Pair', 'Two pair', 'Three of a kind', 'Straight', 'Flush', 'Full house', 'Quads', 'Straight flush',
] as const;

export interface NutsInfo {
  /** evaluateBest score of the nuts. */
  score: number;
  /** 0 high card … 8 straight flush. */
  category: number;
  /** "Flush, A-high ♠", "Straight, T-high", "Full house, kings full of sevens". */
  label: string;
  /** The hole cards that make it: "JT", "A♠K♠", "board plays", "many hands". */
  holding: string;
  /** How many two-card holdings make the nuts. */
  combos: number;
  /** True or false when hero's cards are given and the board allows them. */
  heroHasNuts: boolean | null;
  /** Hero's own best hand, by name, when hero's cards are given. */
  heroHand: string | null;
}

/** "rank value" digit i (0 = highest) of a score. */
function digit(score: number, i: number): number {
  return Math.floor(score / B ** (4 - i)) % B;
}

export function describeScore(score: number): string {
  const cat = Math.floor(score / CAT);
  const v1 = digit(score, 0), v2 = digit(score, 1);
  switch (cat) {
    case 8: return v1 === 14 ? 'Royal flush' : `Straight flush, ${RANK_NAME[v1]}-high`;
    case 7: return `Quads, ${PLURAL[v1]}`;
    case 6: return `Full house, ${PLURAL[v1]} full of ${PLURAL[v2]}`;
    case 5: return `Flush, ${RANK_NAME[v1]}-high`;
    case 4: return `Straight, ${RANK_NAME[v1]}-high`;
    case 3: return `Three ${PLURAL[v1]}`;
    case 2: return `Two pair, ${PLURAL[v1]} and ${PLURAL[v2]}`;
    case 1: return `Pair of ${PLURAL[v1]}`;
    default: return `${RANK_NAME[v1]}-high`;
  }
}

const key = (c: Card): string => c.rank + c.suit;
const rankIdx = (c: Card): number => RANKS.indexOf(c.rank);

function cardText(c: Card): string {
  return c.rank + SUIT_SYMBOL[c.suit];
}

/** How to write the hole cards that make the nuts. */
function holdingText(combos: Array<[Card, Card]>, suited: boolean, boardPlays: boolean): string {
  if (boardPlays) return 'board plays';
  // Higher card first.
  const sorted = combos.map(([a, b]) => (rankIdx(a) >= rankIdx(b) ? [a, b] : [b, a]) as [Card, Card]);
  if (suited) {
    const texts = [...new Set(sorted.map(([a, b]) => cardText(a) + cardText(b)))];
    if (texts.length <= 2) return texts.join(' / ');
    // Four of a suit on the board: one card makes it and the other does not matter.
    const common = sorted[0].find(c => sorted.every(pair => pair.some(x => key(x) === key(c))));
    return common ? `${cardText(common)} + any` : `${texts[0]} +${texts.length - 1}`;
  }
  const order = (r: string): number => RANKS.indexOf(r as Rank);
  const patterns = [...new Set(sorted.map(([a, b]) => a.rank + b.rank))]
    .sort((x, y) => order(y[0]) - order(x[0]) || order(y[1]) - order(x[1]));
  if (patterns.length <= 2) return patterns.join(' / ');
  const rank = sorted[0].map(c => c.rank).find(r => sorted.every(pair => pair.some(x => x.rank === r)));
  return rank ? `${rank} + any` : 'many hands';
}

/** The suit five or more of these cards share, if any. */
function flushSuit(cards: Card[]): Suit | null {
  for (const suit of SUITS) if (cards.filter(c => c.suit === suit).length >= 5) return suit;
  return null;
}

/**
 * The nuts on a board of three to five cards; null before the flop. With
 * hero's cards it also says whether hero holds them.
 */
export function currentNuts(board: Card[], hero?: [Card, Card]): NutsInfo | null {
  if (board.length < 3 || board.length > 5) return null;
  const used = new Set(board.map(key));
  const deck: Card[] = [];
  for (const suit of SUITS) for (const rank of RANKS) if (!used.has(rank + suit)) deck.push({ rank, suit });

  let best = -1;
  let combos: Array<[Card, Card]> = [];
  const hand: Card[] = [...board, board[0], board[0]];
  const h = board.length;
  for (let i = 0; i < deck.length; i++) {
    hand[h] = deck[i];
    for (let j = i + 1; j < deck.length; j++) {
      hand[h + 1] = deck[j];
      const s = evaluateBest(hand);
      if (s > best) { best = s; combos = [[deck[i], deck[j]]]; }
      else if (s === best) combos.push([deck[i], deck[j]]);
    }
  }

  const category = Math.floor(best / CAT);
  const suited = category === 5 || category === 8;
  const boardPlays = board.length === 5 && evaluateBest(board) === best;
  let label = describeScore(best);
  const suit = suited ? flushSuit([...board, ...combos[0]]) : null;
  if (suit) label += ` ${SUIT_SYMBOL[suit]}`;

  let heroHasNuts: boolean | null = null, heroHand: string | null = null;
  if (hero && !hero.some(c => used.has(key(c)))) {
    const s = evaluateBest([...board, ...hero]);
    heroHasNuts = s === best;
    heroHand = describeScore(s);
  }
  return {
    score: best, category, label,
    holding: holdingText(combos, suited, boardPlays),
    combos: combos.length, heroHasNuts, heroHand,
  };
}
