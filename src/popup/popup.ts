import type { HudSettings, Settings } from '../shared/types';
import type { ExtMessage } from '../shared/messages';
import type { CloudReply, CloudStatus } from '../cloud/types';
import { MANUAL_LOG_PULL_HANDS, STORAGE_KEYS } from '../shared/constants';
import { getSettings, normalizeSettings, setSettings } from '../shared/storage';
import { playPing, unlockAudio } from '../overlay/alerts';
import { handsFrom } from '../equity/preflopTable';

// The toolbar popup: what the seat badges show, their size and colour, the
// switches by your seat, and reading the table log by hand. Every change is
// saved at once and the open tables pick it up from storage.

const $ = <T extends HTMLElement>(id: string): T => document.getElementById(id) as T;

let settings: Settings = normalizeSettings(undefined);

async function save(patch: Partial<Settings>): Promise<void> {
  // Read again first: the table may have changed something (AFK) meanwhile.
  settings = { ...(await getSettings()), ...patch };
  await setSettings(settings);
  paint();
}

function saveHud(patch: Partial<HudSettings>): Promise<void> {
  return save({ hud: { ...settings.hud, ...patch } });
}

// ── Paint ────────────────────────────────────────────────────────────────────

function paint(): void {
  const s = settings, hud = s.hud;
  $<HTMLInputElement>('show-overlays').checked = s.showOverlays;

  for (const b of document.querySelectorAll<HTMLButtonElement>('#scale button')) {
    b.classList.toggle('on', Math.abs(Number(b.dataset.v) - hud.scale) < 0.01);
  }
  for (const b of document.querySelectorAll<HTMLButtonElement>('#theme button')) {
    b.classList.toggle('on', b.dataset.v === hud.theme);
  }
  for (const box of document.querySelectorAll<HTMLInputElement>('#hud-checks input[data-hud]')) {
    box.checked = Boolean(hud[box.dataset.hud as keyof HudSettings]);
  }

  $<HTMLInputElement>('afk').checked = s.afkMode !== 'off';
  $<HTMLInputElement>('alert').checked = s.goodHandAlert;
  $('alert-opts').classList.toggle('off', !s.goodHandAlert);
  $<HTMLInputElement>('alert-equity').value = String(Math.round(s.alertEquity * 100));
  paintAlertEquity(Math.round(s.alertEquity * 100));
  $<HTMLInputElement>('alert-pairs').checked = s.alertPairs;
  $<HTMLInputElement>('alert-volume').value = String(Math.round(s.alertVolume * 100));
  $<HTMLInputElement>('auto').checked = s.autoAnalyze;
  $<HTMLSelectElement>('log-count').value = String(s.logPullHands || MANUAL_LOG_PULL_HANDS);

  paintPreview(hud);
}

/** An example badge with the chosen options, built like the one on the table. */
function paintPreview(hud: HudSettings): void {
  const el = $('preview');
  el.dataset.theme = hud.theme;
  el.style.setProperty('--hs', String(hud.scale));
  const row = (hud.marks ? '<span class="sb-mark">●2</span>' : '')
    + `<b class="sb-vp">${hud.streetStats ? '71/44' : '42/9'}</b>`
    + (hud.streetStats ? '<span class="sb-lbl">CB/FCB</span>' : '')
    + (hud.type ? '<span class="sb-type">Fish</span>' : '')
    + (hud.spot ? '<span class="sb-spot">BB</span>' : '')
    + '<span class="sb-n">87</span>'
    + (hud.exploit ? '<span class="sb-x">🎯</span>' : '');
  el.innerHTML = '<div class="seat-badge">'
    + `<div class="sb-row">${row}</div>`
    + (hud.edge ? '<div class="sb-edge">Value-bet thinner, don\'t bluff</div>' : '')
    + (hud.raiseRange ? '<div class="sb-range"><b>Open ≈9%</b> 88+, ATs+, KQs, AJo+</div>' : '')
    + '</div>';
}

// ── Wire up ──────────────────────────────────────────────────────────────────

