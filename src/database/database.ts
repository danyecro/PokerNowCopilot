import type { PlayerNote, PlayerStats, RingSize } from '../shared/types';
import type { ExtMessage } from '../shared/messages';
import { SEEN_HAND_IDS_LIMIT, STORAGE_KEYS } from '../shared/constants';
import { normalizeStats } from '../stats/metrics';
import { playerType, TYPE_INFO, type PlayerType } from '../stats/playerType';
import { computeReads, dominantRing, handsByRing, markCell, readRing, summarizeReads } from '../stats/reads';
import { openingRange } from '../stats/ranges';
import { STAT_MEANING, TYPICAL } from '../stats/typicalRanges';
import { foldToBet } from '../ui/statGrid';
import { esc, renderPlayerView, type Section } from '../ui/playerView';
import { getTags, newTagId, normalizeTags, saveTags, type Tag, type TagStore } from '../shared/tags';
import overlayCss from '../overlay/overlay.css?raw';
import {
  closeHandDrawer, handDataForBackup, keptHands, refreshHandData, renderHandsTab, renderTablesTab, storedHandCount,
} from './handsView';
import { clearHandDb, importHands, putTables, putTournaments, allTables, allTournaments } from '../hands/handDb';
import { mergeTournament } from '../hands/tournament';
import type { HandRecord, TableRecord, TournamentRecord } from '../hands/types';
import { cloudRestored, initCloudCard } from './cloudCard';
import { initSettings } from './settingsTab';
import { renderMyGame } from './myGame';
import { CrewNoteBox } from '../ui/crewNoteBox';
import { allCrewNotes, inCrew, watchCrewNotes } from '../shared/crewNotes';

// The player database, in its own tab: every player the extension has
// counted, searchable, filterable by tag, type, sample, table size and when
// they were last seen, sortable by any number; a player's details with the
// same view as the table's player panel, tags and notes; backup and import;
// and an explanation of the numbers. Reads chrome.storage directly and follows
// it live while tables are open.

const HERO_KEY = '__hero__';
const NOTE_SAVE_DELAY_MS = 600;
const LIVE_REFRESH_MS = 1500;
const DAY_MS = 86_400_000;

interface Row {
  pid: string;
  isHero: boolean;
  s: PlayerStats;
  name: string;
  /** Other names this id was seen under. */
  aliases: string[];
  type: PlayerType | null;
  /** The table size that holds almost all their hands: the numbers are coloured against its norms. */
  gridRing?: RingSize;
  rings: Partial<Record<RingSize, number>>;
  notable: number;
  tendency: number;
  tags: string[];
  note: string;
  crewNote: string;
  crewTags: string[];
}

// ── State ────────────────────────────────────────────────────────────────────

let stats: Record<string, PlayerStats> = {};
let hero: PlayerStats | null = null;
let notes: Record<string, PlayerNote> = {};
let tags: TagStore = normalizeTags(undefined);
let nameMap: Record<string, string> = {};
let cursors: Record<string, number> = {};
let rows: Row[] = [];

type ColSet = 'overview' | 'preflop' | 'postflop' | 'showdown';
const view = {
  search: '',
  /** '' = all, '__none' = players without a tag, else a tag id. */
  tag: '',
  type: '',
  minHands: 0,
  seenDays: 0,
  ring: '' as '' | RingSize,
  marks: '' as '' | 'sure' | 'any',
  withNote: false,
  /** '' = all, '__note' = has a crew note or crew tags, else a crew tag. */
  crew: '',
  cols: 'overview' as ColSet,
  sortKey: 'hands',
  sortDir: -1 as 1 | -1,
};

const $ = <T extends HTMLElement>(id: string): T => document.getElementById(id) as T;

// ── Loading ──────────────────────────────────────────────────────────────────

async function loadAll(): Promise<void> {
  const all = await chrome.storage.local.get(null);
  const rawStats = (all[STORAGE_KEYS.ALL_PLAYER_STATS] ?? {}) as Record<string, PlayerStats>;
  stats = Object.fromEntries(Object.entries(rawStats).map(([id, s]) => [id, normalizeStats(s)]));
  const rawHero = all[STORAGE_KEYS.HERO_STATS] as PlayerStats | undefined;
  hero = rawHero ? normalizeStats(rawHero) : null;
  notes = {};
  for (const [key, value] of Object.entries(all)) {
    if (key.startsWith(STORAGE_KEYS.PLAYER_NOTE_PREFIX)) notes[key.slice(STORAGE_KEYS.PLAYER_NOTE_PREFIX.length)] = value as PlayerNote;
  }
  tags = normalizeTags(all[STORAGE_KEYS.TAGS]);
  nameMap = (all[STORAGE_KEYS.SESSION_NAME_MAP] ?? {}) as Record<string, string>;
  cursors = (all[STORAGE_KEYS.HAND_CURSORS] ?? {}) as Record<string, number>;
  buildRows();
}

function buildRows(): void {
  const aliasesOf = new Map<string, string[]>();
  for (const [name, id] of Object.entries(nameMap)) {
    if (!aliasesOf.has(id)) aliasesOf.set(id, []);
    aliasesOf.get(id)!.push(name);
  }
  const crew = allCrewNotes();
  const make = (pid: string, s: PlayerStats, isHero: boolean): Row => {
    const ring = readRing(s);
    const reads = ring ? computeReads(s, ring) : [];
    const sum = summarizeReads(reads);
    const noteName = notes[pid]?.displayName;
    const aliases = [...new Set([...(aliasesOf.get(s.playerId) ?? []), ...(noteName ? [noteName] : [])])]
      .filter(n => n && n !== s.displayName);
    return {
      pid, isHero, s,
      name: isHero ? `You (${s.displayName})` : s.displayName,
      aliases,
      type: playerType(s),
      gridRing: dominantRing(s),
      rings: handsByRing(s),
      notable: sum.notable,
      tendency: sum.tendency,
      tags: isHero ? [] : tags.assigned[pid] ?? [],
      note: isHero ? '' : notes[pid]?.text?.trim() ?? '',
      crewNote: isHero ? '' : crew[pid]?.text ?? '',
      crewTags: isHero ? [] : crew[pid]?.tags ?? [],
    };
  };
  rows = Object.entries(stats).map(([pid, s]) => make(pid, s, false));
  if (hero) rows.push(make(HERO_KEY, hero, true));
  $('summary').textContent = `${plural(Object.keys(stats).length, 'player')} · `
    + `${rows.reduce((n, r) => n + r.s.handsSeen, 0).toLocaleString('en')} player-hands counted`;
}

// ── Columns ──────────────────────────────────────────────────────────────────

interface Col {
  key: string;
  label: string;
  tip: string;
  /** Value to sort by; null sorts last. */
  get: (r: Row) => number | null;
  cell: (r: Row) => string;
}

