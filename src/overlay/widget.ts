import { getWidgetLayout, setWidgetLayout, type WidgetLayout } from './layoutStore';

// A window on the table: drag it by its header, resize it from the bottom-right
// corner, collapse it to a small "+" button that opens it again at the size it
// had, or close it. Where it was and how big it was are remembered.
//
// Moving only writes this element's transform; nothing here reads the page's
// layout while a pointer moves.

export interface WidgetOptions {
  id: string;
  /** Text for the collapsed button. */
  shortTitle: string;
  /** Initial place (viewport fractions) and size (px) until the user moves it. */
  defaults: WidgetLayout;
  minW?: number;
  minH?: number;
  /** False for a window that only collapses: its button is how it is reached. */
  closable?: boolean;
  onClose?: () => void;
}

/** Pixels a press may travel and still count as a click rather than a drag. */
const CLICK_SLOP = 4;
/** Header pixels kept on screen when a window is pushed against an edge. */
const KEEP_VISIBLE = 40;

const all: Widget[] = [];

/** Every window back to its first place and size (after a layout reset). */
export function resetAllWidgets(): void {
  for (const w of all) w.resetLayout();
}

export class Widget {
  readonly el: HTMLElement;
  readonly body: HTMLElement;
  private readonly titleEl: HTMLElement;
  private readonly pill: HTMLButtonElement;
  private readonly opts: WidgetOptions;
  private layout: WidgetLayout;
  private shown = false;

  constructor(parent: ShadowRoot | HTMLElement, opts: WidgetOptions) {
    this.opts = opts;
    this.layout = getWidgetLayout(opts.id) ?? { ...opts.defaults };

    this.el = document.createElement('div');
    this.el.className = 'cw';
    this.el.dataset.id = opts.id;
    this.el.hidden = true;
    this.el.innerHTML = `
      <div class="cw-head">
        <span class="cw-title"></span>
        <span class="cw-actions">
          <button class="cw-min" title="Collapse">–</button>
          <button class="cw-close" title="Close">×</button>
        </span>
      </div>
      <div class="cw-body"></div>
      <div class="cw-grip" title="Drag to resize"></div>`;
    this.titleEl = this.el.querySelector('.cw-title') as HTMLElement;
    this.body = this.el.querySelector('.cw-body') as HTMLElement;

    this.pill = document.createElement('button');
    this.pill.className = 'cw-pill';
    this.pill.hidden = true;
    this.pill.title = `Open ${opts.shortTitle} (drag to move)`;
    this.pill.textContent = `+ ${opts.shortTitle}`;

    parent.appendChild(this.el);
    parent.appendChild(this.pill);

    (this.el.querySelector('.cw-min') as HTMLElement).addEventListener('click', () => this.setCollapsed(true));
    if (opts.closable === false) (this.el.querySelector('.cw-close') as HTMLElement).hidden = true;
    (this.el.querySelector('.cw-close') as HTMLElement).addEventListener('click', () => {
      this.close();
      this.opts.onClose?.();
    });

    this.dragToMove(this.el.querySelector('.cw-head') as HTMLElement);
    this.dragToMove(this.pill, () => this.setCollapsed(false));
    this.dragToResize(this.el.querySelector('.cw-grip') as HTMLElement);

    window.addEventListener('resize', () => { if (this.shown) this.place(); }, { passive: true });
    all.push(this);
  }

  /** Back to the defaults it was made with; not saved until it is moved again. */
  resetLayout(): void {
    this.layout = { ...this.opts.defaults };
    this.render();
  }

  setTitle(html: string): void {
    if (this.titleEl.innerHTML !== html) this.titleEl.innerHTML = html;
  }

  get isOpen(): boolean { return this.shown; }
  get isCollapsed(): boolean { return this.layout.collapsed; }

  open(): void {
    this.shown = true;
    this.render();
  }

  close(): void {
    this.shown = false;
    this.render();
  }

  /** Opens it from the collapsed button as well. */
  expand(): void {
    this.shown = true;
    if (this.layout.collapsed) this.setCollapsed(false);
    else this.render();
  }

