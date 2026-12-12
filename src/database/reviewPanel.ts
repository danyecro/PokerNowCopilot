import type { HandRecord } from '../hands/types';
import type { ReviewAsk, ReviewEvent } from '../shared/messages';
import { buildReviewPrompt, type ReviewContext } from '../hands/reviewPrompt';
import { getSettings } from '../shared/storage';
import { apiKeyProblem, sanitizeApiKey } from '../shared/apiKey';
import { AVAILABLE_MODELS } from '../shared/constants';
import { esc } from '../ui/playerView';

// The AI review in the Hands tab: what will be sent and roughly how big, then
// one request on a click, streamed in. Stop (or leaving the page) cancels.

let port: chrome.runtime.Port | null = null;

export async function openReview(el: HTMLElement, hands: HandRecord[], ctx: ReviewContext, label: string): Promise<void> {
  stop();
  const p = buildReviewPrompt(hands, ctx);
  const settings = await getSettings();
  const keyProblem = apiKeyProblem(sanitizeApiKey(settings.apiKey));
  const model = AVAILABLE_MODELS.find(m => m.id === settings.model)?.label ?? settings.model;
  el.hidden = false;
  el.innerHTML = `<div class="rv-head"><b>AI review</b> · ${esc(label)}<button class="rv-close" title="Close">✕</button></div>
    <p class="small">${p.handsShown ? `${p.handsShown} hands written out (the questionable decisions and biggest losses) plus the totals` : 'Only the totals: no decision was flagged and no hand lost'}.
      About <b>${p.estTokens.toLocaleString('en')}</b> tokens in, plus thinking and the answer, with ${esc(model)}.</p>
    ${keyProblem ? `<p class="small neg">${esc(keyProblem)}</p>` : ''}
    <div class="row"><button class="rv-go"${keyProblem ? ' disabled' : ''}>Ask the AI</button><button class="rv-stop" hidden>Stop</button></div>
    <details class="small"><summary>What is sent</summary><pre class="rv-prompt"></pre></details>
    <div class="rv-out"></div><p class="rv-status small muted"></p>`;
  (el.querySelector('.rv-prompt') as HTMLElement).textContent = `${p.system}\n\n${p.user}`;
  el.querySelector('.rv-close')!.addEventListener('click', () => { stop(); el.hidden = true; el.innerHTML = ''; });
  el.querySelector('.rv-stop')!.addEventListener('click', () => { stop(); status(el, 'Stopped.'); busy(el, false); });
  el.querySelector('.rv-go')!.addEventListener('click', () => ask(el, { system: p.system, user: p.user }));
}

function ask(el: HTMLElement, req: ReviewAsk): void {
  stop();
  const out = el.querySelector('.rv-out') as HTMLElement;
  let text = '';
  out.innerHTML = '';
  busy(el, true);
  status(el, 'Thinking… a review can take a minute.');
  const p = chrome.runtime.connect({ name: 'review' });
  port = p;
  p.onMessage.addListener((e: ReviewEvent) => {
    if ('chunk' in e) {
      text += e.chunk;
      out.innerHTML = paint(text);
      status(el, 'Writing…');
    } else if ('status' in e) {
      status(el, e.status);
    } else if ('done' in e) {
      status(el, '');
      busy(el, false);
      stop();
    } else {
      status(el, e.error, true);
      busy(el, false);
      stop();
    }
  });
  p.onDisconnect.addListener(() => { if (port === p) { port = null; busy(el, false); } });
  p.postMessage(req);
}

function stop(): void {
  const p = port;
  port = null;
  p?.disconnect();
}

/** Plain text with **bold** kept; line breaks come from the CSS. */
function paint(s: string): string {
  return esc(s).replace(/\*\*([^*\n]+)\*\*/g, '<b>$1</b>');
}

function busy(el: HTMLElement, on: boolean): void {
  (el.querySelector('.rv-go') as HTMLButtonElement).hidden = on;
  (el.querySelector('.rv-stop') as HTMLButtonElement).hidden = !on;
}

function status(el: HTMLElement, text: string, error = false): void {
  const s = el.querySelector('.rv-status') as HTMLElement;
  s.textContent = text;
  s.classList.toggle('neg', error);
}