const n = (v: number | undefined): number => v ?? 0;

type MarkFn = (num: number, den: number, ring: RingSize) => ReturnType<typeof markCell>;

/** A rate column, coloured like the grid when the player has one main table size. */
function rate(key: string, label: string, tip: string, part: (r: Row) => [number, number],
  markFn: MarkFn = (a, b, ring) => markCell(label, a, b, ring)): Col {
  return {
    key, label, tip,
    get: r => { const [a, b] = part(r); return b > 0 ? a / b : null; },
    cell: r => {
      const [a, b] = part(r);
      if (b <= 0) return '<span class="dim">–</span>';
      const mark = r.gridRing ? markFn(a, b, r.gridRing) : null;
      const cls = (mark ? `mk-${mark.dir} mk-${mark.level}` : '') + (b < 10 ? ' thin' : '');
      const title = `${a}/${b}${mark ? ` · ${mark.title} (normal ${mark.typical[0]}–${mark.typical[1]}%)` : ''}`;
      return `<span class="v ${cls}" title="${esc(title)}">${Math.round((a / b) * 100)}</span>`;
    },
  };
}

function count(key: string, label: string, tip: string, get: (r: Row) => number): Col {
  return { key, label, tip, get, cell: r => String(get(r)) };
}

const COL_PLAYER: Col = {
  key: 'name', label: 'Player', tip: 'Name, earlier names, type and your tags',
  get: () => null,
  cell: r => {
    const tagDots = r.tags.map(id => tags.tags.find(t => t.id === id)).filter((t): t is Tag => Boolean(t))
      .map(t => `<span class="tag-dot" style="background:${t.color}" title="${esc(t.name)}"></span>`).join('');
    return `<div class="p-name">${esc(r.name)}${r.note ? ' <span class="note-ico" title="You have a note">✎</span>' : ''}`
      + `${r.crewNote ? ` <span class="note-ico" title="${esc(`Crew note: ${r.crewNote}`)}">👥</span>` : ''}${tagDots}</div>`
      + (r.crewTags.length ? `<div>${r.crewTags.map(t => `<span class="crew-tag">${esc(t)}</span>`).join('')}</div>` : '')
      + (r.aliases.length ? `<div class="p-alias">also ${esc(r.aliases.slice(0, 3).join(', '))}${r.aliases.length > 3 ? ' …' : ''}</div>` : '')
      + (r.type ? `<span class="type t-${r.type.toLowerCase()}">${r.type}</span>` : '');
  },
};
const COL_HANDS = count('hands', 'Hands', 'Hands they were dealt in, at every table', r => r.s.handsSeen);

const C = {
  vpip: rate('vpip', 'VPIP', STAT_MEANING.VPIP.measures, r => [r.s.counters.vpipAct, r.s.counters.vpipOpp]),
  pfr: rate('pfr', 'PFR', STAT_MEANING.PFR.measures, r => [r.s.counters.pfrAct, r.s.counters.pfrOpp]),
  threeBet: rate('3b', '3B', STAT_MEANING['3B'].measures, r => [r.s.counters.threeBetAct, r.s.counters.threeBetOpp]),
  f3b: rate('f3b', 'F3B', STAT_MEANING.F3B.measures, r => [n(r.s.counters.foldTo3betAct), n(r.s.counters.foldTo3betOpp)]),
  rfi: rate('rfi', 'RFI', 'Raised first in: opened a pot nobody had entered', r => [n(r.s.counters.rfiAct), n(r.s.counters.rfiOpp)]),
  limp: rate('limp', 'Limp', STAT_MEANING.Limp.measures, r => [n(r.s.counters.limp), r.s.counters.vpipOpp]),
  cb: rate('cb', 'CB', STAT_MEANING.CB.measures, r => [n(r.s.counters.cbetMade), n(r.s.counters.cbetMadeOpp)]),
  fcb: rate('fcb', 'FCB', STAT_MEANING.FCB.measures, r => [r.s.counters.cbetFold, r.s.counters.cbetOpp]),
  fvb: rate('fvb', 'FvB', STAT_MEANING.FvB.measures, r => { const f = foldToBet(r.s); return [f.num, f.den]; }),
  agg: rate('agg', 'AGG', STAT_MEANING.AGG.measures,
    r => { const c = r.s.counters; const a = c.bets + c.raises; return [a, a + c.calls]; },
    // Judged like AF's share form: aggression out of aggression plus calls.
    (a, b, ring) => markCell('AF', a, b - a, ring)),
  wtsd: rate('wtsd', 'WTSD', STAT_MEANING.WTSD.measures, r => [n(r.s.counters.showdowns), n(r.s.counters.sawFlop)]),
  wsd: rate('wsd', 'W$SD', STAT_MEANING['W$SD'].measures, r => [n(r.s.counters.showdownWins), n(r.s.counters.showdowns)]),
  af: {
    key: 'af', label: 'AF', tip: 'Aggression factor after the flop: (bets + raises) / calls',
    get: (r: Row) => { const c = r.s.counters; return c.calls > 0 ? (c.bets + c.raises) / c.calls : null; },
    cell: (r: Row) => {
      const c = r.s.counters, a = c.bets + c.raises;
      if (c.calls === 0) return `<span class="dim">${a > 0 ? '∞' : '–'}</span>`;
      const mark = r.gridRing ? markCell('AF', a, c.calls, r.gridRing) : null;
      return `<span class="v ${mark ? `mk-${mark.dir} mk-${mark.level}` : ''}" title="${a}/${c.calls}">${(a / c.calls).toFixed(1)}</span>`;
    },
  } satisfies Col,
  marks: {
    key: 'marks', label: 'Stands out', tip: 'Numbers outside the normal range: ● sure, ○ leaning',
    get: (r: Row) => r.notable * 100 + r.tendency,
    cell: (r: Row) => (r.notable ? `<span class="mk-sure">●${r.notable}</span> ` : '') + (r.tendency ? `<span class="mk-lean">○${r.tendency}</span>` : '') || '<span class="dim">–</span>',
  } satisfies Col,
  last: {
    key: 'last', label: 'Last seen', tip: 'When their numbers last changed',
    get: (r: Row) => r.s.lastUpdated || null,
    cell: (r: Row) => `<span title="${r.s.lastUpdated ? new Date(r.s.lastUpdated).toLocaleString() : ''}">${ago(r.s.lastUpdated)}</span>`,
  } satisfies Col,
  open: {
    key: 'open', label: 'Open range', tip: 'Likely opening range, from how often they raise before the flop',
    get: (r: Row) => openingRange(r.s)?.share ?? null,
    cell: (r: Row) => {
      const est = openingRange(r.s);
      return est ? `<span title="${esc(est.text)}">≈${Math.round(est.share * 100)}% <small>${esc(est.text.split(', ').slice(0, 2).join(', '))}…</small></span>` : '<span class="dim">–</span>';
    },
  } satisfies Col,
  sawFlop: count('sawflop', 'Flops', 'Flops they saw', r => n(r.s.counters.sawFlop)),
  showdowns: count('sd', 'Showdowns', 'Showdowns they reached', r => n(r.s.counters.showdowns)),
  shown: count('shown', 'Shown', 'Showdowns kept with their cards, the material for ranges', r => r.s.showdowns?.length ?? 0),
};

