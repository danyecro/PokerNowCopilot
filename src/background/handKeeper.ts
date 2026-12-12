import type { HandRecord, TableRecord, TournamentRecord } from '../hands/types';
import {
  allTables, allTournaments, getTable, getTournament, putTable, putTournament, saveHand,
} from '../hands/handDb';
import { emptyTable, inferTournament, linkFromReferrer, mergeTournament, noteHand } from '../hands/tournament';
import type { ExtMessage } from '../shared/messages';

// The service worker's side of the hand database: stores the hands the tables
// send, keeps a record per table (blind levels seen, starting stack) and links
// tables to tournaments. Writes run one at a time, because each reads the
// table record it then writes back.

let chain: Promise<unknown> = Promise.resolve();

/** Called a moment after hands were stored; the cloud sync hooks in here. */
let afterChange: () => void = () => {};
export function onHandsStored(fn: () => void): void { afterChange = fn; }

function serial<T>(task: () => Promise<T>): Promise<T> {
  const run = chain.then(task);
  chain = run.catch(e => console.warn('[Copilot] Hand database:', e));
  return run;
}

/** Tell an open database page, at most every two seconds. */
let changedTimer: ReturnType<typeof setTimeout> | null = null;
function announceChange(): void {
  if (changedTimer) return;
  changedTimer = setTimeout(() => {
    changedTimer = null;
    chrome.runtime.sendMessage({ type: 'HANDS_CHANGED' } as ExtMessage).catch(() => { /* no page open */ });
    afterChange();
  }, 2000);
}

export function keepHand(rec: HandRecord): Promise<void> {
  return serial(async () => {
    const prev = await getTable(rec.gameId);
    // No small blind posted (dead after a bust): the level's is the one seen at this big blind.
    if (!rec.sb) rec.sb = prev?.levels.find(l => l.bb === rec.bb && l.sb)?.sb ?? 0;
    const { isNew, saved } = await saveHand(rec);
    const table = noteHand(prev ?? emptyTable(rec.gameId, rec.startedAt), saved, isNew);
    if (!table.tournament) linkByBlinds(table, await allTournaments());
    await putTable(table);
    announceChange();
  });
}

function linkByBlinds(table: TableRecord, tournaments: TournamentRecord[]): void {
  const slug = inferTournament(table, tournaments);
  if (slug) {
    table.tournament = slug;
    table.linkedBy = 'blinds';
  }
}

export function keepTournament(t: TournamentRecord): Promise<void> {
  return serial(async () => {
    await putTournament(mergeTournament(await getTournament(t.slug), t));
    // Tables seen in the last day that nothing linked yet may be this one's.
    const tournaments = await allTournaments();
    const recent = (await allTables()).filter(x => !x.tournament && x.lastSeen > Date.now() - 86_400_000);
    for (const table of recent) {
      linkByBlinds(table, tournaments);
      if (table.tournament) await putTable(table);
    }
    announceChange();
  });
}

/**
 * A table page opened. Opened from a tournament lobby, or from a table that
 * belongs to a tournament (players are moved between tables), it belongs to
 * that tournament. Returns the table's tournament.
 */
export function noteTableSeen(gameId: string, referrer: string): Promise<string | null> {
  return serial(async () => {
    const now = Date.now();
    const table = (await getTable(gameId)) ?? emptyTable(gameId, now);
    table.lastSeen = Math.max(table.lastSeen, now);
    if (!table.tournament) {
      const { lobby, fromGame } = linkFromReferrer(referrer);
      if (lobby) {
        table.tournament = lobby;
        table.linkedBy = 'lobby';
      } else if (fromGame && fromGame !== gameId) {
        const prev = await getTable(fromGame);
        if (prev?.tournament) {
          table.tournament = prev.tournament;
          table.linkedBy = 'moved';
        }
      }
    }
    await putTable(table);
    announceChange();
    return table.tournament ?? null;
  });
}
