import type { Settings } from '../shared/types';
import { STORAGE_KEYS } from '../shared/constants';
import { getSettings, setSettings } from '../shared/storage';
import { pinChip, type AnchorPoint, type PinnedChip } from './pinned';
import { playPing, unlockAudio } from './alerts';

// Two buttons beside your seat, above the action bar:
//  - AFK: check when it is free, fold otherwise, while you are away. The same
//    setting as the side panel's AFK mode, so both stay in step; touching the
//    table during the countdown switches it off again.
//  - 🔔: ping and switch AFK off when a strong hand comes (a pocket pair, the
//    equity set in the popup, or the nuts).
// Hidden while you are not seated.

let chip: PinnedChip | null = null;
let afkOn = false;
let alertOn = false;
/** What rings the alert, in words: "a pocket pair, 60% equity or the nuts". */
let alertWhat = 'a pocket pair, 60% equity or the nuts';

export function initHeroTools(): void {
  chip = pinChip('herotools', 'pin-chip hero-tools', locateHeroSeat, '.ht-grip');
  chip.el.addEventListener('click', e => {
    const btn = (e.target as Element).closest('button');
    if (!btn) return;
    if (btn.classList.contains('ht-afk')) void toggleAfk();
    else if (btn.classList.contains('ht-bell')) void toggleAlert();
  });
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== 'local' || !changes[STORAGE_KEYS.SETTINGS]) return;
    apply(changes[STORAGE_KEYS.SETTINGS].newValue as Partial<Settings> | undefined);
  });
  void getSettings().then(apply);
}

function locateHeroSeat(): AnchorPoint | null {
  const hero = document.querySelector('.table-player.you-player');
  if (!hero) return null;
  const r = hero.getBoundingClientRect();
  if (r.width === 0 && r.height === 0) return null;
  return { x: r.right + 10, y: r.top + r.height * 0.2, align: 'left' };
}

/** Shows the buttons while you sit at the table. */
export function refreshHeroTools(): void {
  chip?.setShown(document.querySelector('.table-player.you-player') !== null);
}

function apply(s: Partial<Settings> | undefined): void {
  afkOn = (s?.afkMode ?? 'off') !== 'off';
  alertOn = Boolean(s?.goodHandAlert);
  const eq = `${Math.round((s?.alertEquity ?? 0.6) * 100)}% equity`;
  alertWhat = (s?.alertPairs ?? true) ? `a pocket pair, ${eq} or the nuts` : `${eq} or the nuts`;
  paint();
}

function paint(): void {
  chip?.setContent(
    '<span class="ht-grip" title="Drag to move">⋮</span>'
    + `<button class="ht-afk${afkOn ? ' on' : ''}" data-copilot-afk title="${afkOn
      ? 'AFK is on: checks when free, folds otherwise. Click, or touch the table during the countdown, to stop.'
      : 'AFK: check when it is free, fold otherwise, while you are away.'}">${afkOn ? 'AFK on' : 'AFK'}</button>`
    + `<button class="ht-bell${alertOn ? ' on' : ''}" title="${alertOn
      ? `Strong-hand alert is on: ping and AFK off on ${alertWhat}. Click to turn off.`
      : `Strong-hand alert: ping and switch AFK off on ${alertWhat}.`}">${alertOn ? '🔔' : '🔕'}</button>`,
  );
}

async function toggleAfk(): Promise<void> {
  const s = await getSettings();
  await setSettings({ ...s, afkMode: s.afkMode === 'off' ? 'check-fold' : 'off' });
}

async function toggleAlert(): Promise<void> {
  unlockAudio();
  const s = await getSettings();
  const on = !s.goodHandAlert;
  await setSettings({ ...s, goodHandAlert: on });
  if (on) playPing(s.alertVolume);   // so you know what it sounds like
}
