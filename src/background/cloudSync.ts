import {
  createUserWithEmailAndPassword, onAuthStateChanged, sendPasswordResetEmail,
  signInWithEmailAndPassword, signOut, type User,
} from 'firebase/auth/web-extension';
import { doc, getDoc, serverTimestamp, setDoc, type Timestamp } from 'firebase/firestore/lite';
import { FirebaseError } from 'firebase/app';
import { auth, db } from '../cloud/firebase';
import type { CloudOp, CloudProgress, CloudReply, CloudStatus } from '../cloud/types';
import { BACKUP_HASH_KEY, backUp, download, hasBackedUpHere } from '../cloud/backup';
import { STORAGE_KEYS } from '../shared/constants';

// Sign-in and the private backup. Pages talk to this through CLOUD messages;
// every change of who is signed in is announced with CLOUD_STATUS, a running
// backup with CLOUD_PROGRESS.
//
// The backup runs every 10 minutes, a minute after the stored numbers or
// hands change, right after signing in, and on the Data tab's button.

const SIGNED_OUT: CloudStatus = { signedIn: false, email: null, uid: null, lastBackupAt: null, crew: null, linked: false };

const ALARM = 'cloud-backup';
const AFTER_CHANGE_MS = 60_000;

onAuthStateChanged(auth, () => { void announce(); });

void chrome.alarms.create(ALARM, { periodInMinutes: 10 });
chrome.alarms.onAlarm.addListener(a => { if (a.name === ALARM) void runBackup(); });

// Numbers and notes change at every hand; the first change starts the clock
// and later ones ride along, so a long session still backs up each minute.
let changeTimer: ReturnType<typeof setTimeout> | null = null;
chrome.storage.onChanged.addListener((changes, area) => {
  if (area !== 'local' || changeTimer) return;
  const relevant = Object.keys(changes).some(k => k !== BACKUP_HASH_KEY && k !== STORAGE_KEYS.SETTINGS
    && k !== STORAGE_KEYS.LAYOUT && k !== STORAGE_KEYS.HAND_CURSORS);
  if (relevant) scheduleBackup();
});

/** Hands live in IndexedDB, which has no change event: the hand keeper calls this. */
export function scheduleBackup(): void {
  if (changeTimer) return;
  changeTimer = setTimeout(() => { changeTimer = null; void runBackup(); }, AFTER_CHANGE_MS);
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

async function announce(): Promise<void> {
  const status = await cloudStatus();
  // No page open is fine: nobody needs to hear it then.
  chrome.runtime.sendMessage({ type: 'CLOUD_STATUS', status }).catch(() => {});
}

export async function cloudStatus(): Promise<CloudStatus> {
  await auth.authStateReady();
  const u = auth.currentUser;
  if (!u) return SIGNED_OUT;
  let profile: { lastBackupAt?: Timestamp; crewId?: string } = {};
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
    crew: profile.crewId ?? null,
    linked: await hasBackedUpHere(u.uid),
  };
}

export async function handleCloud(op: CloudOp, email = '', password = '', force = false): Promise<CloudReply> {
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
