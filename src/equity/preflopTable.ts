import type { Card } from '../shared/types';

// Heads-up equity of every starting hand against one random hand, before the
// flop. Computed once with 40,000 Monte Carlo runs per hand (±0.3%), so the
// strong-hand alert rings the same way for the same hand every time instead of
// following the noise of a quick live run.

const TABLE: Record<string, number> = {
  '22': 0.507, '33': 0.533, '44': 0.568, '55': 0.603, '66': 0.629, '77': 0.663, '88': 0.695, '99': 0.725,
  AA: 0.854, AKs: 0.666, AKo: 0.656, AQs: 0.664, AQo: 0.645, AJs: 0.649, AJo: 0.632, ATs: 0.648,
  ATo: 0.626, A9s: 0.627, A9o: 0.602, A8s: 0.621, A8o: 0.599, A7s: 0.612, A7o: 0.586, A6s: 0.599,
  A6o: 0.573, A5s: 0.596, A5o: 0.58, A4s: 0.589, A4o: 0.566, A3s: 0.581, A3o: 0.559, A2s: 0.576,
  A2o: 0.554, KK: 0.823, KQs: 0.634, KQo: 0.618, KJs: 0.626, KJo: 0.604, KTs: 0.62, KTo: 0.598,
  K9s: 0.597, K9o: 0.574, K8s: 0.583, K8o: 0.566, K7s: 0.577, K7o: 0.55, K6s: 0.569, K6o: 0.537,
  K5s: 0.555, K5o: 0.534, K4s: 0.55, K4o: 0.52, K3s: 0.544, K3o: 0.514, K2s: 0.534, K2o: 0.504,
  QQ: 0.8, QJs: 0.603, QJo: 0.583, QTs: 0.598, QTo: 0.575, Q9s: 0.579, Q9o: 0.55, Q8s: 0.559,
  Q8o: 0.539, Q7s: 0.543, Q7o: 0.519, Q6s: 0.536, Q6o: 0.517, Q5s: 0.528, Q5o: 0.504, Q4s: 0.517,
  Q4o: 0.491, Q3s: 0.511, Q3o: 0.488, Q2s: 0.502, Q2o: 0.472, JJ: 0.773, JTs: 0.577, JTo: 0.553,
  J9s: 0.56, J9o: 0.534, J8s: 0.542, J8o: 0.514, J7s: 0.526, J7o: 0.498, J6s: 0.507, J6o: 0.479,
  J5s: 0.499, J5o: 0.472, J4s: 0.488, J4o: 0.463, J3s: 0.479, J3o: 0.45, J2s: 0.474, J2o: 0.446,
  TT: 0.753, T9s: 0.542, T9o: 0.512, T8s: 0.518, T8o: 0.495, T7s: 0.503, T7o: 0.484, T6s: 0.49,
  T6o: 0.461, T5s: 0.472, T5o: 0.439, T4s: 0.47, T4o: 0.437, T3s: 0.462, T3o: 0.427, T2s: 0.448,
  T2o: 0.416, '98s': 0.509, '98o': 0.482, '97s': 0.492, '97o': 0.463, '96s': 0.474, '96o': 0.447, '95s': 0.457,
  '95o': 0.429, '94s': 0.442, '94o': 0.409, '93s': 0.431, '93o': 0.4, '92s': 0.424, '92o': 0.39, '87s': 0.479,
  '87o': 0.451, '86s': 0.461, '86o': 0.432, '85s': 0.444, '85o': 0.415, '84s': 0.43, '84o': 0.393, '83s': 0.409,
  '83o': 0.375, '82s': 0.404, '82o': 0.367, '76s': 0.455, '76o': 0.421, '75s': 0.437, '75o': 0.402, '74s': 0.419,
  '74o': 0.378, '73s': 0.398, '73o': 0.368, '72s': 0.383, '72o': 0.346, '65s': 0.431, '65o': 0.396, '64s': 0.416,
  '64o': 0.378, '63s': 0.395, '63o': 0.36, '62s': 0.376, '62o': 0.345, '54s': 0.413, '54o': 0.38, '53s': 0.394,
  '53o': 0.361, '52s': 0.377, '52o': 0.345, '43s': 0.388, '43o': 0.352, '42s': 0.369, '42o': 0.331, '32s': 0.361,
  '32o': 0.319,
};

const ORDER = 'AKQJT98765432';

/** '72o', 'AKs', 'TT': the hand class of two hole cards. */
export function handClass(cards: [Card, Card]): string {
  const [a, b] = [...cards].sort((x, y) => ORDER.indexOf(x.rank) - ORDER.indexOf(y.rank));
  if (a.rank === b.rank) return a.rank + b.rank;
  return a.rank + b.rank + (a.suit === b.suit ? 's' : 'o');
}

/** 0–1 against one random hand. */
export function preflopEquity(cards: [Card, Card]): number {
  return TABLE[handClass(cards)] ?? 0.5;
}

const combos = (cls: string): number => (cls.length === 2 ? 6 : cls.endsWith('s') ? 4 : 12);

/** Hands from this equity on: their share of all deals, and the weakest few of them. */
export function handsFrom(equity: number): { share: number; weakest: string[] } {
  const above = Object.entries(TABLE).filter(([, e]) => e >= equity).sort((x, y) => x[1] - y[1]);
  const n = above.reduce((s, [cls]) => s + combos(cls), 0);
  return { share: n / 1326, weakest: above.slice(0, 4).map(([cls]) => cls) };
}