  private setCollapsed(collapsed: boolean): void {
    this.layout.collapsed = collapsed;
    this.save();
    this.render();
  }

  private render(): void {
    this.el.hidden = !this.shown || this.layout.collapsed;
    this.pill.hidden = !this.shown || !this.layout.collapsed;
    if (this.shown) this.place();
  }

  /** Puts the window (or its button) where the layout says, kept on screen; returns where that was. */
  private place(): { x: number; y: number } {
    const vw = window.innerWidth, vh = window.innerHeight;
    const minW = this.opts.minW ?? 220, minH = this.opts.minH ?? 120;
    const w = Math.max(minW, Math.min(this.layout.w, vw - 8));
    const h = Math.max(minH, Math.min(this.layout.h, vh - 8));
    let x = this.layout.x * vw, y = this.layout.y * vh;
    x = Math.min(Math.max(x, KEEP_VISIBLE - w), vw - KEEP_VISIBLE);
    y = Math.min(Math.max(y, 0), vh - KEEP_VISIBLE);

    x = Math.round(x); y = Math.round(y);

    const target = this.layout.collapsed ? this.pill : this.el;
    target.style.transform = `translate(${x}px, ${y}px)`;
    if (!this.layout.collapsed) {
      this.el.style.width = `${Math.round(w)}px`;
      this.el.style.height = `${Math.round(h)}px`;
    }
    return { x, y };
  }

  private save(): void {
    setWidgetLayout(this.opts.id, this.layout);
  }

  /**
   * Dragging `handle` moves the window. A press that does not travel counts as
   * a click and calls `onClick`. Presses on the window's own buttons and fields
   * are left alone.
   */
  private dragToMove(handle: HTMLElement, onClick?: () => void): void {
    handle.addEventListener('pointerdown', e => {
      if (e.button !== 0) return;
      if (handle !== this.pill && (e.target as Element).closest('button, input, textarea, select, a')) return;
      e.preventDefault();
      const startX = e.clientX, startY = e.clientY;
      const vw = window.innerWidth, vh = window.innerHeight;
      const origX = this.layout.x * vw, origY = this.layout.y * vh;
      let moved = false;
      handle.setPointerCapture(e.pointerId);

      const move = (ev: PointerEvent): void => {
        const dx = ev.clientX - startX, dy = ev.clientY - startY;
        if (!moved && Math.abs(dx) + Math.abs(dy) < CLICK_SLOP) return;
        moved = true;
        this.layout.x = (origX + dx) / vw;
        this.layout.y = (origY + dy) / vh;
        this.place();
      };
      const end = (): void => {
        handle.removeEventListener('pointermove', move);
        handle.removeEventListener('pointerup', end);
        handle.removeEventListener('pointercancel', end);
        if (moved) {
          // Store where it actually ended up after being kept on screen.
          const at = this.place();
          this.layout.x = at.x / vw;
          this.layout.y = at.y / vh;
          this.save();
        } else {
          onClick?.();
        }
      };
      handle.addEventListener('pointermove', move);
      handle.addEventListener('pointerup', end);
      handle.addEventListener('pointercancel', end);
    });
  }

  private dragToResize(grip: HTMLElement): void {
    grip.addEventListener('pointerdown', e => {
      if (e.button !== 0) return;
      e.preventDefault();
      const startX = e.clientX, startY = e.clientY;
      const origW = this.el.offsetWidth, origH = this.el.offsetHeight;
      grip.setPointerCapture(e.pointerId);

      const move = (ev: PointerEvent): void => {
        this.layout.w = Math.max(this.opts.minW ?? 220, origW + ev.clientX - startX);
        this.layout.h = Math.max(this.opts.minH ?? 120, origH + ev.clientY - startY);
        this.place();
      };
      const end = (): void => {
        grip.removeEventListener('pointermove', move);
        grip.removeEventListener('pointerup', end);
        grip.removeEventListener('pointercancel', end);
        this.save();
      };
      grip.addEventListener('pointermove', move);
      grip.addEventListener('pointerup', end);
      grip.addEventListener('pointercancel', end);
    });
  }
}
