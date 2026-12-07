import { healthCheck, reportMissingSelectors, SEL } from './selectors';
import { startWatching, startStreetWatcher, startTableWatcher, startTurnWatcher } from './domWatcher';
import { clearActionHighlight, highlightAction, findActionButton, isHeroTurn } from './actionReader';
import { cancelAfkAction, scheduleAfkAction } from './afkFolder';
import { getHandCursor, setHandCursor, setSettings } from '../shared/storage';
import { pullLogEntries, pullLogPages } from './logPuller';
import { fetchNewHands, fetchRecentHands, getGameId, LogApiBusyError } from './logApi';
import { readSeatIdentity, snapshotGameState } from './gameStateReader';
import {
  extractCompletedHandBlocksFromLines, logEntriesToLines, parseHand,
} from '../parser/handParser';
import {
  ingestHand, updateNameMap, getAllStats, getHeroStatsSnapshot,
  loadFromStorage, reloadFromStorage, setHeroName, setHeroPlayerId,
} from '../stats/statsEngine';
import { aiListening, aiRequest, alertGoodHand, prefs, startOverlay, updateOverlayGame, updateOverlayStats } from '../overlay';
import { goodHandReason, type HandInfo } from '../equity/handInfo';
import { announceTable, captureDecision, captureTournament, recordHand } from './handRecorder';
import { lobbySlug } from '../hands/tournament';
import { STORAGE_KEYS } from '../shared/constants';
import type { GameState, Settings } from '../shared/types';
import { startPopoverWatcher } from './popoverWatcher';
import { getSettings } from '../shared/storage';
import type { ExtMessage } from '../shared/messages';

/** What a log pull found — reported back to the side panel for a manual pull. */
interface LogPullResult { found: number; ingested: number; }

/** How long the DOM watchers wait for the seats to be drawn before starting without them. */
const SEATS_WAIT_MS = 30_000;

/**
 * Tells the stats engine who hero is, from the seat PokerNow marks as his.
 * The name is enough at first; the id follows once the log has shown it. Run
 * again whenever the table is read, because hero may sit down after the page
 * loaded.
 */
function detectHero(): void {
  const heroEl = document.querySelector(SEL.HERO);
  if (!heroEl) return;
  const { displayName, playerId } = readSeatIdentity(heroEl);
  if (displayName) setHeroName(displayName);
  if (playerId) setHeroPlayerId(playerId);
}

async function init(): Promise<void> {
  // A tournament lobby: its structure goes to the hand database, nothing else
  // happens on that page.
  const lobby = lobbySlug(location.pathname);
  if (lobby) {
    await captureTournament(lobby);
    return;
  }

  await waitForGameRoot();
  // Only "not a game page" stops us. A selector that finds nothing right now
  // (no pot between hands, no log button as a spectator) must not — the log pull
  // below needs nothing from the DOM at all.
  if (!healthCheck()) return;

  // Load persisted stats (chrome.storage.local accessible in content scripts)
  await loadFromStorage();
  detectHero();
  void announceTable();

  // Seat badges and the player panel, drawn at once with the stats already stored.
  await startOverlay({ onExploit: requestExploit, onAnalyze: () => requestAnalysis(true) });
  updateOverlayStats(getAllStats(), getHeroStatsSnapshot());

  // Catch up on hands played while this page was not open, then keep checking
  // even if the DOM watcher misses a hand end (see SAFETY_POLL_MS).
  setTimeout(autoPull, INITIAL_PULL_DELAY_MS);
  setInterval(() => {
    if (Date.now() - lastPullAt >= SAFETY_POLL_MS) autoPull();
  }, SAFETY_POLL_MS);

  // Listen for pull requests from the side panel (routed via background)
  chrome.runtime.onMessage.addListener((msg: ExtMessage, _sender, sendResponse) => {
    if (msg.type === 'PULL_REQUEST') {
      handlePullRequest(sendResponse);
      return true; // keep channel open for async response
    }
    if (msg.type === 'LOG_PULL_REQUEST') {
      // Manual backfill — bypasses the throttle on purpose: it is a click, not
      // a hand-end trigger, and the point of it is to run right now.
      //
      // The result is pushed as its own message rather than returned through
      // sendResponse: a 100-hand pull outlives the service worker's idle
      // timeout, and a reply into a dead channel is a pull that worked but
      // reported nothing. Acknowledge now, report when done.
      const { minHands } = msg;
      sendResponse({ started: true });
      void runLogPull({ minHands })
        .catch(e => {
          console.warn('[Copilot] Manual log pull failed:', e);
          return { found: 0, ingested: 0 };
        })
        .then(({ found, ingested }) => {
          chrome.runtime.sendMessage({ type: 'LOG_PULL_RESULT', found, ingested } as ExtMessage);
        });
      return false;
    }
    if (msg.type === 'STATS_RELOAD') {
      void reloadFromStorage().then(() => updateOverlayStats(getAllStats(), getHeroStatsSnapshot()));
      return false;
    }
    if (msg.type === 'AI_RECOMMENDATION') {
      // Only ring a button while the action bar is actually up — a late answer
      // for a decision already made must not mark anything.
      const shown = highlightAction(msg.kind);
      console.log(`[Copilot] Suggested: ${msg.line}${shown ? '' : ' (button no longer available)'}`);
    }
  });

  // The seats are drawn after the page shell; the DOM watchers each look for
  // their element once and give up if it is missing, so wait for it.
  await waitForSelector(SEL.SEATS, SEATS_WAIT_MS);
  reportMissingSelectors();
  detectHero();
  updateOverlayStats(getAllStats(), getHeroStatsSnapshot());
  startWatching(onHandEnd);
  startStreetWatcher(onStreetChange);
  startTurnWatcher(onHeroTurn, onTurnEnd);
  startTableWatcher(() => { void onGameUpdate(snapshotGameState().gameState); });
  startPopoverWatcher(getAllStats);
  watchAfkSetting();
  void onGameUpdate(snapshotGameState().gameState);

  const heroEl = document.querySelector(SEL.HERO);
  console.log('[PokerNow Copilot] Active — hero:', heroEl ? readSeatIdentity(heroEl).displayName || '(unnamed)' : '(not seated)');
}

