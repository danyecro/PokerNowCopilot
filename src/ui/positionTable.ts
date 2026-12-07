import type {
  Card, PlayerStats, PositionBucket, PositionCounters, PostflopCounters, PostflopRole, RingSize,
} from '../shared/types';
import { cardToString } from '../parser/cardUtils';

// A plain-data view of one player's stats split by seat and by in/out of
// position. No verdicts and no colouring beyond "this cell rests on few hands":
// the point is to put the counted numbers next to what you saw at the table and
// check them, before anything is built on top.
//
// Pure — stats in, HTML out — so the same function can run over stored stats
// without a browser.

export const SEAT_ORDER: PositionBucket[] = ['EP', 'MP', 'CO', 'BTN', 'SB', 'BB'];
export const RING_ORDER: RingSize[] = ['full', 'short', 'hu'];
export const RING_LABEL: Record<RingSize, string> = {
  full: 'Full ring 7+',
  short: 'Short 3–6',
  hu: 'Heads-up',
};

/** A rate over fewer samples than this is shown dimmed. */
export const THIN = 5;
/** Showdown rows listed per table size. */
const SHOWDOWN_ROWS = 12;

const n = (v: number | undefined): number => v ?? 0;

function esc(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

/** "63%" with the raw "5/8" beside it; dimmed when the sample is small. */
function rate(num: number, den: number): string {
  if (den <= 0) return '<td class="none">–</td>';
  const pct = Math.round((num / den) * 100);
  return `<td class="rate${den < THIN ? ' thin' : ''}"><b>${pct}%</b> <small>${num}/${den}</small></td>`;
}

const count = (v: number | undefined): string => `<td class="num">${n(v)}</td>`;

/** Column header: label plus an optional tooltip explaining how it is counted. */
type Head = string | [label: string, tip: string];

function table(title: string, head: Head[], body: string[], foot = ''): string {
  if (body.length === 0) return '';
  const cols = head.map(h => (typeof h === 'string'
    ? `<th>${h}</th>`
    : `<th title="${esc(h[1])}">${h[0]}</th>`)).join('');
  return `<table class="pos-table"><caption>${esc(title)}</caption>`
    + `<thead><tr>${cols}</tr></thead><tbody>${body.join('')}</tbody>`
    + (foot ? `<tfoot>${foot}</tfoot>` : '')
    + '</table>';
}

// ── What exists ──────────────────────────────────────────────────────────────

export interface RingSummary { ring: RingSize; hands: number }

/** Table sizes this player has been counted at, with the hands behind each. */
export function ringsWithData(stats: PlayerStats): RingSummary[] {
  const hands: Partial<Record<RingSize, number>> = {};
  for (const [key, cell] of Object.entries(stats.positional ?? {})) {
    const ring = key.split(':')[0] as RingSize;
    hands[ring] = n(hands[ring]) + n(cell.hands);
  }
  for (const key of Object.keys(stats.postflop ?? {})) {
    const ring = key.split(':')[0] as RingSize;
    if (hands[ring] === undefined) hands[ring] = 0;
  }
  return RING_ORDER.filter(r => hands[r] !== undefined).map(ring => ({ ring, hands: n(hands[ring]) }));
}

/** The table size with the most hands behind it — what to show until one is picked. */
export function defaultRing(rings: RingSummary[]): RingSize | undefined {
  return [...rings].sort((a, b) => b.hands - a.hands)[0]?.ring;
}

/** Hands counted by seat. Fewer than `handsSeen` for players seen before the position rework. */
export function positionalHands(stats: PlayerStats): number {
  return Object.values(stats.positional ?? {}).reduce((sum, cell) => sum + n(cell.hands), 0);
}

// ── Preflop ──────────────────────────────────────────────────────────────────

interface SeatCell { seat: PositionBucket; c: PositionCounters }

function seatCells(stats: PlayerStats, ring: RingSize): SeatCell[] {
  const out: SeatCell[] = [];
  for (const seat of SEAT_ORDER) {
    const c = stats.positional?.[`${ring}:${seat}`];
    if (c) out.push({ seat, c });
  }
  return out;
}

function preflopBySeat(cells: SeatCell[]): string {
  const dealt = cells.filter(x => n(x.c.hands) > 0);
  const sum = { hands: 0, vpip: 0, pfr: 0, rfi: 0, rfiOpp: 0, limp: 0 };
  const body = dealt.map(({ seat, c }) => {
    sum.hands += n(c.hands); sum.vpip += n(c.vpip); sum.pfr += n(c.pfr);
    sum.rfi += n(c.rfi); sum.rfiOpp += n(c.rfiOpp); sum.limp += n(c.limp);
    return `<tr><th>${seat}</th>${count(c.hands)}`
      + `${rate(n(c.vpip), n(c.hands))}${rate(n(c.pfr), n(c.hands))}`
      + `${rate(n(c.rfi), n(c.rfiOpp))}${rate(n(c.limp), n(c.hands))}</tr>`;
  });
  const foot = dealt.length > 1
    ? `<tr><th>All</th>${count(sum.hands)}${rate(sum.vpip, sum.hands)}${rate(sum.pfr, sum.hands)}`
      + `${rate(sum.rfi, sum.rfiOpp)}${rate(sum.limp, sum.hands)}</tr>`
    : '';
  return table('Preflop by seat', [
    'Seat',
    ['Hands', 'Hands dealt in from this seat'],
    ['VPIP', 'Put money in voluntarily (a call or a raise, not a blind posted)'],
    ['PFR', 'Raised preflop'],
    ['RFI', 'Raised first in: opened a pot nobody had entered. The opportunity is every time the action reached him with nobody in yet (never counted for the big blind).'],
    ['Limp', 'Called into a pot nobody had raised, or completed from the small blind'],
  ], body, foot);
}

type OpenCell = { opp: number; fold: number; call: number; threeBet: number };
const zeroOpen = (): OpenCell => ({ opp: 0, fold: 0, call: 0, threeBet: 0 });
const addOpen = (a: OpenCell, b: Partial<OpenCell> | undefined): OpenCell => ({
  opp: a.opp + n(b?.opp), fold: a.fold + n(b?.fold),
  call: a.call + n(b?.call), threeBet: a.threeBet + n(b?.threeBet),
});
const openCells = (o: OpenCell): string =>
  `${count(o.opp)}${rate(o.fold, o.opp)}${rate(o.call, o.opp)}${rate(o.threeBet, o.opp)}`;

/**
 * First decision facing exactly one raise, grouped by the seat the raiser sat
 * in. Under each raiser the seats it was answered from — so "BB against a
 * button open" and "BB against an early-position open" stand apart.
 */
function facingAnOpen(cells: SeatCell[]): string {
  const body: string[] = [];
  let total = zeroOpen();
  let groups = 0;
  for (const opener of SEAT_ORDER) {
    const defenders = cells
      .map(({ seat, c }) => ({ seat, v: addOpen(zeroOpen(), c.vsOpen?.[opener]) }))
      .filter(x => x.v.opp > 0);
    if (defenders.length === 0) continue;
    const sum = defenders.reduce((acc, x) => addOpen(acc, x.v), zeroOpen());
    total = addOpen(total, sum);
    groups++;
    body.push(`<tr class="grp"><th>vs ${opener} open</th>${openCells(sum)}</tr>`);
    for (const d of defenders) body.push(`<tr class="sub"><th>in ${d.seat}</th>${openCells(d.v)}</tr>`);
  }
  return table('Facing a raise (3-bet spot)', [
    'Raiser',
    ['Faced', 'First decision facing exactly one raise'],
    'Fold', 'Call',
    ['3-bet', 'Re-raised'],
  ], body, groups > 1 ? `<tr><th>All</th>${openCells(total)}</tr>` : '');
}

/** Opened, got 3-bet — what he did next, by the seat he opened from. */
function facingA3bet(cells: SeatCell[]): string {
  const rows = cells.filter(x => n(x.c.vs3betOpp) > 0);
  const sum = { opp: 0, fold: 0, call: 0, four: 0 };
  const line = (opp: number, fold: number, call: number, four: number): string =>
    `${count(opp)}${rate(fold, opp)}${rate(call, opp)}${rate(four, opp)}`;
  const body = rows.map(({ seat, c }) => {
    sum.opp += n(c.vs3betOpp); sum.fold += n(c.vs3betFold);
    sum.call += n(c.vs3betCall); sum.four += n(c.vs3bet4bet);
    return `<tr><th>${seat}</th>${line(n(c.vs3betOpp), n(c.vs3betFold), n(c.vs3betCall), n(c.vs3bet4bet))}</tr>`;
  });
  return table('Opened, then faced a 3-bet', [
    ['Seat', 'The seat he opened from'], 'Faced', 'Fold', 'Call', ['4-bet', 'Re-raised the 3-bet'],
  ], body, rows.length > 1 ? `<tr><th>All</th>${line(sum.opp, sum.fold, sum.call, sum.four)}</tr>` : '');
}

// ── Postflop ─────────────────────────────────────────────────────────────────

const ROLES: Array<{ role: PostflopRole; label: string }> = [
  { role: 'ip', label: 'In position' },
  { role: 'oop', label: 'Out of position' },
];

interface RoleCell { label: string; c: PostflopCounters }

function roleCells(stats: PlayerStats, ring: RingSize): RoleCell[] {
  const out: RoleCell[] = [];
  for (const { role, label } of ROLES) {
    const c = stats.postflop?.[`${ring}:${role}`];
    if (c) out.push({ label, c });
  }
  return out;
}

const POSITION_TIP = 'Worked out street by street: in position = last to act among the players still in the hand.';

function postflopActions(rows: RoleCell[]): string {
  const body = rows.map(({ label, c }) => {
    const aggressive = n(c.bets) + n(c.raises);
    const af = n(c.calls) === 0 ? (aggressive > 0 ? '∞' : '–') : (aggressive / n(c.calls)).toFixed(1);
    return `<tr><th>${label}</th>${count(c.bets)}${count(c.raises)}${count(c.calls)}`
      + `${count(c.checks)}${count(c.folds)}<td class="num" title="(bets + raises) / calls">${af}</td></tr>`;
  });
  return table('Postflop actions', [
    ['Role', POSITION_TIP], 'Bet', 'Raise', 'Call', 'Check', 'Fold', ['AF', '(bets + raises) / calls'],
  ], body);
}

function postflopRates(rows: RoleCell[]): string {
  const body = rows.map(({ label, c }) =>
    `<tr><th>${label}</th>${rate(n(c.cbet), n(c.cbetOpp))}`
    + `${rate(n(c.foldToCbet), n(c.foldToCbetOpp))}${rate(n(c.foldToBet), n(c.facingBet))}</tr>`);
  return table('Postflop rates', [
    ['Role', POSITION_TIP],
    ['C-bet', 'Preflop aggressor, first to act on the flop with nobody having bet: how often he bet'],
    ['Fold to c-bet', 'Facing the preflop aggressor\'s first flop bet: how often he folded'],
    ['Fold to bet', 'Any street: folded when facing a bet or raise'],
  ], body);
}

// ── Showdowns ────────────────────────────────────────────────────────────────

function cardHtml(card: Card): string {
  const red = card.suit === 'h' || card.suit === 'd';
  return `<span class="${red ? 'red' : 'blk'}">${esc(cardToString(card))}</span>`;
}

function showdowns(stats: PlayerStats, ring: RingSize): string {
  const records = (stats.showdowns ?? []).filter(r => r.ring === ring).slice(-SHOWDOWN_ROWS).reverse();
  const body = records.map(r =>
    `<tr><td class="num">#${n(r.handNum)}</td>`
    + `<td class="cards">${r.cards.map(cardHtml).join(' ')}</td>`
    + `<th>${esc(String(r.pos))}</th><td>${esc(String(r.entry))}</td>`
    + `<td>${esc(r.aggressionStreet ?? '–')}</td>`
    + `<td class="${r.won ? 'win' : 'loss'}">${r.won ? 'won' : 'lost'}</td>`
    + `<td class="num">${n(r.potBB)}</td></tr>`);
  return table('Showdowns, latest first', [
    ['Hand', 'Hand number in the table log'],
    'Cards',
    ['Seat', 'Where he sat'],
    ['Entry', 'How he got into the pot: his highest preflop raise (open, 3bet, 4bet), else call, limp or check'],
    ['Last bet', 'Last street he bet or raised on'],
    'Result',
    ['Pot', 'Pot in big blinds'],
  ], body);
}

// ── Whole view ───────────────────────────────────────────────────────────────

// The view comes in three parts so the table overlay can show each behind its
// own fold-out; the side panel still shows them all at once.

/** Preflop by seat, facing an open, and the opener facing a 3-bet. Empty when there is nothing. */
export function renderSeatTables(stats: PlayerStats, ring: RingSize): string {
  const cells = seatCells(stats, ring);
  return preflopBySeat(cells) + facingAnOpen(cells) + facingA3bet(cells);
}

/** Postflop actions and rates in and out of position. Empty when there is nothing. */
export function renderPostflopTables(stats: PlayerStats, ring: RingSize): string {
  const roles = roleCells(stats, ring);
  return postflopActions(roles) + postflopRates(roles);
}

/** The latest showdowns at this table size. Empty when there are none. */
export function renderShowdownTable(stats: PlayerStats, ring: RingSize): string {
  return showdowns(stats, ring);
}

export const POSITION_LEGEND =
  'EP = UTG and UTG+1, MP = the seats in between (MP, HJ), then CO, BTN, SB, BB. '
  + `Dimmed = fewer than ${THIN} samples. Counted from the table log, so hands seen before the `
  + 'position rework are in the totals above but not in these tables.';

/** The tables for one player at one table size. */
export function renderPositionDetail(stats: PlayerStats, ring: RingSize): string {
  const tables = renderSeatTables(stats, ring)
    + renderPostflopTables(stats, ring)
    + renderShowdownTable(stats, ring);
  if (!tables) {
    return '<span class="placeholder">No seat data at this table size yet — it fills in as hands finish.</span>';
  }
  return tables + `<div class="pos-legend">${POSITION_LEGEND}</div>`;
}
