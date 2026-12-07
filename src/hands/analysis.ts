import type { BlindLevel, HandRecord } from './types';
import { evLossOf, heroResult, heroVpip, isQuestionable } from './record';
import { levelOf } from './pressure';

// Hero's play summed up per blind level: what each level cost by the odds and
// how deep he went into the next one. Early mistakes are cheap in big blinds
// at the time and expensive later, when the same chips would be the stack
// that has to last; the running total shows them adding up.

export interface LevelSummary {
  /** 1-based level of the structure; 0 when there is none and levels are by blinds. */
  level: number;
  sb: number;
  bb: number;
  /** Hands hero was dealt at this level. */
  hands: number;
  /** Of those, played (money in voluntarily before the flop). */
  played: number;
  /** Chips won or lost. */
  net: number;
  /** Clear mistakes by the pot odds, and the chips they gave up. */
  questionable: number;
  evLoss: number;
  /** Hero's stack in his first hand at this level. */
  startStack?: number;
  first: number;
  last: number;
}

export function heroStack(rec: HandRecord): number | undefined {
  return rec.players.find(p => p.id === rec.heroId)?.stack;
}

/**
 * Hero's hands grouped by level, in the order the levels came. With a
 * structure, a hand belongs to the level its blinds match; without one, every
 * distinct pair of blinds is its own level.
 */
export function levelSummaries(heroHands: HandRecord[], levels: BlindLevel[] | null): LevelSummary[] {
  const byKey = new Map<string, LevelSummary>();
  const sorted = [...heroHands].filter(h => h.heroId).sort((a, b) => a.startedAt - b.startedAt);
  for (const h of sorted) {
    const level = levels ? levelOf(levels, h.sb, h.bb) : 0;
    const key = level ? `L${level}` : `${h.sb}/${h.bb}`;
    let s = byKey.get(key);
    if (!s) {
      s = { level, sb: h.sb, bb: h.bb, hands: 0, played: 0, net: 0, questionable: 0, evLoss: 0, first: h.startedAt, last: h.startedAt };
      const st = heroStack(h);
      if (st !== undefined) s.startStack = st;
      byKey.set(key, s);
    }
    s.hands++;
    if (heroVpip(h)) s.played++;
    s.net += h.heroNet ?? 0;
    s.questionable += h.decisions.filter(isQuestionable).length;
    s.evLoss += evLossOf(h);
    s.last = h.startedAt;
  }
  return [...byKey.values()].sort((a, b) => (a.level && b.level ? a.level - b.level : a.first - b.first));
}

export interface HandsTotals {
  hands: number;
  heroHands: number;
  won: number;
  lost: number;
  /** Hero's chips won or lost, and the same in big blinds of each hand. */
  net: number;
  netBB: number;
  decisions: number;
  questionable: number;
  /** Chips and big blinds given up by the odds. */
  evLoss: number;
  evLossBB: number;
}

export function handsTotals(list: HandRecord[]): HandsTotals {
  const t: HandsTotals = { hands: list.length, heroHands: 0, won: 0, lost: 0, net: 0, netBB: 0, decisions: 0, questionable: 0, evLoss: 0, evLossBB: 0 };
  for (const h of list) {
    if (!h.heroId) continue;
    t.heroHands++;
    const r = heroResult(h);
    if (r === 'won') t.won++;
    if (r === 'lost') t.lost++;
    const net = h.heroNet ?? 0;
    t.net += net;
    if (h.bb > 0) t.netBB += net / h.bb;
    t.decisions += h.decisions.length;
    t.questionable += h.decisions.filter(isQuestionable).length;
    const loss = evLossOf(h);
    t.evLoss += loss;
    if (h.bb > 0) t.evLossBB += loss / h.bb;
  }
  return t;
}
