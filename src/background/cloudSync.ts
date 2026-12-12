import {
  createUserWithEmailAndPassword, onAuthStateChanged, sendPasswordResetEmail,
  signInWithEmailAndPassword, signOut, type User,
} from 'firebase/auth/web-extension';
import { doc, getDoc, serverTimestamp, setDoc, type Timestamp } from 'firebase/firestore/lite';
import { FirebaseError } from 'firebase/app';
import { auth, db } from '../cloud/firebase';
import type { CloudOp, CloudReply, CloudStatus } from '../cloud/types';

// Sign-in for the cloud backup and the crew. Pages talk to this through CLOUD
// messages; every change of who is signed in is announced with CLOUD_STATUS.

const SIGNED_OUT: CloudStatus = { signedIn: false, email: null, uid: null, lastBackupAt: null, crew: null };

onAuthStateChanged(auth, () => { void announce(); });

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
  };
}

export async function handleCloud(op: CloudOp, email = '', password = ''): Promise<CloudReply> {
  try {
    switch (op) {
      case 'signIn': {
        const { user } = await signInWithEmailAndPassword(auth, email.trim(), password);
        return { status: await cloudStatus(), note: await touchProfile(user) };
      }
      case 'signUp': {
        const { user } = await createUserWithEmailAndPassword(auth, email.trim(), password);
        return { status: await cloudStatus(), note: await touchProfile(user) };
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
