import type { ExtMessage } from '../shared/messages';
import type { Settings } from '../shared/types';
import { STORAGE_KEYS } from '../shared/constants';
import { getSettings, setSettings } from '../shared/storage';
import { Widget } from './widget';

// The AI window on the table: the hand analysis and the exploit reads stream
// in here, with the Analyze button and the Auto switch (the same setting as
// the popup's AI auto-analyze). It collapses to a "+ AI" button and never closes,
// so the button is always there to open it again.
//
// Talks to the service worker over its own port. A worker that went idle
// drops the port; the next request opens a new one, and the request travels
// on it, so the worker knows someone is listening before it starts.

export interface AiDeps {
  /** Reads the table now and asks for an analysis of the decision. */
  onAnalyze: () => void;
}

let widget: Widget | null = null;
let deps: AiDeps;
let out: HTMLElement;
let status: HTMLElement;
let analyzeBtn: HTMLButtonElement;
let autoBtn: HTMLButtonElement;
let port: chrome.runtime.Port | null = null;
let buffer = '';
let streaming = false;
/** The next stream was asked for from the table: open the window for it. */
let openOnStart = false;

export function initAiWidget(root: ShadowRoot, aiDeps: AiDeps): void {
  deps = aiDeps;
  widget = new Widget(root, {
    id: 'ai',
    shortTitle: 'AI',
    defaults: { x: 0.01, y: 0.14, w: 380, h: 360, collapsed: true },
    minW: 260,
    minH: 140,
    closable: false,
  });
  widget.setTitle('AI');
  widget.body.innerHTML = `
    <div class="ai-bar">
      <button class="ai-analyze" title="Read the table and ask the AI what to do now">Analyze</button>
      <button class="ai-auto" title="">Auto</button>
      <span class="ai-status"></span>
    </div>
    <div class="ai-out"><p class="placeholder">Analyze a decision here, or press 🎯 on a player for an exploit read.</p></div>`;
  out = widget.body.querySelector('.ai-out') as HTMLElement;
  status = widget.body.querySelector('.ai-status') as HTMLElement;
  analyzeBtn = widget.body.querySelector('.ai-analyze') as HTMLButtonElement;
  autoBtn = widget.body.querySelector('.ai-auto') as HTMLButtonElement;

  analyzeBtn.addEventListener('click', () => {
    if (streaming) return;
    openOnStart = true;
    setStatus('Reading the table…');
    deps.onAnalyze();
  });
  autoBtn.addEventListener('click', async () => {
    const s = await getSettings();
    await setSettings({ ...s, autoAnalyze: !s.autoAnalyze });
  });
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== 'local' || !changes[STORAGE_KEYS.SETTINGS]) return;
    paintAuto(Boolean((changes[STORAGE_KEYS.SETTINGS].newValue as Partial<Settings> | undefined)?.autoAnalyze));
  });
  void getSettings().then(s => paintAuto(s.autoAnalyze));
  widget.open();
}

/** True while the window or its button is on the table: then an automatic analysis has a reader. */
export function aiListening(): boolean {
  return widget?.isOpen ?? false;
}

/**
 * Sends a request for the AI over the overlay's port, so the answer streams
 * into this window. `fromClick` opens the window when the answer starts.
 */
export function aiRequest(msg: ExtMessage, fromClick = false): void {
  if (fromClick) openOnStart = true;
  try {
    ensurePort().postMessage(msg);
  } catch {
    // The port died between the check and the send; one retry on a fresh one.
    port = null;
    try { ensurePort().postMessage(msg); } catch (e) { showError(`Could not reach the extension: ${String(e)}`); }
  }
}

function ensurePort(): chrome.runtime.Port {
  if (port) return port;
  const p = chrome.runtime.connect({ name: 'overlay' });
  p.onMessage.addListener(onMessage);
  p.onDisconnect.addListener(() => {
    if (port === p) port = null;
    // A worker that stopped mid-answer will not finish it.
    if (streaming) { streaming = false; setBusy(false); setStatus('Connection lost — try again.', 'error'); }
  });
  port = p;
  return p;
}

function onMessage(msg: ExtMessage): void {
  switch (msg.type) {
    case 'AI_STREAM_START':
      if (!streaming) buffer = '';
      streaming = true;
      setBusy(true);
      setStatus(msg.label ?? 'Thinking…');
      if (openOnStart) { openOnStart = false; widget?.expand(); }
      paint();
      break;
    case 'AI_STREAM_CHUNK':
      buffer += msg.chunk;
      paint();
      break;
    case 'AI_STREAM_DONE':
      streaming = false;
      setBusy(false);
      setStatus('');
      paint();
      break;
    case 'AI_STREAM_ERROR':
      showError(msg.error);
      break;
  }
}

function showError(error: string): void {
  streaming = false;
  openOnStart = false;
  setBusy(false);
  setStatus(error, 'error');
}

function paintAuto(on: boolean): void {
  autoBtn.classList.toggle('on', on);
  autoBtn.textContent = on ? 'Auto on' : 'Auto';
  autoBtn.title = on
    ? 'Analyzes every decision on its own while this window or its button is on the table. Click to stop.'
    : 'Analyze every decision on its own when it is your turn.';
}

function setBusy(on: boolean): void {
  analyzeBtn.disabled = on;
  analyzeBtn.textContent = on ? 'Thinking…' : 'Analyze';
  widget?.el.classList.toggle('busy', on);
}

function setStatus(text: string, tone = ''): void {
  status.textContent = text;
  status.className = `ai-status ${tone}`;
}

function esc(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

/** The answer as text, with **bold** kept and the ACTION line set apart. */
function paint(): void {
  const html = esc(buffer)
    .replace(/\*\*([^*\n]+)\*\*/g, '<b>$1</b>')
    .replace(/^\s*(ACTION:.*)$/im, '<span class="ai-action">$1</span>');
  out.innerHTML = html || (streaming ? '<p class="placeholder">…</p>' : '');
  out.scrollTop = out.scrollHeight;
}
