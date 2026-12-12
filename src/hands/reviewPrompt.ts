import type { Card } from '../shared/types';
import type { DecisionRec, HandRecord } from './types';
import { evLossOf, heroResult, heroVpip, isQuestionable, judgedEquity } from './record';
import { handsTotals } from './analysis';

// The AI review of a set of your hands: what the numbers flagged, and the
// hands that cost the most, turned into a short prompt. Pure.

export interface ReviewContext {
  /** One line on the tournament, when every hand is from the same one. */
  tournament?: string;
}

export interface ReviewPrompt {
  system: string;
  user: string;
  /** Hands written out in the prompt. */
  handsShown: number;
  /** Rough size of the request, ~4 characters a token. */
  estTokens: number;
}

const MAX_DECISIONS = 12;
const MAX_LOSSES = 6;

const SYSTEM = `You are a poker coach reviewing one player's own hands from PokerNow (No-Limit Hold'em).
Each decision below was judged by the extension by pot odds alone: the player's equity against the price of a call. Equity is against a random hand before the flop, against random hands after it, or against the opponent's likely range when one was known. That is rough: random hands overstate the value of marginal hands against real ranges, and implied odds, position and fold equity are not in it. Weigh it accordingly.
Give 3 to 5 learning points, most costly first. For each: a short bold title, one or two sentences on what the hands show (cite them as #number), and one sentence on what to do instead. Look for patterns across hands rather than retelling single hands. If the sample is too small to say anything, say so in one line.
No preamble, no closing summary. Plain markdown, English.`;

const pct = (x: number): string => `${Math.round(x * 100)}%`;
const cards = (c: readonly Card[] | undefined): string => (c?.length ? c.map(x => x.rank + x.suit).join(' ') : '-');
const inBB = (chips: number, bb: number): string => (bb > 0 ? `${(chips / bb).toFixed(1)} BB` : `${chips}`);

function seatOf(h: HandRecord): string {
  return h.players.find(p => p.id === h.heroId)?.pos ?? '?';
}

function decisionLine(d: DecisionRec, h: HandRecord): string {
  const bb = d.bb || h.bb;
  const eq = judgedEquity(d);
  const basis = d.vsRange
    ? `vs ${d.vsRange.name}'s likely ${d.vsRange.kind.toLowerCase()} range (${d.vsRange.text})`
    : d.street === 'preflop' ? 'vs a random hand' : `vs ${d.opponents} random hand${d.opponents === 1 ? '' : 's'}`;
  const price = d.toCall > 0
    ? `${inBB(d.toCall, bb)} to call into ${inBB(d.potTotal, bb)} (needs ${pct(d.toCall / (d.potTotal + d.toCall))})`
    : `pot ${inBB(d.potTotal, bb)}, nothing to call`;
  const did = d.action ? `${d.action}${d.amount ? ` ${inBB(d.amount, bb)}` : ''}` : 'unknown';
  const reads = d.reads.slice(0, 2).map(r =>
    `${r.name}${r.type ? ` (${r.type})` : ''} ${Math.round(r.vpip * 100)}/${Math.round(r.pfr * 100)} over ${r.n} hands${r.read ? `, ${r.read}` : ''}`);
  return `#${h.handNumber} ${seatOf(h)} ${d.cards}, ${d.street}, board ${cards(d.board)}: ${price}; equity ${pct(eq)} ${basis}; `
    + `stack ${inBB(d.stack, bb)}; you ${did}. Judged: ${d.verdict?.text ?? d.verdict?.kind ?? '-'}`
    + (reads.length ? ` Opponents: ${reads.join('; ')}.` : '');
}

function actionsLine(h: HandRecord): string {
  const name = (id: string): string => (id === h.heroId ? 'you' : h.players.find(p => p.id === id)?.name ?? id);
  const streets: string[] = [];
  for (const st of ['preflop', 'flop', 'turn', 'river'] as const) {
    const acts = h.actions.filter(a => a.st === st && a.t !== 'post');
    if (!acts.length) continue;
    const board = st === 'flop' ? cards(h.board.slice(0, 3)) : st === 'turn' ? cards(h.board.slice(3, 4)) : st === 'river' ? cards(h.board.slice(4, 5)) : '';
    streets.push(`${st}${board ? ` [${board}]` : ''}: ${acts.map(a => `${name(a.p)} ${a.t}${a.a ? ` ${inBB(a.a, h.bb)}` : ''}${a.ai ? ' (all in)' : ''}`).join(', ')}`);
  }
  const shown = h.players.filter(p => p.shown?.length && p.id !== h.heroId).map(p => `${p.name} showed ${cards(p.shown)}`);
  return streets.join(' | ') + (shown.length ? ` | ${shown.join(', ')}` : '');
}

/** The prompt for these hands; only hands you were dealt in count. */
export function buildReviewPrompt(all: HandRecord[], ctx: ReviewContext = {}): ReviewPrompt {
  const mine = all.filter(h => h.heroId);
  const t = handsTotals(mine);
  const lines: string[] = [
    `Hands dealt to the player: ${mine.length}, played (put chips in voluntarily before the flop): ${mine.filter(heroVpip).length}. Result ${t.netBB >= 0 ? '+' : ''}${t.netBB.toFixed(1)} BB.`
    + ` Decisions recorded: ${t.decisions}, flagged as questionable: ${t.questionable}, chips given up by the odds: ${t.evLossBB.toFixed(1)} BB.`,
  ];
  if (ctx.tournament) lines.push(`Tournament: ${ctx.tournament}`);

  const flagged = mine.flatMap(h => h.decisions.filter(isQuestionable).map(d => ({ h, d })))
    .sort((a, b) => (b.d.verdict?.evLoss ?? 0) / (b.d.bb || b.h.bb || 1) - (a.d.verdict?.evLoss ?? 0) / (a.d.bb || a.h.bb || 1))
    .slice(0, MAX_DECISIONS);
  const shown = new Set<string>(flagged.map(x => x.h.key));
  if (flagged.length) {
    lines.push('', 'Questionable decisions, most chips given up first:', ...flagged.map(x => `- ${decisionLine(x.d, x.h)}`));
  }

  const losses = mine.filter(h => heroResult(h) === 'lost' && h.heroNet !== undefined && h.bb > 0 && !shown.has(h.key))
    .sort((a, b) => a.heroNet! / a.bb - b.heroNet! / b.bb)
    .slice(0, MAX_LOSSES);
  for (const h of losses) shown.add(h.key);
  if (losses.length) {
    lines.push('', 'Biggest losses not listed above:', ...losses.map(h =>
      `- #${h.handNumber} ${seatOf(h)} ${cards(h.heroCards)}, blinds ${h.sb}/${h.bb}, lost ${inBB(-h.heroNet!, h.bb)}`
      + `${evLossOf(h) > 0 ? '' : ' (no decision flagged)'}. ${actionsLine(h)}`));
  }
  if (!flagged.length && !losses.length) lines.push('', 'No decision was flagged and no hand was lost.');

  const user = lines.join('\n');
  return { system: SYSTEM, user, handsShown: shown.size, estTokens: Math.round((SYSTEM.length + user.length) / 4) };
}