/** The 🎯 button: asks the AI how to play against this player; the answer opens in the AI window. */
function requestExploit(playerId: string): void {
  aiRequest({ type: 'EXPLOIT_REQUEST', playerId, stats: getAllStats() } as ExtMessage, true);
}

/**
 * Asks for an analysis of the decision on the table now. From the AI window's
 * button it always runs; automatically (on your turn) only while someone can
 * read it: the AI window on the table, or the side panel.
 */
function requestAnalysis(fromClick: boolean, snapshot?: GameState): void {
  const gameState = snapshot ?? snapshotGameState().gameState;
  const msg = { type: 'AI_ANALYZE_REQUEST', gameState, stats: getAllStats() } as ExtMessage;
  if (fromClick || aiListening()) aiRequest(msg, fromClick);
  else chrome.runtime.sendMessage(msg);
}

function handlePullRequest(
  sendResponse: (r: { gameState: ReturnType<typeof snapshotGameState>['gameState'] }) => void,
): void {
  const { gameState, nameToIdMap } = snapshotGameState();
  updateNameMap(nameToIdMap);
  sendResponse({ gameState });
}

// With AFK auto-fold on, hands finish every few seconds. Opening the log modal
// on every one of them hammered the page hard enough that PokerNow's own socket
// dropped and its log_v3 requests started failing — leaving the modal empty.
// The API path is far lighter (one request when a hand is waiting), but the
// throttle stays: it costs nothing, because a pull ingests *all* completed hands
// after the cursor, so a skipped trigger is recovered by the next pull instead
// of losing a hand.
const MIN_PULL_INTERVAL_MS = 6000;
/**
 * Safety net: a pull this often even when no hand end was seen. Hand ends are
 * detected from the DOM (pot and bets clearing), which can miss one — a layout
 * change, a hidden tab, a hand that ends without a showdown. With nothing new
 * a pull is a single request, so polling is cheap, and it makes the stats
 * independent of that detection.
 */
const SAFETY_POLL_MS = 20_000;
/** First pull after the page loads: catches up on hands played while away. */
const INITIAL_PULL_DELAY_MS = 1500;
let lastPullAt = 0;
let pullPending: ReturnType<typeof setTimeout> | null = null;
/** Hand ends noticed on screen so far. Proof that hands are being played. */
let handEndsSeen = 0;

async function onHandEnd(): Promise<void> {
  handEndsSeen++;
  await requestPull();
}

/** The throttled, automatic pull — hand ends and the safety poll both come through here. */
async function requestPull(): Promise<void> {
  const since = Date.now() - lastPullAt;
  if (since < MIN_PULL_INTERVAL_MS) {
    // Trailing edge: make sure the hands we are skipping get read shortly.
    if (pullPending) return;
    pullPending = setTimeout(() => {
      pullPending = null;
      autoPull();
    }, MIN_PULL_INTERVAL_MS - since);
    return;
  }
  autoPull();
}

