import { STORAGE_KEYS } from '../shared/constants';

// Where the user has put things on the table, kept across page loads.
//
// Windows are stored by the fraction of the viewport their top-left corner sits
// at, so they stay in the same place on a smaller or larger window; their size
// is kept in pixels. Seat badges are stored per seat slot (PokerNow's
// `table-player-N`) as an offset from their default spot, in seat widths and
// heights, so they follow the table when it scales. Chips pinned to a spot on
// the table (equity under your cards, the nuts by the board, the AFK buttons)
// are stored per chip as an offset in table widths, for the same reason.

export interface WidgetLayout {
  /** Left edge as a fraction of the viewport width. */
  x: number;
  /** Top edge as a fraction of the viewport height. */
  y: number;
  w: number;
  h: number;
  collapsed: boolean;
}

export interface SeatOffset { dx: number; dy: number }

interface Layout {
  widgets: Record<string, WidgetLayout>;
  seats: Record<string, SeatOffset>;
  anchors: Record<string, SeatOffset>;
}

const SAVE_DELAY_MS = 400;

let layout: Layout = { widgets: {}, seats: {}, anchors: {} };
let saveTimer: ReturnType<typeof setTimeout> | null = null;

function isFiniteNumber(v: unknown): v is number {
  return typeof v === 'number' && Number.isFinite(v);
}

export async function loadLayout(): Promise<void> {
  const stored = (await chrome.storage.local.get(STORAGE_KEYS.LAYOUT))[STORAGE_KEYS.LAYOUT] as Partial<Layout> | undefined;
  layout = { widgets: {}, seats: {}, anchors: {} };
  for (const [id, w] of Object.entries(stored?.widgets ?? {})) {
    if (w && isFiniteNumber(w.x) && isFiniteNumber(w.y) && isFiniteNumber(w.w) && isFiniteNumber(w.h)) {
      layout.widgets[id] = { x: w.x, y: w.y, w: w.w, h: w.h, collapsed: Boolean(w.collapsed) };
    }
  }
  for (const [slot, o] of Object.entries(stored?.seats ?? {})) {
    if (o && isFiniteNumber(o.dx) && isFiniteNumber(o.dy)) layout.seats[slot] = { dx: o.dx, dy: o.dy };
  }
  for (const [id, o] of Object.entries(stored?.anchors ?? {})) {
    if (o && isFiniteNumber(o.dx) && isFiniteNumber(o.dy)) layout.anchors[id] = { dx: o.dx, dy: o.dy };
  }
}

function scheduleSave(): void {
  if (saveTimer) clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    saveTimer = null;
    void chrome.storage.local.set({ [STORAGE_KEYS.LAYOUT]: layout });
  }, SAVE_DELAY_MS);
}

export function getWidgetLayout(id: string): WidgetLayout | undefined {
  const w = layout.widgets[id];
  return w ? { ...w } : undefined;
}

export function setWidgetLayout(id: string, w: WidgetLayout): void {
  layout.widgets[id] = { ...w };
  scheduleSave();
}

export function getSeatOffset(slot: string): SeatOffset {
  return layout.seats[slot] ?? { dx: 0, dy: 0 };
}

export function setSeatOffset(slot: string, offset: SeatOffset): void {
  layout.seats[slot] = { dx: offset.dx, dy: offset.dy };
  scheduleSave();
}

export function getAnchorOffset(id: string): SeatOffset {
  return layout.anchors[id] ?? { dx: 0, dy: 0 };
}

export function setAnchorOffset(id: string, offset: SeatOffset): void {
  layout.anchors[id] = { dx: offset.dx, dy: offset.dy };
  scheduleSave();
}

/**
 * Calls `onReset` when the stored layout is removed (the popup's "Reset
 * layout"), after dropping everything held in memory, so nothing writes the
 * old places back.
 */
export function watchLayoutReset(onReset: () => void): void {
  chrome.storage.onChanged.addListener((changes, area) => {
    const change = area === 'local' ? changes[STORAGE_KEYS.LAYOUT] : undefined;
    if (!change || change.newValue !== undefined) return;
    if (saveTimer) { clearTimeout(saveTimer); saveTimer = null; }
    layout = { widgets: {}, seats: {}, anchors: {} };
    onReset();
  });
}
