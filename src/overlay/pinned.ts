import { getAnchorOffset, setAnchorOffset } from './layoutStore';

// Small chips pinned to a spot on the table: equity under your cards, the nuts
// by the board, the AFK and alert buttons beside your seat. Each follows its
// spot when the table moves or scales; drag one and the offset is kept, in
// table widths so it scales with the table.
//
// Same rule as the seat badges: positions are worked out in one pass that
// reads everything first and writes after, and only when something changed.

export interface AnchorPoint {
  x: number;
  y: number;
  /** Where the chip hangs from the point: centred under it, or starting at it. */
  align: 'center' | 'left';
}

export interface PinnedChip {
  readonly el: HTMLElement;
  /** Replaces the chip's content; does nothing when it is unchanged. */
  setContent(html: string): void;
  setShown(on: boolean): void;
}

interface Entry {
  id: string;
  el: HTMLElement;
  locate: () => AnchorPoint | null;
  shown: boolean;
  html: string;
}

const CLICK_SLOP = 4;
const entries: Entry[] = [];
let layer: HTMLElement | null = null;
let scheduled = false;
let observed: Element | null = null;

export function initPinned(root: ShadowRoot): void {
  layer = document.createElement('div');
  layer.className = 'pin-layer';
  root.appendChild(layer);
  window.addEventListener('resize', schedulePinned, { passive: true });
  window.addEventListener('scroll', schedulePinned, { passive: true, capture: true });
}

/**
 * A chip at the spot `locate` finds. With `handle`, only that part of it
 * drags (the rest may hold buttons); without, the whole chip does.
 */
export function pinChip(
  id: string, className: string, locate: () => AnchorPoint | null, handle?: string,
): PinnedChip {
  const el = document.createElement('div');
  el.className = className;
  el.hidden = true;
  layer?.appendChild(el);
  const entry: Entry = { id, el, locate, shown: false, html: '' };
  entries.push(entry);
  makeDraggable(entry, handle);
  return {
    el,
    setContent(html: string): void {
      if (html === entry.html) return;
      entry.html = html;
      el.innerHTML = html;
      schedulePinned();
    },
    setShown(on: boolean): void {
      if (on === entry.shown) return;
      entry.shown = on;
      if (!on) el.hidden = true;
      schedulePinned();
    },
  };
}

/** Union of the boxes of the given elements, ignoring empty ones. */
export function unionRect(els: Iterable<Element>): DOMRect | null {
  let l = Infinity, t = Infinity, r = -Infinity, b = -Infinity;
  for (const el of els) {
    const rect = el.getBoundingClientRect();
    if (rect.width === 0 && rect.height === 0) continue;
    l = Math.min(l, rect.left); t = Math.min(t, rect.top);
    r = Math.max(r, rect.right); b = Math.max(b, rect.bottom);
  }
  return l === Infinity ? null : new DOMRect(l, t, r - l, b - t);
}

function table(): Element | null {
  return document.querySelector('.table');
}

function tableWidth(): number {
  return table()?.getBoundingClientRect().width || window.innerWidth;
}

export function schedulePinned(): void {
  if (scheduled) return;
  scheduled = true;
  requestAnimationFrame(() => {
    scheduled = false;
    repositionPinned();
  });
}

function observeTable(): void {
  const t = table();
  if (!t || t === observed || typeof ResizeObserver === 'undefined') return;
  observed = t;
  new ResizeObserver(schedulePinned).observe(t);
}

function repositionPinned(): void {
  observeTable();
  // Read only.
  const tw = tableWidth();
  const plan = entries
    .filter(e => e.shown && !e.el.classList.contains('dragging'))
    .map(e => {
      const point = e.locate();
      // A hidden chip has no width yet; show it at the spot first, measure next pass.
      return { e, point, w: e.el.offsetWidth };
    });

  // Write only.
  let again = false;
  for (const { e, point, w } of plan) {
    if (!point) { e.el.hidden = true; continue; }
    if (e.el.hidden) { e.el.hidden = false; again = true; }
    const off = getAnchorOffset(e.id);
    const x = (point.align === 'center' ? point.x - w / 2 : point.x) + off.dx * tw;
    const y = point.y + off.dy * tw;
    e.el.style.transform = `translate(${Math.round(x)}px, ${Math.round(y)}px)`;
  }
  // A chip just unhidden had no width to centre by; place it once more now that it has.
  if (again) schedulePinned();
}

function makeDraggable(entry: Entry, handle?: string): void {
  const { el } = entry;
  el.addEventListener('pointerdown', e => {
    if (e.button !== 0) return;
    const target = e.target as Element;
    if (handle ? !target.closest(handle) : target.closest('button')) return;
    e.preventDefault();
    const startX = e.clientX, startY = e.clientY;
    const origin = /translate\((-?[\d.]+)px, (-?[\d.]+)px\)/.exec(el.style.transform);
    const ox = origin ? Number(origin[1]) : 0, oy = origin ? Number(origin[2]) : 0;
    let moved = false;
    el.setPointerCapture(e.pointerId);

    const move = (ev: PointerEvent): void => {
      const dx = ev.clientX - startX, dy = ev.clientY - startY;
      if (!moved && Math.abs(dx) + Math.abs(dy) < CLICK_SLOP) return;
      moved = true;
      el.classList.add('dragging');
      el.style.transform = `translate(${Math.round(ox + dx)}px, ${Math.round(oy + dy)}px)`;
    };
    const end = (ev: PointerEvent): void => {
      el.removeEventListener('pointermove', move);
      el.removeEventListener('pointerup', end);
      el.removeEventListener('pointercancel', end);
      el.classList.remove('dragging');
      if (!moved) return;
      const tw = tableWidth();
      const prev = getAnchorOffset(entry.id);
      setAnchorOffset(entry.id, {
        dx: prev.dx + (ev.clientX - startX) / tw,
        dy: prev.dy + (ev.clientY - startY) / tw,
      });
    };
    el.addEventListener('pointermove', move);
    el.addEventListener('pointerup', end);
    el.addEventListener('pointercancel', end);
  });
}