const COLS: Record<ColSet, Col[]> = {
  overview: [COL_PLAYER, COL_HANDS, C.vpip, C.pfr, C.threeBet, C.af, C.wtsd, C.wsd, C.marks, C.last],
  preflop: [COL_PLAYER, COL_HANDS, C.vpip, C.pfr, C.threeBet, C.f3b, C.rfi, C.limp, C.open],
  postflop: [COL_PLAYER, COL_HANDS, C.cb, C.fcb, C.fvb, C.af, C.agg, C.sawFlop],
  showdown: [COL_PLAYER, COL_HANDS, C.wtsd, C.wsd, C.showdowns, C.shown, C.last],
};

/** "1 player", "3 players". */
function plural(count: number, word: string): string {
  return `${count} ${word}${count === 1 ? '' : 's'}`;
}

function ago(t: number): string {
  if (!t) return '–';
  const m = Math.round((Date.now() - t) / 60_000);
  if (m < 1) return 'just now';
  if (m < 60) return `${m} min ago`;
  const h = Math.round(m / 60);
  if (h < 24) return `${h} h ago`;
  const d = Math.round(h / 24);
  return d < 60 ? `${d} days ago` : new Date(t).toLocaleDateString();
}

// ── Explorer ─────────────────────────────────────────────────────────────────

function filtered(): Row[] {
  const q = view.search.trim().toLowerCase();
  const now = Date.now();
  return rows.filter(r => {
    if (q && !(r.name.toLowerCase().includes(q) || r.pid.toLowerCase().includes(q)
      || r.aliases.some(a => a.toLowerCase().includes(q)) || r.crewTags.some(t => t.toLowerCase().includes(q)))) return false;
    if (view.tag === '__none' ? r.tags.length > 0 : view.tag && !r.tags.includes(view.tag)) return false;
    if (view.type === 'none' ? r.type !== null : view.type && r.type !== view.type) return false;
    if (r.s.handsSeen < view.minHands) return false;
    if (view.seenDays && (!r.s.lastUpdated || now - r.s.lastUpdated > view.seenDays * DAY_MS)) return false;
    if (view.ring && !n(r.rings[view.ring])) return false;
    if (view.marks === 'sure' && r.notable === 0) return false;
    if (view.marks === 'any' && r.notable + r.tendency === 0) return false;
    if (view.withNote && !r.note) return false;
    if (view.crew === '__note' ? !r.crewNote && !r.crewTags.length
      : view.crew && !r.crewTags.some(t => t.toLowerCase() === view.crew)) return false;
    return true;
  });
}

function renderTagChips(): void {
  const countOf = (id: string): number => rows.filter(r => r.tags.includes(id)).length;
  const chip = (id: string, label: string, color?: string, num?: number): string =>
    `<button class="chip${view.tag === id ? ' on' : ''}" data-tag="${esc(id)}"${color ? ` style="--c:${color}"` : ''}>`
    + (color ? '<span class="tag-dot"></span>' : '') + esc(label) + (num !== undefined ? ` <small>${num}</small>` : '') + '</button>';
  // Player types first (worked out from the numbers), then your own tags.
  const typeChip = (t: PlayerType): string =>
    `<button class="chip${view.type === t ? ' on' : ''}" data-type="${t}">${t} <small>${rows.filter(r => r.type === t).length}</small></button>`;
  // A tag named like a type that nobody carries only duplicates the type chip.
  const ownTags = tags.tags.filter(t => countOf(t.id) > 0 || !(TYPES as readonly string[]).includes(t.name));
  $('tag-chips').innerHTML = chip('', 'All')
    + TYPES.map(typeChip).join('')
    + ownTags.map(t => chip(t.id, t.name, t.color, countOf(t.id))).join('')
    + chip('__none', 'No tag');
}

const TYPES = ['Fish', 'Station', 'Maniac', 'LAG', 'TAG', 'Rock', 'Nit'] as const satisfies readonly PlayerType[];

/** The crew filter: shown in a crew, with every crew tag in use. */
function renderCrewFilter(): void {
  $('f-crew-wrap').hidden = !inCrew();
  const inUse = new Map<string, string>();
  for (const r of rows) for (const t of r.crewTags) if (!inUse.has(t.toLowerCase())) inUse.set(t.toLowerCase(), t);
  const sel = $<HTMLSelectElement>('f-crew');
  if (view.crew && view.crew !== '__note' && !inUse.has(view.crew)) view.crew = '';
  sel.innerHTML = '<option value="">any</option><option value="__note">has a crew note</option>'
    + [...inUse].sort((a, b) => a[0].localeCompare(b[0]))
      .map(([key, t]) => `<option value="${esc(key)}">tag: ${esc(t)}</option>`).join('');
  sel.value = view.crew;
}

function renderExplorer(): void {
  renderTagChips();
  renderCrewFilter();
  for (const b of document.querySelectorAll<HTMLButtonElement>('#coltabs button')) {
    b.classList.toggle('on', b.dataset.cols === view.cols);
  }
  const cols = COLS[view.cols];
  const col = cols.find(c => c.key === view.sortKey) ?? COL_HANDS;
  const list = filtered().sort((a, b) => {
    if (col.key === 'name') return a.name.localeCompare(b.name) * view.sortDir;
    const va = col.get(a), vb = col.get(b);
    if (va === null && vb === null) return 0;
    if (va === null) return 1;
    if (vb === null) return -1;
    return (va - vb) * view.sortDir;
  });

  const thead = $('players').querySelector('thead') as HTMLElement;
  thead.innerHTML = '<tr>' + cols.map(c => {
    const on = c.key === col.key;
    return `<th class="${c.key === 'name' ? 'th-name' : ''}"><button data-sort="${c.key}" title="${esc(c.tip)}"${on ? ' class="on"' : ''}>`
      + `${esc(c.label)}${on ? (view.sortDir < 0 ? ' ▾' : ' ▴') : ''}</button></th>`;
  }).join('') + '</tr>';

  const tbody = $('players').querySelector('tbody') as HTMLElement;
  tbody.innerHTML = list.map(r =>
    `<tr data-pid="${esc(r.pid)}"${drawerPid === r.pid ? ' class="sel"' : ''}>`
    + cols.map(c => `<td class="${c.key === 'name' ? 'td-name' : 'td-num'}">${c.cell(r)}</td>`).join('')
    + '</tr>').join('');

  $('count').textContent = `${list.length} of ${plural(rows.length, 'player')}`;
  const empty = $('players-empty');
  empty.hidden = list.length > 0;
  empty.textContent = rows.length === 0
    ? 'No players yet. Open a PokerNow table with the extension running; everyone who plays a hand shows up here.'
    : 'No player matches these filters.';
}

