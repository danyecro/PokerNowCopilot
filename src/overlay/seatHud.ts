import type { PlayerStats, RingSize } from '../shared/types';
import { SEL } from '../content/selectors';
import { readSeatIdentity } from '../content/gameStateReader';
import { MIN_HANDS_FOR_STATS } from '../shared/constants';
import { playerType, TYPE_INFO } from '../stats/playerType';
import { computeReads, readRing, readValue, summarizeReads, type StatRead } from '../stats/reads';
import { ringSize } from '../parser/positions';
import { getSeatOffset, setSeatOffset } from './layoutStore';
import { hasNote } from './notes';

// A small badge by every seat: VPIP/PFR, hands, the player's type, a marker
// when a number stands out, a dot if you have a note on them, and under it the
// one thing to do against them. Click it for the player panel, drag it out of
// the way; where you put it is kept per seat.
//
// Positioning reads every seat's geometry first and only then writes, in one
// pass, and runs only when the window, the table or the seats change. Reading
// and writing in turn for each badge, every frame, is what once starved
// PokerNow's own socket (see the history of content/overlayManager.ts).

export const HERO_PID = '__hero__';

/** Pixels a press may travel and still count as a click. */
const CLICK_SLOP = 4;
/** Default spot: centred under the seat, this many pixels up from its bottom edge. */
const BELOW_SEAT = 18;

interface Entry {
  slot: string;
  seatEl: Element;
  pid: string;
  badge: HTMLElement;
  html: string;
}

const entries = new Map<string, Entry>();   // by seat slot

let layer: HTMLElement | null = null;
let opponents: Record<string, PlayerStats> = {};
let heroStats: PlayerStats | null = null;
let selectedPid: string | null = null;
let onPick: (pid: string) => void = () => {};
let tableRing: RingSize | undefined;

/** What a badge shows besides the numbers; the popup will set these. */
export const badgeOptions = { marks: true, edge: true };

export function initSeatHud(root: ShadowRoot, pick: (pid: string) => void): void {
  onPick = pick;
  layer = document.createElement('div');
  layer.className = 'seat-layer';
  root.appendChild(layer);
  window.addEventListener('resize', scheduleReposition, { passive: true });
  window.addEventListener('scroll', scheduleReposition, { passive: true, capture: true });
}

/** Table size by the seats taken right now; undefined before the seats are drawn. */
export function currentTableRing(): RingSize | undefined {
  return tableRing;
}

/** Ids of the players seated right now, hero excluded. */
export function seatedPlayerIds(): string[] {
  return [...entries.values()].map(e => e.pid).filter(pid => pid !== HERO_PID);
}

export function updateSeatHud(stats: Record<string, PlayerStats>, hero: PlayerStats | null): void {
  opponents = stats;
  heroStats = hero;
  syncBadges();
  observeTable();
  scheduleReposition();
}

/** Marks the badge whose player the panel is showing. */
export function setSelectedBadge(pid: string | null): void {
  selectedPid = pid;
  for (const e of entries.values()) e.badge.toggleAttribute('data-selected', e.pid === pid);
}

/** Repaints the badges without new stats (a note was added or removed). */
export function refreshBadges(): void {
  syncBadges();
  scheduleReposition();
}

// ── Seats → badges ───────────────────────────────────────────────────────────

function slotOf(seatEl: Element): string | null {
  return Array.from(seatEl.classList).find(c => /^table-player-\d+$/.test(c)) ?? null;
}

function syncBadges(): void {
  if (!layer) return;
  const seen = new Set<string>();
  const seats = document.querySelectorAll<Element>(SEL.ALL_PLAYERS);
  const occupied = Array.from(seats).filter(el => readSeatIdentity(el).displayName).length;
  tableRing = occupied > 0 ? ringSize(occupied) : undefined;

  seats.forEach(seatEl => {
    const slot = slotOf(seatEl);
    if (!slot) return;
    const isHero = seatEl.classList.contains('you-player');
    const pid = isHero ? HERO_PID : readSeatIdentity(seatEl).playerId;
    if (!pid) return;
    seen.add(slot);

    let entry = entries.get(slot);
    if (!entry) {
      const badge = document.createElement('div');
      badge.className = 'seat-badge';
      layer!.appendChild(badge);
      entry = { slot, seatEl, pid, badge, html: '' };
      entries.set(slot, entry);
      dragOrPick(entry);
    }
    entry.seatEl = seatEl;
    entry.pid = pid;
    paint(entry, isHero ? heroStats : opponents[pid], isHero);
  });

  for (const [slot, entry] of entries) {
    if (!seen.has(slot)) {
      entry.badge.remove();
      entries.delete(slot);
    }
  }
}