function wire(): void {
  $<HTMLInputElement>('show-overlays').addEventListener('change', e =>
    void save({ showOverlays: (e.target as HTMLInputElement).checked }));

  $('scale').addEventListener('click', e => {
    const v = (e.target as HTMLElement).closest<HTMLButtonElement>('button')?.dataset.v;
    if (v) void saveHud({ scale: Number(v) });
  });
  $('theme').addEventListener('click', e => {
    const v = (e.target as HTMLElement).closest<HTMLButtonElement>('button')?.dataset.v;
    if (v) void saveHud({ theme: v as HudSettings['theme'] });
  });
  $('hud-checks').addEventListener('change', e => {
    const box = e.target as HTMLInputElement;
    const key = box.dataset.hud as keyof HudSettings | undefined;
    if (key) void saveHud({ [key]: box.checked });
  });

  $<HTMLInputElement>('afk').addEventListener('change', e =>
    void save({ afkMode: (e.target as HTMLInputElement).checked ? 'check-fold' : 'off' }));
  $<HTMLInputElement>('alert').addEventListener('change', e =>
    void save({ goodHandAlert: (e.target as HTMLInputElement).checked }));
  $<HTMLInputElement>('alert-equity').addEventListener('input', e => {
    paintAlertEquity(Number((e.target as HTMLInputElement).value));
  });
  $<HTMLInputElement>('alert-equity').addEventListener('change', e =>
    void save({ alertEquity: Number((e.target as HTMLInputElement).value) / 100 }));
  $<HTMLInputElement>('alert-pairs').addEventListener('change', e =>
    void save({ alertPairs: (e.target as HTMLInputElement).checked }));
  $<HTMLInputElement>('alert-volume').addEventListener('change', e => {
    const v = Number((e.target as HTMLInputElement).value) / 100;
    unlockAudio();
    playPing(v);
    void save({ alertVolume: v });
  });
  $('alert-test').addEventListener('click', () => {
    unlockAudio();
    playPing(Number($<HTMLInputElement>('alert-volume').value) / 100);
  });
  $<HTMLInputElement>('auto').addEventListener('change', e =>
    void save({ autoAnalyze: (e.target as HTMLInputElement).checked }));

  $('open-db').addEventListener('click', () => {
    void chrome.tabs.create({ url: chrome.runtime.getURL('database.html') });
    window.close();
  });
  $('open-options').addEventListener('click', () => {
    void chrome.tabs.create({ url: chrome.runtime.getURL('database.html#settings') });
    window.close();
  });

  // Two clicks, so a stray one does not throw away where the badges were put.
  const reset = $<HTMLButtonElement>('reset-layout');
  let armed: ReturnType<typeof setTimeout> | null = null;
  reset.addEventListener('click', () => {
    if (!armed) {
      reset.textContent = 'Click again to reset';
      reset.classList.add('warn');
      armed = setTimeout(() => { armed = null; reset.textContent = 'Reset layout'; reset.classList.remove('warn'); }, 3000);
      return;
    }
    clearTimeout(armed);
    armed = null;
    void chrome.storage.local.remove(STORAGE_KEYS.LAYOUT).then(() => {
      reset.textContent = 'Layout reset';
      reset.classList.remove('warn');
    });
  });

  // Something else changed a setting while the popup is open (AFK by the table).
  chrome.storage.onChanged.addListener((changes, area) => {
    const change = area === 'local' ? changes[STORAGE_KEYS.SETTINGS] : undefined;
    if (!change) return;
    settings = normalizeSettings(change.newValue);
    paint();
  });
}

// ── Table log ────────────────────────────────────────────────────────────────
// For hands the automatic per-hand reading missed (a reload, a dropped socket):
// the table opens its log, reads the last N hands and counts the new ones. The
// table reports progress and the result to every extension page, this one too.

let logTimer: ReturnType<typeof setTimeout> | null = null;

function logStatus(text: string, kind: '' | 'busy' | 'error' = ''): void {
  const el = $('log-status');
  el.textContent = text;
  el.className = `hint${kind ? ` ${kind}` : ''}`;
}

