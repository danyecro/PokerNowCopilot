import type { PlayerStats, RingSize } from '../shared/types';
import { playerType, TYPE_INFO, MIN_HANDS_FOR_TYPE } from '../stats/playerType';
import { overallCells, renderStatGrid } from '../ui/statGrid';
import {
  POSITION_LEGEND, RING_LABEL, defaultRing, positionalHands, renderPostflopTables,
  renderSeatTables, renderShowdownTable, ringsWithData,
} from '../ui/positionTable';
import { Widget } from './widget';
import { HERO_PID } from './seatHud';
import { ensureNotes, noteText, saveNote } from './notes';

// The player panel: one player's numbers over all seats at the top, the split
// tables (by seat, in/out of position, showdowns) behind fold-outs below, and
// your note on them. Opened from a seat badge.

export interface PanelDeps {
  statsOf: (pid: string) => PlayerStats | null;
  onExploit: (pid: string) => void;
  /** Called with the player shown, or null once the panel is closed. */
  onSelect: (pid: string | null) => void;
}

const NOTE_SAVE_DELAY_MS = 600;

type Section = 'seat' | 'pos' | 'sd';

let widget: Widget | null = null;
let deps: PanelDeps;
let content: HTMLElement;
let notesBox: HTMLElement;
let notesField: HTMLTextAreaElement;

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
    </div>`;
  content = widget.body.querySelector('.pp-content') as HTMLElement;
  notesBox = widget.body.querySelector('.pp-notes') as HTMLElement;
  notesField = notesBox.querySelector('textarea') as HTMLTextAreaElement;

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
  if (pid !== currentPid) ring = undefined;
  currentPid = pid;
  lastHtml = '';
  deps.onSelect(pid);
  if (!pid) return;
  render();
  void loadNote(pid);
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

function esc(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

function render(): void {
  if (!widget || !currentPid) return;
  const pid = currentPid;
  const isHero = pid === HERO_PID;
  const stats = deps.statsOf(pid);
  const name = isHero ? 'You' : (stats?.displayName ?? 'Player');
  widget.setTitle(`${esc(name)}${stats ? ` <small>${stats.handsSeen} hands</small>` : ''}`);

  const html = stats ? body(stats, isHero) : '<p class="placeholder">No hands counted for this player yet.</p>';
  if (html === lastHtml) return;
  lastHtml = html;
  const scroll = widget.body.scrollTop;
  content.innerHTML = html;
  widget.body.scrollTop = scroll;
}

function body(stats: PlayerStats, isHero: boolean): string {
  const type = playerType(stats);
  const head = type
    ? `<div class="pp-type"><span class="sb-type t-${type.toLowerCase()}">${type}</span> ${esc(TYPE_INFO[type].plays)}</div>`
      + (isHero
        ? '<div class="pp-counter">This is how your numbers look to an opponent who tracks you.</div>'
        : `<div class="pp-counter">${esc(TYPE_INFO[type].counter)}</div>`)
    : `<div class="pp-type muted">${stats.handsSeen < MIN_HANDS_FOR_TYPE
      ? `Type shown from ${MIN_HANDS_FOR_TYPE} hands.`
      : 'Numbers sit between two types.'}</div>`;

  const actions = isHero ? '' : `
    <div class="pp-actions">
      <button data-act="exploit" title="Ask the AI how to exploit this player">🎯 Exploit read</button>
      <span class="muted">answer shows in the side panel for now</span>
    </div>`;

  const rings = ringsWithData(stats);
  if (!ring || !rings.some(r => r.ring === ring)) ring = defaultRing(rings);
  const bySeat = positionalHands(stats);

  let split = '';
  if (ring) {
    const chips = rings.map(r =>
      `<button class="ring-chip" data-ring="${r.ring}"${r.ring === ring ? ' data-on' : ''}>`
      + `${RING_LABEL[r.ring]} <small>${r.hands}</small></button>`).join('');
    const sd = (stats.showdowns ?? []).filter(r => r.ring === ring).length;
    split = `<div class="pp-rings">${chips}</div>`
      + fold('seat', 'By seat', renderSeatTables(stats, ring))
      + fold('pos', 'In / out of position', renderPostflopTables(stats, ring))
      + fold('sd', `Showdowns <small>${sd}</small>`, renderShowdownTable(stats, ring))
      + `<div class="pos-legend">${POSITION_LEGEND}</div>`;
  } else {
    split = '<p class="placeholder">No seat data yet: it fills in as hands finish.</p>';
  }

  return head
    + `<div class="pp-sub">All seats and table sizes · ${stats.handsSeen} hands`
    + (bySeat < stats.handsSeen ? ` · ${bySeat} split by seat` : '') + '</div>'
    + renderStatGrid(overallCells(stats))
    + actions
    + split;
}

function fold(sec: Section, title: string, inner: string): string {
  const open = openSections.has(sec) ? ' open' : '';
  const content = inner || '<p class="placeholder">Nothing counted here yet.</p>';
  return `<details data-sec="${sec}"${open}><summary>${title}</summary>${content}</details>`;
}
