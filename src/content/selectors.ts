// Verified against live pokernow.club DOM (May 2026)

export const SEL = {
  // ── Root ─────────────────────────────────────────────────
  GAME_ROOT: '.game-main-container.two-color',

  // ── Pot & Blinds ─────────────────────────────────────────
  POT_VALUE: '.table-pot-size .normal-value',
  BLIND_VALUES: '.blind-value .normal-value', // [0]=SB, [1]=BB

  // ── Board ────────────────────────────────────────────────
  BOARD: '.table-cards',
  BOARD_CARDS: '.table-cards .card-container.flipped',
  CARD_VALUE: 'span.value',              // within .card-container
  CARD_SUIT: 'span.suit:not(.sub-suit)', // within .card-container

  // ── Dealer ───────────────────────────────────────────────
  // extract seat number via /dealer-position-(\d+)/ from className
  DEALER_BUTTON: '.dealer-button-ctn',

  // ── Seats ────────────────────────────────────────────────
  SEATS: '.seats',
  ALL_PLAYERS: '.table-player',
  HERO: '.table-player.you-player',

  // ── Per-seat elements ────────────────────────────────────
  // href="/players/{stableId}" — use as cross-session key. PokerNow dropped this
  // link from the seats (checked on a live table, Dec 2026); the id now only
  // appears in the log and on chat authors. Older tables may still have it.
  PLAYER_NAME_LINK: '.table-player-name a',
  // The visible name, present with or without the link.
  PLAYER_NAME_TEXT: '.table-player-name .table-player-name-text',
  PLAYER_STACK: '.table-player-stack .normal-value',
  // only in DOM when player has active bet > 0
  PLAYER_BET: '.table-player-bet-value .normal-value',
  PLAYER_STATUS: 'p.table-player-status-icon',
  PLAYER_WIN_COUNT: '.win-count.signal.numbers-signal',

  // ── Cards ────────────────────────────────────────────────
  HERO_CARDS: '.you-player .table-player-cards .card-container',
  OPPONENT_CARDS: '.table-player:not(.you-player) .table-player-cards .card-container',

  // ── Log modal (NOT in DOM when closed — must be opened programmatically) ─
  LOG_OPEN_BUTTON: '.log-button-container .show-log-button',
  LOG_MODAL: '.modal.log-modal',
  LOG_ENTRIES: '.log-modal-entries',
  LOG_ENTRY: '.log-modal-entries .entry-ctn',
  LOG_ENTRY_CONTENT: 'p.content',
  LOG_CLOSE_BUTTON: '.modal-button-close',
  // The log shows ONE hand per page. Paging is the only way back in history —
  // the entry list itself does not scroll into older hands.
  // Labels: "« Hand #304" (newer) and "Hand #302 »" (older).
  LOG_PAGINATION_BUTTON: '.log-modal-controls .pagination-button',

  // ── Hero action buttons ──────────────────────────────────
  // The whole .action-buttons block only exists while it is hero's turn; the
  // buttons carry the legal actions and their sizings ("Call 20").
  HERO_DECISION: '.table-player.you-player.decision-current',
  ACTION_BUTTONS: '.action-buttons',
  ACTION_BUTTON: '.action-buttons button.action-button',
  ACTION_SIGNAL: '.action-buttons .action-signal',

  // ── Player notes popover (opens on seat click) ────────────
  NOTES_POPOVER: '.player-controls-popover',
  NOTES_TEXTAREA: '.player-notes textarea',
  NOTE_COLOR_BUTTONS: '.player-note-colors .player-note-color',
} as const;

// Dynamic classes on .table-player:
//   .fold             — player folded this hand
//   .decision-current — player must act now
//   .offline          — player disconnected
//   .layer-priority   — popover open on this seat
//
// Card suit classes on .card-container: .card-h .card-d .card-c .card-s
// Card rank class: .card-s-{rank}  (A K Q J T 2-9)

/** True on a live game page. Everything else is a diagnostic, see reportMissingSelectors. */
export function healthCheck(): boolean {
  const gameRoot = document.querySelector(SEL.GAME_ROOT);
  if (!gameRoot) {
    console.warn('[PokerNow Copilot] GAME_ROOT not found — not on a live game page');
    return false;
  }
  return true;
}

/**
 * Names the selectors that find nothing on the current page. Never a reason to
 * stop: the log pull needs only the URL, and several of these (the pot, the log
 * button) legitimately do not exist between hands or for a spectator. Failing
 * init over them once silently disabled the whole extension on such tables.
 */
export function reportMissingSelectors(): string[] {
  const checks: [string, string][] = [
    ['SEATS', SEL.SEATS],
    ['POT_VALUE', SEL.POT_VALUE],
    ['PLAYER_NAME_TEXT', SEL.PLAYER_NAME_TEXT],
  ];
  const missing = checks.filter(([, selector]) => !document.querySelector(selector)).map(([name]) => name);
  if (missing.length > 0) {
    console.warn(`[PokerNow Copilot] Not on the page (yet): ${missing.join(', ')}`);
  }
  return missing;
}