function paint(entry: Entry, stats: PlayerStats | null | undefined, isHero: boolean): void {
  const { badge, pid } = entry;
  const name = isHero ? 'You' : (stats?.displayName ?? readSeatIdentity(entry.seatEl).displayName);
  const hands = stats?.handsSeen ?? 0;
  const type = stats ? playerType(stats) : null;
  const note = !isHero && hasNote(pid);
  const reads = stats && hands >= MIN_HANDS_FOR_STATS ? readsFor(stats) : [];
  const sum = summarizeReads(reads);

  let html: string;
  if (!stats || hands < MIN_HANDS_FOR_STATS) {
    html = `<div class="sb-row"><span class="sb-n">n ${hands}</span>${note ? '<span class="sb-note">●</span>' : ''}</div>`;
  } else {
    const vpip = Math.round(stats.vpip * 100), pfr = Math.round(stats.pfr * 100);
    let mark = '';
    if (badgeOptions.marks && sum.notable > 0) mark = `<span class="sb-mark sure">●${sum.notable > 1 ? sum.notable : ''}</span>`;
    else if (badgeOptions.marks && sum.tendency > 0) mark = '<span class="sb-mark lean">○</span>';
    html = '<div class="sb-row">' + mark
      + `<b class="sb-vp">${vpip}/${pfr}</b>`
      + (type ? `<span class="sb-type t-${type.toLowerCase()}">${type}</span>` : '')
      + `<span class="sb-n">${hands}</span>`
      + (note ? '<span class="sb-note">●</span>' : '')
      + '</div>';
    if (badgeOptions.edge && !isHero && sum.top) {
      html += `<div class="sb-edge ${sum.top.level}">${esc(sum.top.edge)}</div>`;
    }
  }
  if (html !== entry.html) {
    badge.innerHTML = html;
    entry.html = html;
  }

  badge.classList.toggle('hero', isHero);
  badge.dataset.type = type ?? '';
  badge.toggleAttribute('data-selected', pid === selectedPid);
  const typeLine = type ? ` · ${type}: ${TYPE_INFO[type].plays}` : '';
  const readLines = reads.slice(0, 3).map(r =>
    `${r.level === 'notable' ? '●' : '○'} ${r.title}: ${readValue(r)}`).join('\n');
  badge.title = `${name}${typeLine}\n${hands} hands · VPIP/PFR${note ? ' · you have a note' : ''}`
    + (readLines ? `\n${readLines}` : '')
    + '\nClick for details, drag to move.';
}

// Badges repaint on every table change (someone sits down or leaves), so the
// reads are kept until the player's hand count or the table size changes.
const readsCache = new Map<string, { key: string; reads: StatRead[] }>();

function readsFor(stats: PlayerStats): StatRead[] {
  const ring = readRing(stats, tableRing);
  if (!ring) return [];
  const key = `${stats.handsSeen}:${ring}`;
  const hit = readsCache.get(stats.playerId);
  if (hit?.key === key) return hit.reads;
  const reads = computeReads(stats, ring);
  readsCache.set(stats.playerId, { key, reads });
  return reads;
}

function esc(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

// ── Click or drag ────────────────────────────────────────────────────────────

function dragOrPick(entry: Entry): void {
  const { badge } = entry;
  badge.addEventListener('pointerdown', e => {
    if (e.button !== 0) return;
    e.preventDefault();
    const startX = e.clientX, startY = e.clientY;
    const seatRect = entry.seatEl.getBoundingClientRect();
    const origin = currentTranslate(badge);
    let moved = false;
    badge.setPointerCapture(e.pointerId);

    const move = (ev: PointerEvent): void => {
      const dx = ev.clientX - startX, dy = ev.clientY - startY;
      if (!moved && Math.abs(dx) + Math.abs(dy) < CLICK_SLOP) return;
      moved = true;
      badge.classList.add('dragging');
      badge.style.transform = `translate(${Math.round(origin.x + dx)}px, ${Math.round(origin.y + dy)}px)`;
    };
    const end = (ev: PointerEvent): void => {
      badge.removeEventListener('pointermove', move);
      badge.removeEventListener('pointerup', end);
      badge.removeEventListener('pointercancel', end);
      badge.classList.remove('dragging');
      if (!moved) { onPick(entry.pid); return; }
      if (seatRect.width > 0 && seatRect.height > 0) {
        const prev = getSeatOffset(entry.slot);
        setSeatOffset(entry.slot, {
          dx: prev.dx + (ev.clientX - startX) / seatRect.width,
          dy: prev.dy + (ev.clientY - startY) / seatRect.height,
        });
      }
    };
    badge.addEventListener('pointermove', move);
    badge.addEventListener('pointerup', end);
    badge.addEventListener('pointercancel', end);
  });
}

function currentTranslate(el: HTMLElement): { x: number; y: number } {
  const m = /translate\((-?[\d.]+)px, (-?[\d.]+)px\)/.exec(el.style.transform);
  return m ? { x: Number(m[1]), y: Number(m[2]) } : { x: 0, y: 0 };
}

// ── Positioning ──────────────────────────────────────────────────────────────

let scheduled = false;
let tableObserved: Element | null = null;

function scheduleReposition(): void {
  if (scheduled) return;
  scheduled = true;
  requestAnimationFrame(() => {
    scheduled = false;
    repositionAll();
  });
}

/** Follows the table's size once it exists; PokerNow draws the seats after the page shell. */
function observeTable(): void {
  const table = document.querySelector(SEL.SEATS);
  if (!table || table === tableObserved || typeof ResizeObserver === 'undefined') return;
  tableObserved = table;
  new ResizeObserver(scheduleReposition).observe(table);
}

function repositionAll(): void {
  // Read only.
  const layout = [...entries.values()]
    .filter(e => !e.badge.classList.contains('dragging'))
    .map(e => ({ e, rect: e.seatEl.getBoundingClientRect(), w: e.badge.offsetWidth || 70 }));

  // Write only.
  for (const { e, rect, w } of layout) {
    if (rect.width === 0 && rect.height === 0) {
      e.badge.hidden = true;
      continue;
    }
    e.badge.hidden = false;
    const off = getSeatOffset(e.slot);
    const x = rect.left + rect.width / 2 - w / 2 + off.dx * rect.width;
    const y = rect.bottom - BELOW_SEAT + off.dy * rect.height;
    e.badge.style.transform = `translate(${Math.round(x)}px, ${Math.round(y)}px)`;
  }
}