function wireExplorer(): void {
  $<HTMLInputElement>('search').addEventListener('input', e => { view.search = (e.target as HTMLInputElement).value; renderExplorer(); });
  $('tag-chips').addEventListener('click', e => {
    const btn = (e.target as Element).closest<HTMLElement>('[data-tag],[data-type]');
    if (!btn) return;
    if (btn.dataset.type !== undefined) {
      view.type = view.type === btn.dataset.type ? '' : btn.dataset.type;
      $<HTMLSelectElement>('f-type').value = view.type;
    } else {
      view.tag = btn.dataset.tag ?? '';
      if (view.tag === '') { view.type = ''; $<HTMLSelectElement>('f-type').value = ''; }
    }
    renderExplorer();
  });
  const sel = (id: string, set: (v: string) => void): void => {
    $<HTMLSelectElement>(id).addEventListener('change', e => { set((e.target as HTMLSelectElement).value); renderExplorer(); });
  };
  sel('f-type', v => { view.type = v; });
  sel('f-hands', v => { view.minHands = Number(v); });
  sel('f-seen', v => { view.seenDays = Number(v); });
  sel('f-ring', v => { view.ring = v as '' | RingSize; });
  sel('f-marks', v => { view.marks = v as '' | 'sure' | 'any'; });
  sel('f-crew', v => { view.crew = v; });
  $<HTMLInputElement>('f-note').addEventListener('change', e => { view.withNote = (e.target as HTMLInputElement).checked; renderExplorer(); });
  $('coltabs').addEventListener('click', e => {
    const cols = (e.target as Element).closest<HTMLElement>('[data-cols]')?.dataset.cols as ColSet | undefined;
    if (!cols) return;
    view.cols = cols;
    if (!COLS[cols].some(c => c.key === view.sortKey)) { view.sortKey = 'hands'; view.sortDir = -1; }
    renderExplorer();
  });
  $('players').addEventListener('click', e => {
    const sort = (e.target as Element).closest<HTMLElement>('[data-sort]')?.dataset.sort;
    if (sort) {
      if (view.sortKey === sort) view.sortDir = view.sortDir < 0 ? 1 : -1;
      else { view.sortKey = sort; view.sortDir = sort === 'name' ? 1 : -1; }
      renderExplorer();
      return;
    }
    const pid = (e.target as Element).closest<HTMLElement>('tr[data-pid]')?.dataset.pid;
    if (pid) openDrawer(pid);
  });
}

// ── Player details ───────────────────────────────────────────────────────────

let drawerPid: string | null = null;
let drawerRing: RingSize | undefined;
const drawerOpen = new Set<Section>(['rng']);
let viewRoot: ShadowRoot;
let viewBody: HTMLElement;
let noteTimer: ReturnType<typeof setTimeout> | null = null;
let crewBox: CrewNoteBox;

function initDrawer(): void {
  crewBox = new CrewNoteBox($('d-crew'));
  const host = $('d-view');
  viewRoot = host.attachShadow({ mode: 'open' });
  const style = document.createElement('style');
  // The table panel's own styles, so the details look the same as at the table.
  style.textContent = overlayCss + '\n:host { display: block; } .pv { padding: 2px 0; }';
  viewRoot.appendChild(style);
  viewBody = document.createElement('div');
  viewBody.className = 'pv';
  viewRoot.appendChild(viewBody);
  viewBody.addEventListener('click', e => {
    const chip = (e.target as Element).closest<HTMLElement>('.ring-chip[data-ring]');
    if (chip) { drawerRing = chip.dataset.ring as RingSize; renderDrawerView(); }
  });
  viewBody.addEventListener('toggle', e => {
    const d = e.target as HTMLDetailsElement;
    const sec = d.dataset?.sec as Section | undefined;
    if (!sec) return;
    if (d.open) drawerOpen.add(sec); else drawerOpen.delete(sec);
  }, true);

  $('d-close').addEventListener('click', closeDrawer);
  document.addEventListener('keydown', e => { if (e.key === 'Escape' && drawerPid) closeDrawer(); });
  $('d-tags').addEventListener('click', e => {
    const id = (e.target as Element).closest<HTMLElement>('[data-tag]')?.dataset.tag;
    if (id && drawerPid) void toggleTag(drawerPid, id);
  });
  $<HTMLTextAreaElement>('d-note').addEventListener('input', () => {
    const pid = drawerPid;
    if (!pid || pid === HERO_KEY) return;
    if (noteTimer) clearTimeout(noteTimer);
    noteTimer = setTimeout(() => { noteTimer = null; void saveNote(pid, $<HTMLTextAreaElement>('d-note').value); }, NOTE_SAVE_DELAY_MS);
  });
  $('d-copy').addEventListener('click', () => {
    const r = rows.find(x => x.pid === drawerPid);
    if (r) void navigator.clipboard.writeText(r.s.playerId);
  });
  $('d-delete').addEventListener('click', () => { if (drawerPid) void deletePlayer(drawerPid); });
}

function openDrawer(pid: string): void {
  flushNote();
  if (pid !== drawerPid) drawerRing = undefined;
  drawerPid = pid;
  $('drawer').hidden = false;
  document.body.classList.add('with-drawer');
  $<HTMLTextAreaElement>('d-note').value = notes[pid]?.text ?? '';
  crewBox.show(pid === HERO_KEY ? null : pid, rows.find(x => x.pid === pid)?.s.displayName ?? '');
  renderDrawer();
  renderExplorer();
}

function closeDrawer(): void {
  flushNote();
  crewBox.show(null, '');
  drawerPid = null;
  $('drawer').hidden = true;
  document.body.classList.remove('with-drawer');
  renderExplorer();
}

