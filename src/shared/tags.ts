import { STORAGE_KEYS } from './constants';

// Your own labels for players ("Fish", "Friend", "Alt?"), each with a colour,
// and which players carry which. Set in the player database. Kept apart from
// the stats so a stats import or reset never takes them along.

export interface Tag {
  id: string;
  name: string;
  /** #rrggbb */
  color: string;
}

export interface TagStore {
  tags: Tag[];
  /** Player id → tag ids. */
  assigned: Record<string, string[]>;
}

export const DEFAULT_TAGS: Tag[] = [
  { id: 'fish', name: 'Fish', color: '#f59e0b' },
  { id: 'reg', name: 'Reg', color: '#38bdf8' },
  { id: 'nit', name: 'Nit', color: '#94a3b8' },
  { id: 'maniac', name: 'Maniac', color: '#ef4444' },
  { id: 'tilter', name: 'Tilter', color: '#f472b6' },
  { id: 'friend', name: 'Friend', color: '#4ade80' },
  { id: 'alt', name: 'Alt?', color: '#a78bfa' },
];

function isTag(t: unknown): t is Tag {
  const o = t as Tag;
  return Boolean(o) && typeof o.id === 'string' && typeof o.name === 'string' && /^#[0-9a-f]{6}$/i.test(o.color);
}

export function normalizeTags(raw: unknown): TagStore {
  const o = (raw && typeof raw === 'object' ? raw : {}) as Partial<TagStore>;
  const tags = Array.isArray(o.tags) ? o.tags.filter(isTag) : DEFAULT_TAGS.map(t => ({ ...t }));
  const known = new Set(tags.map(t => t.id));
  const assigned: Record<string, string[]> = {};
  for (const [pid, ids] of Object.entries(o.assigned ?? {})) {
    const kept = Array.isArray(ids) ? ids.filter(id => typeof id === 'string' && known.has(id)) : [];
    if (kept.length) assigned[pid] = kept;
  }
  return { tags, assigned };
}

export async function getTags(): Promise<TagStore> {
  const result = await chrome.storage.local.get(STORAGE_KEYS.TAGS);
  return normalizeTags(result[STORAGE_KEYS.TAGS]);
}

export async function saveTags(store: TagStore): Promise<void> {
  await chrome.storage.local.set({ [STORAGE_KEYS.TAGS]: store });
}

/** A short id for a new tag, unique among `tags`. */
export function newTagId(name: string, tags: Tag[]): string {
  const base = name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'tag';
  let id = base, i = 2;
  while (tags.some(t => t.id === id)) id = `${base}-${i++}`;
  return id;
}
