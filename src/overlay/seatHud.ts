import type { GameState, PlayerStats, RingSize, Street } from '../shared/types';
import { SEL } from '../content/selectors';
import { readSeatIdentity } from '../content/gameStateReader';
import { MIN_HANDS_FOR_STATS } from '../shared/constants';
import { playerType, TYPE_INFO } from '../stats/playerType';
import { computeReads, readRing, readValue, summarizeReads, vulnerableSpot, type StatRead } from '../stats/reads';
import { raiseRange, shownText, type ShownHand } from '../stats/ranges';
import { foldToBet } from '../ui/statGrid';
import { positionBucket, ringSize } from '../parser/positions';
import { getSeatOffset, setSeatOffset } from './layoutStore';
import { hasNote } from './notes';
import { prefs } from './prefs';
import { NO_RAISE, nextRaiseState, type RaiseState } from './raiseTracker';

// A small badge by every seat: VPIP/PFR, hands, the player's type, a marker
// when a number stands out, a dot if you have a note on them, and under it the
// one thing to do against them. What else it shows, its size and its colour
// are set in the popup: the seat where they are easiest to exploit, a 🎯 for
// an exploit read, numbers that follow the street, and after a preflop raise
// the range that raise likely holds. Click it for the player panel, drag it
// out of the way; where you put it is kept per seat.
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
let onExploit: (pid: string) => void = () => {};
let tableRing: RingSize | undefined;
/** Street of the last table snapshot; the badge numbers can follow it. */
let street: Street = 'preflop';
/** Seat number → position label (BTN, SB, …) in the hand being played. */
let seatPositions = new Map<number, string>();
let raises: RaiseState = NO_RAISE;

export function initSeatHud(root: ShadowRoot, pick: (pid: string) => void, exploit: (pid: string) => void): void {
  onPick = pick;
  onExploit = exploit;
  layer = document.createElement('div');
  layer.className = 'seat-layer';
  root.appendChild(layer);
  // The 🎯 on a badge: a click of its own, not a pick of the badge.
  layer.addEventListener('click', e => {
    const btn = (e.target as Element).closest<HTMLElement>('.sb-x');
    const pid = btn?.closest<HTMLElement>('.seat-badge')?.dataset.pid;
    if (pid) onExploit(pid);
  });
  applyHudLook();
  window.addEventListener('resize', scheduleReposition, { passive: true });
  window.addEventListener('scroll', scheduleReposition, { passive: true, capture: true });
}

/** Badge size and colour from the settings; call again when they change. */
export function applyHudLook(): void {
  if (!layer) return;
  const { scale, theme } = prefs().hud;
  layer.style.setProperty('--hs', String(Math.min(2, Math.max(0.6, scale || 1))));
  layer.dataset.theme = theme;
}

