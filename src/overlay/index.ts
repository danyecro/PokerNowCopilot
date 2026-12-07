import type { PlayerStats } from '../shared/types';
import { overlayRoot } from './root';
import { loadLayout } from './layoutStore';
import { ensureNotes, watchNotes } from './notes';
import { HERO_PID, initSeatHud, refreshBadges, seatedPlayerIds, setSelectedBadge, updateSeatHud } from './seatHud';
import { initPlayerPanel, refreshPlayerPanel, togglePlayer } from './playerPanel';

// The table overlay: seat badges and the player panel. The content script
// hands it the stats after every log pull; everything else happens in here.

let opponents: Record<string, PlayerStats> = {};
let hero: PlayerStats | null = null;
let started = false;

export async function startOverlay(onExploit: (pid: string) => void): Promise<void> {
  if (started) return;
  started = true;
  await loadLayout();
  const root = overlayRoot();
  initSeatHud(root, pid => togglePlayer(pid));
  initPlayerPanel(root, {
    statsOf: pid => (pid === HERO_PID ? hero : opponents[pid] ?? null),
    onExploit,
    onSelect: setSelectedBadge,
  });
  watchNotes(() => refreshBadges());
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
