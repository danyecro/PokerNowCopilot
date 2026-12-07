import type { PlayerStats } from '../shared/types';
import type { CellMark } from '../stats/reads';
import { THIN } from './positionTable';

// One player's main numbers over every seat and table size, as a compact grid:
// the first thing to read about a player before opening the split tables.
// Pure — stats in, cells or HTML out — for the table overlay and, later, the
// player database.

export interface GridCell {
  /** Short label as poker tools write it. */
  label: string;
  /** What it counts, for the tooltip. */
  tip: string;
  num: number;
  den: number;
  /** 'rate' shows num/den as a percentage; 'ratio' shows num/den as a plain number (AF). */
  kind: 'rate' | 'ratio';
}

const n = (v: number | undefined): number => v ?? 0;

/** Facing a bet or raise on any street, summed over every table size and role. */
export function foldToBet(stats: PlayerStats): { num: number; den: number } {
  let num = 0, den = 0;
  for (const cell of Object.values(stats.postflop ?? {})) {
    num += n(cell.foldToBet);
    den += n(cell.facingBet);
  }
  return { num, den };
}

export function overallCells(stats: PlayerStats): GridCell[] {
  const c = stats.counters;
  const ftb = foldToBet(stats);
  return [
    { label: 'VPIP', kind: 'rate', num: c.vpipAct, den: c.vpipOpp,
      tip: 'Put money in voluntarily before the flop (a call or a raise, not a blind posted)' },
    { label: 'PFR', kind: 'rate', num: c.pfrAct, den: c.pfrOpp,
      tip: 'Raised before the flop' },
    { label: '3B', kind: 'rate', num: c.threeBetAct, den: c.threeBetOpp,
      tip: '3-bet: re-raised when facing exactly one raise' },
    { label: 'F3B', kind: 'rate', num: n(c.foldTo3betAct), den: n(c.foldTo3betOpp),
      tip: 'Fold to 3-bet: opened, got re-raised, and folded' },
    { label: 'RFI', kind: 'rate', num: n(c.rfiAct), den: n(c.rfiOpp),
      tip: 'Raised first in: opened a pot nobody had entered' },
    { label: 'Limp', kind: 'rate', num: n(c.limp), den: c.vpipOpp,
      tip: 'Called into a pot nobody had raised, or completed from the small blind' },
    { label: 'CB', kind: 'rate', num: n(c.cbetMade), den: n(c.cbetMadeOpp),
      tip: 'C-bet: raised preflop, then bet the flop when it was checked to them or they were first' },
    { label: 'FCB', kind: 'rate', num: c.cbetFold, den: c.cbetOpp,
      tip: 'Fold to c-bet: folded to the preflop raiser\'s first flop bet' },
    { label: 'FvB', kind: 'rate', num: ftb.num, den: ftb.den,
      tip: 'Fold to a bet: folded when facing a bet or raise after the flop, any street' },
    { label: 'AF', kind: 'ratio', num: c.bets + c.raises, den: c.calls,
      tip: 'Aggression factor after the flop: (bets + raises) / calls' },
    { label: 'WTSD', kind: 'rate', num: n(c.showdowns), den: n(c.sawFlop),
      tip: 'Went to showdown: of the flops they saw, how many reached a showdown' },
    { label: 'W$SD', kind: 'rate', num: n(c.showdownWins), den: n(c.showdowns),
      tip: 'Won money at showdown: of their showdowns, how many they won' },
  ];
}

function esc(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

/** The number a cell shows, without its sample. */
export function cellValue(cell: GridCell): string {
  if (cell.kind === 'ratio') {
    if (cell.den === 0) return cell.num > 0 ? '∞' : '–';
    return (cell.num / cell.den).toFixed(1);
  }
  return cell.den > 0 ? `${Math.round((cell.num / cell.den) * 100)}` : '–';
}

/**
 * The grid as HTML. A cell with a mark is outside the normal range: gold when
 * above it, blue when below, a solid frame when the sample makes it sure.
 */
export function renderStatGrid(cells: GridCell[], marks: Record<string, CellMark> = {}): string {
  return '<div class="stat-grid">' + cells.map(cell => {
    const value = cellValue(cell);
    const empty = value === '–';
    const sample = `${cell.num}/${cell.den}`;
    const thin = !empty && (cell.kind === 'ratio' ? cell.num + cell.den : cell.den) < THIN;
    const mark = empty ? undefined : marks[cell.label];
    let tip = `${cell.tip}. ${empty ? 'No chances yet.' : `${sample}${cell.kind === 'rate' ? ' chances' : ''}.`}`;
    if (mark) {
      const what = cell.kind === 'ratio' ? 'aggression share' : 'normal';
      tip += `\n${mark.level === 'notable' ? 'Stands out' : 'Leaning'}: ${mark.title}`
        + ` (${what} ${mark.typical[0]}–${mark.typical[1]}%).\n${mark.advice}`;
    }
    const cls = 'sg-cell' + (thin ? ' thin' : '') + (empty ? ' empty' : '')
      + (mark ? ` mk-${mark.dir} mk-${mark.level}` : '');
    return `<div class="${cls}" title="${esc(tip)}">`
      + `<span class="sg-label">${cell.label}</span>`
      + `<span class="sg-value">${value}${cell.kind === 'rate' && !empty ? '<i>%</i>' : ''}</span>`
      + `<span class="sg-n">${empty ? '&nbsp;' : sample}</span>`
      + '</div>';
  }).join('') + '</div>';
}
