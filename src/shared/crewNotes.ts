// Crew notes: one shared note and a few short tags per player, written by any
// member, the last write wins. The worker keeps a copy of the crew's notes in
// storage (it alone talks to Firestore); pages read that copy and send edits
// to the worker.

export interface CrewNote {
  text: string;
  tags: string[];
  /** The player's name when the note was written. */
  name: string;
  /** Who wrote it last (member name). */
  byName: string;
  at: number;
}

export interface CrewNoteStore {
  crewId: string;
  /** Newest change pulled from the crew, ms. */
  cursor: number;
  notes: Record<string, CrewNote>;
}

/** What a page sends to save. */
export interface CrewNoteInput { playerId: string; name: string; text: string; tags: string[] }

export const CREW_NOTES_KEY = 'copilot_crew_notes';
export const CREW_NOTE_MAX = 2000;
export const CREW_TAGS_MAX = 10;
export const CREW_TAG_LEN = 24;

/** "reg, Alt?,  tilts, reg" → ['reg', 'Alt?', 'tilts'] */
export function parseCrewTags(raw: string): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const part of raw.split(',')) {
    const tag = part.trim().replace(/\s+/g, ' ').slice(0, CREW_TAG_LEN);
    if (!tag || seen.has(tag.toLowerCase())) continue;
    seen.add(tag.toLowerCase());
    out.push(tag);
  }
  return out.slice(0, CREW_TAGS_MAX);
}

let store: CrewNoteStore | null = null;
let loaded: Promise<void> | null = null;
const listeners: Array<() => void> = [];

/** Loads the copy once and follows its changes; `changed` runs after each. */
export function watchCrewNotes(changed: () => void): Promise<void> {
  listeners.push(changed);
  loaded ??= (async () => {
    store = ((await chrome.storage.local.get(CREW_NOTES_KEY))[CREW_NOTES_KEY] as CrewNoteStore | undefined) ?? null;
    chrome.storage.onChanged.addListener((changes, area) => {
      if (area !== 'local' || !(CREW_NOTES_KEY in changes)) return;
      store = (changes[CREW_NOTES_KEY].newValue as CrewNoteStore | undefined) ?? null;
      for (const fn of listeners) fn();
    });
  })();
  return loaded;
}

/** True once this browser has pulled the crew's notes, i.e. is in a crew. */
export function inCrew(): boolean {
  return store !== null;
}

export function crewNoteOf(playerId: string): CrewNote | null {
  return store?.notes[playerId] ?? null;
}

export function allCrewNotes(): Record<string, CrewNote> {
  return store?.notes ?? {};
}

export function ago(t: number): string {
  const m = Math.round((Date.now() - t) / 60_000);
  if (m < 1) return 'just now';
  if (m < 60) return `${m} min ago`;
  const h = Math.round(m / 60);
  if (h < 48) return `${h} h ago`;
  return `${Math.round(h / 24)} days ago`;
}
