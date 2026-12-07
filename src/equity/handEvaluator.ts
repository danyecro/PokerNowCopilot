/**
 * 5-7 card poker hand evaluator.
 * Returns a comparable integer — higher value = stronger hand.
 *
 * Scoring structure (base-15):
 *   score = category(0-8) * 15^5  +  v1*15^4 + v2*15^3 + v3*15^2 + v4*15 + v5
 *
 * Categories: 8=StraightFlush, 7=Quads, 6=FullHouse, 5=Flush,
 *             4=Straight, 3=Trips, 2=TwoPair, 1=Pair, 0=HighCard
 *
 * Works on rank counts and bit masks in one pass over the cards instead of
 * scoring all 21 five-card subsets: the equity and nuts searches call it tens
 * of thousands of times inside PokerNow's own page, where the subset version
 * took over 100 ms per equity run. The scores are the same as before (checked
 * against the subset version on random hands).
 */
import type { Card } from '../shared/types';

const RANK_VAL: Record<string, number> = {
  '2':2,'3':3,'4':4,'5':5,'6':6,'7':7,'8':8,'9':9,
  'T':10,'J':11,'Q':12,'K':13,'A':14,
};
const SUIT_IDX: Record<string, number> = { h: 0, d: 1, c: 2, s: 3 };

const B = 15;
const CAT = B ** 5; // 759 375
const W4 = B ** 4, W3 = B ** 3, W2 = B ** 2;

// Reused between calls: the evaluator runs synchronously, never re-entrantly.
const counts = new Int8Array(15);
const suitCount = [0, 0, 0, 0];
const suitMask = [0, 0, 0, 0];

/** Highest card of a five-in-a-row in a rank bit mask (bit r = rank r), or 0. */
function straightHigh(mask: number): number {
  const m = mask & (1 << 14) ? mask | (1 << 1) : mask;   // the ace also plays low
  for (let high = 14; high >= 5; high--) {
    if (((m >> (high - 4)) & 0x1f) === 0x1f) return high;
  }
  return 0;
}

/** Evaluate the best possible 5-card hand from 5–7 cards. */
export function evaluateBest(cards: Card[]): number {
  counts.fill(0);
  suitCount[0] = suitCount[1] = suitCount[2] = suitCount[3] = 0;
  suitMask[0] = suitMask[1] = suitMask[2] = suitMask[3] = 0;
  let mask = 0;
  for (let i = 0; i < cards.length; i++) {
    const r = RANK_VAL[cards[i].rank], s = SUIT_IDX[cards[i].suit];
    counts[r]++;
    suitCount[s]++;
    suitMask[s] |= 1 << r;
    mask |= 1 << r;
  }

  let flushSuit = -1;
  for (let s = 0; s < 4; s++) if (suitCount[s] >= 5) flushSuit = s;
  if (flushSuit >= 0) {
    const sf = straightHigh(suitMask[flushSuit]);
    if (sf) return 8 * CAT + sf * W4;
  }

  // Ranks by how often they appear, each list high to low.
  let quad = 0, trip1 = 0, trip2 = 0, pair1 = 0, pair2 = 0, pair3 = 0;
  for (let r = 14; r >= 2; r--) {
    const c = counts[r];
    if (c === 4) quad = r;
    else if (c === 3) { if (!trip1) trip1 = r; else if (!trip2) trip2 = r; }
    else if (c === 2) { if (!pair1) pair1 = r; else if (!pair2) pair2 = r; else if (!pair3) pair3 = r; }
  }

  /** The n highest ranks present, skipping the excluded ones. */
  const top = (n: number, ex1 = 0, ex2 = 0): number[] => {
    const out: number[] = [];
    for (let r = 14; r >= 2 && out.length < n; r--) {
      if (counts[r] > 0 && r !== ex1 && r !== ex2) out.push(r);
    }
    return out;
  };

  if (quad) {
    return 7 * CAT + quad * W4 + (top(1, quad)[0] ?? 0) * W3;
  }
  if (trip1 && (trip2 || pair1)) {
    return 6 * CAT + trip1 * W4 + Math.max(trip2, pair1) * W3;
  }
  if (flushSuit >= 0) {
    let s = 5 * CAT, w = W4, taken = 0;
    const m = suitMask[flushSuit];
    for (let r = 14; r >= 2 && taken < 5; r--) {
      if (m & (1 << r)) { s += r * w; w /= B; taken++; }
    }
    return s;
  }
  const st = straightHigh(mask);
  if (st) return 4 * CAT + st * W4;
  if (trip1) {
    const [k1 = 0, k2 = 0] = top(2, trip1);
    return 3 * CAT + trip1 * W4 + k1 * W3 + k2 * W2;
  }
  if (pair1 && pair2) {
    // A third pair can be the kicker.
    const k = Math.max(pair3, top(1, pair1, pair2)[0] ?? 0);
    return 2 * CAT + pair1 * W4 + pair2 * W3 + k * W2;
  }
  if (pair1) {
    const [k1 = 0, k2 = 0, k3 = 0] = top(3, pair1);
    return CAT + pair1 * W4 + k1 * W3 + k2 * W2 + k3 * B;
  }
  const [a = 0, b = 0, c = 0, d = 0, e = 0] = top(5);
  return a * W4 + b * W3 + c * W2 + d * B + e;
}
