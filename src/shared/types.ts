export type Suit = 'h' | 'd' | 'c' | 's';
export type Rank = '2' | '3' | '4' | '5' | '6' | '7' | '8' | '9' | 'T' | 'J' | 'Q' | 'K' | 'A';
export type Street = 'preflop' | 'flop' | 'turn' | 'river' | 'showdown';
export type ActionType = 'fold' | 'check' | 'call' | 'bet' | 'raise' | 'post' | 'allin';
export type PatternTag =
  | 'Slowplays monsters'
  | 'Bluffs draws'
  | 'Bombs river'
  | 'Folds to turn pressure'
  | 'Calling station';

export interface Card {
  rank: Rank;
  suit: Suit;
}

export interface Action {
  player: string;
  street: Street;
  type: ActionType;
  amount?: number;
  isAllIn?: boolean;
  order: number;
}

/** Display name and stable id, both taken from the log's `"Name @ id"` form. */
export interface PlayerIdentity {
  displayName: string;
  playerId: string;
}

/**
 * Where a player sat relative to the button, independent of table size.
 * Stats are kept per bucket rather than per label ("UTG+1", "MP", …) because a
 * label means something different at 8 players than at 5, and splitting by it
 * would leave every cell too thin to read.
 */
export type PositionBucket = 'EP' | 'MP' | 'CO' | 'BTN' | 'SB' | 'BB';

/** Table size class — ranges differ far more between these than between seats. */
export type RingSize = 'hu' | 'short' | 'full';

/** Postflop role on a street: last to act among the players still in, or not. */
export type PostflopRole = 'ip' | 'oop';

export interface Hand {
  handId: string;
  handNum: number;
  startedAt: number;
  /** Raw log references (`"Name @ id"`); `actions` use the same strings. */
  players: string[];
  /** Raw log reference → resolved identity. Keys match `players`. */
  identities: Record<string, PlayerIdentity>;
  /**
   * Raw log reference → position label for this hand (BTN, SB, BB, UTG, UTG+1,
   * MP, HJ, CO), worked out from the seat order, the dealer and who posted the
   * blinds. Empty when the log did not give enough to tell.
   */
  positions: Record<string, string>;
  /** Raw log reference → seat number, from the "Player stacks" line. */
  seats: Record<string, number>;
  /** Raw log reference → chips at the start of the hand. */
  stacks: Record<string, number>;
  /** Raw log reference of the dealer; undefined on a dead button. */
  dealer?: string;
  /** Blind amounts posted in this hand; 0 when that blind was not posted. */
  smallBlind: number;
  bigBlind: number;
  heroCards?: [Card, Card];
  board: Card[];
  actions: Action[];
  /** Chips in the middle at the end, uncalled bets already taken back out. */
  pot: number;
  winner: string[];
  showdownCards: Record<string, Card[]>;
  /** Ante per player, in tournaments that have one. */
  ante?: number;
  /** Raw log reference → chips put in over the whole hand (blinds, antes, bets; uncalled taken back). */
  invested?: Record<string, number>;
  /** Raw log reference → chips taken from the pot. */
  collected?: Record<string, number>;
}

export interface SeatState {
  playerId: string;
  displayName: string;
  seatIndex: number;
  stack: number;
  currentBet: number;
  position?: string;
  isHero: boolean;
  isActive: boolean;
  hasFolded: boolean;
}

/** A legal action offered to hero right now, read off the live action buttons. */
export interface ActionOption {
  /** Normalised action, derived from the button's own class list. */
  kind: 'fold' | 'check' | 'call' | 'bet' | 'raise' | 'allin';
  /** Button text verbatim, e.g. "Call 20". */
  label: string;
  /** Chip amount parsed out of the label, when the button names one. */
  amount?: number;
  /** PokerNow keeps illegal actions in the DOM but disabled. */
  disabled: boolean;
}


export interface GameState {
  heroCards?: [Card, Card];
  board: Card[];
  pot: number;
  street: Street;
  toAct?: string;
  buttonSeat?: number;
  seats: SeatState[];
  bigBlind: number;
  smallBlind: number;
  /** True while `.you-player.decision-current` is present. */
  isHeroTurn?: boolean;
  /** Only populated while it is hero's turn. */
  availableActions?: ActionOption[];
}

/**
 * Counters for one seat at one table size. Everything is a plain count so cells
 * can be added together (merging legacy entries, summing a seat group); ratios
 * are computed where they are shown.
 */
export interface PositionCounters {
  /** Hands dealt in this seat. */
  hands: number;
  vpip: number;
  pfr: number;
  /** Called into an unopened pot, or completed from the small blind. */
  limp: number;
  /** Pot unopened and it was this player's turn to be the first to raise. */
  rfiOpp: number;
  rfi: number;
  /** Decisions facing exactly one raise, split by the seat the raiser sat in. */
  vsOpen: Partial<Record<PositionBucket, { opp: number; fold: number; call: number; threeBet: number }>>;
  /** Decisions facing a 3-bet (usually as the opener). */
  vs3betOpp: number;
  vs3betFold: number;
  vs3betCall: number;
  vs3bet4bet: number;
}

