import type { GameState, Hand, Street } from '../shared/types';
import type { HandInfo } from '../equity/handInfo';
import type { ExtMessage } from '../shared/messages';
import { decisionContext } from '../overlay';
import { buildHandRecord, cardsKey } from '../hands/record';
import { noteDecision, takeDecisions } from '../hands/pending';
import { parseTournament } from '../hands/tournament';
import { heroIdentity } from '../stats/statsEngine';
import { getGameId, handTime } from './logApi';

// The content script's part of the hand database: a snapshot of the table at
// each of hero's turns, and once the hand comes in from the log, the hand with
// those decisions attached, sent to the service worker to be stored.

const send = (msg: ExtMessage): Promise<unknown> =>
  chrome.runtime.sendMessage(msg).catch(() => undefined);

/** Hero has to act: keep what the table shows, to put next to the hand later. */
export function captureDecision(gs: GameState, info: HandInfo): void {
  const hero = gs.seats.find(s => s.isHero);
  if (!hero || !gs.heroCards) return;
  try {
    const street: Street = gs.street === 'showdown' ? 'river' : gs.street;
    noteDecision({
      at: Date.now(),
      cards: cardsKey(gs.heroCards),
      street,
      board: gs.board,
      equity: info.equity,
      opponents: info.opponents,
      toCall: info.toCall,
      potTotal: info.potTotal,
      ...(info.needed !== undefined ? { needed: info.needed } : {}),
      ...(info.spr !== undefined ? { spr: info.spr } : {}),
      stack: (hero.stack || 0) + (hero.currentBet || 0),
      sb: gs.smallBlind,
      bb: gs.bigBlind,
      seated: gs.seats.length,
      ...decisionContext(gs, info),
    });
  } catch (e) {
    console.warn('[Copilot] Could not keep the decision:', e);
  }
}

/** A hand read from the log → the hand database, with hero's decisions in it. */
export function recordHand(hand: Hand): void {
  const gameId = getGameId();
  if (!gameId) return;
  const time = handTime(gameId, hand.handNum);
  const { playerId, name } = heroIdentity();
  const cards = hand.heroCards ? cardsKey(hand.heroCards) : undefined;
  const record = buildHandRecord(hand, {
    gameId, heroId: playerId, heroName: name, time,
    decisions: takeDecisions(cards, time?.start, time?.end),
    now: Date.now(),
  });
  void send({ type: 'HAND_RECORD', record });
}

/**
 * A table page opened: tell the service worker where from, so a table opened
 * from a tournament lobby (or moved to from a tournament table) is linked to
 * the tournament; then read that tournament's structure again, which by now
 * may carry its start time.
 */
export async function announceTable(): Promise<void> {
  const gameId = getGameId();
  if (!gameId) return;
  const res = await send({ type: 'TABLE_SEEN', gameId, referrer: document.referrer }) as { tournament?: string | null } | undefined;
  if (res?.tournament) await captureTournament(res.tournament);
}

/**
 * Reads a tournament's structure — starting stack, blind levels and their
 * length — from the same endpoints its lobby uses, and hands it to the service
 * worker. Two requests, once per page.
 */
export async function captureTournament(slug: string): Promise<void> {
  const get = async (path: string): Promise<Record<string, unknown> | null> => {
    const res = await fetch(`/api/mtt/${encodeURIComponent(slug)}/${path}`, {
      credentials: 'include', headers: { accept: 'application/json' },
    });
    if (!res.ok) return null;
    const body: unknown = await res.json();
    return body && typeof body === 'object' ? body as Record<string, unknown> : null;
  };
  try {
    const cfg = await get('current-configs');
    if (!cfg) return;
    const summary = await get('summary-info').catch(() => null);
    const tournament = parseTournament(slug, cfg, summary, Date.now());
    if (!tournament) {
      console.warn('[Copilot] Tournament structure not understood:', Object.keys(cfg));
      return;
    }
    await send({ type: 'TOURNAMENT_INFO', tournament });
    console.log(`[Copilot] Tournament ${tournament.name ?? slug}: ${tournament.levels.length} levels, starting stack ${tournament.startingStack}`);
  } catch (e) {
    console.warn('[Copilot] Could not read the tournament structure:', e);
  }
}
