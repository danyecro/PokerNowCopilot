import {
  createUserWithEmailAndPassword, onAuthStateChanged, sendPasswordResetEmail,
  signInWithEmailAndPassword, signOut, type User,
} from 'firebase/auth/web-extension';
import { doc, getDoc, serverTimestamp, setDoc, type Timestamp } from 'firebase/firestore/lite';
import { FirebaseError } from 'firebase/app';
import { auth, db } from '../cloud/firebase';
import type { CloudOp, CloudProgress, CloudReply, CloudStatus, CrewSyncResult } from '../cloud/types';
import {
  CURSOR_KEY, SHARED_KEY, createCrew, crewInfo, pullNotes, saveCrewNote, joinCrew, leaveCrew, memberName, pullHands, removeMember, renewCode, shareHands,
} from '../cloud/crew';
import { fromRecord } from '../cloud/convert';
import { keepHand, onHandsStored } from './handKeeper';
import { getAllStats, getHeroStatsSnapshot, ingestHand, reloadFromStorage } from '../stats/statsEngine';
import { saveAllPlayerStats, saveHeroStats } from '../shared/storage';
import type { ExtMessage } from '../shared/messages';
import type { HandRecord } from '../hands/types';
import { CREW_NOTES_KEY, type CrewNoteInput } from '../shared/crewNotes';
import { BACKUP_HASH_KEY, backUp, download, hasBackedUpHere } from '../cloud/backup';
import { STORAGE_KEYS } from '../shared/constants';

// Sign-in and the private backup. Pages talk to this through CLOUD messages;
// every change of who is signed in is announced with CLOUD_STATUS, a running
// backup with CLOUD_PROGRESS.
//
// The backup and the crew exchange run every 10 minutes, a minute after
// the stored numbers or hands change, right after signing in, and on the Data
// tab's buttons. While a table is open, crew hands are also fetched every two
// minutes, so a friend's hands arrive while they still matter.
//
// Timers are alarms, not setTimeout: an idle service worker is stopped after
// 30 seconds and a pending setTimeout dies with it.

const SIGNED_OUT: CloudStatus = { signedIn: false, email: null, uid: null, lastBackupAt: null, crew: null, crewId: null, crewSync: null, linked: false };

const ALARM = 'cloud-backup';
const SOON = 'cloud-soon';
const CREW_PULL = 'crew-pull';

onAuthStateChanged(auth, () => { void announce(); });

// Only when missing: creating again restarts the clock, and the worker starts
// over at every wake-up, so a recreated alarm could be pushed back for ever.
function ensureAlarm(name: string, info: chrome.alarms.AlarmCreateInfo): void {
  void chrome.alarms.get(name).then(a => { if (!a) void chrome.alarms.create(name, info); });
}
ensureAlarm(ALARM, { periodInMinutes: 10 });
ensureAlarm(CREW_PULL, { periodInMinutes: 2 });
chrome.alarms.onAlarm.addListener(a => {
  if (a.name === ALARM || a.name === SOON) void runAll();
  if (a.name === CREW_PULL) void pullWhilePlaying();
});
onHandsStored(() => scheduleBackup());

/** Two reads a run; only while a PokerNow tab is open, the 10-minute round covers the rest. */
async function pullWhilePlaying(): Promise<void> {
  if ((await chrome.tabs.query({ url: 'https://*.pokernow.com/*' })).length) await runCrewSync();
}

const QUIET_KEYS = new Set<string>([BACKUP_HASH_KEY, STORAGE_KEYS.SETTINGS, STORAGE_KEYS.LAYOUT,
  STORAGE_KEYS.HAND_CURSORS, SHARED_KEY, CURSOR_KEY, CREW_NOTES_KEY]);
chrome.storage.onChanged.addListener((changes, area) => {
  if (area === 'local' && Object.keys(changes).some(k => !QUIET_KEYS.has(k))) scheduleBackup();
});

/**
 * Numbers and hands changed: back up and share in a minute. The first change
 * sets the alarm and later ones ride along, so a long session still goes out
 * every minute.
 */
export function scheduleBackup(): void {
  ensureAlarm(SOON, { delayInMinutes: 1 });
}

let running: Promise<CloudProgress> | null = null;

function report(progress: CloudProgress): void {
  chrome.runtime.sendMessage({ type: 'CLOUD_PROGRESS', progress }).catch(() => {});
}

export const NOT_LINKED = 'This account already has a backup from another browser. Load from cloud first (Add missing players or Restore all), '
  + 'or press Back up now to write this browser\'s data over it.';

