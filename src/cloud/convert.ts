import type { Action, Card, Hand } from '../shared/types';
import type { HandRecord } from '../hands/types';

// A kept hand as the crew sees it, and back into the parsed form the stats
// engine counts. Pure.

/**
 * What a hand shares with the crew: the table's public record. Your hole
 * cards (unless shown at showdown, which the players' `shown` keeps), your
 * decisions, your result and which seat was you stay private.
 */
export function toCrewHand(rec: HandRecord): HandRecord {
  const { heroId: _h, heroCards: _c, heroNet: _n, by: _b, from: _f, decisions: _d, ...rest } = rec;
  return { ...rest, decisions: [] };
}

/**
 * The record back as a parsed hand, so the stats engine counts it like one
 * read from the log. Players are referred to by id, which the engine resolves
 * to the same id; seat, position, stack, actions and showdowns come back as
 * they were.
 */
export function fromRecord(rec: HandRecord): Hand {
  const refs = rec.players.map(p => p.id);
  const hand: Hand = {
    handId: rec.handId,
    handNum: rec.handNumber,
    startedAt: rec.startedAt,
    players: refs,
    identities: Object.fromEntries(rec.players.map(p => [p.id, { playerId: p.id, displayName: p.name }])),
    positions: Object.fromEntries(rec.players.filter(p => p.pos).map(p => [p.id, p.pos!])),
    seats: Object.fromEntries(rec.players.map(p => [p.id, p.seat])),
    stacks: Object.fromEntries(rec.players.map(p => [p.id, p.stack])),
    smallBlind: rec.sb,
    bigBlind: rec.bb,
    board: rec.board,
    actions: rec.actions.map((a, order): Action => {
      const out: Action = { player: a.p, street: a.st, type: a.t, order };
      if (a.a !== undefined) out.amount = a.a;
      if (a.ai) out.isAllIn = true;
      return out;
    }),
    pot: rec.pot,
    winner: rec.winners,
    showdownCards: Object.fromEntries(rec.players.filter(p => p.shown?.length).map(p => [p.id, p.shown as Card[]])),
  };
  if (rec.dealer) hand.dealer = rec.dealer;
  if (rec.ante) hand.ante = rec.ante;
  return hand;
}
