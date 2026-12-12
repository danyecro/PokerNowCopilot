import type { Card, PlayerStats } from '../shared/types';
import type { BlindLevel, DecisionRec, HandRecord, TableRecord, TournamentRecord } from '../hands/types';
import { allHands, allTables, allTournaments, getTable, putTable } from '../hands/handDb';
import { evLossOf, heroResult, isQuestionable, judgedEquity, rejudged, type HeroResult } from '../hands/record';
import { fillDeadSmallBlinds } from '../hands/tournament';
import { handsTotals, levelSummaries, type LevelSummary } from '../hands/analysis';
import {
  SPEED_TEXT, ZONE_TEXT, inferredLevels, levelOf, levelStartAt, minutesText, spotPressure, structurePressure,
  type StructurePressure,
} from '../hands/pressure';
import { esc } from '../ui/playerView';
import { openReview } from './reviewPanel';

// The Hands and Tables tabs of the player database: every hand kept, with
// hero's decisions judged by the odds apart from how the hand ended; and the
// tables and tournaments they came from, with the blind structure and how
// hard it pushes.

export interface HandsContext {
  stats: Record<string, PlayerStats>;
  hero: PlayerStats | null;
}

// ── Data ─────────────────────────────────────────────────────────────────────

let hands: HandRecord[] = [];
let tables = new Map<string, TableRecord>();
let tournaments = new Map<string, TournamentRecord>();
let loadedAt = 0;

async function loadHandData(): Promise<void> {
  try {
    const [h0, t0, tr] = await Promise.all([allHands(), allTables(), allTournaments()]);
    // Read as today's code would have stored them; the stored records stay as they are.
    const { hands: h, tables: t } = fillDeadSmallBlinds(h0.map(rejudged), t0);
    hands = h.sort((a, b) => b.startedAt - a.startedAt);
    tables = new Map(t.map(x => [x.gameId, x]));
    tournaments = new Map(tr.map(x => [x.slug, x]));
  } catch (e) {
    console.warn('[Copilot] Hand database unavailable:', e);
    hands = []; tables = new Map(); tournaments = new Map();
  }
  loadedAt = Date.now();
}

/** Everything the extension stored about hands, for the backup. */
export async function handDataForBackup(): Promise<{ hands: HandRecord[]; tables: TableRecord[]; tournaments: TournamentRecord[] }> {
  await loadHandData();
  return { hands, tables: [...tables.values()], tournaments: [...tournaments.values()] };
}

/** The kept hands, judged by today's rules; loaded once per page unless refreshed. */
export async function keptHands(): Promise<HandRecord[]> {
  if (!loadedAt) await loadHandData();
  return hands;
}

export function storedHandCount(): number {
  return hands.length;
}

function tournamentOf(gameId: string): TournamentRecord | null {
  const slug = tables.get(gameId)?.tournament;
  return slug ? tournaments.get(slug) ?? null : null;
}

/** The structure a hand was played under: its tournament's, else the one read off its table. */
function levelsOf(gameId: string): BlindLevel[] | null {
  const t = tournamentOf(gameId);
  if (t) return t.levels;
  const table = tables.get(gameId);
  return table ? inferredLevels(table) : null;
}

/** Earliest stored hand at each level of a tournament, across its tables: the level's start when the tournament's own is unknown. */
function levelFirstSeen(t: TournamentRecord): Map<number, number> {
  const out = new Map<number, number>();
  for (const h of hands) {
    if (tables.get(h.gameId)?.tournament !== t.slug) continue;
    const lvl = levelOf(t.levels, h.sb, h.bb);
    if (!lvl) continue;
    const prev = out.get(lvl);
    if (prev === undefined || h.startedAt < prev) out.set(lvl, h.startedAt);
  }
  return out;
}

// ── Formatting ───────────────────────────────────────────────────────────────

const SUIT: Record<string, string> = { h: '♥', d: '♦', c: '♣', s: '♠' };

function cardHtml(c: Card): string {
  return `<span class="cd s-${c.suit}">${c.rank === 'T' ? '10' : c.rank}${SUIT[c.suit]}</span>`;
}

function cardsHtml(cards: readonly Card[] | undefined): string {
  return cards?.length ? cards.map(cardHtml).join('') : '<span class="dim">—</span>';
}

const pct = (x: number): string => `${Math.round(x * 100)}%`;

function bb(chips: number, bigBlind: number, signed = false): string {
  if (!bigBlind) return chips.toLocaleString('en');
  const v = chips / bigBlind;
  const txt = Math.abs(v) >= 100 ? Math.round(v).toString() : Math.abs(v) >= 10 ? v.toFixed(0) : v.toFixed(1);
  return `${signed && v > 0 ? '+' : ''}${txt} BB`;
}

