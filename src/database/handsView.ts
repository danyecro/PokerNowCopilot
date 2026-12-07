import type { PlayerStats } from '../shared/types';
import { esc } from '../ui/playerView';

// The Hands and Tables tabs of the player database.

export interface HandsContext {
  stats: Record<string, PlayerStats>;
  hero: PlayerStats | null;
}

export async function renderHandsTab(el: HTMLElement, _ctx: HandsContext): Promise<void> {
  el.innerHTML = `<p class="lead">Hands are not kept yet: the numbers are counted from them and the hand itself is let go.
    Keeping every hand, with what you knew at each decision, comes with the next update.</p>`;
}

/** Tables the extension has read hands from, most recent first. */
export async function renderTablesTab(el: HTMLElement, cursors: Record<string, number>): Promise<void> {
  // Insertion order is recency: a table read again moves to the end.
  const games = Object.entries(cursors).reverse();
  if (games.length === 0) {
    el.innerHTML = '<p class="lead">No tables yet. Open a PokerNow table with the extension running.</p>';
    return;
  }
  el.innerHTML = `<p class="lead">Tables whose hand log has been read, most recent first.</p>
    <table class="grid"><thead><tr><th>Table</th><th>Read up to</th><th></th></tr></thead><tbody>`
    + games.map(([id, hand]) => `<tr><td><code>${esc(id)}</code></td><td class="td-num">hand #${hand}</td>`
      + `<td><a href="https://www.pokernow.com/games/${encodeURIComponent(id)}" target="_blank" rel="noopener">open</a></td></tr>`).join('')
    + '</tbody></table>';
}