function logBusy(on: boolean): void {
  $<HTMLButtonElement>('log-pull').disabled = on;
  $<HTMLSelectElement>('log-count').disabled = on;
  if (!on && logTimer) { clearTimeout(logTimer); logTimer = null; }
}

function wireLogPull(): void {
  $<HTMLSelectElement>('log-count').addEventListener('change', e =>
    void save({ logPullHands: Number((e.target as HTMLSelectElement).value) || MANUAL_LOG_PULL_HANDS }));

  $('log-pull').addEventListener('click', () => void startLogPull());

  chrome.runtime.onMessage.addListener((msg: ExtMessage) => {
    if (msg.type === 'LOG_PULL_PROGRESS') {
      logStatus(`Reading the table log — ${msg.done}/${msg.total} hands…`, 'busy');
    } else if (msg.type === 'LOG_PULL_RESULT') {
      logBusy(false);
      logStatus(msg.found === 0
        ? 'No completed hand in the log yet.'
        : msg.ingested === 0
          ? `${msg.found} hands read — all already counted.`
          : `+${msg.ingested} new of ${msg.found} hands.`);
    }
  });
}

async function startLogPull(): Promise<void> {
  const hands = Number($<HTMLSelectElement>('log-count').value) || MANUAL_LOG_PULL_HANDS;
  // The table in front if it is one, else any open PokerNow tab.
  const tabs = await chrome.tabs.query({ url: 'https://*.pokernow.com/*' });
  const tab = tabs.find(t => t.active) ?? tabs[0];
  if (tab?.id == null) { logStatus('Open a PokerNow table first.', 'error'); return; }
  logBusy(true);
  logStatus(`Reading the table log (${hands} hands)…`, 'busy');
  try {
    await chrome.tabs.sendMessage(tab.id, { type: 'LOG_PULL_REQUEST', minHands: hands } as ExtMessage);
  } catch {
    logBusy(false);
    logStatus('The table did not answer — reload the PokerNow tab and try again.', 'error');
    return;
  }
  // One request per hand, four at a time; the table answers on its own when done.
  logTimer = setTimeout(() => {
    logBusy(false);
    logStatus('No answer from the table — is the PokerNow tab still open?', 'error');
  }, 10_000 + hands * 700);
}

// ── Cloud line ───────────────────────────────────────────────────────────────

function cloudText(s: CloudStatus): string {
  if (!s.signedIn) return 'Cloud: signed out — sign in under Player database → Data';
  const backup = s.lastBackupAt ? ` · backup ${ago(s.lastBackupAt)}` : '';
  return `Cloud: ${s.email ?? 'signed in'}${backup}${s.crew ? ` · crew ${s.crew}` : ''}`;
}

function ago(ms: number): string {
  const min = Math.round((Date.now() - ms) / 60_000);
  return min < 1 ? 'just now' : min < 60 ? `${min} min ago` : min < 1440 ? `${Math.round(min / 60)} h ago` : `${Math.round(min / 1440)} d ago`;
}

async function paintCloud(): Promise<void> {
  const line = $<HTMLAnchorElement>('cloud-line');
  line.addEventListener('click', e => {
    e.preventDefault();
    void chrome.tabs.create({ url: chrome.runtime.getURL('database.html#data') });
    window.close();
  });
  try {
    const reply = await chrome.runtime.sendMessage({ type: 'CLOUD', op: 'status' } as ExtMessage) as CloudReply;
    line.textContent = cloudText(reply.status);
    line.classList.toggle('on', reply.status.signedIn);
  } catch {
    line.textContent = 'Cloud: not reachable';
  }
}

/** The slider's value and which starting hands it rings for, heads-up before the flop. */
function paintAlertEquity(pct: number): void {
  $('alert-equity-v').textContent = `${pct}%`;
  const { share, weakest } = handsFrom(pct / 100);
  $('alert-equity-hint').textContent = share
    ? `Before the flop: the best ${Math.max(1, Math.round(share * 100))}% of hands, down to ${weakest.join(', ')}.`
    : 'Before the flop: no hand reaches this.';
}

async function init(): Promise<void> {
  settings = await getSettings();
  wire();
  wireLogPull();
  void paintCloud();
  paint();
}

void init();
