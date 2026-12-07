import type { PlayerStats } from '../shared/types';

// One coarse label for how a player plays, from VPIP, PFR and postflop
// aggression. It sits on the seat badge, so it has to be right more often than
// it is interesting: a player whose numbers fall between two types gets none,
// and nobody gets one before MIN_HANDS_FOR_TYPE hands.

export type PlayerType = 'Maniac' | 'LAG' | 'TAG' | 'Rock' | 'Nit' | 'Station' | 'Fish';

/** Hands before a type is shown. VPIP over fewer hands swings too much to name a style. */
export const MIN_HANDS_FOR_TYPE = 20;
/** Postflop bets, raises and calls before AF may split a fish from a calling station. */
const MIN_POSTFLOP_ACTIONS = 10;

export interface TypeInfo {
  /** One line on how they play. */
  plays: string;
  /** One line on how to play against them. */
  counter: string;
}

export const TYPE_INFO: Record<PlayerType, TypeInfo> = {
  Maniac: {
    plays: 'Plays a lot of hands and raises most of them.',
    counter: 'Call down lighter, let them bluff, and 3-bet your strong hands for value.',
  },
  LAG: {
    plays: 'Loose and aggressive: many hands, mostly raised.',
    counter: 'Defend a bit wider against their opens and do not fold too easily to one bet.',
  },
  TAG: {
    plays: 'Tight and aggressive: few hands, usually raised.',
    counter: 'Respect their raises; steal when they fold their blinds too often.',
  },
  Rock: {
    plays: 'Tight and passive: few hands, rarely raised.',
    counter: 'Steal their blinds; when they bet or raise, believe them.',
  },
  Nit: {
    plays: 'Plays very few hands.',
    counter: 'Steal often and fold to their 3-bets unless you are strong.',
  },
  Station: {
    plays: 'Plays many hands and calls rather than raises, before and after the flop.',
    counter: 'Value-bet thinner and do not bluff: they call.',
  },
  Fish: {
    plays: 'Plays many hands, mostly by calling or limping.',
    counter: 'Isolate them preflop and value-bet; bluff less.',
  },
};

/**
 * The player's type, or null when there are too few hands or the numbers sit
 * between two types. Rules run in order; the first that fits wins.
 */
export function playerType(stats: PlayerStats): PlayerType | null {
  if (stats.handsSeen < MIN_HANDS_FOR_TYPE) return null;
  const vpip = stats.vpip * 100;
  const pfr = stats.pfr * 100;
  const raiseShare = vpip > 0 ? pfr / vpip : 0;
  const c = stats.counters;
  const postflopActions = c.bets + c.raises + c.calls;

  if (vpip >= 40 && pfr >= 28) return 'Maniac';
  if (vpip >= 35 && raiseShare < 0.4) {
    return postflopActions >= MIN_POSTFLOP_ACTIONS && stats.af < 1.2 ? 'Station' : 'Fish';
  }
  if (vpip >= 28 && raiseShare >= 0.6) return 'LAG';
  if (vpip <= 12) return 'Nit';
  if (vpip <= 22 && raiseShare < 0.5) return 'Rock';
  if (vpip >= 14 && vpip < 28 && raiseShare >= 0.6) return 'TAG';
  return null;
}