/** One backup at a time; a second call joins the running one. */
function runBackup(force = false): Promise<CloudProgress> {
  running ??= (async (): Promise<CloudProgress> => {
    await auth.authStateReady();
    const u = auth.currentUser;
    if (!u) return { done: 0, total: 0, finished: true, error: 'Not signed in.' };
    // A new browser must not overwrite the account's numbers, tags and names
    // with its own (often empty) ones before you chose what to do.
    if (!force && !(await hasBackedUpHere(u.uid)) && (await cloudStatus()).lastBackupAt) {
      return { done: 0, total: 0, finished: true, error: NOT_LINKED };
    }
    let last: CloudProgress = { done: 0, total: 0, finished: false };
    try {
      await backUp(db, u.uid, p => { last = { ...p, finished: false }; if (p.total) report(last); });
      last = { ...last, finished: true };
      report(last);
      void announce();
    } catch (e) {
      last = { ...last, finished: true, error: describe(e) };
      console.warn('[Copilot] Cloud backup stopped:', e);
      report(last);
    }
    return last;
  })().finally(() => { running = null; });
  return running;
}

/** The automatic round: your backup, then the hands exchanged with the crew. */
async function runAll(): Promise<void> {
  await runBackup();
  await runCrewSync();
}

let crewRunning: Promise<CrewSyncResult | null> | null = null;
let lastCrewSync: CrewSyncResult | null = null;

/** Sends your new hands to the crew and counts the crew's new ones here. One at a time. */
function runCrewSync(): Promise<CrewSyncResult | null> {
  crewRunning ??= (async (): Promise<CrewSyncResult | null> => {
    const status = await cloudStatus();
    if (!status.uid || !status.crewId) return null;
    const result: CrewSyncResult = { at: Date.now(), shared: 0, pulled: 0 };
    try {
      result.shared = await shareHands(db, status.uid, status.crewId);
      const fresh = await pullHands(db, status.uid, status.crewId);
      if (fresh.length) {
        // Member names only when something came in: most runs find nothing.
        const info = await crewInfo(db, status.uid, status.crewId);
        const names = new Map(info.members.map(m => [m.uid, m.name]));
        for (const h of fresh) h.from = names.get(h.from ?? '') ?? 'crew';
        await countCrewHands(fresh);
      }
      // After the hands: a crew without the notes rules still exchanges hands.
      result.notes = await pullNotes(db, status.crewId);
      result.pulled = fresh.length;
    } catch (e) {
      result.error = describe(e);
      console.warn('[Copilot] Crew sync stopped:', e);
    }
    lastCrewSync = result;
    if (result.shared || result.pulled || result.notes || result.error) {
      console.log(`[Copilot] Crew: ${result.shared} shared, ${result.pulled} new from the crew, ${result.notes ?? 0} notes${result.error ? ` — ${result.error}` : ''}`);
    }
    void announce();
    return result;
  })().finally(() => { crewRunning = null; });
  return crewRunning;
}

/**
 * Crew hands into the hand database and the numbers. A hand id already
 * counted here (you sat at that table) is skipped by the stats engine.
 * Open tables then read the numbers again instead of writing theirs back.
 */
async function countCrewHands(hands: HandRecord[]): Promise<void> {
  for (const h of hands) await keepHand(h);
  await reloadFromStorage();
  for (const h of hands) ingestHand(fromRecord(h));
  await saveAllPlayerStats(getAllStats());
  const hero = getHeroStatsSnapshot();
  if (hero) await saveHeroStats(hero);
  const tabs = await chrome.tabs.query({ url: 'https://*.pokernow.com/*' });
  const msg: ExtMessage = { type: 'STATS_RELOAD' };
  await Promise.all(tabs.map(t => (t.id == null ? null : chrome.tabs.sendMessage(t.id, msg).catch(() => undefined))));
}

async function announce(): Promise<void> {
  const status = await cloudStatus();
  // No page open is fine: nobody needs to hear it then.
  chrome.runtime.sendMessage({ type: 'CLOUD_STATUS', status }).catch(() => {});
}

export async function cloudStatus(): Promise<CloudStatus> {
  await auth.authStateReady();
  const u = auth.currentUser;
  if (!u) return SIGNED_OUT;
  let profile: { lastBackupAt?: Timestamp; crewId?: string; crewName?: string } = {};
  try {
    profile = (await getDoc(doc(db, 'users', u.uid))).data() ?? {};
  } catch {
    // Offline or rules not published: still signed in, just without the extras.
  }
  return {
    signedIn: true,
    email: u.email,
    uid: u.uid,
    lastBackupAt: profile.lastBackupAt?.toMillis() ?? null,
    crew: profile.crewId ? profile.crewName ?? 'Crew' : null,
    crewId: profile.crewId ?? null,
    crewSync: lastCrewSync,
    linked: await hasBackedUpHere(u.uid),
  };
}

