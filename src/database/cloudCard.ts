import type { ExtMessage } from '../shared/messages';
import type { CloudOp, CloudProgress, CloudReply, CloudStatus } from '../cloud/types';
import { initCrewCard, paintStatus as paintCrewStatus } from './crewCard';

// The Cloud card in the Data tab: sign in, create the account, reset the
// password, sign out. The worker holds the session; this page only asks.

const $ = <T extends HTMLElement = HTMLElement>(id: string): T => document.getElementById(id) as T;

/** onLoaded gets the cloud copy as a backup file's JSON, for the Import card. */
export function initCloudCard(onLoaded: (json: string) => void): void {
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
  $('cloud-backup-now').addEventListener('click', () => {
    if (current && !current.linked && current.lastBackupAt
      && !confirm('This account already has a backup from another browser. Write this browser\'s data over it? '
        + 'Players and hands only here are added; your own numbers, tags and names in the cloud are replaced by this browser\'s. '
        + 'To keep them, cancel and use Load from cloud first.')) return;
    void run('backup', undefined, undefined, true);
  });
  $('cloud-load').addEventListener('click', () => void (async () => {
    const reply = await run('download');
    if (reply?.backup) onLoaded(reply.backup);
  })());

  initCrewCard();
  chrome.runtime.onMessage.addListener((msg: ExtMessage) => {
    if (msg.type === 'CLOUD_STATUS') paint(msg.status);
    if (msg.type === 'CLOUD_PROGRESS') paintProgress(msg.progress);
  });
  void run('status');
}

let current: CloudStatus | null = null;

/** After a restore from the cloud: this browser now holds the cloud copy, so back it up from here on. */
export function cloudRestored(): void {
  void run('backup', undefined, undefined, true);
}

async function run(op: CloudOp, email?: string, password?: string, force?: boolean): Promise<CloudReply | null> {
  busy(true);
  if (op !== 'status') say(op === 'signOut' ? 'Signing out…' : op === 'backup' ? 'Backing up…' : op === 'download' ? 'Loading the cloud copy…' : 'Talking to Firebase…');
  try {
    const reply = await chrome.runtime.sendMessage({ type: 'CLOUD', op, email, password, force } as ExtMessage) as CloudReply;
    paint(reply.status);
    if (reply.error) say(reply.error, 'error');
    else if (reply.note) say(reply.note);
    else if (op !== 'status') say('');
    if (reply.status.signedIn) $<HTMLInputElement>('cloud-password').value = '';
    return reply;
  } catch (e) {
    say(`The extension did not answer: ${e instanceof Error ? e.message : String(e)}`, 'error');
    return null;
  } finally {
    busy(false);
  }
}

function paint(s: CloudStatus): void {
  current = s;
  paintCrewStatus(s);
  $('cloud-out').hidden = s.signedIn;
  $('cloud-in').hidden = !s.signedIn;
  if (!s.signedIn) return;
  $('cloud-who').textContent = s.email ?? s.uid ?? '';
  $('cloud-backup').textContent = s.lastBackupAt ? new Date(s.lastBackupAt).toLocaleString() : 'not yet';
  $('cloud-crew').textContent = s.crew ?? 'none yet';
}

function paintProgress(p: CloudProgress): void {
  const bar = $('cloud-progress');
  bar.hidden = p.finished || !p.total;
  (bar.firstElementChild as HTMLElement).style.width = `${p.total ? (p.done / p.total) * 100 : 0}%`;
  if (p.error) say(`Backup stopped: ${p.error}`, 'error');
  else if (!p.finished && p.total) say(`Backing up: ${p.done} of ${p.total}…`);
  else if (p.finished && p.total) say(`Backed up ${p.total} changed item${p.total === 1 ? '' : 's'}.`);
}

function busy(on: boolean): void {
  for (const b of document.querySelectorAll<HTMLButtonElement>('#cloud-card button')) b.disabled = on;
}

function say(text: string, kind: '' | 'error' = ''): void {
  const el = $('cloud-msg');
  el.textContent = text;
  el.classList.toggle('neg', kind === 'error');
}
