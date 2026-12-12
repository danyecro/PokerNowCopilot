import type { PlayerStats, RingSize } from '../shared/types';
import type { HandRecord } from '../hands/types';
import { dominantRing, readRing } from '../stats/reads';
import {
  MIN_SEAT_HANDS, MIN_SPOT, SEAT_VERDICT_HANDS, SOLID_SAMPLE, STREETS, bbPer100, byStreet, bySeat, bySession, cleanRate, mistakes,
  overall, statBars, trend, type SpotReview, type StatBar,
} from '../hands/selfReview';
import { esc } from '../ui/playerView';

// The "My game" tab: hero's strengths and leaks, in words first, then the bars
// behind them. Numbers come from two places: his counted stats (every hand
// the extension saw him play) and the kept hands, whose calls and folds were
// judged by the pot odds.

const RING_TEXT: Record<RingSize, string> = { full: 'full ring', short: 'short-handed', hu: 'heads-up' };
const pct = (x: number): string => `${Math.round(x * 100)}%`;
const bb = (x: number): string => `${x >= 0 ? '+' : '−'}${Math.abs(x).toFixed(1)} BB`;
const STREET_NAME: Record<string, string> = { preflop: 'Preflop', flop: 'Flop', turn: 'Turn', river: 'River' };

interface Point { text: string; detail?: string }

export function renderMyGame(el: HTMLElement, hero: PlayerStats | null, allHands: HandRecord[]): void {
  const heroHands = allHands.filter(h => h.heroId);
  if (!hero && !heroHands.length) {
    el.innerHTML = `<div class="card"><h2>Nothing about you yet</h2>
      <p>Play a few hands at a PokerNow table with the extension on; your own numbers and judged decisions show up here.</p></div>`;
    return;
  }

  const ring = hero ? dominantRing(hero) ?? readRing(hero) ?? 'short' : 'short';
  const bars = hero ? statBars(hero, ring) : [];
  const streets = byStreet(heroHands);
  const all = overall(heroHands);
  const seats = bySeat(heroHands);
  const sessions = bySession(heroHands);
  const strengths: Point[] = [];
  const leaks: Point[] = [];

  // Numbers against the range: what opponents with a HUD read off you.
  for (const b of bars) {
    if (b.state === 'leak' && b.mark && b.value !== null) {
      leaks.push({
        text: `${b.label} ${Math.round(b.value)}% — opponents read: “${b.mark.title}”`,
        detail: `Normal is ${b.mark.typical[0]}–${b.mark.typical[1]}% (${RING_TEXT[ring]}). How they play against it: ${b.mark.advice}`
          + (b.mark.level === 'tendency' ? ' Still a lean, not yet sure.' : ''),
      });
    } else if (b.state === 'solid' && b.value !== null && b.typical) {
      strengths.push({ text: `${b.label} ${Math.round(b.value)}% — inside the normal ${b.typical[0]}–${b.typical[1]}%`, detail: `${b.num}/${b.den} chances; nothing to exploit here.` });
    }
  }

  // Calls and folds by the odds.
  for (const st of STREETS) {
    const s = streets[st];
    if (s.judged < MIN_SPOT) continue;
    const bad = mistakes(s);
    if (bad / s.judged >= 0.25) {
      const what = s.looseCalls >= s.tightFolds ? 'calls the price did not pay for' : 'folds that were good enough to call';
      leaks.push({ text: `${STREET_NAME[st]}: ${bad} of ${s.judged} decisions off the odds`, detail: `Mostly ${what}; ${bb(-s.evLossBB)} given up.` });
    } else if (bad / s.judged <= 0.1) {
      strengths.push({ text: `${STREET_NAME[st]}: ${pct(cleanRate(s))} of ${s.judged} calls and folds fit the odds`, detail: `${bad} clear mistake${bad === 1 ? '' : 's'}.` });
    }
  }
  if (mistakes(all) >= 4) {
    if (all.looseCalls >= 2 * all.tightFolds) {
      leaks.push({ text: 'You call too much against bets', detail: `${all.looseCalls} loose calls against ${all.tightFolds} tight folds: when the price is wrong, let it go.` });
    } else if (all.tightFolds >= 2 * all.looseCalls) {
      leaks.push({ text: 'You fold too much against bets', detail: `${all.tightFolds} tight folds against ${all.looseCalls} loose calls: opponents can bluff you off hands the odds say to call.` });
    }
  }

  // Seats.
  for (const s of seats) {
    if (s.hands < SEAT_VERDICT_HANDS) continue;
    const rate = bbPer100(s);
    if (rate <= -20) leaks.push({ text: `${s.pos}: losing ${Math.abs(Math.round(rate))} BB per 100 hands`, detail: `${s.hands} hands, playing ${pct(s.played / s.hands)} of them.` });
    else if (rate >= 10) strengths.push({ text: `${s.pos}: winning ${Math.round(rate)} BB per 100 hands`, detail: `${s.hands} hands, playing ${pct(s.played / s.hands)} of them.` });
  }

  const tr = trend(sessions);
  if (tr) {
    const diff = tr.after - tr.before;
    const point = { text: `Last 3 sessions: ${pct(tr.after)} clean decisions, before that ${pct(tr.before)}` };
    if (diff >= 0.05) strengths.push(point);
    else if (diff <= -0.05) leaks.push(point);
  }

  el.innerHTML = [
    `<p class="muted">From ${hero ? `${hero.handsSeen.toLocaleString('en')} hands of your counted numbers (${RING_TEXT[ring]})` : 'no counted numbers'}`
      + ` and ${heroHands.length.toLocaleString('en')} kept hands with ${all.judged} judged calls and folds.`
      + ' Judged by the pot odds alone, apart from how each hand ended; implied odds are not counted.</p>',
    '<div class="me-cols">',
    pointsCard('Strengths', 'good', strengths, 'Nothing stands out as clearly good yet — it takes a sample.'),
    pointsCard('Leaks', 'bad', leaks, 'No clear leak in the numbers so far.'),
    '</div>',
    bars.length ? statsCard(bars, ring) : '',
    all.judged ? streetsCard(streets, all) : '',
    seats.length ? seatsCard(seats) : '',
    sessions.length > 1 ? sessionsCard(sessions) : '',
  ].join('');
}

