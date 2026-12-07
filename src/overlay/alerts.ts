// A short ping and a toast on the table, for a hand worth coming back for.
//
// Browsers only let a page make sound after the user has interacted with it,
// so the audio context is unlocked from a click (the bell button, or any click
// on the page) and kept for later pings.

let audio: AudioContext | null = null;
let toastLayer: HTMLElement | null = null;
let toastTimer: ReturnType<typeof setTimeout> | null = null;

const TOAST_MS = 5000;

export function initAlerts(root: ShadowRoot): void {
  toastLayer = document.createElement('div');
  toastLayer.className = 'toast';
  toastLayer.hidden = true;
  root.appendChild(toastLayer);
  // Any click on the page counts as the interaction the browser wants.
  window.addEventListener('pointerdown', unlockAudio, { capture: true, passive: true });
}

/** Creates or resumes the audio context. Call from a click handler. */
export function unlockAudio(): void {
  try {
    audio ??= new AudioContext();
    if (audio.state === 'suspended') void audio.resume();
  } catch {
    audio = null;
  }
}

/** Two rising tones, about a third of a second. Silent if the page has not been clicked yet. */
export function playPing(volume = 0.25): void {
  if (!audio) return;
  if (audio.state === 'suspended') {
    // Just unlocked from a click: resuming takes a moment.
    void audio.resume().then(() => { if (audio?.state === 'running') tones(audio, volume); }).catch(() => undefined);
    return;
  }
  if (audio.state === 'running') tones(audio, volume);
}

function tones(audio: AudioContext, volume: number): void {
  const now = audio.currentTime;
  [[880, 0], [1320, 0.14]].forEach(([freq, at]) => {
    const osc = audio.createOscillator();
    const gain = audio.createGain();
    osc.type = 'sine';
    osc.frequency.value = freq;
    gain.gain.setValueAtTime(0.0001, now + at);
    gain.gain.exponentialRampToValueAtTime(volume, now + at + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + at + 0.18);
    osc.connect(gain).connect(audio.destination);
    osc.start(now + at);
    osc.stop(now + at + 0.2);
  });
}

export function showToast(html: string): void {
  if (!toastLayer) return;
  toastLayer.innerHTML = html;
  toastLayer.hidden = false;
  if (toastTimer) clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { if (toastLayer) toastLayer.hidden = true; }, TOAST_MS);
}