// Pulls never overlap. They share the cursor and the request queue, and two
// reading the same hand at once would only waste requests. A manual pull can
// take a minute, so automatic ones coalesce instead of piling up behind it.
let pullChain: Promise<unknown> = Promise.resolve();
let autoPullQueued = false;

function queuePull<T>(task: () => Promise<T>): Promise<T> {
  const run = pullChain.then(task);
  pullChain = run.catch(() => undefined);
  return run;
}

/** An automatic pull; a second one requested while one is still waiting adds nothing. */
function autoPull(): void {
  if (autoPullQueued) return;
  autoPullQueued = true;
  queuePull(() => {
    // Cleared when it STARTS: a hand that ends mid-pull may be missed by it
    // and needs its own.
    autoPullQueued = false;
    return pullLog({});
  }).catch(e => console.warn('[Copilot] Log pull failed:', e));
}

/** A manual pull — runs now (after any pull in flight), bypassing the throttle. */
function runLogPull(opts: { minHands?: number }): Promise<LogPullResult> {
  return queuePull(() => pullLog(opts));
}

/** What reading the table log produced. */
interface LogRead {
  /** Completed hands, oldest first, as log lines. */
  lines: string[];
  /** Highest hand number covered; becomes the log cursor once the hands are ingested. */
  cursor: number | null;
}

/**
 * The completed hands not pulled yet — or, for a manual pull, the last
 * `minHands` completed hands — via the log API, falling back to the log modal
 * if the API is unusable.
 *
 * "Nothing new" is a normal answer between hands and is NOT a reason to fall
 * back; only a table the API shows no hand for at all is.
 */
async function readLog(minHands?: number): Promise<LogRead> {
  const gameId = getGameId();

  if (gameId) {
    try {
      const known = await getHandCursor(gameId);

      if (minHands) {
        const result = await fetchRecentHands(gameId, minHands, known, (done, total) => {
          // Only worth reporting on a manual pull of many hands.
          if (total > 5) {
            chrome.runtime.sendMessage({ type: 'LOG_PULL_PROGRESS', done, total } as ExtMessage);
          }
        });
        if (result.failed > 0) {
          console.warn(`[Copilot] ${result.failed} of ${minHands} hand logs failed to load`);
        }
        if (result.latest > 0) {
          const nums = result.handNumbers;
          console.log(
            `[Copilot] Log API: ${result.lines.length} lines from ${nums.length} hands` +
            (nums.length ? ` (#${nums[nums.length - 1]}–#${nums[0]})` : '') +
            `, table at #${result.latest}`,
          );
          return { lines: result.lines, cursor: nums[0] ?? null };
        }
      } else {
        const result = await fetchNewHands(gameId, known);
        if (result.failed > 0) {
          console.warn(`[Copilot] ${result.failed} hand log request(s) failed — retrying from there next time`);
        }
        if (result.latest > 0) {
          const hands = result.hands;
          if (hands.length > 0) {
            console.log(
              `[Copilot] Log API: ${hands.length} new hand(s) ` +
              `#${hands[0].handNumber}–#${hands[hands.length - 1].handNumber}, table at #${result.latest}`,
            );
          }
          return {
            lines: hands.flatMap(h => h.lines),
            cursor: hands.length > 0 ? hands[hands.length - 1].handNumber : null,
          };
        }
      }
      // The API knows no hand at all. On a table that has not dealt yet that is
      // simply true, and the modal would only be popped open over the table to
      // find the same nothing. It means "broken" only when a hand has visibly
      // finished on screen, or when someone asked for a pull by hand.
      if (!minHands && handEndsSeen === 0) return { lines: [], cursor: null };
      console.warn('[Copilot] Log API showed no hand at all — falling back to the modal');
    } catch (e) {
      if (e instanceof LogApiBusyError) {
        // Rate-limited, not broken: leave it for the next trigger.
        console.warn(`[Copilot] ${e.message} — will retry on the next pull`);
        return { lines: [], cursor: null };
      }
      console.warn('[Copilot] Log API failed — falling back to the modal:', e);
    }
  }

  // Fallback: the modal shows one hand per page and only pages back through its
  // own buttons, so a backfill has to walk the pagination.
  const lines = minHands
    ? await pullLogPages({
        enough: ls => extractCompletedHandBlocksFromLines(ls).length >= minHands,
        maxPages: minHands * 3,
        waitForFree: true,
      })
    : logEntriesToLines(await pullLogEntries());
  return { lines, cursor: null };
}

