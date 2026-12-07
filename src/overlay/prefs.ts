import type { Settings } from '../shared/types';
import { STORAGE_KEYS } from '../shared/constants';
import { getSettings, normalizeSettings } from '../shared/storage';

// The settings as the overlay last saw them, kept in step with storage so the
// badges can be painted without waiting on a storage read. Changed in the
// popup, the side panel or by the overlay's own buttons.

let current: Settings = normalizeSettings(undefined);
const listeners: Array<(next: Settings, prev: Settings) => void> = [];

export async function loadPrefs(): Promise<void> {
  current = await getSettings();
  chrome.storage.onChanged.addListener((changes, area) => {
    const change = area === 'local' ? changes[STORAGE_KEYS.SETTINGS] : undefined;
    if (!change) return;
    const prev = current;
    current = normalizeSettings(change.newValue);
    for (const fn of listeners) fn(current, prev);
  });
}

export function prefs(): Settings {
  return current;
}

export function onPrefsChange(fn: (next: Settings, prev: Settings) => void): void {
  listeners.push(fn);
}
