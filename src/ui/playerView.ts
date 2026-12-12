import type { PlayerStats, PositionBucket, RingSize } from '../shared/types';
import { playerType, TYPE_INFO, MIN_HANDS_FOR_TYPE } from '../stats/playerType';
import { overallCells, renderStatGrid } from './statGrid';
import { computeReads, dominantRing, markCell, readRing, readValue, type CellMark, type StatRead } from '../stats/reads';
import {
  POSITION_LEGEND, RING_LABEL, positionalHands, renderPostflopTables,
  renderSeatTables, renderShowdownTable, ringsWithData,
} from './positionTable';
import { MIN_RANGE_SAMPLE, openingRange, shownText, threeBetRange, fourBetRange, type RangeEstimate } from '../stats/ranges';

// One player's numbers, as the table's player panel and the player database
// both show them. Pure: stats in, HTML out. The caller keeps which fold-outs
// are open and which table size is picked (ring chips carry `data-ring`, the
// exploit button `data-act="exploit"`, each fold-out `data-sec`).

export type Section = 'rng' | 'seat' | 'pos' | 'sd' | 'more';

export interface ViewOptions {
  isHero: boolean;
  /** Table size to read at; picked from the hands when unset or without data. */
  ring?: RingSize;
  /** Size of the table being played, preferred when there are enough hands from it. */
  tableRing?: RingSize;
  /** Fold-outs shown open. */
  open: Set<Section>;
  /** Show the 🎯 exploit button. */
  exploit: boolean;
}

/** Reads listed before the rest go behind a fold-out. */
const READS_SHOWN = 5;

