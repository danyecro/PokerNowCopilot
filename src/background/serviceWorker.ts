import type { ExtMessage, ExploitRequestMessage } from '../shared/messages';
import type { GameState, PlayerStats } from '../shared/types';
import { analyzeHand, analyzeExploit, cancelAnalysis } from './aiClient';
import { parseRecommendedKind } from '../content/actionReader';
import { keepHand, keepTournament, noteTableSeen } from './handKeeper';

let sidePanelPort: chrome.runtime.Port | null = null;
/** The AI windows on open tables; each content script opens one. */
const overlayPorts = new Set<chrome.runtime.Port>();
let lastGameState: GameState | null = null;

chrome.runtime.onConnect.addListener(port => {
  if (port.name === 'sidepanel') {
    sidePanelPort = port;
    port.onDisconnect.addListener(() => { sidePanelPort = null; });
  } else if (port.name === 'overlay') {
    overlayPorts.add(port);
    // Requests from the table come over the port, so it is registered before
    // the request is looked at.
    port.onMessage.addListener((msg: ExtMessage) => { handleMessage(msg).catch(console.error); });
    port.onDisconnect.addListener(() => { overlayPorts.delete(port); });
  }
});

chrome.runtime.onMessage.addListener((msg: ExtMessage, _sender, sendResponse) => {
  if (msg.type === 'TABLE_SEEN') {
    noteTableSeen(msg.gameId, msg.referrer)
      .then(tournament => sendResponse({ tournament }))
      .catch(() => sendResponse({ tournament: null }));
    return true;
  }
  handleMessage(msg).catch(console.error);
  sendResponse({ ok: true });
  return true;
});

// The toolbar icon opens the settings popup (manifest `default_popup`); the
// side panel opens from its "Side panel" button.

async function handleMessage(msg: ExtMessage): Promise<void> {
  switch (msg.type) {
    case 'HAND_COMPLETE':
      lastGameState = msg.gameState;
      sendToSidePanel({ type: 'GAME_STATE_UPDATE', gameState: msg.gameState });
      break;

    case 'STATS_UPDATE':
    case 'GAME_STATE_UPDATE':
    case 'HERO_STATS_UPDATE':
    case 'LOG_PULL_PROGRESS':
      sendToSidePanel(msg);
      break;

    case 'AI_ANALYZE_REQUEST':
      if (!sidePanelPort && overlayPorts.size === 0) break; // nobody listening — don't burn API calls
      await runAnalysis(msg.gameState, msg.stats);
      break;

    case 'EXPLOIT_REQUEST': {
      const exploitMsg = msg as ExploitRequestMessage;
      const target = exploitMsg.stats[exploitMsg.playerId];
      if (!target) { broadcast({ type: 'AI_STREAM_ERROR', error: 'Player not found in stats' }); break; }
      await runExploitAnalysis(target, lastGameState, exploitMsg.stats);
      break;
    }

    case 'PULL_REQUEST': {
      // Forward to the active PokerNow tab's content script
      const tabs = await chrome.tabs.query({ active: true, currentWindow: true });
      const tabId = tabs.find(t => t.url?.includes('pokernow.com'))?.id
        ?? tabs[0]?.id;
      if (!tabId) {
        sendToSidePanel({ type: 'AI_STREAM_ERROR', error: 'No active PokerNow tab found' });
        return;
      }
      try {
        const response = await chrome.tabs.sendMessage(tabId, msg) as { gameState: GameState };
        if (response?.gameState) {
          sendToSidePanel({ type: 'PULL_RESPONSE', gameState: response.gameState });
        }
      } catch (e) {
        sendToSidePanel({
          type: 'AI_STREAM_ERROR',
          error: `Pull failed: ${e instanceof Error ? e.message : String(e)}`,
        });
      }
      break;
    }

    case 'LOG_PULL_REQUEST': {
      // Fire and forget: the content script acknowledges immediately and posts
      // LOG_PULL_PROGRESS / LOG_PULL_RESULT on its own as the pull runs, so a
      // long pull cannot be lost to this worker being suspended mid-await.
      const tabId = await findPokerNowTab();
      if (tabId == null) {
        sendToSidePanel({ type: 'AI_STREAM_ERROR', error: 'No PokerNow tab found' });
        return;
      }
      try {
        await chrome.tabs.sendMessage(tabId, msg);
      } catch (e) {
        sendToSidePanel({
          type: 'AI_STREAM_ERROR',
          error: `Log pull failed: ${e instanceof Error ? e.message : String(e)}`,
        });
      }
      break;
    }

    case 'LOG_PULL_RESULT':
      sendToSidePanel(msg);
      break;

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

/** The AI stream goes to the side panel and to every AI window on the table. */
function broadcast(msg: ExtMessage): void {
  sendToSidePanel(msg);
  for (const p of overlayPorts) {
    try { p.postMessage(msg); } catch { overlayPorts.delete(p); }
  }
}

function sendToSidePanel(msg: ExtMessage): void {
  if (sidePanelPort) {
    try { sidePanelPort.postMessage(msg); } catch { sidePanelPort = null; }
  }
}
