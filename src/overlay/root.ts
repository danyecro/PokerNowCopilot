import css from './overlay.css?raw';

// Everything the extension draws on the table lives in one shadow root, so
// PokerNow's styles (and the other HUD extensions') cannot reach in, and ours
// cannot leak out. The host covers the viewport but lets clicks through; only
// the badges and windows inside take pointer events.

const HOST_ID = 'copilot-root';

let shadow: ShadowRoot | null = null;

export function overlayRoot(): ShadowRoot {
  const existing = document.getElementById(HOST_ID);
  if (shadow && existing) return shadow;

  const host = document.createElement('div');
  host.id = HOST_ID;
  host.style.cssText = 'position:fixed;inset:0;pointer-events:none;z-index:10000;';
  shadow = host.attachShadow({ mode: 'open' });

  const style = document.createElement('style');
  style.textContent = css;
  shadow.appendChild(style);

  // Keys typed into our notes must not reach the page. Seen from outside a
  // shadow root the target is the host, a plain div, so a page hotkey handler
  // that skips text fields would take a note's letters for table shortcuts.
  for (const type of ['keydown', 'keyup', 'keypress'] as const) {
    shadow.addEventListener(type, e => {
      if (isEditable(e.target)) e.stopPropagation();
    });
  }

  document.body.appendChild(host);
  return shadow;
}

function isEditable(target: EventTarget | null): boolean {
  return target instanceof HTMLElement
    && (target.matches('input, textarea, select') || target.isContentEditable);
}

export function setOverlayVisible(on: boolean): void {
  const host = document.getElementById(HOST_ID);
  if (host) host.style.display = on ? '' : 'none';
}