/** Header, tags and numbers; leaves the note field alone so typing is never overwritten. */
function renderDrawer(): void {
  const r = rows.find(x => x.pid === drawerPid);
  if (!r) { closeDrawer(); return; }
  $('d-name').textContent = r.name;
  $('d-sub').innerHTML = `${esc(r.s.playerId)} · ${r.s.handsSeen} hands · seen ${ago(r.s.lastUpdated)}`
    + (r.aliases.length ? `<br>Also seen as ${esc(r.aliases.join(', '))}` : '');
  for (const el of document.querySelectorAll<HTMLElement>('#drawer .d-block')) {
    if (!el.classList.contains('d-danger')) el.hidden = r.isHero;
  }
  $('d-tags').innerHTML = tags.tags.map(t =>
    `<button class="chip${r.tags.includes(t.id) ? ' on' : ''}" data-tag="${esc(t.id)}" style="--c:${t.color}">`
    + `<span class="tag-dot"></span>${esc(t.name)}</button>`).join('')
    || '<span class="muted small">No tags yet: add some in the Tags tab.</span>';
  renderDrawerView();
}

function renderDrawerView(): void {
  const r = rows.find(x => x.pid === drawerPid);
  if (!r) return;
  const out = renderPlayerView(r.s, { isHero: r.isHero, ring: drawerRing, open: drawerOpen, exploit: false });
  drawerRing = out.ring;
  viewBody.innerHTML = out.html;
}

function flushNote(): void {
  if (!noteTimer || !drawerPid) return;
  clearTimeout(noteTimer);
  noteTimer = null;
  void saveNote(drawerPid, $<HTMLTextAreaElement>('d-note').value);
}

async function saveNote(pid: string, text: string): Promise<void> {
  const r = rows.find(x => x.pid === pid);
  const prev = notes[pid];
  const note: PlayerNote = {
    playerId: pid,
    displayName: r?.s.displayName ?? prev?.displayName ?? '',
    text,
    colorHex: prev?.colorHex,
    autoTags: prev?.autoTags ?? [],
    updatedAt: Date.now(),
  };
  notes[pid] = note;
  await chrome.storage.local.set({ [STORAGE_KEYS.PLAYER_NOTE_PREFIX + pid]: note });
  if (r) r.note = text.trim();
  renderExplorer();
}

async function toggleTag(pid: string, tagId: string): Promise<void> {
  const fresh = await getTags();
  const have = new Set(fresh.assigned[pid] ?? []);
  if (have.has(tagId)) have.delete(tagId); else have.add(tagId);
  if (have.size) fresh.assigned[pid] = [...have]; else delete fresh.assigned[pid];
  tags = fresh;
  await saveTags(tags);
  const r = rows.find(x => x.pid === pid);
  if (r) r.tags = tags.assigned[pid] ?? [];
  renderDrawer();
  renderExplorer();
}

async function deletePlayer(pid: string): Promise<void> {
  const r = rows.find(x => x.pid === pid);
  if (!r) return;
  const what = r.isHero ? 'your own numbers' : `${r.s.displayName}'s numbers, note and tags`;
  if (!confirm(`Delete ${what}? This cannot be undone (export a backup first if you may want them back).`)) return;
  if (r.isHero) {
    await chrome.storage.local.remove(STORAGE_KEYS.HERO_STATS);
  } else {
    const all = ((await chrome.storage.local.get(STORAGE_KEYS.ALL_PLAYER_STATS))[STORAGE_KEYS.ALL_PLAYER_STATS] ?? {}) as Record<string, PlayerStats>;
    delete all[pid];
    await chrome.storage.local.set({ [STORAGE_KEYS.ALL_PLAYER_STATS]: all });
    await chrome.storage.local.remove(STORAGE_KEYS.PLAYER_NOTE_PREFIX + pid);
    const fresh = await getTags();
    delete fresh.assigned[pid];
    await saveTags(fresh);
  }
  await reloadTables();
  closeDrawer();
  await loadAll();
  renderAll();
}

// ── Tags tab ─────────────────────────────────────────────────────────────────

function renderTagsTab(): void {
  const countOf = (id: string): number => Object.values(tags.assigned).filter(ids => ids.includes(id)).length;
  $('tag-list').innerHTML = tags.tags.map(t => `
    <div class="tag-row" data-id="${esc(t.id)}">
      <input type="color" value="${t.color}" data-act="color" title="Colour" />
      <input type="text" value="${esc(t.name)}" data-act="name" maxlength="24" />
      <span class="muted small">${plural(countOf(t.id), 'player')}</span>
      <button class="icon" data-act="delete" title="Delete this tag">×</button>
    </div>`).join('') || '<p class="muted">No tags.</p>';
}

function wireTagsTab(): void {
  const list = $('tag-list');
  const update = async (id: string, change: (t: Tag) => void): Promise<void> => {
    const fresh = await getTags();
    const t = fresh.tags.find(x => x.id === id);
    if (!t) return;
    change(t);
    tags = fresh;
    await saveTags(tags);
    buildRows();
    renderTagChips();
  };
  list.addEventListener('change', e => {
    const input = e.target as HTMLInputElement;
    const id = input.closest<HTMLElement>('.tag-row')?.dataset.id;
    if (!id) return;
    if (input.dataset.act === 'color') void update(id, t => { t.color = input.value; });
    if (input.dataset.act === 'name' && input.value.trim()) void update(id, t => { t.name = input.value.trim(); });
  });
  list.addEventListener('click', e => {
    const btn = (e.target as Element).closest<HTMLElement>('[data-act="delete"]');
    const id = btn?.closest<HTMLElement>('.tag-row')?.dataset.id;
    if (!id) return;
    const t = tags.tags.find(x => x.id === id);
    if (!t || !confirm(`Delete the tag "${t.name}"? Players lose it; nothing else changes.`)) return;
    void (async () => {
      const fresh = await getTags();
      fresh.tags = fresh.tags.filter(x => x.id !== id);
      tags = normalizeTags(fresh);
      await saveTags(tags);
      buildRows();
      renderAll();
    })();
  });
  $('tag-add').addEventListener('submit', e => {
    e.preventDefault();
    const name = $<HTMLInputElement>('tag-name').value.trim();
    if (!name) return;
    void (async () => {
      const fresh = await getTags();
      fresh.tags.push({ id: newTagId(name, fresh.tags), name, color: $<HTMLInputElement>('tag-color').value });
      tags = fresh;
      await saveTags(tags);
      $<HTMLInputElement>('tag-name').value = '';
      renderAll();
    })();
  });
}

// ── Data tab ─────────────────────────────────────────────────────────────────

interface Backup {
  app: 'pokernow-copilot';
  /** 2 added the hand database: hands, tables, tournaments. */
  version: 1 | 2;
  exportedAt: number;
  stats: Record<string, PlayerStats>;
  hero: PlayerStats | null;
  notes: Record<string, PlayerNote>;
  tags: TagStore;
  nameMap: Record<string, string>;
  seenHandIds: string[];
  hands: HandRecord[];
  tables: TableRecord[];
  tournaments: TournamentRecord[];
}

let pendingImport: Backup | null = null;
let pendingFromCloud = false;

