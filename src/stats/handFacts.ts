import type {
  Hand, PositionBucket, PostflopRole, RingSize, ShowdownRecord, Street,
} from '../shared/types';
import { positionBucket, postflopRank, ringSize } from '../parser/positions';

// One hand, read once, into plain facts per player. Everything the stats count
// comes out of here, so a definition (what a 3-bet *is*, who is in position)
// lives in exactly one place instead of being re-derived by each counter.

/** What a player was facing when it was his turn preflop. */
export type PreflopFacing = 'unopened' | 'limped' | 'open' | '3bet' | '4bet+';

type Move = 'fold' | 'check' | 'call' | 'raise';

export interface PostflopTally {
  bets: number;
  raises: number;
  calls: number;
  checks: number;
  folds: number;
  facingBet: number;
  foldToBet: number;
  cbetOpp: boolean;
  cbet: boolean;
  foldToCbetOpp: boolean;
  foldToCbet: boolean;
}

export interface PlayerFacts {
  /** Raw log reference. */
  ref: string;
  /** Label for this hand ("UTG+1"); '' when the log did not allow working it out. */
  label: string;
  /** Size-independent seat group; undefined together with an empty label. */
  bucket?: PositionBucket;
  ring: RingSize;

  // ── Preflop ──────────────────────────────────────────────────────────────
  vpip: boolean;
  pfr: boolean;
  /** Called into a pot nobody had raised (a limp, an overlimp, an SB completion). */
  limp: boolean;
  /** Was the first to be able to raise in an unopened pot (never the big blind). */
  rfiOpp: boolean;
  rfi: boolean;
  /** First decision facing exactly one raise: the 3-bet spot. */
  vsOpen?: { opener?: PositionBucket; move: Move };
  /** First decision facing exactly two raises: the 4-bet spot, for anyone. */
  vs3bet?: { move: Move; asOpener: boolean };
  /** Highest raise level he made preflop: 1 = open, 2 = 3-bet, 3+ = 4-bet. */
  raiseLevel: number;
  entry: ShowdownRecord['entry'] | 'fold';

  // ── Postflop ─────────────────────────────────────────────────────────────
  sawFlop: boolean;
  /** Reached a showdown: two or more players still in when the betting ended. */
  showdown: boolean;
  wonPot: boolean;
  /** Counters per role; a player is in position on one street and not on the next. */
  postflop: Partial<Record<PostflopRole, PostflopTally>>;
  /** Last street on which he bet or raised. */
  lastAggressionStreet?: 'flop' | 'turn' | 'river';
}

export interface HandFacts {
  ring: RingSize;
  playersDealt: number;
  players: Record<string, PlayerFacts>;
}

const emptyTally = (): PostflopTally => ({
  bets: 0, raises: 0, calls: 0, checks: 0, folds: 0, facingBet: 0, foldToBet: 0,
  cbetOpp: false, cbet: false, foldToCbetOpp: false, foldToCbet: false,
});

function newPlayer(ref: string, hand: Hand, ring: RingSize): PlayerFacts {
  const label = hand.positions[ref] ?? '';
  return {
    ref, label, bucket: label ? positionBucket(label) : undefined, ring,
    vpip: false, pfr: false, limp: false, rfiOpp: false, rfi: false,
    raiseLevel: 0, entry: 'check',
    sawFlop: false, showdown: false, wonPot: false, postflop: {},
  };
}

/** Normalises the parser's action types to the four moves that matter here. */
function moveOf(type: string): Move | null {
  switch (type) {
    case 'fold': return 'fold';
    case 'check': return 'check';
    case 'call': return 'call';
    case 'raise': case 'bet': case 'allin': return 'raise';   // a preflop "bet" is a raise
    default: return null;
  }
}

