import type { PlayerStats, RingSize } from '../shared/types';
import { esc, renderPlayerView, type Section } from '../ui/playerView';
import { Widget } from './widget';
import { HERO_PID, currentTableRing } from './seatHud';
import { ensureNotes, noteText, saveNote } from './notes';
import { CrewNoteBox } from '../ui/crewNoteBox';

// The player panel: one player's numbers over all seats at the top, what
// stands out about them at one table size, the split tables (by seat, in/out
// of position, showdowns) behind fold-outs, and your note on them. Opened from
// a seat badge.

export interface PanelDeps {
  statsOf: (pid: string) => PlayerStats | null;
  onExploit: (pid: string) => void;
  /** Called with the player shown, or null once the panel is closed. */
  onSelect: (pid: string | null) => void;
}

const NOTE_SAVE_DELAY_MS = 600;

let widget: Widget | null = null;
let deps: PanelDeps;
let content: HTMLElement;
let notesBox: HTMLElement;
let notesField: HTMLTextAreaElement;
let crewBox: CrewNoteBox;

let currentPid: string | null = null;
let ring: RingSize | undefined;
let lastHtml = '';
const openSections = new Set<Section>(['seat']);
let noteTimer: ReturnType<typeof setTimeout> | null = null;

export function initPlayerPanel(root: ShadowRoot, panelDeps: PanelDeps): void {
  deps = panelDeps;
  widget = new Widget(root, {
    id: 'player',
    shortTitle: 'Player',
    defaults: { x: 0.7, y: 0.08, w: 440, h: 600, collapsed: false },
    minW: 300,
    minH: 200,
    onClose: () => select(null),
  });
  widget.body.innerHTML = `
    <div class="pp-content"></div>
    <div class="pp-notes">
      <label>Your notes</label>
      <textarea spellcheck="false" placeholder="What you noticed about this player…"></textarea>
    </div>
    <div class="pp-notes pp-crew"></div>`;
  content = widget.body.querySelector('.pp-content') as HTMLElement;
  notesBox = widget.body.querySelector('.pp-notes') as HTMLElement;
  notesField = notesBox.querySelector('textarea') as HTMLTextAreaElement;
  crewBox = new CrewNoteBox(widget.body.querySelector('.pp-crew') as HTMLElement);

  widget.body.addEventListener('click', e => {
    const el = e.target as Element;
    const chip = el.closest<HTMLElement>('.ring-chip[data-ring]');
    if (chip) {
      ring = chip.dataset.ring as RingSize;
      render();
      return;
    }
    if (el.closest('[data-act="exploit"]') && currentPid) deps.onExploit(currentPid);
  });
  // `toggle` does not bubble; catch it on the way down instead.
  widget.body.addEventListener('toggle', e => {
    const details = e.target as HTMLDetailsElement;
    const sec = details.dataset?.sec as Section | undefined;
    if (!sec) return;
    if (details.open) openSections.add(sec); else openSections.delete(sec);
  }, true);

  notesField.addEventListener('input', () => {
    const pid = currentPid;
    if (!pid || pid === HERO_PID) return;
    const name = deps.statsOf(pid)?.displayName ?? '';
    if (noteTimer) clearTimeout(noteTimer);
    noteTimer = setTimeout(() => { noteTimer = null; void saveNote(pid, name, notesField.value); }, NOTE_SAVE_DELAY_MS);
  });
}

/** Shows this player, or closes the panel if it already shows them. */
export function togglePlayer(pid: string): void {
  if (!widget) return;
  if (currentPid === pid && widget.isOpen && !widget.isCollapsed) {
    widget.close();
    select(null);
    return;
  }
  select(pid);
  widget.expand();
}

/** New stats came in: repaint if the panel is up. */
export function refreshPlayerPanel(): void {
  if (widget?.isOpen && currentPid) render();
}

function select(pid: string | null): void {
  flushNote();
  if (!pid) crewBox.show(null, '');
  if (pid !== currentPid) ring = undefined;
  currentPid = pid;
  lastHtml = '';
  deps.onSelect(pid);
  if (!pid) return;
  render();
  void loadNote(pid);
  crewBox.show(pid === HERO_PID ? null : pid, deps.statsOf(pid)?.displayName ?? '');
}

async function loadNote(pid: string): Promise<void> {
  notesBox.hidden = pid === HERO_PID;
  if (pid === HERO_PID) return;
  notesField.value = '';
  await ensureNotes([pid]);
  if (currentPid === pid) notesField.value = noteText(pid);
}

/** Writes a note still waiting on its delay, before the panel switches player. */
function flushNote(): void {
  if (!noteTimer || !currentPid || currentPid === HERO_PID) return;
  clearTimeout(noteTimer);
  noteTimer = null;
  void saveNote(currentPid, deps.statsOf(currentPid)?.displayName ?? '', notesField.value);
}

function render(): void {
  if (!widget || !currentPid) return;
  const pid = currentPid;
  const isHero = pid === HERO_PID;
  const stats = deps.statsOf(pid);
  const name = isHero ? 'You' : (stats?.displayName ?? 'Player');
  widget.setTitle(`${esc(name)}${stats ? ` <small>${stats.handsSeen} hands</small>` : ''}`);

  let html = '<p class="placeholder">No hands counted for this player yet.</p>';
  if (stats) {
    const view = renderPlayerView(stats, { isHero, ring, tableRing: currentTableRing(), open: openSections, exploit: true });
    ring = view.ring;
    html = view.html;
  }
  if (html === lastHtml) return;
  lastHtml = html;
  const scroll = widget.body.scrollTop;
  content.innerHTML = html;
  widget.body.scrollTop = scroll;
}