function pointsCard(title: string, kind: 'good' | 'bad', points: Point[], empty: string): string {
  const items = points.length
    ? points.map(p => `<li><b>${esc(p.text)}</b>${p.detail ? `<br><span class="muted">${esc(p.detail)}</span>` : ''}</li>`).join('')
    : `<li class="muted">${empty}</li>`;
  return `<div class="card me-points ${kind}"><h2>${title}</h2><ul>${items}</ul></div>`;
}

function statsCard(bars: StatBar[], ring: RingSize): string {
  const rows = bars.map(b => {
    const band = b.typical ? `<span class="rb-band" style="left:${b.typical[0]}%;width:${b.typical[1] - b.typical[0]}%"></span>` : '';
    const ci = b.ci ? `<span class="rb-ci" style="left:${b.ci[0]}%;width:${Math.max(0.5, b.ci[1] - b.ci[0])}%"></span>` : '';
    const dot = b.value !== null ? `<span class="rb-dot ${b.mark ? `mk-${b.mark.dir}` : b.state}" style="left:${b.value}%"></span>` : '';
    const tip = `${b.tip}. ${b.num}/${b.den} chances.${b.typical ? ` Normal ${b.typical[0]}–${b.typical[1]}%.` : ''}${b.mark ? `\n${b.mark.title}: ${b.mark.advice}` : ''}`;
    return `<div class="rb-row" title="${esc(tip)}"><span class="rb-label">${b.label}</span>`
      + `<span class="rb-track">${band}${ci}${dot}</span>`
      + `<span class="rb-val">${b.value === null ? '–' : `${Math.round(b.value)}%`}</span><span class="rb-n">${b.num}/${b.den}</span></div>`;
  }).join('');
  return `<div class="card wide"><h2>Your numbers against the normal range</h2>
    <p class="muted small">Green band: normal for ${RING_TEXT[ring]} play. The dot is you, the faint line how sure the number is (90%).
      Gold = above the range, blue = below, grey = fewer than ${SOLID_SAMPLE} chances.</p>${rows}</div>`;
}

