import type { HudSettings, Settings } from '../shared/types';
import { STORAGE_KEYS } from '../shared/constants';
import { getSettings, normalizeSettings, setSettings } from '../shared/storage';
import { playPing, unlockAudio } from '../overlay/alerts';

// The toolbar popup: settings only. What the seat badges show, their size and
// colour, and the switches by your seat. Every change is saved at once and the
// open tables pick it up from storage.

const $ = <T extends HTMLElement>(id: string): T => document.getElementById(id) as T;

let settings: Settings = normalizeSettings(undefined);
/** The window the popup belongs to; the side panel opens there. */
let windowId: number | undefined;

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
  $('alert-equity-v').textContent = `${Math.round(s.alertEquity * 100)}%`;
  $<HTMLInputElement>('alert-pairs').checked = s.alertPairs;
  $<HTMLInputElement>('alert-volume').value = String(Math.round(s.alertVolume * 100));
  $<HTMLInputElement>('auto').checked = s.autoAnalyze;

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
    $('alert-equity-v').textContent = `${(e.target as HTMLInputElement).value}%`;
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
  $('open-panel').addEventListener('click', () => {
    // Straight from the click: the side panel only opens from a user gesture.
    if (windowId === undefined) return;
    void chrome.sidePanel.open({ windowId }).then(() => window.close());
  });
  $('open-options').addEventListener('click', () => {
    void chrome.runtime.openOptionsPage();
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

async function init(): Promise<void> {
  settings = await getSettings();
  windowId = (await chrome.windows.getCurrent()).id;
  wire();
  paint();
}

void init();
