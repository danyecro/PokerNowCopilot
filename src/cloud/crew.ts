import {
  Timestamp, collection, deleteDoc, deleteField, doc, getDoc, getDocs, limit, orderBy, query, serverTimestamp,
  setDoc, startAfter, where, writeBatch, type Firestore, type Query, type QueryDocumentSnapshot, type QuerySnapshot,
} from 'firebase/firestore/lite';
import type { HandRecord } from '../hands/types';
import { allHands, getHand } from '../hands/handDb';
import { toCrewHand } from './convert';
import type { CrewInfo } from './types';
import {
  CREW_NOTES_KEY, CREW_NOTE_MAX, parseCrewTags, type CrewNoteInput, type CrewNoteStore,
} from '../shared/crewNotes';

// The crew: friends who pool the hands they see. Service worker only.
//
//   crews/{c}                 name, owner, code
//   crews/{c}/members/{uid}   name, joinedAt, code (the invite used)
//   crews/{c}/hands/{uid_key} one member's copy of a hand: j (JSON), by, uploadedAt
//   invites/{code}            crewId
//
// Each member writes only their own copies (the id starts with their uid), so
// two friends at the same table both upload and nobody overwrites anybody;
// pulling skips a hand already kept here, which is also what keeps it from
// being counted twice.


export const SHARED_KEY = 'copilot_crew_shared';
export const CURSOR_KEY = 'copilot_crew_cursor';
const BATCH = 400;
const PAGE = 300;
/** No 0/O, 1/I/L: codes are read out loud and typed. */
const ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';

function newCode(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(10));
  return [...bytes].map(b => ALPHABET[b % ALPHABET.length]).join('');
}

const handDocId = (uid: string, key: string): string => `${uid}_${encodeURIComponent(key)}`;
const ms = (t: unknown): number | null => (t instanceof Timestamp ? t.toMillis() : null);

export function memberName(email: string | null): string {
  return (email ?? 'member').split('@')[0].slice(0, 40);
}

export async function createCrew(db: Firestore, uid: string, name: string, me: string): Promise<string> {
  const ref = doc(collection(db, 'crews'));
  const code = newCode();
  // One after the other: each write's rule checks the one before.
  await setDoc(ref, { name: name.trim().slice(0, 60) || 'Crew', owner: uid, code, createdAt: serverTimestamp() });
  await setDoc(doc(db, 'invites', code), { crewId: ref.id });
  await setDoc(doc(db, 'crews', ref.id, 'members', uid), { name: me, code, joinedAt: serverTimestamp() });
  await setDoc(doc(db, 'users', uid), { crewId: ref.id, crewName: name.trim().slice(0, 60) || 'Crew' }, { merge: true });
  return ref.id;
}

export async function joinCrew(db: Firestore, uid: string, code: string, me: string): Promise<string> {
  const clean = code.trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
  const invite = await getDoc(doc(db, 'invites', clean));
  const crewId = invite.data()?.crewId as string | undefined;
  if (!crewId) throw new Error('No crew has this code. Check it, or ask for a new one.');
  await setDoc(doc(db, 'crews', crewId, 'members', uid), { name: me, code: clean, joinedAt: serverTimestamp() });
  const crewName = String((await getDoc(doc(db, 'crews', crewId))).data()?.name ?? 'Crew');
  await setDoc(doc(db, 'users', uid), { crewId, crewName }, { merge: true });
  return crewId;
}

export async function leaveCrew(db: Firestore, uid: string, crewId: string): Promise<void> {
  await deleteDoc(doc(db, 'crews', crewId, 'members', uid));
  await setDoc(doc(db, 'users', uid), { crewId: deleteField(), crewName: deleteField() }, { merge: true });
  await chrome.storage.local.remove([SHARED_KEY, CURSOR_KEY, CREW_NOTES_KEY]);
}

