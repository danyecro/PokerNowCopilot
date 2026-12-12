import type { ExtMessage, ExploitRequestMessage, ReviewAsk, ReviewEvent } from '../shared/messages';
import type { GameState, PlayerStats } from '../shared/types';
import { analyzeHand, analyzeExploit, analyzeReview, cancelAnalysis } from './aiClient';
import { parseRecommendedKind } from '../content/actionReader';
import { keepHand, keepTournament, noteTableSeen } from './handKeeper';
import { handleCloud } from './cloudSync';

/** The AI windows on open tables; each content script opens one. */
const overlayPorts = new Set<chrome.runtime.Port>();
/** The table as last reported, for the 🎯 exploit read. */
let lastGameState: GameState | null = null;

chrome.runtime.onConnect.addListener(port => {
  if (port.name === 'overlay') {
    overlayPorts.add(port);
    // Requests from the table come over the port, so it is registered before
    // the request is looked at.
    port.onMessage.addListener((msg: ExtMessage) => { handleMessage(msg).catch(console.error); });
    port.onDisconnect.addListener(() => { overlayPorts.delete(port); });
  }
  if (port.name === 'review') {
    // The page closed or pressed Stop: the request is cancelled with the port.
    const stop = new AbortController();
    port.onDisconnect.addListener(() => stop.abort());
    const send = (e: ReviewEvent): void => { try { port.postMessage(e); } catch { /* page gone */ } };
    port.onMessage.addListener((ask: ReviewAsk) => {
      void analyzeReview(ask.system, ask.user, stop.signal, {
        onChunk: chunk => send({ chunk }),
        onDone: () => send({ done: true }),
        onError: error => send({ error }),
        onStatus: status => send({ status }),
      });
    });
  }
});

chrome.runtime.onMessage.addListener((msg: ExtMessage, _sender, sendResponse) => {
  if (msg.type === 'TABLE_SEEN') {
    noteTableSeen(msg.gameId, msg.referrer)
      .then(tournament => sendResponse({ tournament }))
      .catch(() => sendResponse({ tournament: null }));
    return true;
  }
  if (msg.type === 'CLOUD') {
    void handleCloud(msg.op, msg.email, msg.password, msg.force, msg.arg, msg.note).then(sendResponse);
    return true;
  }
  handleMessage(msg).catch(console.error);
  sendResponse({ ok: true });
  return true;
});

// The toolbar icon opens the settings popup (manifest `default_popup`).

async function handleMessage(msg: ExtMessage): Promise<void> {
  switch (msg.type) {
    case 'GAME_STATE_UPDATE':
      lastGameState = msg.gameState;
      break;

    case 'AI_ANALYZE_REQUEST':
      if (overlayPorts.size === 0) break; // nobody listening — don't burn API calls
      await runAnalysis(msg.gameState, msg.stats);
      break;

    case 'EXPLOIT_REQUEST': {
      const exploitMsg = msg as ExploitRequestMessage;
      const target = exploitMsg.stats[exploitMsg.playerId];
      if (!target) { broadcast({ type: 'AI_STREAM_ERROR', error: 'Player not found in stats' }); break; }
      await runExploitAnalysis(target, lastGameState, exploitMsg.stats);
      break;
    }

    case 'HAND_RECORD':
      await keepHand(msg.record);
      break;

    case 'TOURNAMENT_INFO':
      await keepTournament(msg.tournament);
      break;

    default:
      break;
  }
}

async function runAnalysis(
  gameState: GameState,
  stats: Record<string, PlayerStats>,
): Promise<void> {
  cancelAnalysis();
  broadcast({ type: 'AI_STREAM_START', label: 'Analyzing hand…' });

  // Buffered alongside the stream so the finished ACTION: line can be sent to
  // the content script, which rings the matching button for the player.
  let answer = '';

  await analyzeHand(
    gameState, stats,
    chunk  => { answer += chunk; broadcast({ type: 'AI_STREAM_CHUNK', chunk }); },
    ()     => {
      broadcast({ type: 'AI_STREAM_DONE' });
      void highlightRecommendation(answer);
    },
    error  => broadcast({ type: 'AI_STREAM_ERROR', error }),
    label  => broadcast({ type: 'AI_STREAM_START', label }),  // retry status
  );
}

/** Pulls the ACTION: line out of the answer and asks the page to ring that button. */
async function highlightRecommendation(answer: string): Promise<void> {
  const match = answer.match(/^\s*ACTION:\s*(.+)$/im);
  if (!match) return;
  const line = match[1].trim();
  const kind = parseRecommendedKind(line);
  if (!kind) return;

  const tabId = await findPokerNowTab();
  if (tabId == null) return;
  try {
    await chrome.tabs.sendMessage(tabId, { type: 'AI_RECOMMENDATION', kind, line } as ExtMessage);
    console.log(`Highlighting recommendation: ${kind} — ${line}`);
  } catch {
    // Tab navigated away or content script not injected — nothing to highlight.
  }
}

async function findPokerNowTab(): Promise<number | undefined> {
  const tabs = await chrome.tabs.query({ url: 'https://*.pokernow.com/*' });
  return tabs[0]?.id;
}

async function runExploitAnalysis(
  target: PlayerStats,
  gameState: GameState | null,
  _stats: Record<string, PlayerStats>,
): Promise<void> {
  cancelAnalysis();
  broadcast({ type: 'AI_STREAM_START', label: `🎯 Exploit: ${target.displayName}` });
  await analyzeExploit(
    target, gameState,
    chunk  => broadcast({ type: 'AI_STREAM_CHUNK', chunk }),
    ()     => broadcast({ type: 'AI_STREAM_DONE' }),
    error  => broadcast({ type: 'AI_STREAM_ERROR', error }),
    label  => broadcast({ type: 'AI_STREAM_START', label }),  // retry status
  );
}

/** The AI stream goes to every AI window on the table. */
function broadcast(msg: ExtMessage): void {
  for (const p of overlayPorts) {
    try { p.postMessage(msg); } catch { overlayPorts.delete(p); }
  }
}
