import type { Card, GameState } from '../shared/types';
import { calcEquity } from '../equity/equityCalc';
import { computeHandInfo, type HandInfo } from '../equity/handInfo';
import { currentNuts, SUIT_SYMBOL, type NutsInfo } from '../equity/nuts';
import { pinChip, unionRect, type AnchorPoint, type PinnedChip } from './pinned';

// Two chips for the hand in play: your equity right under your cards (with
// what a call needs and the stack-to-pot ratio), and the nuts by the board.

let equityChip: PinnedChip | null = null;
let nutsChip: PinnedChip | null = null;

export function initHandChips(): void {
  equityChip = pinChip('equity', 'pin-chip eq-chip', locateHeroCards);
  nutsChip = pinChip('nuts', 'pin-chip nuts-chip', locateBoard);
}

function locateHeroCards(): AnchorPoint | null {
  const hero = document.querySelector('.table-player.you-player');
  if (!hero) return null;
  const cards = unionRect(hero.querySelectorAll('.table-player-cards .card-container'))
    ?? hero.getBoundingClientRect();
  return { x: cards.left + cards.width / 2, y: cards.bottom + 4, align: 'center' };
}

function locateBoard(): AnchorPoint | null {
  const cards = unionRect(document.querySelectorAll('.table-cards .card-container'));
  return cards ? { x: cards.left + cards.width / 2, y: cards.bottom + 6, align: 'center' } : null;
}

// The Monte Carlo run is the one costly step: run it once per hand, board and
// number of opponents, not on every repaint.
let eqKey = '';
let eqValue = 0;
function memoEquity(hero: [Card, Card], board: Card[], opponents: number): number {
  const key = `${cardsKey(hero)}|${cardsKey(board)}|${opponents}`;
  if (key !== eqKey) { eqKey = key; eqValue = calcEquity(hero, board, opponents); }
  return eqValue;
}

let nutsKey = '';
let nutsValue: NutsInfo | null = null;
function memoNuts(board: Card[], hero?: [Card, Card]): NutsInfo | null {
  const key = `${cardsKey(board)}|${hero ? cardsKey(hero) : ''}`;
  if (key !== nutsKey) { nutsKey = key; nutsValue = currentNuts(board, hero); }
  return nutsValue;
}

function cardsKey(cards: Card[]): string {
  return cards.map(c => c.rank + c.suit).join('');
}

export function cardsText(cards: Card[]): string {
  return cards.map(c => c.rank + SUIT_SYMBOL[c.suit]).join(' ');
}

const pct = (v: number): number => Math.round(v * 100);

/** Repaints both chips; returns what it worked out about hero's hand. */
export function updateHandChips(gs: GameState): HandInfo | null {
  const info = computeHandInfo(gs, memoEquity);
  renderEquity(info);
  const nuts = info ? info.nuts : memoNuts(gs.board, gs.heroCards);
  renderNuts(nuts);
  return info;
}

function renderEquity(info: HandInfo | null): void {
  if (!equityChip) return;
  if (!info) { equityChip.setShown(false); return; }
  const eq = pct(info.equity);
  let tone = eq > 55 ? 'good' : eq < 40 ? 'bad' : 'even';
  if (info.needed !== undefined) {
    tone = info.equity >= info.needed + 0.05 ? 'good' : info.equity < info.needed ? 'bad' : 'even';
  }
  const against = info.preflop ? 'HU' : `vs ${info.opponents}`;
  const parts = [`<b class="eq-v ${tone}">${eq}%</b><small>${against}</small>`];
  if (info.needed !== undefined) parts.push(`<span class="eq-need">call needs ${pct(info.needed)}%</span>`);
  if (info.spr !== undefined) parts.push(`<span class="eq-spr">SPR ${info.spr < 10 ? info.spr.toFixed(1) : Math.round(info.spr)}</span>`);
  equityChip.setContent(parts.join('<i>·</i>'));
  equityChip.el.title = [
    info.preflop
      ? 'Equity: how often your hand wins at showdown against one random hand.'
      : `Equity: how often your hand wins at showdown against ${info.opponents} random hand(s) still in.`,
    info.needed !== undefined
      ? `A call of ${info.toCall} into ${info.potTotal} has to win ${pct(info.needed)}% of the time to break even.`
      : '',
    info.spr !== undefined ? 'SPR: the smaller stack still in, over the pot. Under 3, a pair is often worth all of it.' : '',
    'Drag to move.',
  ].filter(Boolean).join('\n');
  equityChip.setShown(true);
}

function renderNuts(nuts: NutsInfo | null): void {
  if (!nutsChip) return;
  if (!nuts) { nutsChip.setShown(false); return; }
  const you = nuts.heroHasNuts
    ? '<b class="nuts-you">you have it</b>'
    : nuts.heroHand ? `<small class="nuts-hero">you: ${nuts.heroHand}</small>` : '';
  nutsChip.setContent(
    `<span class="nuts-k">Nuts</span> <b>${nuts.label}</b> <small>${nuts.holding}</small>${you ? `<i>·</i>${you}` : ''}`);
  nutsChip.el.classList.toggle('held', nuts.heroHasNuts === true);
  nutsChip.el.title = `The best hand possible on this board: ${nuts.label}, made by ${nuts.holding}`
    + ` (${nuts.combos} card combination${nuts.combos === 1 ? '' : 's'}).\nDrag to move.`;
  nutsChip.setShown(true);
}