/** The hand moved on: follow the street and the preflop raises, then repaint. */
export function setTableSnapshot(gs: GameState): void {
  street = gs.street;
  seatPositions = new Map(gs.seats.filter(s => s.position).map(s => [s.seatIndex, s.position as string]));
  raises = nextRaiseState(raises, gs);
  syncBadges();
  scheduleReposition();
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

/** Puts every badge back where its seat offset says (after a layout reset). */
export function repositionBadges(): void {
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
  const opt = prefs().hud;
  const name = isHero ? 'You' : (stats?.displayName ?? readSeatIdentity(entry.seatEl).displayName);
  const hands = stats?.handsSeen ?? 0;
  const type = stats ? playerType(stats) : null;
  const note = !isHero && hasNote(pid);
  const reads = stats && hands >= MIN_HANDS_FOR_STATS ? readsFor(stats) : [];
  const sum = summarizeReads(reads);
  const spot = !isHero && opt.spot ? vulnerableSpot(reads) : null;
  const range = !isHero && stats && opt.raiseRange ? rangeFor(entry, stats) : null;
  const nums = stats && hands >= MIN_HANDS_FOR_STATS ? streetNumbers(stats, opt.streetStats ? street : 'preflop') : null;

  let html: string;
  if (!stats || !nums) {
    html = `<div class="sb-row"><span class="sb-n">n ${hands}</span>${note ? '<span class="sb-note">●</span>' : ''}</div>`;
  } else {
    let mark = '';
    if (opt.marks && sum.notable > 0) mark = `<span class="sb-mark sure">●${sum.notable > 1 ? sum.notable : ''}</span>`;
    else if (opt.marks && sum.tendency > 0) mark = '<span class="sb-mark lean">○</span>';
    html = '<div class="sb-row">' + mark
      + `<b class="sb-vp">${nums.value}</b>`
      + (nums.label ? `<span class="sb-lbl">${nums.label}</span>` : '')
      + (type && opt.type ? `<span class="sb-type t-${type.toLowerCase()}">${type}</span>` : '')
      + (spot ? `<span class="sb-spot ${spot.read.level}">${esc(spot.where)}</span>` : '')
      + `<span class="sb-n">${hands}</span>`
      + (note ? '<span class="sb-note">●</span>' : '')
      + (!isHero && opt.exploit ? '<button class="sb-x" title="Exploit read: the AI says how to play against them">🎯</button>' : '')
      + '</div>';
    if (opt.edge && !isHero && sum.top) {
      html += `<div class="sb-edge ${sum.top.level}">${esc(sum.top.edge)}</div>`;
    }
  }
  if (range) {
    html += `<div class="sb-range"><b>${range.kind} ≈${Math.round(range.share * 100)}%</b> ${esc(range.text)}</div>`;
  }
  if (html !== entry.html) {
    badge.innerHTML = html;
    entry.html = html;
  }

  badge.classList.toggle('hero', isHero);
  badge.dataset.type = type ?? '';
  badge.dataset.pid = pid;
  badge.toggleAttribute('data-selected', pid === selectedPid);
  const typeLine = type ? ` · ${type}: ${TYPE_INFO[type].plays}` : '';
  const readLines = reads.slice(0, 3).map(r =>
    `${r.level === 'notable' ? '●' : '○'} ${r.title}: ${readValue(r)}`).join('\n');
  const spotLine = spot
    ? `\nEasiest to exploit: ${spot.where} (${spot.read.title}, ${readValue(spot.read)}) → ${spot.read.edge}` : '';
  const rangeLine = range
    ? `\n${range.kind} range ≈ ${Math.round(range.share * 100)}% of hands, from how often they ${range.basis} `
      + `(${range.sample} chances): ${range.text}. A guess from their frequency`
      + (range.shown.length ? `, checked against ${shownText(range.shown)}.` : ', no cards of theirs seen after this raise yet.') : '';
  badge.title = `${name}${typeLine}\n${hands} hands · ${nums?.tip ?? 'VPIP/PFR'}${note ? ' · you have a note' : ''}`
    + (readLines ? `\n${readLines}` : '') + spotLine + rangeLine
    + '\nClick for details, drag to move.';
}

interface StreetNumbers { value: string; label: string; tip: string }

const pctOf = (num: number, den: number): string => (den > 0 ? String(Math.round((num / den) * 100)) : '–');

/**
 * The two numbers that matter on this street: before the flop how loose and
 * how aggressive (VPIP/PFR), on the flop how often they c-bet and fold to one,
 * on the turn and river how often they fold to a bet and how aggressive they are.
 */
function streetNumbers(stats: PlayerStats, s: Street): StreetNumbers {
  const c = stats.counters;
  if (s === 'flop') {
    return {
      value: `${pctOf(c.cbetMade ?? 0, c.cbetMadeOpp ?? 0)}/${pctOf(c.cbetFold, c.cbetOpp)}`,
      label: 'CB/FCB',
      tip: `c-bet ${c.cbetMade ?? 0}/${c.cbetMadeOpp ?? 0} · folds to a c-bet ${c.cbetFold}/${c.cbetOpp}`,
    };
  }
  if (s === 'turn' || s === 'river' || s === 'showdown') {
    const ftb = foldToBet(stats);
    const aggr = c.bets + c.raises;
    return {
      value: `${pctOf(ftb.num, ftb.den)}/${pctOf(aggr, aggr + c.calls)}`,
      label: 'FvB/AGG',
      tip: `folds to a bet ${ftb.num}/${ftb.den} · bets or raises ${aggr} of ${aggr + c.calls} times they put chips in`,
    };
  }
  return {
    value: `${Math.round(stats.vpip * 100)}/${Math.round(stats.pfr * 100)}`,
    label: prefs().hud.streetStats ? 'VPIP/PFR' : '',
    tip: 'VPIP/PFR',
  };
}

interface RangeLine { kind: string; share: number; sample: number; basis: string; text: string; shown: ShownHand[] }

/** The range behind this seat's raise, when it made the last raise before the flop. */
function rangeFor(entry: Entry, stats: PlayerStats): RangeLine | null {
  const r = raises.raise;
  if (!r || entry.slot !== `table-player-${r.seat}`) return null;
  const label = seatPositions.get(r.seat);
  const est = raiseRange(stats, r.raises, tableRing, label ? positionBucket(label) : undefined);
  if (!est) return null;
  const kind = r.raises <= 1 ? 'Open' : r.raises === 2 ? '3-bet' : '4-bet';
  return { kind, ...est };
}

/** The last preflop raise on the table now: who made it, from where, and the how-manyth raise it was. */
export function lastRaise(): { pid: string; seat: number; raises: number; label?: string } | null {
  const r = raises.raise;
  if (!r) return null;
  const entry = entries.get(`table-player-${r.seat}`);
  if (!entry) return null;
  return { pid: entry.pid, seat: r.seat, raises: r.raises, label: seatPositions.get(r.seat) };
}

/** A player's reads at this table, as the badges show them. */
export function readsOf(stats: PlayerStats): StatRead[] {
  return readsFor(stats);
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
    if ((e.target as Element).closest('.sb-x')) return;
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