/**
 * Reads the table log and ingests every completed hand in it.
 *
 * `minHands` makes it a backfill of that many hands; without it every hand
 * completed since the last pull is read — usually one, and one request.
 *
 * Both go through PokerNow's own log endpoint (see logApi). Scraping the modal
 * is kept as a fallback: it survives an API shape change, at the cost of one
 * hand per page and player ids the DOM does not expose.
 */
async function pullLog(opts: { minHands?: number }): Promise<LogPullResult> {
  lastPullAt = Date.now();

  // The safety poll keeps running if the page moves on without a reload (a
  // single-page navigation to a lobby). Off a table there is no log to read, and
  // the modal fallback would go looking for a log button — or press "L" — on a
  // page that has none.
  if (!getGameId()) return { found: 0, ingested: 0 };

  detectHero();
  const { gameState, nameToIdMap } = snapshotGameState();
  updateNameMap(nameToIdMap);

  const log = await readLog(opts.minHands);
  if (log.lines.length === 0) return { found: 0, ingested: 0 };

  // Ingest every completed hand collected, not just the newest one: a hand that
  // ended while a previous pull was still open would otherwise be lost. Already
  // known hand ids are skipped inside ingestHand.
  const blocks = extractCompletedHandBlocksFromLines(log.lines);
  if (blocks.length === 0) {
    console.warn(`[Copilot] No completed hand among ${log.lines.length} log lines`);
    return { found: 0, ingested: 0 };
  }

  let opponentStats = getAllStats();
  let heroStats = getHeroStatsSnapshot();
  let ingested = 0;

  for (const lines of blocks) {
    const hand = parseHand(lines);
    if (!hand) {
      console.warn('[Copilot] Could not parse hand', lines);
      continue;
    }
    const result = ingestHand(hand);
    opponentStats = result.opponentStats;
    heroStats = result.heroStats;
    // Every hand read goes to the hand database, counted before or not: the
    // database keeps one copy per hand and merges a second read into it.
    recordHand(hand);
    if (result.ingested) {
      ingested++;
      // Only the players of THIS hand — dumping the whole cache produced a
      // console line hundreds of entries long.
      const seen = hand.players
        .map(ref => hand.identities[ref]?.displayName ?? ref)
        .map(name => Object.values(opponentStats).find(s => s.displayName === name))
        .filter((s): s is NonNullable<typeof s> => Boolean(s))
        .map(s => `${s.displayName}(${s.playerId})=n${s.handsSeen}`);
      console.log(`[Copilot] Hand #${hand.handNum} → ${seen.join(' ')}`);
    }
  }
  console.log(`[Copilot] Log pull: ${blocks.length} completed hands, ${ingested} new`);

  // The log has just told us which id goes with every name at the table, hero's
  // included — settle any of his hands that were filed with the opponents.
  detectHero();

  // Remember how far the log has been read, so the next pull starts right after
  // it. Written only now that the hands are in the stats: a crash in between
  // re-reads them (harmless, they are deduplicated) instead of skipping them.
  const gameId = getGameId();
  if (gameId && log.cursor !== null) await setHandCursor(gameId, log.cursor);

  // Repaint even when nothing was new. A manual pull that silently changes
  // nothing is indistinguishable from a broken button, and the stats may still
  // have moved through the name→id migration that runs on every ingest.
  updateOverlayStats(opponentStats, heroStats);
  void onGameUpdate(gameState);

  chrome.runtime.sendMessage({ type: 'STATS_UPDATE', stats: opponentStats } as ExtMessage);
  chrome.runtime.sendMessage({ type: 'GAME_STATE_UPDATE', gameState } as ExtMessage);
  if (heroStats) {
    chrome.runtime.sendMessage({ type: 'HERO_STATS_UPDATE', stats: heroStats } as ExtMessage);
  }
  return { found: blocks.length, ingested };
}

// Fires on every preflop→flop→turn→river (and next-hand) transition. Keeps the
// side panel's board/equity display current. Analysis is NOT triggered here —
// see onHeroTurn: a new board card is not a decision point, hero's turn is.
async function onStreetChange(): Promise<void> {
  const { gameState, nameToIdMap } = snapshotGameState();
  updateNameMap(nameToIdMap);
  // Deliberately does NOT cancel the pending AFK action or clear the highlight:
  // postflop the board cards and hero's turn land at the same time, so the
  // street-change debounce fires *inside* the grace period of a turn that has
  // only just begun. Cancelling here made AFK work preflop and nowhere else.
  chrome.runtime.sendMessage({ type: 'GAME_STATE_UPDATE', gameState } as ExtMessage);
  void onGameUpdate(gameState);
}

/** Hero no longer has to act — drop anything that was queued for that decision. */
function onTurnEnd(): void {
  cancelAfkAction();
  clearActionHighlight();
}

