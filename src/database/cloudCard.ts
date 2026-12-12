import type { ExtMessage } from '../shared/messages';
import type { CloudOp, CloudReply, CloudStatus } from '../cloud/types';

// The Cloud card in the Data tab: sign in, create the account, reset the
// password, sign out. The worker holds the session; this page only asks.

const $ = <T extends HTMLElement = HTMLElement>(id: string): T => document.getElementById(id) as T;

export function initCloudCard(): void {
  const form = $<HTMLFormElement>('cloud-form');
  const email = $<HTMLInputElement>('cloud-email');
  const password = $<HTMLInputElement>('cloud-password');

  form.addEventListener('submit', e => {
    e.preventDefault();
    void run('signIn', email.value, password.value);
  });
  $('cloud-signup').addEventListener('click', () => {
    if (!form.reportValidity()) return;
    void run('signUp', email.value, password.value);
  });
  $('cloud-reset').addEventListener('click', () => {
    if (!email.reportValidity() || !email.value) { say('Enter your email first.', 'error'); return; }
    void run('resetPassword', email.value);
  });
  $('cloud-signout').addEventListener('click', () => void run('signOut'));

  chrome.runtime.onMessage.addListener((msg: ExtMessage) => {
    if (msg.type === 'CLOUD_STATUS') paint(msg.status);
  });
  void run('status');
}

async function run(op: CloudOp, email?: string, password?: string): Promise<void> {
  busy(true);
  if (op !== 'status') say(op === 'signOut' ? 'Signing out…' : 'Talking to Firebase…');
  try {
    const reply = await chrome.runtime.sendMessage({ type: 'CLOUD', op, email, password } as ExtMessage) as CloudReply;
    paint(reply.status);
    if (reply.error) say(reply.error, 'error');
    else if (reply.note) say(reply.note);
    else if (op !== 'status') say('');
    if (reply.status.signedIn) $<HTMLInputElement>('cloud-password').value = '';
  } catch (e) {
    say(`The extension did not answer: ${e instanceof Error ? e.message : String(e)}`, 'error');
  } finally {
    busy(false);
  }
}

function paint(s: CloudStatus): void {
  $('cloud-out').hidden = s.signedIn;
  $('cloud-in').hidden = !s.signedIn;
  if (!s.signedIn) return;
  $('cloud-who').textContent = s.email ?? s.uid ?? '';
  $('cloud-backup').textContent = s.lastBackupAt ? new Date(s.lastBackupAt).toLocaleString() : 'not yet';
  $('cloud-crew').textContent = s.crew ?? 'none yet';
}

function busy(on: boolean): void {
  for (const b of document.querySelectorAll<HTMLButtonElement>('#cloud-card button')) b.disabled = on;
}

function say(text: string, kind: '' | 'error' = ''): void {
  const el = $('cloud-msg');
  el.textContent = text;
  el.classList.toggle('neg', kind === 'error');
}