function stackBar(s: SpotReview): string {
  if (!s.judged) return '<span class="sb-track"></span>';
  const w = (n: number) => `${(n / s.judged) * 100}%`;
  return `<span class="sb-track"><i class="good" style="width:${w(s.good)}"></i><i class="close" style="width:${w(s.close)}"></i>`
    + `<i class="loose" style="width:${w(s.looseCalls)}"></i><i class="tight" style="width:${w(s.tightFolds)}"></i></span>`;
}

function streetsCard(streets: Record<string, SpotReview>, all: SpotReview): string {
  const row = (name: string, s: SpotReview) => `<tr><td>${name}</td><td class="bar-cell">${stackBar(s)}</td>`
    + `<td class="num">${s.judged ? pct(cleanRate(s)) : '–'}</td><td class="num">${s.judged}</td>`
    + `<td class="num">${s.looseCalls}</td><td class="num">${s.tightFolds}</td><td class="num ${s.evLossBB > 0 ? 'neg' : ''}">${s.evLossBB ? bb(-s.evLossBB) : '–'}</td></tr>`;
  return `<div class="card wide"><h2>Calls and folds by street</h2>
    <p class="muted small"><span class="key good"></span>good <span class="key close"></span>close
      <span class="key loose"></span>loose call <span class="key tight"></span>tight fold — bets and raises are not judged.</p>
    <table class="grid me-table"><thead><tr><th></th><th></th><th>Clean</th><th>Judged</th><th>Loose calls</th><th>Tight folds</th><th>Given up</th></tr></thead>
    <tbody>${STREETS.map(st => row(STREET_NAME[st], streets[st])).join('')}${row('<b>All</b>', all)}</tbody></table></div>`;
}

function seatsCard(seats: ReturnType<typeof bySeat>): string {
  const max = Math.max(20, ...seats.map(s => Math.abs(bbPer100(s))));
  const rows = seats.map(s => {
    const rate = bbPer100(s);
    const w = (Math.abs(rate) / max) * 50;
    const thin = s.hands < MIN_SEAT_HANDS;
    return `<tr class="${thin ? 'thin' : ''}"><td>${s.pos}</td><td class="num">${s.hands}</td><td class="num">${pct(s.played / s.hands)}</td>`
      + `<td class="bar-cell"><span class="dv-track"><i class="${rate >= 0 ? 'pos' : 'neg'}" style="${rate >= 0 ? 'left:50%' : `left:${50 - w}%`};width:${w}%"></i></span></td>`
      + `<td class="num ${rate >= 0 ? 'pos' : 'neg'}">${rate >= 0 ? '+' : '−'}${Math.abs(Math.round(rate))}</td></tr>`;
  }).join('');
  return `<div class="card wide"><h2>By seat</h2>
    <p class="muted small">Result in big blinds per 100 hands. Seats with fewer than ${MIN_SEAT_HANDS} hands are dimmed. Results swing hard with few hands (one all-in is dozens of BB),
      so a seat only counts as a strength or leak above ${SEAT_VERDICT_HANDS} hands.</p>
    <table class="grid me-table"><thead><tr><th>Seat</th><th>Hands</th><th>Played</th><th></th><th>BB/100</th></tr></thead><tbody>${rows}</tbody></table></div>`;
}

function sessionsCard(sessions: ReturnType<typeof bySession>): string {
  const shown = sessions.slice(-14);
  const rows = shown.map(s => {
    const rate = cleanRate(s);
    const enough = s.judged >= 3;
    return `<tr><td class="nowrap">${s.day}</td><td class="num">${s.hands}</td>`
      + `<td class="bar-cell"><span class="pg-track">${enough ? `<i style="width:${rate * 100}%"></i>` : ''}</span></td>`
      + `<td class="num">${enough ? pct(rate) : '–'}</td><td class="num">${s.judged}</td>`
      + `<td class="num ${s.netBB >= 0 ? 'pos' : 'neg'}">${bb(s.netBB)}</td></tr>`;
  }).join('');
  return `<div class="card wide"><h2>Progress by session</h2>
    <p class="muted small">Share of judged calls and folds that fit the odds, per day played${sessions.length > shown.length ? ` (last ${shown.length} days)` : ''}.
      Days with fewer than 3 judged decisions show no bar.</p>
    <table class="grid me-table"><thead><tr><th>Day</th><th>Hands</th><th>Clean decisions</th><th></th><th>Judged</th><th>Result</th></tr></thead><tbody>${rows}</tbody></table></div>`;
}