// Fires when `.you-player decision-current` appears, i.e. the moment the action
// bar shows up and hero has to decide. With "Auto-analyze" on this replaces the
// manual "Pull All" + "Analyze moves" clicks. The snapshot now carries the legal
// actions read off the buttons, so the model can only recommend an action that
// is actually on screen.
//
// Deliberately advisory: the recommended button gets ringed (see the
// AI_RECOMMENDATION handler) and the player clicks it. Nothing here clicks.
async function onHeroTurn(): Promise<void> {
  const { gameState, nameToIdMap } = snapshotGameState();
  updateNameMap(nameToIdMap);
  clearActionHighlight();

  // Always refresh the panel so the hand bar is current even without auto-analyze.
  chrome.runtime.sendMessage({ type: 'GAME_STATE_UPDATE', gameState } as ExtMessage);

  // A strong hand switches AFK off before AFK could fold it.
  const info = await onGameUpdate(gameState);
  // What the table shows now is what the decision was made with.
  if (info) captureDecision(gameState, info);

  const settings = await getSettings();

  // AFK takes precedence: if we are about to check/fold, an analysis would only
  // burn a request on a decision nobody is going to read.
  if (settings.afkMode !== 'off') {
    scheduleAfkAction(
      settings.afkMode,
      gameState.availableActions,
      () => { void disableAfkMode(); },
      findActionButton,
    );
    return;
  }

  if (!settings.autoAnalyze) return;

  console.log('[Copilot] Hero to act — actions:', gameState.availableActions);
  requestAnalysis(false, gameState);
}

// ── Hand chips and the strong-hand alert ─────────────────────────────────────

/** Hero's cards the alert last rang for: once per hand. */
let alertedFor = '';

/**
 * Repaints the equity and nuts chips from a snapshot, and rings the alert when
 * the hand is strong and the alert is on. Resolves once AFK is off, so a
 * caller about to auto-act can rely on the setting.
 */
async function onGameUpdate(gameState: GameState): Promise<HandInfo | null> {
  const info = updateOverlayGame(gameState);
  if (!info) return null;
  const key = info.heroCards.map(c => c.rank + c.suit).join('');
  if (key === alertedFor) return info;
  const { alertEquity, alertPairs } = prefs();
  const reason = goodHandReason(info, { equity: alertEquity, pairs: alertPairs });
  if (!reason) return info;
  const settings = await getSettings();
  if (!settings.goodHandAlert || key === alertedFor) return info;
  alertedFor = key;
  cancelAfkAction();
  const afkWasOn = settings.afkMode !== 'off';
  if (afkWasOn) await setSettings({ ...settings, afkMode: 'off' });
  alertGoodHand(info, reason, afkWasOn);
  console.log(`[Copilot] Strong hand (${reason})${afkWasOn ? ' — AFK switched off' : ''}`);
  return info;
}

/**
 * Follows the AFK setting, whoever changes it (the button by your seat, the
 * side panel, the alert): switched off, a countdown in progress stops;
 * switched on while it is your turn, it acts on this decision right away.
 */
function watchAfkSetting(): void {
  chrome.storage.onChanged.addListener((changes, area) => {
    const change = area === 'local' ? changes[STORAGE_KEYS.SETTINGS] : undefined;
    if (!change) return;
    const before = (change.oldValue as Partial<Settings> | undefined)?.afkMode ?? 'off';
    const after = (change.newValue as Partial<Settings> | undefined)?.afkMode ?? 'off';
    if (before === after) return;
    if (after === 'off') cancelAfkAction();
    else if (before === 'off' && isHeroTurn()) void onHeroTurn();
  });
}

/** Called when input arrives during the AFK grace period — you are back. */
async function disableAfkMode(): Promise<void> {
  const settings = await getSettings();
  if (settings.afkMode === 'off') return;
  await setSettings({ ...settings, afkMode: 'off' });
}

/** Resolves true once `selector` matches something, false if it never does within `timeoutMs`. */
function waitForSelector(selector: string, timeoutMs: number): Promise<boolean> {
  return new Promise(resolve => {
    if (document.querySelector(selector)) { resolve(true); return; }
    const obs = new MutationObserver(() => {
      if (document.querySelector(selector)) { obs.disconnect(); clearTimeout(timer); resolve(true); }
    });
    const timer = setTimeout(() => { obs.disconnect(); resolve(false); }, timeoutMs);
    obs.observe(document.body, { childList: true, subtree: true });
  });
}

async function waitForGameRoot(): Promise<void> {
  await waitForSelector('.game-main-container', 10000);
}

init().catch(console.error);