export function analyzeHand(hand: Hand): HandFacts {
  const playersDealt = hand.players.length;
  const ring = ringSize(playersDealt);
  const out: Record<string, PlayerFacts> = {};
  for (const ref of hand.players) out[ref] = newPlayer(ref, hand, ring);

  const bucketOfRef = (ref?: string): PositionBucket | undefined => {
    const label = ref ? hand.positions[ref] : undefined;
    return label ? positionBucket(label) : undefined;
  };

  // ── Preflop ────────────────────────────────────────────────────────────────
  let raises = 0;
  let limpers = 0;
  let opener: string | undefined;
  let lastRaiser: string | undefined;
  const folded = new Set<string>();
  const calledARaise = new Set<string>();

  for (const a of hand.actions) {
    if (a.street !== 'preflop' || a.type === 'post') continue;
    const move = moveOf(a.type);
    const p = out[a.player];
    if (!move || !p) continue;

    const facing: PreflopFacing = raises === 0 ? (limpers === 0 ? 'unopened' : 'limped')
      : raises === 1 ? 'open' : raises === 2 ? '3bet' : '4bet+';

    if (facing === 'unopened' && p.label !== 'BB' && !p.rfiOpp) {
      p.rfiOpp = true;
      if (move === 'raise') p.rfi = true;
    }
    if (facing === 'open' && !p.vsOpen) {
      p.vsOpen = { opener: bucketOfRef(opener), move };
    }
    if (facing === '3bet' && !p.vs3bet) {
      p.vs3bet = { move, asOpener: a.player === opener };
    }

    if (move === 'call') {
      p.vpip = true;
      if (raises === 0) { p.limp = true; limpers++; } else calledARaise.add(a.player);
    } else if (move === 'raise') {
      p.vpip = true;
      p.pfr = true;
      raises++;
      p.raiseLevel = Math.max(p.raiseLevel, raises);
      if (raises === 1) opener = a.player;
      lastRaiser = a.player;
    } else if (move === 'fold') {
      folded.add(a.player);
    }
  }

  for (const p of Object.values(out)) {
    p.entry = p.raiseLevel >= 3 ? '4bet'
      : p.raiseLevel === 2 ? '3bet'
      : p.raiseLevel === 1 ? 'open'
      : calledARaise.has(p.ref) ? 'call'
      : p.limp ? 'limp'
      : folded.has(p.ref) ? 'fold'
      : 'check';
  }

  // ── Postflop ───────────────────────────────────────────────────────────────
  const streets: Street[] = ['flop', 'turn', 'river'];
  const flopSeen = hand.board.length >= 3;
  const stillIn = new Set(hand.players.filter(r => !folded.has(r)));

  if (flopSeen) for (const ref of stillIn) out[ref].sawFlop = true;

  for (const street of streets) {
    const acts = hand.actions.filter(a => a.street === street);
    if (acts.length === 0) continue;

    // In position = acts last of those who have not folded yet. A player all-in
    // or already finished still counts as "behind" the ones who can act.
    const ranked = [...stillIn]
      .map(ref => ({ ref, rank: hand.positions[ref] ? postflopRank(hand.positions[ref]) : -1 }))
      .sort((x, y) => y.rank - x.rank);
    const lastToAct = ranked[0]?.rank >= 0 ? ranked[0].ref : undefined;

    let betsOnStreet = 0;
    let firstBettor: string | undefined;
    const cbetResponders = new Set<string>();
    const isFlop = street === 'flop';
    const aggressor = lastRaiser;                     // preflop aggressor → the c-bettor
    let cbetOppDecided = false;

    for (const a of acts) {
      const move = moveOf(a.type);
      const p = out[a.player];
      if (!move || !p) continue;
      const role: PostflopRole = lastToAct !== undefined && a.player === lastToAct ? 'ip' : 'oop';
      const t = (p.postflop[role] ??= emptyTally());

      const facingBet = betsOnStreet > 0 && move !== 'check';
      if (facingBet) {
        t.facingBet++;
        if (move === 'fold') t.foldToBet++;
      }

      // Own c-bet: the preflop aggressor, first to bet the flop.
      if (isFlop && a.player === aggressor && !cbetOppDecided && betsOnStreet === 0) {
        t.cbetOpp = true;
        if (move === 'raise') t.cbet = true;
        cbetOppDecided = true;
      }
      // Facing it: a single bet, made by the aggressor, and this is the first
      // decision of this player since.
      if (isFlop && betsOnStreet === 1 && firstBettor === aggressor
          && a.player !== aggressor && !cbetResponders.has(a.player)) {
        cbetResponders.add(a.player);
        t.foldToCbetOpp = true;
        if (move === 'fold') t.foldToCbet = true;
      }

      switch (move) {
        case 'fold': t.folds++; folded.add(a.player); stillIn.delete(a.player); break;
        case 'check': t.checks++; break;
        case 'call': t.calls++; break;
        case 'raise':
          if (betsOnStreet === 0) t.bets++; else t.raises++;
          p.lastAggressionStreet = street as 'flop' | 'turn' | 'river';
          if (betsOnStreet === 0) firstBettor = a.player;
          betsOnStreet++;
          break;
      }
    }
  }

  // ── Showdown ───────────────────────────────────────────────────────────────
  // Voluntary shows after everyone folded are not showdowns: count only when
  // two or more players were still in at the end.
  const survivors = [...stillIn];
  const wentToShowdown = survivors.length >= 2;
  for (const ref of hand.players) {
    const p = out[ref];
    if (hand.winner.includes(ref)) p.wonPot = true;
    if (wentToShowdown && stillIn.has(ref)) p.showdown = true;
  }

  return { ring, playersDealt, players: out };
}

/**
 * The showdown record for a player who showed his cards, or null when he did
 * not (or the position is unknown, which makes the record useless for ranges).
 */
export function showdownRecord(hand: Hand, facts: PlayerFacts): ShowdownRecord | null {
  const cards = hand.showdownCards[facts.ref];
  if (!cards || cards.length !== 2 || !facts.bucket || !facts.showdown) return null;
  return {
    handNum: hand.handNum,
    cards,
    pos: facts.bucket,
    ring: facts.ring,
    entry: facts.entry === 'fold' ? 'check' : facts.entry,
    aggressionStreet: facts.lastAggressionStreet,
    won: facts.wonPot,
    potBB: hand.bigBlind > 0 ? Math.round((hand.pot / hand.bigBlind) * 10) / 10 : 0,
  };
}