export async function crewInfo(db: Firestore, uid: string, crewId: string): Promise<CrewInfo> {
  const crew = (await getDoc(doc(db, 'crews', crewId))).data();
  if (!crew) throw new Error('This crew no longer exists.');
  const members = (await getDocs(collection(db, 'crews', crewId, 'members'))).docs
    .map(d => ({ uid: d.id, name: String(d.data().name ?? ''), joinedAt: ms(d.data().joinedAt) }))
    .sort((a, b) => (a.joinedAt ?? 0) - (b.joinedAt ?? 0));
  return { id: crewId, name: String(crew.name), owner: crew.owner === uid, code: String(crew.code), members };
}

/** Owner only: a member out. Their shared hands stay, as hands seen. */
export async function removeMember(db: Firestore, crewId: string, member: string): Promise<void> {
  await deleteDoc(doc(db, 'crews', crewId, 'members', member));
}

/** Owner only: the old code stops working, a new one replaces it. */
export async function renewCode(db: Firestore, crewId: string): Promise<string> {
  const crew = (await getDoc(doc(db, 'crews', crewId))).data();
  const code = newCode();
  await setDoc(doc(db, 'invites', code), { crewId });
  await setDoc(doc(db, 'crews', crewId), { code }, { merge: true });
  if (crew?.code) await deleteDoc(doc(db, 'invites', String(crew.code))).catch(() => {});
  return code;
}

// ── Hands ────────────────────────────────────────────────────────────────────

interface Shared { crewId: string; uid: string; keys: Record<string, number> }

/**
 * Uploads the crew copy of every kept hand not shared yet, or changed since
 * (a hand is merged when the log is read again). Hands that came from the
 * crew are never sent back.
 */
export async function shareHands(db: Firestore, uid: string, crewId: string): Promise<number> {
  const stored = (await chrome.storage.local.get(SHARED_KEY))[SHARED_KEY] as Shared | undefined;
  const shared: Shared = stored?.crewId === crewId && stored.uid === uid ? stored : { crewId, uid, keys: {} };
  const todo = (await allHands()).filter(h => !h.from && shared.keys[h.key] !== h.savedAt);
  for (let i = 0; i < todo.length; i += BATCH) {
    const part = todo.slice(i, i + BATCH);
    const batch = writeBatch(db);
    for (const h of part) {
      batch.set(doc(db, 'crews', crewId, 'hands', handDocId(uid, h.key)),
        { j: JSON.stringify(toCrewHand(h)), by: uid, uploadedAt: serverTimestamp() });
    }
    await batch.commit();
    for (const h of part) shared.keys[h.key] = h.savedAt;
    await chrome.storage.local.set({ [SHARED_KEY]: shared });
  }
  return todo.length;
}

/**
 * Crew hands uploaded since the last pull, other members' only, that are not
 * kept here yet. The cursor moves past every page read, so a hand is looked
 * at once. `from` holds the uploader's uid; the caller puts in the name.
 */
export async function pullHands(db: Firestore, uid: string, crewId: string): Promise<HandRecord[]> {
  const stored = (await chrome.storage.local.get(CURSOR_KEY))[CURSOR_KEY] as { crewId: string; uid: string; at: number } | undefined;
  let at = stored?.crewId === crewId && stored.uid === uid ? stored.at : 0;
  const fresh: HandRecord[] = [];
  let last: QueryDocumentSnapshot | null = null;
  for (;;) {
    const base = collection(db, 'crews', crewId, 'hands');
    const q: Query = last
      ? query(base, where('uploadedAt', '>', Timestamp.fromMillis(at)), orderBy('uploadedAt'), startAfter(last), limit(PAGE))
      : query(base, where('uploadedAt', '>', Timestamp.fromMillis(at)), orderBy('uploadedAt'), limit(PAGE));
    const page: QuerySnapshot = await getDocs(q);
    for (const d of page.docs) {
      const data = d.data();
      if (data.by === uid) continue;
      let rec: HandRecord;
      try { rec = JSON.parse(String(data.j)) as HandRecord; } catch { continue; }
      if (typeof rec?.key !== 'string' || !Array.isArray(rec.players)) continue;
      if (await getHand(rec.key)) continue;
      if (fresh.some(h => h.key === rec.key)) continue; // two friends at one table
      fresh.push({ ...toCrewHand(rec), from: String(data.by) });
    }
    if (page.docs.length) {
      last = page.docs[page.docs.length - 1];
    }
    if (page.docs.length < PAGE) break;
  }
  if (last) {
    at = ms(last.data().uploadedAt) ?? at;
    await chrome.storage.local.set({ [CURSOR_KEY]: { crewId, uid, at } });
  }
  return fresh;
}

