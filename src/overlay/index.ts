import type { GameState, PlayerStats } from '../shared/types';
import type { HandInfo } from '../equity/handInfo';
import { overlayRoot, setOverlayVisible } from './root';
import { loadLayout, watchLayoutReset } from './layoutStore';
import { ensureNotes, watchNotes } from './notes';
import {
  HERO_PID, applyHudLook, currentTableRing, initSeatHud, lastRaise, readsOf, refreshBadges, repositionBadges,
  seatedPlayerIds, setSelectedBadge, setTableSnapshot, updateSeatHud,
} from './seatHud';
import type { OpponentSeen, RangeSeen } from '../hands/types';
import { readValue, summarizeReads } from '../stats/reads';
import { playerType } from '../stats/playerType';
import { raiseRange, topHands } from '../stats/ranges';
import { positionBucket } from '../parser/positions';
import { calcEquityVsRange } from '../equity/equityCalc';
import { initPlayerPanel, refreshPlayerPanel, togglePlayer } from './playerPanel';
import { initPinned, schedulePinned } from './pinned';
import { cardsText, initHandChips, updateHandChips } from './handChips';
import { initHeroTools, refreshHeroTools } from './heroTools';
import { initAlerts, playPing, showToast } from './alerts';
import { aiListening, aiRequest, initAiWidget } from './aiWidget';
import { resetAllWidgets } from './widget';
import { loadPrefs, onPrefsChange, prefs } from './prefs';

export { aiListening, aiRequest, prefs };

// The table overlay: seat badges, the player panel, the equity and nuts chips
// and the AFK and alert buttons. The content script hands it the stats after
// every log pull and a table snapshot whenever the hand moves on; everything
// else happens in here.

let opponents: Record<string, PlayerStats> = {};
let hero: PlayerStats | null = null;
let started = false;

export interface OverlayDeps {
  onExploit: (pid: string) => void;
  onAnalyze: () => void;
}

export async function startOverlay({ onExploit, onAnalyze }: OverlayDeps): Promise<void> {
  if (started) return;
  started = true;
  await Promise.all([loadLayout(), loadPrefs()]);
  const root = overlayRoot();
  setOverlayVisible(prefs().showOverlays);
  initSeatHud(root, pid => togglePlayer(pid), onExploit);
  initPlayerPanel(root, {
    statsOf: pid => (pid === HERO_PID ? hero : opponents[pid] ?? null),
    onExploit,
    onSelect: setSelectedBadge,
  });
  watchNotes(() => refreshBadges());
  initPinned(root);
  initAlerts(root);
  initHandChips();
  initHeroTools();
  initAiWidget(root, { onAnalyze });

  // Settings changed in the popup or the side panel: apply them at once.
  onPrefsChange((next, prev) => {
    if (next.showOverlays !== prev.showOverlays) setOverlayVisible(next.showOverlays);
    if (JSON.stringify(next.hud) !== JSON.stringify(prev.hud)) {
      applyHudLook();
      refreshBadges();
    }
  });
  // "Reset layout" in the popup: everything back to where it starts.
  watchLayoutReset(() => {
    resetAllWidgets();
    repositionBadges();
    schedulePinned();
  });
}

export function updateOverlayStats(stats: Record<string, PlayerStats>, heroStats: PlayerStats | null): void {
  if (!started) return;
  opponents = stats;
  hero = heroStats;
  updateSeatHud(stats, heroStats);
  refreshPlayerPanel();
  // Note dots for whoever just sat down; repaint once their notes are in.
  void ensureNotes(seatedPlayerIds()).then(loaded => { if (loaded) refreshBadges(); });
}

/** The hand moved on: repaint the hand chips. Returns what they worked out about hero's hand. */
export function updateOverlayGame(gs: GameState): HandInfo | null {
  if (!started) return null;
  // Seats change between pulls too: someone sits down, leaves, or is renamed.
  setTableSnapshot(gs);
  refreshHeroTools();
  return updateHandChips(gs);
}

/**
 * What the overlay knew at hero's turn, for the hand database: each opponent
 * still in with the read their badge showed, and before the flop, facing a
 * raise, the raiser's likely range and hero's equity against it.
 */
export function decisionContext(gs: GameState, info: HandInfo): { vsRange?: RangeSeen; reads: OpponentSeen[] } {
  const reads: OpponentSeen[] = [];
  for (const seat of gs.seats) {
    if (seat.isHero || seat.hasFolded) continue;
    const s = opponents[seat.playerId];
    if (!s) continue;
    const o: OpponentSeen = { id: s.playerId, name: s.displayName, n: s.handsSeen, vpip: s.vpip, pfr: s.pfr };
    const type = playerType(s);
    if (type) o.type = type;
    const top = summarizeReads(readsOf(s)).top;
    if (top) {
      o.read = `${top.title}: ${readValue(top)}`;
      o.readAdvice = top.edge;
    }
    reads.push(o);
  }

  const r = lastRaise();
  if (!info.preflop || info.toCall <= 0 || !r || r.pid === HERO_PID) return { reads };
  const s = opponents[r.pid];
  if (!s) return { reads };
  const est = raiseRange(s, r.raises, currentTableRing(), r.label ? positionBucket(r.label) : undefined);
  const hands = est ? topHands(est.share) : [];
  if (!est || !hands.length) return { reads };
  return {
    reads,
    vsRange: {
      id: s.playerId, name: s.displayName,
      kind: r.raises <= 1 ? 'Open' : r.raises === 2 ? '3-bet' : '4-bet',
      share: est.share, sample: est.sample, basis: est.basis, text: est.text,
      equity: calcEquityVsRange(info.heroCards, gs.board, hands),
    },
  };
}

/** Ping and a toast for a strong hand. */
export function alertGoodHand(info: HandInfo, reason: string, afkStopped: boolean): void {
  playPing(prefs().alertVolume);
  showToast(`<b>🔔 ${cardsText(info.heroCards)}</b> ${reason}${afkStopped ? ' · <span class="t-afk">AFK off</span>' : ''}`);
}