async function exportBackup(): Promise<void> {
  const all = await chrome.storage.local.get([STORAGE_KEYS.SEEN_HAND_IDS]);
  const handData = await handDataForBackup();
  const data: Backup = {
    app: 'pokernow-copilot', version: 2, exportedAt: Date.now(),
    stats, hero, notes, tags, nameMap,
    seenHandIds: (all[STORAGE_KEYS.SEEN_HAND_IDS] ?? []) as string[],
    ...handData,
  };
  const blob = new Blob([JSON.stringify(data)], { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `pokernow-copilot-${new Date().toISOString().slice(0, 10)}.json`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 10_000);
}

function parseBackup(text: string): Backup {
  const o = JSON.parse(text) as Partial<Backup>;
  if (o.app !== 'pokernow-copilot' || typeof o.stats !== 'object' || !o.stats) {
    throw new Error('This is not a PokerNow Copilot backup.');
  }
  const list = <T>(v: unknown, ok: (x: T) => boolean): T[] => (Array.isArray(v) ? (v as T[]).filter(x => x && typeof x === 'object' && ok(x)) : []);
  return {
    app: 'pokernow-copilot', version: o.version === 2 ? 2 : 1, exportedAt: Number(o.exportedAt) || 0,
    hands: list<HandRecord>(o.hands, h => typeof h.key === 'string' && Array.isArray(h.players)),
    tables: list<TableRecord>(o.tables, t => typeof t.gameId === 'string' && Array.isArray(t.levels)),
    tournaments: list<TournamentRecord>(o.tournaments, t => typeof t.slug === 'string' && Array.isArray(t.levels)),
    stats: o.stats,
    hero: o.hero ?? null,
    notes: o.notes && typeof o.notes === 'object' ? o.notes : {},
    tags: normalizeTags(o.tags),
    nameMap: o.nameMap && typeof o.nameMap === 'object' ? o.nameMap : {},
    seenHandIds: Array.isArray(o.seenHandIds) ? o.seenHandIds.filter((x): x is string => typeof x === 'string') : [],
  };
}

/**
 * Hands, tables and tournaments from a backup are always added, never
 * replaced: a hand already kept is merged with the file's copy.
 */
async function importHandData(b: Backup): Promise<string> {
  if (!b.hands.length && !b.tables.length && !b.tournaments.length) return '';
  const n = await importHands(b.hands);
  const haveT = new Map((await allTournaments()).map(t => [t.slug, t]));
  await putTournaments(b.tournaments.map(t => mergeTournament(t, haveT.get(t.slug) ?? t)));
  const haveTables = new Set((await allTables()).map(t => t.gameId));
  await putTables(b.tables.filter(t => !haveTables.has(t.gameId)));
  await refreshHandData();
  return ` ${plural(n, 'hand')} added to the hand database.`;
}

async function importAdd(b: Backup): Promise<string> {
  const added = Object.keys(b.stats).filter(pid => !stats[pid]);
  const nextStats = { ...stats };
  for (const pid of added) nextStats[pid] = normalizeStats(b.stats[pid]);
  const fresh = await getTags();
  for (const t of b.tags.tags) if (!fresh.tags.some(x => x.id === t.id)) fresh.tags.push(t);
  for (const pid of added) if (b.tags.assigned[pid]) fresh.assigned[pid] = b.tags.assigned[pid];
  const noteWrites: Record<string, PlayerNote> = {};
  for (const [pid, note] of Object.entries(b.notes)) {
    if (!notes[pid]?.text?.trim() && note?.text) noteWrites[STORAGE_KEYS.PLAYER_NOTE_PREFIX + pid] = note;
  }
  const seen = (await chrome.storage.local.get(STORAGE_KEYS.SEEN_HAND_IDS))[STORAGE_KEYS.SEEN_HAND_IDS] as string[] | undefined ?? [];
  await chrome.storage.local.set({
    [STORAGE_KEYS.ALL_PLAYER_STATS]: nextStats,
    [STORAGE_KEYS.TAGS]: normalizeTags(fresh),
    [STORAGE_KEYS.SESSION_NAME_MAP]: { ...b.nameMap, ...nameMap },
    // Hands counted on either side stay counted, so a crew hand later is not counted twice.
    [STORAGE_KEYS.SEEN_HAND_IDS]: [...new Set([...b.seenHandIds, ...seen])].slice(-SEEN_HAND_IDS_LIMIT),
    ...noteWrites,
    // Your own numbers only when this browser has none yet.
    ...(!hero && b.hero ? { [STORAGE_KEYS.HERO_STATS]: b.hero } : {}),
  });
  return `Added ${plural(added.length, 'player')} and ${plural(Object.keys(noteWrites).length, 'note')}.${await importHandData(b)}`;
}

async function importRestore(b: Backup): Promise<string> {
  const oldNoteKeys = Object.keys(notes).map(pid => STORAGE_KEYS.PLAYER_NOTE_PREFIX + pid);
  await chrome.storage.local.remove(oldNoteKeys);
  const noteWrites: Record<string, PlayerNote> = {};
  for (const [pid, note] of Object.entries(b.notes)) noteWrites[STORAGE_KEYS.PLAYER_NOTE_PREFIX + pid] = note;
  await chrome.storage.local.set({
    [STORAGE_KEYS.ALL_PLAYER_STATS]: b.stats,
    [STORAGE_KEYS.TAGS]: b.tags,
    [STORAGE_KEYS.SESSION_NAME_MAP]: { ...nameMap, ...b.nameMap },
    [STORAGE_KEYS.SEEN_HAND_IDS]: b.seenHandIds,
    ...noteWrites,
  });
  if (b.hero) await chrome.storage.local.set({ [STORAGE_KEYS.HERO_STATS]: b.hero });
  else await chrome.storage.local.remove(STORAGE_KEYS.HERO_STATS);
  return `Restored ${plural(Object.keys(b.stats).length, 'player')} and ${plural(Object.keys(b.notes).length, 'note')}.${await importHandData(b)}`;
}

/** Open tables read the stats again, so they do not write their older copy back. */
async function reloadTables(): Promise<void> {
  const tabs = await chrome.tabs.query({ url: 'https://*.pokernow.com/*' });
  const msg: ExtMessage = { type: 'STATS_RELOAD' };
  await Promise.all(tabs.map(t => (t.id == null ? null : chrome.tabs.sendMessage(t.id, msg).catch(() => undefined))));
}

async function renderStorageUse(): Promise<void> {
  const bytes = await chrome.storage.local.getBytesInUse(null);
  const quota = chrome.storage.local.QUOTA_BYTES || 10 * 1024 * 1024;
  $('storage-use').textContent = `Numbers, notes and tags: ${(bytes / 1024 / 1024).toFixed(2)} MB of ${(quota / 1024 / 1024).toFixed(0)} MB.`;
  await refreshHandData();
  const est = await navigator.storage?.estimate?.().catch(() => null);
  $('hands-use').textContent = `Hand database: ${plural(storedHandCount(), 'hand')}`
    + (est?.usage ? `, about ${(est.usage / 1024 / 1024).toFixed(1)} MB` : '') + '.';
}

/** A backup read from a file or the cloud, waiting for Add missing / Restore all. */
function offerImport(text: string, source: 'file' | 'cloud'): void {
  const status = $('import-status');
  pendingImport = null;
  pendingFromCloud = source === 'cloud';
  $<HTMLButtonElement>('import-add').disabled = true;
  $<HTMLButtonElement>('import-restore').disabled = true;
  const from = source === 'file' ? 'the file' : 'your cloud copy';
  try {
    pendingImport = parseBackup(text);
    const newOnes = Object.keys(pendingImport.stats).filter(pid => !stats[pid]).length;
    status.textContent = `${plural(Object.keys(pendingImport.stats).length, 'player')} in ${from} (${newOnes} not here yet), `
      + `${plural(Object.keys(pendingImport.notes).length, 'note')}, ${plural(pendingImport.hands.length, 'hand')}, `
      + `${source === 'file' ? 'exported' : 'backed up'} ${pendingImport.exportedAt ? new Date(pendingImport.exportedAt).toLocaleString() : 'at an unknown time'}.`
      + ' Choose Add missing players or Restore all.';
    $<HTMLButtonElement>('import-add').disabled = false;
    $<HTMLButtonElement>('import-restore').disabled = false;
    if (source === 'cloud') $('import-status').closest('.card')?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  } catch (err) {
    status.textContent = `Cannot read ${from}: ${err instanceof Error ? err.message : String(err)}`;
  }
}

function wireDataTab(): void {
  $('export').addEventListener('click', () => void exportBackup());
  const status = $('import-status');
  $<HTMLInputElement>('import-file').addEventListener('change', async e => {
    const file = (e.target as HTMLInputElement).files?.[0];
    if (file) offerImport(await file.text(), 'file');
  });
  const run = async (fn: (b: Backup) => Promise<string>): Promise<void> => {
    if (!pendingImport) return;
    status.textContent = await fn(pendingImport);
    if (pendingFromCloud) cloudRestored();
    await reloadTables();
    await loadAll();
    renderAll();
  };
  $('import-add').addEventListener('click', () => void run(importAdd));
  $('import-restore').addEventListener('click', () => {
    if (!confirm('Replace every player\'s numbers, your notes and tags here with the backup\'s? What is here now and not in the backup is lost.')) return;
    void run(importRestore);
  });
  $('wipe-hands').addEventListener('click', () => {
    if (!confirm('Delete every kept hand, with your decisions, and the tables and tournaments read? The players\' numbers stay. This cannot be undone.')) return;
    void (async () => {
      closeHandDrawer();
      await clearHandDb();
      await renderStorageUse();
    })();
  });
  $('wipe').addEventListener('click', () => {
    if (!confirm('Delete every player\'s numbers, your own included? Notes and tags stay. This cannot be undone.')) return;
    void (async () => {
      await chrome.storage.local.set({ [STORAGE_KEYS.ALL_PLAYER_STATS]: {} });
      await chrome.storage.local.remove(STORAGE_KEYS.HERO_STATS);
      await reloadTables();
      closeDrawer();
      await loadAll();
      renderAll();
    })();
  });
}

// ── How it works ─────────────────────────────────────────────────────────────

function renderHelp(): void {
  const span = (r: readonly [number, number] | null): string => (r ? `${r[0]}–${r[1]}%` : '–');
  const stat = (Object.keys(STAT_MEANING) as Array<keyof typeof STAT_MEANING>).map(k => {
    const m = STAT_MEANING[k];
    const t = k === 'RFI' ? null : TYPICAL[k];
    return `<tr><td><b>${esc(m.label)}</b></td><td>${esc(m.measures)}</td>`
      + `<td class="td-num">${t ? span(t.full) : 'by seat'}</td>`
      + `<td class="td-num">${t ? span(t.short) : 'by seat'}</td>`
      + `<td><span class="hi">↑</span> ${esc(m.high.title)}<br><span class="lo">↓</span> ${esc(m.low.title)}</td></tr>`;
  }).join('');
  const types = (Object.keys(TYPE_INFO) as PlayerType[]).map(t =>
    `<tr><td><span class="type t-${t.toLowerCase()}">${t}</span></td><td>${esc(TYPE_INFO[t].plays)}</td><td>${esc(TYPE_INFO[t].counter)}</td></tr>`).join('');

  $('tab-help').innerHTML = `
    <h2>Where the numbers come from</h2>
    <p>After every hand the extension reads PokerNow's hand log of the table you have open, as a player or watching,
      and counts each player's decisions: whether they put money in, raised, re-raised, bet the flop after raising, folded to a bet, and so on.
      Every hand is counted once, even if the page is reloaded. A player is kept under their PokerNow id, so a new name does not start them from zero;
      the names an id was seen under are listed as "also".</p>

    <h2>What the numbers mean</h2>
    <p>Each number is a share of the chances a player had: VPIP 30 means they put money in 30 times in 100 hands.
      The small "12/35" behind a number is how many times out of how many chances. Below about 10 chances a number is shown faded:
      it can still swing a lot. Normal ranges are for a solid regular game; home games play looser.</p>
    <table class="grid help-table">
      <thead><tr><th>Stat</th><th>Counts</th><th>Normal, full ring</th><th>Normal, 3–6 players</th><th>High / low means</th></tr></thead>
      <tbody>${stat}</tbody>
    </table>

    <h2>Markers</h2>
    <p>A number is only called out when the hands back it. For each number the extension works out the range the true value most likely lies in (a 90% interval).
      <b>● sure</b>: that whole range lies outside normal, so even with few hands an extreme number counts (8 of 8 hands played).
      <b>○ leaning</b>: the number is outside normal but could still be chance. In the tables, gold means above normal, blue below.</p>

    <h2>Player types</h2>
    <table class="grid help-table"><thead><tr><th>Type</th><th>Plays</th><th>Against them</th></tr></thead><tbody>${types}</tbody></table>
    <p>A type is shown from 20 hands on.</p>

    <h2>Ranges</h2>
    <p>The likely range of a raise is the strongest share of starting hands that matches how often the player raises:
      a player who opens 15% from a seat is taken to open the strongest 15%. It is a first guess, not their actual cards;
      the hands they show down will refine it.</p>

    <h2>Hands and your decisions</h2>
    <p>Every hand read at a table is kept in the Hands tab: who sat where with what stack, the action street by street, what was shown and who won.
      When you are seated, the table is also captured at each of your turns, so the hand shows what you knew when you decided:
      your equity (before the flop against one random hand, or against the raiser's likely range when the raiser has enough hands;
      after it against everyone still in), the price of a call, your stack in big blinds and in M, and the read each opponent's badge showed.</p>
    <p>A decision is judged by the pot odds, apart from how the hand ended. A call needs as much equity as its share of the final pot:
      calling 400 into 1,200 needs 25%. <b>Loose call</b>: at least 5 points less equity than the price needed. <b>Tight fold</b>: at least 5 points more.
      In between is <b>close</b>. "Given up by the odds" is what that costs on average: a call with 20% where 25% was needed loses 5% of the final pot each time.
      Bets and raises only get a note (value, thin or bluff), because what they win depends on folds the odds cannot see.
      Implied odds (what a hit draw wins later) are not counted, so a close fold of a draw can still be right.
      A hand you lost with good decisions is the cards; a hand you won with a loose call was still a mistake. Filter for questionable decisions to find them.</p>

    <h2>Blind pressure</h2>
    <p>Open a tournament's lobby once and its structure is kept: starting stack, blind levels and how long each runs.
      The tables you take a seat at from the lobby, or are moved to, are linked to it; a table whose blinds follow the schedule is linked too.
      In the Tables tab you can link one by hand.</p>
    <p><b>The structure</b>: how many big blinds a starting stack begins with, and how fast the big blind doubles.
      Doubling every 8 minutes or faster is hyper, up to about 16 turbo, up to 35 regular. Also shown is when a starting stack
      that has not grown is down to 20 and to 10 big blinds: the clock everyone plays against.
      <b>Your spot</b>: your stack in big blinds and in M (your stack over one orbit of blinds and antes), with Harrington's zones:
      green from M 20 (play every kind of hand), yellow 10–20 (speculative hands lose value), orange 6–10 (raise first in to win the blinds),
      red 1–5 (push or fold), dead under 1. With the time to the next level and what your stack is worth after it.
      Per level, the tournament card adds up your hands, result and what the odds say you gave up, with a running total as a share of the starting stack:
      a call that costs 10 big blinds at 20/40 is a sixth of what you will have at 480/960.</p>

    <h2>Your data</h2>
    <p>Everything stays in this browser: numbers, notes, tags and kept hands. The only thing that leaves it is what you send to the AI
      (the hand, the numbers of the players at the table), and only when you ask for an analysis or switch on auto-analyze.
      Export a backup in the Data tab before you change computers.</p>

    <h2>Cloud and sharing with friends</h2>
    <p>The plan is a crew: friends each bring the hands from their own tables, and everyone sees the combined numbers.
      Hands are the unit that is shared, keyed by table and hand number, so a hand two friends both watched counts once.
      Similar playing patterns and similar names will be listed as possible second accounts, as a hint to look into, never automatically.
      Signing in (Data tab → Cloud) is the first step: an email and password account in the copilot's Firebase project.
      The backup of your own data and the crew follow in the next updates.</p>`;
}

// ── Tabs, live updates ───────────────────────────────────────────────────────

type TabId = 'explorer' | 'hands' | 'tables' | 'tags' | 'me' | 'data' | 'settings' | 'help';
let activeTab: TabId = 'explorer';

function showTab(tab: TabId): void {
  activeTab = tab;
  for (const b of document.querySelectorAll<HTMLButtonElement>('.tabs [data-tab]')) {
    const on = b.dataset.tab === tab;
    b.classList.toggle('on', on);
    b.setAttribute('aria-selected', String(on));
  }
  for (const id of ['explorer', 'hands', 'tables', 'tags', 'me', 'data', 'settings', 'help'] as TabId[]) {
    $(`tab-${id}`).hidden = id !== tab;
  }
  if (tab !== 'explorer' && drawerPid) closeDrawer();
  if (tab !== 'hands') closeHandDrawer();
  if (location.hash !== `#${tab}`) history.replaceState(null, '', `#${tab}`);
  renderActive();
}

function renderActive(): void {
  switch (activeTab) {
    case 'explorer': renderExplorer(); break;
    case 'hands': void renderHandsTab($('tab-hands'), { stats, hero }); break;
    case 'tables': void renderTablesTab($('tab-tables'), cursors); break;
    case 'tags': renderTagsTab(); break;
    case 'me': void keptHands().then(h => { if (activeTab === 'me') renderMyGame($('tab-me'), hero, h); }); break;
    case 'data': void renderStorageUse(); break;
    case 'settings': break;
    case 'help': break;
  }
}

function renderAll(): void {
  renderActive();
  if (drawerPid) renderDrawer();
}

/** Tables keep counting while this tab is open: follow them, a little behind. */
function watchStorage(): void {
  let timer: ReturnType<typeof setTimeout> | null = null;
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== 'local') return;
    const relevant = Object.keys(changes).some(k =>
      k === STORAGE_KEYS.ALL_PLAYER_STATS || k === STORAGE_KEYS.HERO_STATS || k === STORAGE_KEYS.TAGS
      || k === STORAGE_KEYS.SESSION_NAME_MAP || k === STORAGE_KEYS.HAND_CURSORS);
    if (!relevant || timer) return;
    timer = setTimeout(() => {
      timer = null;
      void loadAll().then(() => {
        // The note being typed stays as it is; only the numbers and tags repaint.
        if (activeTab === 'explorer' || activeTab === 'tables') renderActive();
        if (drawerPid) renderDrawer();
      });
    }, LIVE_REFRESH_MS);
  });
}

async function init(): Promise<void> {
  // Before the first rows: they carry the crew's notes and tags.
  await watchCrewNotes(() => {
    buildRows();
    if (activeTab === 'explorer') renderActive();
  });
  await loadAll();
  wireExplorer();
  initDrawer();
  wireTagsTab();
  wireDataTab();
  initCloudCard(json => offerImport(json, 'cloud'));
  initSettings();
  renderHelp();
  document.querySelector('.tabs')!.addEventListener('click', e => {
    const tab = (e.target as Element).closest<HTMLElement>('[data-tab]')?.dataset.tab as TabId | undefined;
    if (tab) showTab(tab);
  });
  window.addEventListener('hashchange', () => {
    const tab = location.hash.slice(1) as TabId;
    if (tab && tab !== activeTab && document.getElementById(`tab-${tab}`)) showTab(tab);
  });
  watchStorage();
  // Tables store hands through the service worker, which says so here.
  chrome.runtime.onMessage.addListener((msg: ExtMessage) => {
    if (msg.type === 'HANDS_CHANGED') void refreshHandData();
  });
  const start = location.hash.slice(1) as TabId;
  showTab(document.getElementById(`tab-${start}`) ? start : 'explorer');
}

void init();