// ── Notes ────────────────────────────────────────────────────────────────────
//
//   crews/{c}/notes/{playerId}   text, tags, name, by, byName, updatedAt
//
// Anyone in the crew writes; the last write wins. An emptied note stays as an
// empty doc, so the others see it was cleared.

async function noteStore(crewId: string): Promise<CrewNoteStore> {
  const s = (await chrome.storage.local.get(CREW_NOTES_KEY))[CREW_NOTES_KEY] as CrewNoteStore | undefined;
  return s?.crewId === crewId ? s : { crewId, cursor: 0, notes: {} };
}

function putNote(s: CrewNoteStore, pid: string, n: { text: string; tags: string[]; name: string; byName: string; at: number }): void {
  if (n.text || n.tags.length) s.notes[pid] = n;
  else delete s.notes[pid];
}

export async function saveCrewNote(db: Firestore, uid: string, crewId: string, byName: string, n: CrewNoteInput): Promise<void> {
  const text = String(n.text ?? '').trim().slice(0, CREW_NOTE_MAX);
  const tags = parseCrewTags((n.tags ?? []).join(','));
  const name = String(n.name ?? '').slice(0, 60);
  await setDoc(doc(db, 'crews', crewId, 'notes', encodeURIComponent(n.playerId)),
    { text, tags, name, by: uid, byName, updatedAt: serverTimestamp() });
  const s = await noteStore(crewId);
  putNote(s, n.playerId, { text, tags, name, byName, at: Date.now() });
  await chrome.storage.local.set({ [CREW_NOTES_KEY]: s });
}

/** Notes changed since the last pull; the first pull also creates the local copy. Returns how many came in. */
export async function pullNotes(db: Firestore, crewId: string): Promise<number> {
  const s = await noteStore(crewId);
  const isNew = !(await chrome.storage.local.get(CREW_NOTES_KEY))[CREW_NOTES_KEY];
  let changed = 0;
  let last: QueryDocumentSnapshot | null = null;
  for (;;) {
    const base = collection(db, 'crews', crewId, 'notes');
    const since = where('updatedAt', '>', Timestamp.fromMillis(s.cursor));
    const q: Query = last
      ? query(base, since, orderBy('updatedAt'), startAfter(last), limit(PAGE))
      : query(base, since, orderBy('updatedAt'), limit(PAGE));
    const page: QuerySnapshot = await getDocs(q);
    for (const d of page.docs) {
      const x = d.data();
      putNote(s, decodeURIComponent(d.id), {
        text: String(x.text ?? ''), tags: Array.isArray(x.tags) ? x.tags.map(String) : [],
        name: String(x.name ?? ''), byName: String(x.byName ?? ''), at: ms(x.updatedAt) ?? Date.now(),
      });
      changed++;
    }
    if (page.docs.length) last = page.docs[page.docs.length - 1];
    if (page.docs.length < PAGE) break;
  }
  if (last) s.cursor = ms(last.data().updatedAt) ?? s.cursor;
  if (last || isNew) await chrome.storage.local.set({ [CREW_NOTES_KEY]: s });
  return changed;
}