export async function handleCloud(op: CloudOp, email = '', password = '', force = false, arg = '', note?: CrewNoteInput): Promise<CloudReply> {
  try {
    switch (op) {
      case 'signIn': {
        const { user } = await signInWithEmailAndPassword(auth, email.trim(), password);
        const note = await touchProfile(user);
        void runBackup();
        return { status: await cloudStatus(), note };
      }
      case 'signUp': {
        const { user } = await createUserWithEmailAndPassword(auth, email.trim(), password);
        const note = await touchProfile(user);
        void runBackup();
        return { status: await cloudStatus(), note };
      }
      case 'backup': {
        const p = await runBackup(force);
        return {
          status: await cloudStatus(),
          ...(p.error ? { error: p.error } : { note: p.total ? `Backed up ${p.total} changed item${p.total === 1 ? '' : 's'}.` : 'Nothing new to back up.' }),
        };
      }
      case 'download': {
        const status = await cloudStatus();
        if (!status.uid) return { status, error: 'Sign in first.' };
        return { status, backup: await download(db, status.uid, status.lastBackupAt) };
      }
      case 'crewCreate':
      case 'crewJoin': {
        const u = auth.currentUser;
        if (!u) return { status: SIGNED_OUT, error: 'Sign in first.' };
        if ((await cloudStatus()).crewId) return { status: await cloudStatus(), error: 'Leave your crew first.' };
        const crewId = op === 'crewCreate'
          ? await createCrew(db, u.uid, arg, memberName(u.email))
          : await joinCrew(db, u.uid, arg, memberName(u.email));
        void runCrewSync();
        return { status: await cloudStatus(), crew: await crewInfo(db, u.uid, crewId),
          note: op === 'crewCreate' ? 'Crew created. Give friends the invite code.' : 'Joined. Your hands are shared, the crew\'s are coming in.' };
      }
      case 'crewNote': {
        const status = await cloudStatus();
        if (!status.uid || !status.crewId) return { status, error: 'Not in a crew.' };
        if (!note?.playerId) return { status, error: 'No player.' };
        await saveCrewNote(db, status.uid, status.crewId, memberName(status.email), note);
        return { status };
      }
      case 'crewInfo':
      case 'crewLeave':
      case 'crewRemove':
      case 'crewCode':
      case 'crewSync': {
        const status = await cloudStatus();
        if (!status.uid || !status.crewId) return { status, error: 'Not in a crew.' };
        if (op === 'crewLeave') {
          const info = await crewInfo(db, status.uid, status.crewId);
          if (info.owner && info.members.length > 1) return { status, crew: info, error: 'You own this crew: remove the others first, then leave.' };
          await leaveCrew(db, status.uid, status.crewId);
          return { status: await cloudStatus(), note: 'You left the crew. Hands already counted stay.' };
        }
        let note: string | undefined;
        if (op === 'crewRemove') { await removeMember(db, status.crewId, arg); note = 'Removed.'; }
        if (op === 'crewCode') { await renewCode(db, status.crewId); note = 'New code; the old one no longer works.'; }
        if (op === 'crewSync') {
          const r = await runCrewSync();
          if (r?.error) return { status: await cloudStatus(), error: r.error };
          note = r ? `Shared ${r.shared} hand${r.shared === 1 ? '' : 's'}, ${r.pulled} new from the crew.` : undefined;
        }
        return { status: await cloudStatus(), crew: await crewInfo(db, status.uid, status.crewId), note };
      }
      case 'signOut':
        await signOut(auth);
        return { status: SIGNED_OUT };
      case 'resetPassword':
        await sendPasswordResetEmail(auth, email.trim());
        return { status: await cloudStatus(), note: 'If an account exists for that address, a reset mail is on its way.' };
      default:
        return { status: await cloudStatus() };
    }
  } catch (e) {
    return { status: await cloudStatus(), error: describe(e) };
  }
}

/**
 * Writes the account's profile document. The first write after signing in,
 * so it is also the check that Firestore and its rules are set up.
 */
async function touchProfile(user: User): Promise<string | undefined> {
  try {
    await setDoc(doc(db, 'users', user.uid), { email: user.email, lastSeenAt: serverTimestamp() }, { merge: true });
    return undefined;
  } catch (e) {
    return `Signed in, but the profile could not be saved: ${describe(e)}`;
  }
}

function describe(e: unknown): string {
  const code = e instanceof FirebaseError ? e.code : '';
  switch (code) {
    case 'auth/invalid-credential':
    case 'auth/wrong-password':
    case 'auth/user-not-found':       return 'Wrong email or password.';
    case 'auth/email-already-in-use': return 'An account with this email exists already — sign in instead.';
    case 'auth/weak-password':        return 'Password too short: at least 6 characters.';
    case 'auth/invalid-email':
    case 'auth/missing-email':        return 'That is not a valid email address.';
    case 'auth/missing-password':     return 'Enter the password.';
    case 'auth/too-many-requests':    return 'Too many attempts — wait a few minutes and try again.';
    case 'auth/network-request-failed':
    case 'unavailable':               return 'No connection to Firebase — check the internet connection.';
    case 'auth/operation-not-allowed':return 'Email/password sign-in is not switched on in the Firebase console.';
    case 'auth/admin-restricted-operation': return 'Sign-up is closed — ask the crew admin to create your account.';
    case 'permission-denied':         return 'Firestore refused it — are the rules from firestore.rules published?';
    default: return e instanceof Error ? e.message : String(e);
  }
}