/** Postflop counters for one table size and one role (in position or not). */
export interface PostflopCounters {
  bets: number;
  raises: number;
  calls: number;
  checks: number;
  folds: number;
  /** Decisions made while facing a bet or raise. */
  facingBet: number;
  foldToBet: number;
  /** As the preflop aggressor with the first chance to bet the flop. */
  cbetOpp: number;
  cbet: number;
  /** Facing the preflop aggressor's first bet on the flop. */
  foldToCbetOpp: number;
  foldToCbet: number;
}

/** One hand a player showed down, with enough context to read a range from. */
export interface ShowdownRecord {
  handNum: number;
  cards: Card[];
  pos: PositionBucket;
  ring: RingSize;
  /** How they got into the pot: by their highest preflop aggression, else how they paid. */
  entry: 'open' | '3bet' | '4bet' | 'call' | 'limp' | 'check';
  /** Last street on which they bet or raised, if they did. */
  aggressionStreet?: 'flop' | 'turn' | 'river';
  won: boolean;
  /** Pot in big blinds when the hand ended. */
  potBB: number;
}

export interface PlayerStats {
  playerId: string;
  displayName: string;
  handsSeen: number;
  vpip: number;
  pfr: number;
  threeBet: number;
  foldToCbet: number;
  af: number;
  counters: {
    vpipOpp: number;
    vpipAct: number;
    pfrOpp: number;
    pfrAct: number;
    /** Decisions facing exactly one raise — an open — and re-raises among them. */
    threeBetOpp: number;
    threeBetAct: number;
    /** Faced a flop bet from the preflop aggressor, and folded to it. */
    cbetOpp: number;
    cbetFold: number;
    bets: number;
    raises: number;
    calls: number;
    // The counters below came with the positional rework. Stats stored by an
    // earlier build do not have them; normalizeStats fills in zeros.
    rfiOpp?: number;
    rfiAct?: number;
    limp?: number;
    fourBetOpp?: number;
    fourBetAct?: number;
    foldTo3betOpp?: number;
    foldTo3betAct?: number;
    /** Own c-bets: aggressor with the first chance to bet the flop. */
    cbetMadeOpp?: number;
    cbetMade?: number;
    sawFlop?: number;
    showdowns?: number;
    showdownWins?: number;
  };
  /** Per `${RingSize}:${PositionBucket}`. Absent on stats from before the rework. */
  positional?: Record<string, PositionCounters>;
  /** Per `${RingSize}:${PostflopRole}`. */
  postflop?: Record<string, PostflopCounters>;
  /** Most recent showdowns first-in-last; the raw material for ranges. */
  showdowns?: ShowdownRecord[];
  showdownRanges: Card[][];
  tags: PatternTag[];
  lastUpdated: number;
}

export interface PlayerNote {
  playerId: string;
  displayName: string;
  text: string;
  colorHex?: string;
  autoTags: PatternTag[];
  updatedAt: number;
}

/**
 * Away-from-keyboard auto-action.
 *  - 'off'        — nothing is clicked, ever (default).
 *  - 'check-fold' — check when it is free, fold only when facing a bet.
 *  - 'fold'       — leave every hand immediately.
 */
export type AfkMode = 'off' | 'check-fold' | 'fold' | 'auto';

/**
 * Which requests go to a configured Agent Engine.
 *  - 'off'     — none; the direct model call is always used
 *  - 'exploit' — only player reads. The hand decision stays direct because the
 *                agent adds a session round trip and a possible cold start to a
 *                decision measured in seconds.
 *  - 'all'     — every request goes to the agent
 */
export type AgentEngineMode = 'off' | 'exploit' | 'all';



/** What the seat badges on the table look like and show; set in the popup. */
export interface HudSettings {
  /** Badge size, 1 = normal. */
  scale: number;
  /** Frame colour of the badges. */
  theme: 'blue' | 'gold' | 'green' | 'grey';
  /** Filled / hollow marker when a number stands out. */
  marks: boolean;
  /** The one thing to do against the player, under the numbers. */
  edge: boolean;
  /** Player type (Fish, Station, …). */
  type: boolean;
  /** 🎯 on the badge: exploit read in one click. */
  exploit: boolean;
  /** The seat or role where the player is easiest to exploit. */
  spot: boolean;
  /** The badge numbers follow the street: VPIP/PFR, then c-bet, then folds to bets. */
  streetStats: boolean;
  /** After a preflop raise, the range that raise likely holds. */
  raiseRange: boolean;
}

export interface Settings {
  /**
   * OpenRouter key (sk-or-…) for model calls. A Google key (AIza…, AQ.…) is
   * kept only for Agent Engine, which authenticates with it.
   */
  apiKey: string;
  model: string;
  autoAnalyze: boolean;
  showOverlays: boolean;
  showSidePanel: boolean;
  afkMode: AfkMode;
  /** Ping and switch AFK off when a strong hand comes (pocket pair, 60% equity, the nuts). */
  goodHandAlert: boolean;
  /** Equity (0–1) from which the alert rings. */
  alertEquity: number;
  /** A pocket pair rings the alert whatever its equity. */
  alertPairs: boolean;
  /** Ping volume, 0–1. */
  alertVolume: number;
  hud: HudSettings;
  /** Hands a manual log pull reads — the side panel's Log dropdown. */
  logPullHands: number;
  /**
   * Deployed ADK agent, as `projects/{p}/locations/{l}/reasoningEngines/{id}`.
   * Empty means no agent is configured and every request goes straight to the
   * model.
   */
  agentEngineResource: string;
  agentEngineMode: AgentEngineMode;
}