function when(t: number): string {
  return new Date(t).toLocaleString([], { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
}

function clock(t: number): string {
  return new Date(t).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

function shortId(id: string): string {
  return id.length > 10 ? `${id.slice(0, 8)}…` : id;
}

function tableLabel(gameId: string): string {
  const t = tournamentOf(gameId);
  return t ? `${esc(t.name ?? t.slug)} <span class="dim">${esc(shortId(gameId))}</span>` : `<code>${esc(shortId(gameId))}</code>`;
}

function blindsText(sb: number, bigBlind: number, ante?: number): string {
  return `${sb.toLocaleString('en')}/${bigBlind.toLocaleString('en')}${ante ? ` (${ante.toLocaleString('en')})` : ''}`;
}

const RESULT_TEXT: Record<HeroResult, string> = { won: 'won', lost: 'lost', folded: 'folded', even: 'even', out: '—' };

function resultCell(h: HandRecord): string {
  const r = heroResult(h);
  if (r === 'out') return '<span class="dim">not in</span>';
  const net = h.heroNet;
  const cls = r === 'won' ? 'pos' : r === 'lost' ? 'neg' : 'dim';
  return `<span class="${cls}">${net !== undefined && net !== 0 ? bb(net, h.bb, true) : RESULT_TEXT[r]}</span>`;
}

const STREET_LETTER: Record<string, string> = { preflop: 'P', flop: 'F', turn: 'T', river: 'R', showdown: 'R' };

function decisionDots(h: HandRecord): string {
  if (!h.decisions.length) {
    if (h.from) return `<span class="dim small" title="Shared by your crew">crew · ${esc(h.from)}</span>`;
    return h.heroId ? '<span class="dim small">no snapshot</span>' : '';
  }
  return h.decisions.map(d =>
    `<span class="dv dv-${d.verdict?.kind ?? 'info'}" title="${esc(`${d.street}: ${d.verdict?.text ?? actionText(d)}`)}">${STREET_LETTER[d.street]}</span>`).join('');
}

function actionText(d: DecisionRec): string {
  const verb: Record<string, string> = { fold: 'Folded', check: 'Checked', call: 'Called', bet: 'Bet', raise: 'Raised to', allin: 'All in', post: 'Posted' };
  return d.action ? `${verb[d.action] ?? d.action}${d.amount ? ` ${d.amount.toLocaleString('en')}` : ''}` : 'No action seen';
}

const ACTION_VERB: Record<string, string> = {
  fold: 'folds', check: 'checks', call: 'calls', bet: 'bets', raise: 'raises to', post: 'posts', allin: 'goes all in',
};

const verdictLabel: Record<string, string> = {
  'good': 'fine by the odds', 'close': 'close', 'loose-call': 'loose call', 'tight-fold': 'tight fold', 'info': 'note',
};

// ── Hands tab ────────────────────────────────────────────────────────────────

const hv = {
  player: '', table: '', tournament: '', result: '', pos: '',
  heroOnly: false, questionable: false, limit: 200,
};
let handsEl: HTMLElement | null = null;
let openKey: string | null = null;

export async function renderHandsTab(el: HTMLElement, _ctx: HandsContext): Promise<void> {
  if (handsEl !== el) {
    handsEl = el;
    el.innerHTML = `
      <div class="toolbar filters">
        <input type="search" id="h-player" placeholder="Player in the hand" autocomplete="off" />
        <label>Table <select id="h-table"></select></label>
        <label>Tournament <select id="h-tourn"></select></label>
        <label>Your result
          <select id="h-result">
            <option value="">any</option><option value="won">won</option><option value="lost">lost</option>
            <option value="folded">folded</option><option value="out">not in the hand</option>
          </select>
        </label>
        <label>Your seat <select id="h-pos"></select></label>
        <label class="check"><input type="checkbox" id="h-hero" /> hands you played</label>
        <label class="check"><input type="checkbox" id="h-q" /> questionable decisions</label>
      </div>
      <div id="h-summary" class="hand-summary"></div>
      <div id="h-review" class="card review" hidden></div>
      <div class="table-wrap">
        <table class="grid hands-grid">
          <thead><tr>
            <th class="th-name">When</th><th class="th-name">Table</th><th>#</th><th>Blinds</th><th>Seat</th>
            <th class="th-name">Cards</th><th class="th-name">Board</th><th>Pot</th><th>You</th><th class="th-name">Decisions</th>
          </tr></thead>
          <tbody id="h-rows"></tbody>
        </table>
        <p class="empty" id="h-empty" hidden></p>
        <button id="h-more" hidden>Show more</button>
      </div>`;
    wireHandsTab(el);
  }
  if (!loadedAt) await loadHandData();
  fillHandFilters();
  renderHandRows();
}

function wireHandsTab(el: HTMLElement): void {
  const q = <T extends HTMLElement>(id: string) => el.querySelector<T>(`#${id}`)!;
  q<HTMLInputElement>('h-player').addEventListener('input', e => { hv.player = (e.target as HTMLInputElement).value.trim().toLowerCase(); hv.limit = 200; renderHandRows(); });
  const sel = (id: string, key: 'table' | 'tournament' | 'result' | 'pos') =>
    q<HTMLSelectElement>(id).addEventListener('change', e => { hv[key] = (e.target as HTMLSelectElement).value; hv.limit = 200; renderHandRows(); });
  sel('h-table', 'table');
  sel('h-tourn', 'tournament');
  sel('h-result', 'result');
  sel('h-pos', 'pos');
  q<HTMLInputElement>('h-hero').addEventListener('change', e => { hv.heroOnly = (e.target as HTMLInputElement).checked; renderHandRows(); });
  q<HTMLInputElement>('h-q').addEventListener('change', e => { hv.questionable = (e.target as HTMLInputElement).checked; renderHandRows(); });
  q('h-more').addEventListener('click', () => { hv.limit += 300; renderHandRows(); });
  q('h-summary').addEventListener('click', e => {
    if ((e.target as Element).closest('#h-ai')) void openReview(q('h-review'), filteredHands(), reviewContext(), reviewLabel());
  });
  q('h-rows').addEventListener('click', e => {
    const key = (e.target as Element).closest<HTMLElement>('tr[data-key]')?.dataset.key;
    if (key) openHand(key);
  });
}

function fillHandFilters(): void {
  if (!handsEl) return;
  const opt = (v: string, label: string, cur: string) => `<option value="${esc(v)}"${v === cur ? ' selected' : ''}>${label}</option>`;
  const counts = new Map<string, number>();
  for (const h of hands) counts.set(h.gameId, (counts.get(h.gameId) ?? 0) + 1);
  const games = [...counts.keys()].sort((a, b) => (tables.get(b)?.lastSeen ?? 0) - (tables.get(a)?.lastSeen ?? 0));
  handsEl.querySelector('#h-table')!.innerHTML = opt('', 'all', hv.table)
    + games.map(g => opt(g, `${esc(tournamentOf(g)?.name ?? shortId(g))} · ${counts.get(g)}`, hv.table)).join('');
  const ts = [...tournaments.values()].sort((a, b) => b.fetchedAt - a.fetchedAt);
  handsEl.querySelector('#h-tourn')!.innerHTML = opt('', 'any', hv.tournament) + opt('__cash', 'none (cash)', hv.tournament)
    + ts.map(t => opt(t.slug, esc(t.name ?? t.slug), hv.tournament)).join('');
  const seats = new Set<string>();
  for (const h of hands) { const p = h.players.find(x => x.id === h.heroId)?.pos; if (p) seats.add(p); }
  const order = ['UTG', 'UTG+1', 'UTG+2', 'MP', 'MP+1', 'LJ', 'HJ', 'CO', 'BTN', 'SB', 'BB'];
  handsEl.querySelector('#h-pos')!.innerHTML = opt('', 'any', hv.pos)
    + [...seats].sort((a, b) => order.indexOf(a) - order.indexOf(b)).map(p => opt(p, p, hv.pos)).join('');
}

function filteredHands(): HandRecord[] {
  return hands.filter(h => {
    if (hv.table && h.gameId !== hv.table) return false;
    if (hv.tournament) {
      const slug = tables.get(h.gameId)?.tournament;
      if (hv.tournament === '__cash' ? Boolean(slug) : slug !== hv.tournament) return false;
    }
    if (hv.heroOnly && !h.heroId) return false;
    if (hv.result && heroResult(h) !== hv.result) return false;
    if (hv.pos && h.players.find(p => p.id === h.heroId)?.pos !== hv.pos) return false;
    if (hv.questionable && !h.decisions.some(isQuestionable)) return false;
    if (hv.player && !h.players.some(p => p.name.toLowerCase().includes(hv.player) || p.id.toLowerCase() === hv.player)) return false;
    return true;
  });
}

function renderHandRows(): void {
  if (!handsEl) return;
  const list = filteredHands();
  const t = handsTotals(list);
  const summary = handsEl.querySelector('#h-summary')!;
  summary.innerHTML = hands.length === 0 ? '' : `<b>${list.length.toLocaleString('en')}</b> of ${hands.length.toLocaleString('en')} hands`
    + (t.heroHands ? ` · you played <b>${t.heroHands}</b>: <span class="${t.netBB >= 0 ? 'pos' : 'neg'}">${t.netBB >= 0 ? '+' : ''}${t.netBB.toFixed(1)} BB</span>`
      + ` · ${t.decisions} decisions kept, <span class="${t.questionable ? 'warn' : 'dim'}">${t.questionable} questionable</span>`
      + (t.evLossBB > 0.05 ? `, <span class="neg">${t.evLossBB.toFixed(1)} BB</span> given up by the odds` : '')
      + ' <button id="h-ai" class="small-btn" title="Ask the AI what these hands teach: your questionable decisions and biggest losses">🤖 AI review</button>' : '');

  const rows = list.slice(0, hv.limit).map(h => {
    const me = h.players.find(p => p.id === h.heroId);
    const lvl = levelsOf(h.gameId);
    const level = lvl ? levelOf(lvl, h.sb, h.bb) : 0;
    return `<tr data-key="${esc(h.key)}"${openKey === h.key ? ' class="sel"' : ''}>`
      + `<td class="nowrap">${when(h.startedAt)}${h.timeFromLog ? '' : '<span class="dim" title="Time the hand was read, not played">*</span>'}</td>`
      + `<td>${tableLabel(h.gameId)}</td>`
      + `<td class="td-num">${h.handNumber}</td>`
      + `<td class="td-num">${blindsText(h.sb, h.bb)}${level ? ` <small>L${level}</small>` : ''}</td>`
      + `<td class="td-num">${esc(me?.pos ?? '')}</td>`
      + `<td class="nowrap">${h.heroCards ? cardsHtml(h.heroCards) : '<span class="dim">—</span>'}</td>`
      + `<td class="nowrap">${cardsHtml(h.board)}</td>`
      + `<td class="td-num">${bb(h.pot, h.bb)}</td>`
      + `<td class="td-num">${resultCell(h)}</td>`
      + `<td class="nowrap">${decisionDots(h)}</td></tr>`;
  }).join('');
  handsEl.querySelector('#h-rows')!.innerHTML = rows;
  const empty = handsEl.querySelector<HTMLElement>('#h-empty')!;
  empty.hidden = list.length > 0;
  empty.textContent = hands.length === 0
    ? 'No hands kept yet. Every hand read at a PokerNow table from now on lands here, with what you knew at each of your decisions.'
    : 'No hand matches these filters.';
  handsEl.querySelector<HTMLElement>('#h-more')!.hidden = list.length <= hv.limit;
}

/** What the filters picked, for the review's title. */
function reviewLabel(): string {
  const parts = [
    hv.tournament === '__cash' ? 'cash tables' : hv.tournament ? tournaments.get(hv.tournament)?.name ?? hv.tournament : '',
    hv.table ? `table ${shortId(hv.table)}` : '',
    hv.pos ? `from ${hv.pos}` : '',
    hv.result ? `hands ${hv.result}` : '',
    hv.player ? `with "${hv.player}"` : '',
  ].filter(Boolean);
  return parts.length ? parts.join(', ') : 'all kept hands';
}

/** The tournament's structure, when every hand of yours in the filter is from one. */
function reviewContext(): { tournament?: string } {
  const slugs = new Set(filteredHands().filter(h => h.heroId).map(h => tables.get(h.gameId)?.tournament ?? ''));
  const t = slugs.size === 1 ? tournaments.get([...slugs][0]) : undefined;
  if (!t) return {};
  const sp = structurePressure(t.startingStack, t.levels, t.maxPerTable ?? 9);
  return {
    tournament: [
      t.name ?? t.slug,
      sp ? `starts ${Math.round(sp.startBB)} BB deep` : '',
      sp?.doublingMin ? `the big blind doubles every ${minutesText(sp.doublingMin)}${sp.speed ? ` (${sp.speed})` : ''}` : '',
    ].filter(Boolean).join(', '),
  };
}

// ── One hand ─────────────────────────────────────────────────────────────────

function handDrawer(): HTMLElement {
  let d = document.getElementById('hand-drawer');
  if (d) return d;
  d = document.createElement('aside');
  d.id = 'hand-drawer';
  d.className = 'drawer hand-drawer';
  d.hidden = true;
  d.innerHTML = `<div class="drawer-head"><div><h2 id="hd-title"></h2><div id="hd-sub" class="muted small"></div></div>
    <button class="icon" id="hd-close" title="Close">×</button></div><div class="drawer-body" id="hd-body"></div>`;
  document.body.appendChild(d);
  d.querySelector('#hd-close')!.addEventListener('click', closeHandDrawer);
  document.addEventListener('keydown', e => { if (e.key === 'Escape' && openKey) closeHandDrawer(); });
  return d;
}

export function closeHandDrawer(): void {
  openKey = null;
  const d = document.getElementById('hand-drawer');
  if (d) d.hidden = true;
  document.body.classList.remove('with-drawer');
  handsEl?.querySelectorAll('tr.sel').forEach(tr => tr.classList.remove('sel'));
}

function openHand(key: string): void {
  const h = hands.find(x => x.key === key);
  if (!h) return;
  openKey = key;
  handsEl?.querySelectorAll('tr[data-key]').forEach(tr => tr.classList.toggle('sel', (tr as HTMLElement).dataset.key === key));
  const d = handDrawer();
  d.hidden = false;
  document.body.classList.add('with-drawer');
  d.querySelector('#hd-title')!.innerHTML = `Hand #${h.handNumber} · ${tableLabel(h.gameId)}`;
  d.querySelector('#hd-sub')!.textContent = `${when(h.startedAt)}${h.endedAt ? `–${clock(h.endedAt)}` : ''} · blinds ${blindsText(h.sb, h.bb, h.ante)}`;
  d.querySelector('#hd-body')!.innerHTML = renderHand(h);
}

function renderHand(h: HandRecord): string {
  const nameOf = (id: string) => (id === h.heroId ? 'You' : h.players.find(p => p.id === id)?.name ?? id);
  const parts: string[] = [];

  // Pressure: where in the structure the hand fell.
  const t = tournamentOf(h.gameId);
  const levels = levelsOf(h.gameId);
  const level = levels ? levelOf(levels, h.sb, h.bb) : 0;
  const me = h.players.find(p => p.id === h.heroId);
  if (me && levels && level) {
    const start = levelStartAt(t, level, t ? levelFirstSeen(t).get(level) : tables.get(h.gameId)?.levels.find(l => l.sb === h.sb && l.bb === h.bb)?.first);
    const sp = spotPressure(me.stack, h.sb, h.bb, h.ante ?? 0, h.players.length, { level, levels, levelStart: start, at: h.startedAt });
    if (sp) {
      parts.push(`<div class="d-block pressure z-${sp.zone}"><div class="d-label">Pressure${t ? ` · ${esc(t.name ?? t.slug)}` : ''}</div>`
        + `Level ${level}${sp.nextInMin !== undefined ? `, next in ${minutesText(sp.nextInMin)}` : ''}. `
        + `You started the hand with <b>${sp.bbDepth.toFixed(0)} BB</b>, M <b>${sp.m.toFixed(1)}</b> (${sp.zone}: ${esc(ZONE_TEXT[sp.zone])})`
        + (sp.bbDepthNext !== undefined ? `; after the next level the same stack is ${sp.bbDepthNext.toFixed(0)} BB, M ${sp.mNext?.toFixed(1)}.` : '.')
        + `</div>`);
    }
  }

  // Result next to decision quality, kept apart on purpose.
  if (h.heroId) {
    const r = heroResult(h);
    const q = h.decisions.filter(isQuestionable);
    const loss = evLossOf(h);
    const res = r === 'won' || r === 'lost' ? `You ${r} ${bb(Math.abs(h.heroNet ?? 0), h.bb)}` : r === 'folded' ? 'You folded' : 'Even';
    let verdict: string;
    if (!h.decisions.length) verdict = 'No decision snapshot for this hand (read after it was played, or you were not at the table).';
    else if (!q.length) verdict = r === 'lost' ? 'Lost, but the decisions held up by the odds: the result, not the play.' : 'The decisions held up by the odds.';
    else verdict = `${q.length} questionable decision${q.length > 1 ? 's' : ''}, ${bb(loss, h.bb)} given up by the odds`
      + (r === 'won' ? ': it won this time, the decision was still off.' : '.');
    parts.push(`<div class="d-block"><div class="hand-cards">${cardsHtml(h.heroCards)}<span class="board">${cardsHtml(h.board)}</span></div>`
      + `<div class="hand-result ${r === 'won' ? 'pos' : r === 'lost' ? 'neg' : ''}">${res}</div><div class="muted">${verdict}</div></div>`);
  } else {
    parts.push(`<div class="d-block"><div class="hand-cards"><span class="board">${cardsHtml(h.board)}</span></div><div class="muted">You were not dealt in.</div></div>`);
  }

  // Decisions, with what was known at each.
  if (h.decisions.length) {
    parts.push(`<div class="d-block"><div class="d-label">Your decisions</div>${h.decisions.map(d => renderDecision(d, h)).join('')}</div>`);
  }

  // Players.
  parts.push(`<div class="d-block"><div class="d-label">Players</div><table class="grid mini-grid"><tbody>`
    + h.players.map(p => `<tr${p.id === h.heroId ? ' class="me"' : ''}><td class="td-num">${p.seat}</td><td>${esc(p.pos ?? '')}</td>`
      + `<td>${esc(p.id === h.heroId ? `You (${p.name})` : p.name)}</td><td class="td-num">${bb(p.stack, h.bb)}</td>`
      + `<td class="nowrap">${p.shown ? cardsHtml(p.shown) : ''}</td>`
      + `<td class="td-num">${p.net !== undefined && p.net !== 0 ? `<span class="${p.net > 0 ? 'pos' : 'neg'}">${bb(p.net, h.bb, true)}</span>` : ''}</td></tr>`).join('')
    + `</tbody></table></div>`);

  // Actions by street.
  const streets: Array<[string, number]> = [['preflop', 0], ['flop', 3], ['turn', 4], ['river', 5]];
  const lines = streets.map(([st, n]) => {
    const acts = h.actions.filter(a => a.st === st);
    if (!acts.length && (st === 'preflop' || h.board.length < n)) return '';
    const board = st === 'preflop' ? '' : ` ${cardsHtml(h.board.slice(0, n))}`;
    const text = acts.map(a => {
      const who = esc(nameOf(a.p));
      const amt = a.a !== undefined ? ` ${a.a.toLocaleString('en')}` : '';
      const verb = ACTION_VERB[a.t] ?? a.t;
      return `<span class="${a.p === h.heroId ? 'me' : ''}">${who} ${verb}${a.t === 'fold' || a.t === 'check' ? '' : amt}${a.ai ? ' (all in)' : ''}</span>`;
    }).join(', ');
    return `<div class="street"><b>${st[0].toUpperCase()}${st.slice(1)}</b>${board}<div>${text || '<span class="dim">—</span>'}</div></div>`;
  }).join('');
  parts.push(`<div class="d-block"><div class="d-label">Action</div>${lines}`
    + `<div class="muted small">Pot ${bb(h.pot, h.bb)} (${h.pot.toLocaleString('en')})`
    + `${h.winners.length ? ` · ${h.winners.map(w => esc(nameOf(w))).join(', ')} won` : ''}</div></div>`);

  parts.push(`<div class="d-block small muted">Key <code>${esc(h.key)}</code> · <a href="https://www.pokernow.com/games/${encodeURIComponent(h.gameId)}" target="_blank" rel="noopener">open the table</a></div>`);
  return parts.join('');
}

function renderDecision(d: DecisionRec, h: HandRecord): string {
  const eq = judgedEquity(d);
  const needed = d.toCall > 0 ? d.toCall / (d.potTotal + d.toCall) : undefined;
  const sp = spotPressure(d.stack, d.sb || h.sb, d.bb || h.bb, h.ante ?? 0, d.seated || h.players.length);
  const kind = d.verdict?.kind ?? 'info';
  const bar = `<div class="eqbar" title="Equity ${pct(eq)}${needed !== undefined ? `, a call needs ${pct(needed)}` : ''}">`
    + `<i style="width:${Math.round(eq * 100)}%"></i>${needed !== undefined ? `<b style="left:${Math.round(needed * 100)}%"></b>` : ''}</div>`;
  const facts = [
    `equity <b>${pct(eq)}</b>${d.vsRange ? ` vs range (${pct(d.equity)} vs a random hand)` : ''}`,
    needed !== undefined ? `call ${d.toCall.toLocaleString('en')} into ${d.potTotal.toLocaleString('en')}: needs <b>${pct(needed)}</b>` : `pot ${d.potTotal.toLocaleString('en')}, nothing to call`,
    sp ? `stack ${sp.bbDepth.toFixed(0)} BB, M ${sp.m.toFixed(1)}` : '',
    d.spr !== undefined ? `SPR ${d.spr < 10 ? d.spr.toFixed(1) : Math.round(d.spr)}` : '',
  ].filter(Boolean).join(' · ');
  const range = d.vsRange
    ? `<div class="small">Facing ${esc(d.vsRange.name)}'s ${esc(d.vsRange.kind.toLowerCase())}: likely ≈${Math.round(d.vsRange.share * 100)}% `
      + `<span class="rng">${esc(d.vsRange.text)}</span> <span class="dim">(${d.vsRange.sample ? `from ${esc(d.vsRange.basis)}, ${d.vsRange.sample} chances` : esc(d.vsRange.basis)})</span></div>` : '';
  const reads = d.reads.length
    ? `<div class="small reads">${d.reads.map(r => `<span><b>${esc(r.name)}</b> ${r.type ? `<span class="type t-${esc(r.type.toLowerCase())}">${esc(r.type)}</span> ` : ''}`
      + `<span class="dim">${Math.round(r.vpip * 100)}/${Math.round(r.pfr * 100)} · ${r.n}h</span>${r.read ? ` · ${esc(r.read)}` : ''}</span>`).join('')}</div>` : '';
  return `<div class="decision dk-${kind}">
    <div class="dec-head"><span class="dec-street">${esc(d.street)}</span> ${cardsHtml(d.board)} <b>${esc(actionText(d))}</b>
      <span class="dec-verdict">${esc(verdictLabel[kind])}${d.verdict?.evLoss && isQuestionable(d) ? ` · −${bb(d.verdict.evLoss, d.bb || h.bb)}` : ''}</span></div>
    ${bar}<div class="small">${facts}</div>${range}${reads}
    ${d.verdict ? `<div class="small verdict-text">${esc(d.verdict.text)}</div>` : ''}
  </div>`;
}

// ── Tables tab ───────────────────────────────────────────────────────────────

let tablesEl: HTMLElement | null = null;
const openTournaments = new Set<string>();

/** Tables and tournaments the extension has read, most recent first. */
export async function renderTablesTab(el: HTMLElement, cursors: Record<string, number>): Promise<void> {
  if (tablesEl !== el) {
    tablesEl = el;
    el.addEventListener('click', e => {
      const slug = (e.target as Element).closest<HTMLElement>('[data-tourn-toggle]')?.dataset.tournToggle;
      if (!slug) return;
      if (openTournaments.has(slug)) openTournaments.delete(slug); else openTournaments.add(slug);
      void renderTablesTab(el, lastCursors);
    });
    el.addEventListener('change', e => {
      const sel = (e.target as Element).closest<HTMLSelectElement>('select[data-link]');
      if (sel) void linkTable(sel.dataset.link!, sel.value);
    });
  }
  lastCursors = cursors;
  if (!loadedAt) await loadHandData();

  const ts = [...tournaments.values()].sort((a, b) => (b.startedAt ?? b.scheduledStart ?? b.fetchedAt) - (a.startedAt ?? a.scheduledStart ?? a.fetchedAt));
  const tournHtml = ts.length
    ? ts.map(renderTournament).join('')
    : '<p class="muted">None yet. Open a tournament\'s lobby on PokerNow once (before or during it): its starting stack and blind levels are read from there, and the tables you play are linked to it.</p>';

  const ids = new Set<string>([...tables.keys(), ...Object.keys(cursors)]);
  const list = [...ids].map(id => ({ id, t: tables.get(id), cursor: cursors[id] }))
    .sort((a, b) => (b.t?.lastSeen ?? 0) - (a.t?.lastSeen ?? 0));
  const handCount = new Map<string, { all: number; mine: number }>();
  for (const h of hands) {
    const c = handCount.get(h.gameId) ?? { all: 0, mine: 0 };
    c.all++;
    if (h.heroId) c.mine++;
    handCount.set(h.gameId, c);
  }
  const tournOptions = (cur?: string) => `<option value="">cash / none</option>`
    + ts.map(t => `<option value="${esc(t.slug)}"${t.slug === cur ? ' selected' : ''}>${esc(t.name ?? t.slug)}</option>`).join('');
  const tableRows = list.map(({ id, t, cursor }) => {
    const c = handCount.get(id) ?? { all: 0, mine: 0 };
    const levels = t?.levels ?? [];
    const lvlText = levels.length
      ? levels.map((l, i) => `${blindsText(l.sb, l.bb)}${i + 1 < levels.length ? ` <small>${minutesText((levels[i + 1].first - l.first) / 60_000)}</small>` : ''}`).join(' → ')
      : '<span class="dim">—</span>';
    let pressure = '';
    if (t && !t.tournament) {
      const inf = inferredLevels(t);
      const sp = inf && t.startStack ? structurePressure(t.startStack, inf) : null;
      if (sp?.speed) pressure = `<div class="small">${speedLine(sp)}</div>`;
      else if (inf) pressure = '<div class="small dim">The blinds go up: a tournament without its lobby. Open the lobby to get the full structure.</div>';
    }
    const via = t?.linkedBy ? ` <small class="dim" title="How the table was linked">${{ lobby: 'from its lobby', moved: 'moved from another table', blinds: 'by its blinds', manual: 'by you' }[t.linkedBy]}</small>` : '';
    return `<tr><td><code>${esc(shortId(id))}</code> <a href="https://www.pokernow.com/games/${encodeURIComponent(id)}" target="_blank" rel="noopener">open</a></td>`
      + `<td>${ts.length ? `<select data-link="${esc(id)}">${tournOptions(t?.tournament)}</select>${via}` : '<span class="dim">cash</span>'}</td>`
      + `<td>${lvlText}${pressure}</td>`
      + `<td class="td-num">${c.all ? `${c.all}${c.mine ? ` <small>(${c.mine} yours)</small>` : ''}` : '<span class="dim">0</span>'}</td>`
      + `<td class="td-num">${cursor ? `#${cursor}` : '—'}</td>`
      + `<td class="td-num">${t ? when(t.lastSeen) : '—'}</td></tr>`;
  }).join('');

  el.innerHTML = `<h2 class="sec">Tournaments</h2>${tournHtml}
    <h2 class="sec">Tables</h2>
    ${list.length ? `<div class="table-wrap"><table class="grid tables-grid"><thead><tr>
      <th class="th-name">Table</th><th class="th-name">Tournament</th><th class="th-name">Blinds seen (time at each)</th>
      <th>Hands kept</th><th>Log read to</th><th>Last seen</th></tr></thead><tbody>${tableRows}</tbody></table></div>`
      : '<p class="lead">No tables yet. Open a PokerNow table with the extension running.</p>'}`;
}

let lastCursors: Record<string, number> = {};

async function linkTable(gameId: string, slug: string): Promise<void> {
  const t = (await getTable(gameId)) ?? { gameId, firstSeen: Date.now(), lastSeen: Date.now(), hands: 0, levels: [] };
  if (slug) { t.tournament = slug; t.linkedBy = 'manual'; } else { delete t.tournament; delete t.linkedBy; }
  await putTable(t);
  await loadHandData();
  if (tablesEl) await renderTablesTab(tablesEl, lastCursors);
}

function speedLine(sp: StructurePressure): string {
  const parts = [`Starts <b>${Math.round(sp.startBB)} BB</b> deep`];
  if (sp.doublingMin) parts.push(`the big blind doubles every <b>${minutesText(sp.doublingMin)}</b>${sp.speed ? ` (<b>${sp.speed}</b>)` : ''}`);
  if (sp.at20bb) parts.push(`a starting stack is 20 BB at level ${sp.at20bb.level}${sp.at20bb.startMin != null ? ` (${minutesText(sp.at20bb.startMin)} in)` : ''}`);
  if (sp.at10bb) parts.push(`10 BB at level ${sp.at10bb.level}${sp.at10bb.startMin != null ? ` (${minutesText(sp.at10bb.startMin)})` : ''}`);
  return parts.join(' · ');
}

function renderTournament(t: TournamentRecord): string {
  const sp = structurePressure(t.startingStack, t.levels, t.maxPerTable ?? 9);
  const mine = hands.filter(h => h.heroId && tables.get(h.gameId)?.tournament === t.slug);
  const sums = levelSummaries(mine, t.levels);
  const byLevel = new Map<number, LevelSummary>(sums.map(s => [s.level, s]));
  const startAt = t.startedAt ?? t.scheduledStart;
  const meta = [
    t.club ? esc(t.club) : '',
    t.buyIn ? `buy-in ${t.buyIn.toLocaleString('en')}` : '',
    `starting stack ${t.startingStack.toLocaleString('en')}`,
    `${t.levels.length} levels`,
    t.rebuys ? `${t.rebuys} rebuys` : '',
    t.lateRegLevel ? `late registration to level ${t.lateRegLevel}` : '',
    t.decisionSeconds ? `${t.decisionSeconds} s to act` : '',
    startAt ? `${t.startedAt ? 'started' : 'starts'} ${when(startAt)}` : '',
    t.status ? esc(t.status) : '',
  ].filter(Boolean).join(' · ');
  const open = openTournaments.has(t.slug);

  let running = 0;
  const rows = sp?.levels.map(l => {
    const s = byLevel.get(l.level);
    if (s) running += s.evLoss;
    const played = s
      ? `<td class="td-num">${s.hands}</td><td class="td-num">${s.played}</td>`
        + `<td class="td-num"><span class="${s.net >= 0 ? 'pos' : 'neg'}">${bb(s.net, l.bb, true)}</span></td>`
        + `<td class="td-num">${s.startStack !== undefined ? bb(s.startStack, l.bb) : '—'}</td>`
        + `<td class="td-num">${s.questionable ? `<span class="warn">${s.questionable}</span>` : '0'}</td>`
        + `<td class="td-num">${s.evLoss > 0.5 ? `<span class="neg">−${bb(s.evLoss, l.bb)}</span>` : '—'}</td>`
        + `<td class="td-num">${running > 0.5 ? `${Math.round((running / t.startingStack) * 1000) / 10}%` : '—'}</td>`
      : '<td colspan="7"></td>';
    return `<tr${s ? ' class="played"' : ''}><td class="td-num">${l.level}</td><td class="td-num">${blindsText(l.sb, l.bb, l.ante)}</td>`
      + `<td class="td-num">${minutesText(l.minutes)}</td><td class="td-num">${l.startMin != null ? minutesText(l.startMin) : '—'}</td>`
      + `<td class="td-num depth-${l.bbDepth >= 50 ? 'deep' : l.bbDepth >= 20 ? 'mid' : l.bbDepth >= 10 ? 'short' : 'push'}">${Math.round(l.bbDepth)} BB</td>`
      + `<td class="td-num">${l.m.toFixed(1)}</td>${played}</tr>`;
  }).join('') ?? '';

  return `<div class="card tourn">
    <div class="tourn-head"><h2>${esc(t.name ?? t.slug)}</h2>
      <button data-tourn-toggle="${esc(t.slug)}">${open ? 'Hide' : 'Show'} structure${mine.length ? ' and your play' : ''}</button></div>
    <p class="muted small">${meta}</p>
    ${sp ? `<p>${speedLine(sp)}</p>${sp.speed ? `<p class="muted small">${esc(SPEED_TEXT[sp.speed])}</p>` : ''}` : ''}
    ${mine.length ? `<p class="small">You: ${mine.length} hands kept at ${new Set(mine.map(h => h.gameId)).size} table(s)${running > 0.5 ? `, ${Math.round(running).toLocaleString('en')} chips given up by the odds (${Math.round((running / t.startingStack) * 1000) / 10}% of a starting stack)` : ''}.</p>` : ''}
    ${open && sp ? `<div class="table-wrap"><table class="grid struct-grid"><thead><tr>
      <th>Level</th><th>Blinds (ante)</th><th>Length</th><th>Starts</th><th title="A starting stack in big blinds">Start stack</th><th title="A starting stack over one orbit of blinds and antes">M</th>
      <th title="Hands you were dealt">Hands</th><th title="Hands you played">Played</th><th>Result</th><th title="Your stack at the level's first hand">Your stack</th>
      <th title="Clear calls or folds against the odds">Off</th><th title="Chips given up by the odds, in the level's big blinds">Given up</th>
      <th title="Running total of chips given up, as a share of the starting stack">Total</th></tr></thead><tbody>${rows}</tbody></table></div>
      <p class="muted small">Chips given up early look small in big blinds at the time; the running total shows them as a share of the stack you started with, which is what the later levels have to be played with.</p>` : ''}
  </div>`;
}

// ── Live ─────────────────────────────────────────────────────────────────────

/** The hand database changed (a table stored hands): read it again and repaint what is visible. */
export async function refreshHandData(): Promise<void> {
  await loadHandData();
  if (handsEl && !handsEl.hidden) { fillHandFilters(); renderHandRows(); }
  if (tablesEl && !tablesEl.hidden) await renderTablesTab(tablesEl, lastCursors);
}
