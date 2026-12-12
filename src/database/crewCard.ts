import type { ExtMessage } from '../shared/messages';
import type { CloudOp, CloudReply, CloudStatus, CrewInfo } from '../cloud/types';

// The Crew card in the Data tab: create or join a crew, see who is in it,
// exchange hands now. Shown once signed in; the worker does the work.

const $ = <T extends HTMLElement = HTMLElement>(id: string): T => document.getElementById(id) as T;

let status: CloudStatus | null = null;
let crew: CrewInfo | null = null;

export function initCrewCard(): void {
  $<HTMLFormElement>('crew-join-form').addEventListener('submit', e => {
    e.preventDefault();
    void run('crewJoin', $<HTMLInputElement>('crew-code').value);
  });
  $<HTMLFormElement>('crew-create-form').addEventListener('submit', e => {
    e.preventDefault();
    void run('crewCreate', $<HTMLInputElement>('crew-name').value);
  });
  $('crew-sync').addEventListener('click', () => void run('crewSync'));
  $('crew-renew').addEventListener('click', () => {
    if (confirm('Make a new invite code? The old one stops working; members stay.')) void run('crewCode');
  });
  $('crew-leave').addEventListener('click', () => {
    if (confirm('Leave the crew? Hands already counted stay here; new ones are no longer shared.')) void run('crewLeave');
  });
  $('crew-copy').addEventListener('click', () => {
    if (crew) void navigator.clipboard.writeText(crew.code).then(() => say('Code copied.'));
  });
  $('crew-members').addEventListener('click', e => {
    const uid = (e.target as HTMLElement).closest<HTMLButtonElement>('button[data-uid]')?.dataset.uid;
    const who = crew?.members.find(m => m.uid === uid);
    if (uid && who && confirm(`Remove ${who.name} from the crew? Hands they shared stay.`)) void run('crewRemove', uid);
  });
}

/** The Cloud card got a status: show the card, and load the crew when there is one. */
export function paintStatus(s: CloudStatus): void {
  const crewChanged = s.crewId !== status?.crewId;
  status = s;
  $('crew-card').hidden = !s.signedIn;
  $('crew-none').hidden = Boolean(s.crewId);
  $('crew-in').hidden = !s.crewId;
  if (!s.crewId) crew = null;
  else if (crewChanged || !crew) void run('crewInfo', undefined, true);
  paintSync();
}

async function run(op: CloudOp, arg?: string, quiet = false): Promise<void> {
  busy(true);
  if (!quiet) say(op === 'crewSync' ? 'Exchanging hands…' : 'Talking to Firebase…');
  try {
    const reply = await chrome.runtime.sendMessage({ type: 'CLOUD', op, arg } as ExtMessage) as CloudReply;
    if (reply.crew) crew = reply.crew;
    paintStatus(reply.status);
    paintCrew();
    if (reply.error) say(reply.error, 'error');
    else if (reply.note) say(reply.note);
    else if (!quiet) say('');
  } catch (e) {
    say(`The extension did not answer: ${e instanceof Error ? e.message : String(e)}`, 'error');
  } finally {
    busy(false);
  }
}

function paintCrew(): void {
  if (!crew || !status?.crewId) return;
  $('crew-title').textContent = crew.name;
  $('crew-code-v').textContent = crew.code;
  $('crew-renew').hidden = !crew.owner;
  const list = $('crew-members');
  list.replaceChildren(...crew.members.map(m => {
    const li = document.createElement('li');
    const name = document.createElement('span');
    name.textContent = m.uid === status?.uid ? `${m.name} (you)` : m.name;
    li.append(name);
    if (crew!.owner && m.uid !== status?.uid) {
      const b = document.createElement('button');
      b.className = 'small-btn';
      b.dataset.uid = m.uid;
      b.textContent = 'Remove';
      li.append(b);
    }
    return li;
  }));
}

function paintSync(): void {
  const r = status?.crewSync;
  $('crew-sync-line').textContent = !r
    ? 'Exchanges hands by itself with every backup.'
    : r.error
      ? `Last exchange ${new Date(r.at).toLocaleTimeString()} failed: ${r.error}`
      : `Last exchange ${new Date(r.at).toLocaleTimeString()}: ${r.shared} shared, ${r.pulled} new from the crew`
        + (r.notes ? `, ${r.notes} note${r.notes === 1 ? '' : 's'} updated.` : '.');
}

function busy(on: boolean): void {
  for (const b of document.querySelectorAll<HTMLButtonElement>('#crew-card button')) b.disabled = on;
}

function say(text: string, kind: '' | 'error' = ''): void {
  const el = $('crew-msg');
  el.textContent = text;
  el.classList.toggle('neg', kind === 'error');
}