export function esc(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

/**
 * One player's numbers as HTML: type and counter-strategy, the overall grid
 * (coloured against the norms of their main table size), the exploit button,
 * then at one table size what stands out, likely ranges and the split tables.
 * Returns the table size it settled on.
 */
export function renderPlayerView(stats: PlayerStats, opts: ViewOptions): { html: string; ring?: RingSize } {
  const { isHero } = opts;
  let ring = opts.ring;
  const type = playerType(stats);
  const head = type
    ? `<div class="pp-type"><span class="sb-type t-${type.toLowerCase()}">${type}</span> ${esc(TYPE_INFO[type].plays)}</div>`
      + (isHero
        ? '<div class="pp-counter">This is how your numbers look to an opponent who tracks you.</div>'
        : `<div class="pp-counter">${esc(TYPE_INFO[type].counter)}</div>`)
    : `<div class="pp-type muted">${stats.handsSeen < MIN_HANDS_FOR_TYPE
      ? `Type shown from ${MIN_HANDS_FOR_TYPE} hands.`
      : 'Numbers sit between two types.'}</div>`;

  const actions = isHero || !opts.exploit ? '' : `
    <div class="pp-actions">
      <button data-act="exploit" title="Ask the AI how to exploit this player; the answer opens in the AI window">🎯 Exploit read</button>
    </div>`;

  const rings = ringsWithData(stats);
  if (!ring || !rings.some(r => r.ring === ring)) ring = readRing(stats, opts.tableRing) ?? rings[0]?.ring;
  const bySeat = positionalHands(stats);

  // The overall grid mixes every table size; colour it only when one size holds almost all hands.
  const cells = overallCells(stats);
  const marks: Record<string, CellMark> = {};
  const gridRing = dominantRing(stats);
  if (gridRing) {
    for (const cell of cells) {
      const mark = markCell(cell.label, cell.num, cell.den, gridRing);
      if (mark) marks[cell.label] = mark;
    }
  }

  let split = '';
  if (ring) {
    const chips = rings.map(r =>
      `<button class="ring-chip" data-ring="${r.ring}"${r.ring === ring ? ' data-on' : ''}>`
      + `${RING_LABEL[r.ring]} <small>${r.hands}</small></button>`).join('');
    const sd = (stats.showdowns ?? []).filter(r => r.ring === ring).length;
    split = `<div class="pp-rings">${chips}</div>`
      + renderReads(computeReads(stats, ring), ring, isHero, opts.open)
      + fold(opts.open, 'rng', 'Likely ranges', renderRanges(stats, ring))
      + fold(opts.open, 'seat', 'By seat', renderSeatTables(stats, ring))
      + fold(opts.open, 'pos', 'In / out of position', renderPostflopTables(stats, ring))
      + fold(opts.open, 'sd', `Showdowns <small>${sd}</small>`, renderShowdownTable(stats, ring))
      + `<div class="pos-legend">${POSITION_LEGEND}</div>`;
  } else {
    split = '<p class="placeholder">No seat data yet: it fills in as hands finish.</p>';
  }

  const html = head
    + `<div class="pp-sub">All seats and table sizes · ${stats.handsSeen} hands`
    + (bySeat < stats.handsSeen ? ` · ${bySeat} split by seat` : '')
    + (gridRing ? ` · colours against ${RING_LABEL[gridRing].toLowerCase()} norms` : '') + '</div>'
    + renderStatGrid(cells, marks)
    + actions
    + split;
  return { html, ring };
}

/** What stands out at the chosen table size, strongest first. */
function renderReads(reads: StatRead[], ring: RingSize, isHero: boolean, open: Set<Section>): string {
  // Counted at this table size only (showdowns excepted), unlike the grid above.
  const head = `<div class="rd-head">Stand-out numbers <small>at ${RING_LABEL[ring].toLowerCase()} tables only · ● sure · ○ leaning</small></div>`;
  if (reads.length === 0) {
    return head + '<p class="placeholder">Nothing stands out at this table size yet. '
      + 'A number is only called out once the hands back it.</p>';
  }
  const row = (r: StatRead): string => {
    const value = readValue(r);
    const range = r.typical ? ` · normal ${r.typical[0]}–${r.typical[1]}%` : '';
    const where = r.kind === 'stat' ? `${r.label} ${r.scope}` : r.label;
    const tip = [r.measures, r.kind === 'stat' ? null : r.detail].filter(Boolean).join('\n');
    return `<div class="rd rd-${r.level}${r.dir ? ` rd-${r.dir}` : ''}"${tip ? ` title="${esc(tip)}"` : ''}>`
      + `<span class="rd-mark">${r.level === 'notable' ? '●' : '○'}</span>`
      + '<div class="rd-main">'
      + `<div class="rd-title">${esc(r.title)}</div>`
      + `<div class="rd-val">${esc(where)}: ${esc(value)}${range}</div>`
      + (isHero ? '' : `<div class="rd-adv">${esc(r.advice)}</div>`)
      + '</div></div>';
  };
  const shown = reads.slice(0, READS_SHOWN).map(row).join('');
  const rest = reads.slice(READS_SHOWN);
  return head
    + (isHero ? '<div class="pp-counter">Where your own numbers leave the normal range: what a tracking opponent would use.</div>' : '')
    + shown
    + (rest.length ? fold(open, 'more', `${rest.length} more`, rest.map(row).join('')) : '');
}

const OPEN_SEATS: PositionBucket[] = ['EP', 'MP', 'CO', 'BTN', 'SB'];

/**
 * Likely raising ranges, from how often they raise: before the flop at all,
 * first in from each seat with enough chances, 3-bets and 4-bets.
 */
function renderRanges(stats: PlayerStats, ring: RingSize): string {
  const row = (k: string, r: RangeEstimate | null): string => (r
    ? `<div class="rg" title="${esc(`${r.text}
${r.sample} chances to ${r.basis}${r.shown.length ? `\n${shownText(r.shown)}` : ''}`)}">`
      + `<span class="rg-k">${k}</span><span class="rg-p">≈${Math.round(r.share * 100)}%</span>`
      + `<span class="rg-t">${esc(r.text)}${r.shown.length ? `<br><small>${esc(shownText(r.shown))}</small>` : ''}</span></div>`
    : '');
  const rows = [row('Preflop raise', openingRange(stats))];
  for (const seat of OPEN_SEATS) {
    const cell = stats.positional?.[`${ring}:${seat}`];
    if (cell && cell.rfiOpp >= MIN_RANGE_SAMPLE) rows.push(row(`Open ${seat}`, openingRange(stats, ring, seat)));
  }
  rows.push(row('3-bet', threeBetRange(stats)), row('4-bet', fourBetRange(stats)));
  const body = rows.join('');
  return body
    ? body + `<div class="pp-sub">A guess: the strongest hands that make up how often they raise (from ${MIN_RANGE_SAMPLE} chances), `
      + 'plus every hand they showed down after the same raise. Shown on their badge when they raise before the flop.</div>'
    : '';
}

function fold(openSet: Set<Section>, sec: Section, title: string, inner: string): string {
  const open = openSet.has(sec) ? ' open' : '';
  const content = inner || '<p class="placeholder">Nothing counted here yet.</p>';
  return `<details data-sec="${sec}"${open}><summary>${title}</summary>${content}</details>`;
}
