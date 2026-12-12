import { initializeApp } from 'firebase/app';
import { getAuth } from 'firebase/auth/web-extension';
import { getFirestore } from 'firebase/firestore/lite';
import { FIREBASE_CONFIG } from './config';

// Service worker only. The web-extension build of Auth loads no remote code
// (MV3 forbids it) and keeps the session in IndexedDB, so a worker that went
// idle and woke again is still signed in. Firestore lite: plain requests,
// no live listeners — the local copy is IndexedDB already.

export const app = initializeApp(FIREBASE_CONFIG);
export const auth = getAuth(app);
export const db = getFirestore(app);
