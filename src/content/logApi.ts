// PokerNow's own log endpoint — the same one the log modal calls.
//
//   GET /api/games/{gameId}/log_v3?hand_number=N  →  [{ msg, createdAt }, …]
//
// Reading it directly beats scraping the modal on every count that matters:
// no clicking, no modal flashing over the table, one hand per request instead
// of one page render, and crucially the raw `msg` strings keep the player ids
// (`"Name @ IqQ0nDbXKt"`). The DOM only exposes the id in an <abbr title>, so
// entry text scraped from the modal parses to a name with no stable id.
//
// What the endpoint actually does (checked against a live table, Dec 2026):
//   • WITHOUT hand_number it does NOT return the hand in play. It returns hand
//     #1, every time. Code that trusted it ("the current hand") re-read hand #1
//     after every hand and never saw another one: the stats froze after hand 1.
//     So every request here names its hand.
//   • With hand_number=N it returns that hand's lines (newest first). A hand
//     that has not been dealt yet is `[]`; the hand in play is a partial log
//     with no "-- ending hand" line yet.
//   • It rate-limits. A burst gets HTTP 429 "Too many requests", so everything
//     goes through one queue with a minimum gap, and 429 is retried with backoff.
//   • A hand's page can open with system lines logged just before the
//     "-- starting hand" marker (a player quitting, a blind change).

/** Extension of the current page URL: /games/{gameId}. */
export function getGameId(): string | null {
  return location.pathname.match(/\/games\/([A-Za-z0-9_-]+)/)?.[1] ?? null;
}

/**
 * The endpoint is rate-limited or erroring and stayed that way through every
 * retry. Temporary by nature — callers wait for the next trigger rather than
 * treat the API as broken (which would send them to the log modal, popping it
 * open over the table just because a crowded table used up the request budget).
 */
export class LogApiBusyError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'LogApiBusyError';
  }
}

/**
 * Most hands an automatic pull will catch up on after being away from a table.
 * The manual pull reaches further back; this only has to give a table a useful
 * first read without a long burst of requests while the page is still loading.
 */
export const AUTO_CATCHUP_HANDS = 25;

// ── Request queue ────────────────────────────────────────────────────────────
//
// The limit is shared: PokerNow's own page, and any other extension reading the
// log, count against the same budget as this one. When a table is crowded this
// code gets 429s it did not cause, and the page itself can start failing too —
// PokerNow answers a rejected request of its own with an alert box. So the pace
// is deliberately slow, and it slows further the moment a 429 shows up.

/** Normal gap between two requests: about one a second. */
const BASE_GAP_MS = 900;
/** The gap never grows past this, however many 429s come back. */
const MAX_GAP_MS = 4000;
const RETRY_BASE_MS = 2500;
const RETRY_CAP_MS = 20_000;
const MAX_RETRIES = 5;
/** Hand numbers above this are treated as "does not exist" — a runaway guard. */
const MAX_HAND_NUMBER = 200_000;

const sleep = (ms: number): Promise<void> => new Promise(resolve => setTimeout(resolve, ms));

let queue: Promise<unknown> = Promise.resolve();
let lastStartedAt = 0;
let gapMs = BASE_GAP_MS;

/** A 429 doubles the gap; every request that goes through wins a tenth of it back. */
function noteResponse(rateLimited: boolean): void {
  gapMs = rateLimited ? Math.min(gapMs * 2, MAX_GAP_MS) : Math.max(BASE_GAP_MS, Math.round(gapMs * 0.9));
}

/** Runs `task` after every earlier one, at least `gapMs` after the last start. */
function enqueue<T>(task: () => Promise<T>): Promise<T> {
  const run = queue.then(async () => {
    const wait = lastStartedAt + gapMs - Date.now();
    if (wait > 0) await sleep(wait);
    lastStartedAt = Date.now();
    return task();
  });
  queue = run.catch(() => undefined);
  return run;
}

function retryDelayMs(res: Response, attempt: number): number {
  const retryAfter = Number(res.headers.get('retry-after'));
  if (Number.isFinite(retryAfter) && retryAfter > 0) return Math.min(retryAfter * 1000, RETRY_CAP_MS);
  return Math.min(RETRY_BASE_MS * 2 ** attempt, RETRY_CAP_MS);
}

// ── One hand ─────────────────────────────────────────────────────────────────

// Completed hands never change, so they are only ever fetched once per page.
// The hand in play is deliberately not cached.
const completeHands = new Map<string, string[]>();
const COMPLETE_CACHE_LIMIT = 300;

/**
 * One hand's log, oldest line first. Empty when the hand does not exist (yet).
 * Throws on anything but success — 429 and 5xx are retried first.
 */
export async function fetchHand(gameId: string, handNumber: number): Promise<string[]> {
  const cacheKey = `${gameId}:${handNumber}`;
  const cached = completeHands.get(cacheKey);
  if (cached) return cached;

  for (let attempt = 0; ; attempt++) {
    const res = await enqueue(() => fetch(`/api/games/${gameId}/log_v3?hand_number=${handNumber}`, {
      credentials: 'include',
      cache: 'no-store',
      headers: { accept: 'application/json, text/plain, */*' },
    }));

    noteResponse(res.status === 429);
    if (res.status === 429 || res.status >= 500) {
      if (attempt >= MAX_RETRIES) throw new LogApiBusyError(`log_v3 #${handNumber} → HTTP ${res.status} (gave up)`);
      const wait = retryDelayMs(res, attempt);
      console.info(`[Copilot] log_v3 #${handNumber} → HTTP ${res.status}, waiting ${Math.round(wait / 1000)}s (attempt ${attempt + 1})`);
      await sleep(wait);
      continue;
    }
    if (!res.ok) throw new Error(`log_v3 #${handNumber} → HTTP ${res.status}`);

    const entries = toEntries(await res.json());
    const lines = entries.map(e => e.msg);
    noteHandTime(cacheKey, handNumber, entries);
    if (isCompleteHand(lines, handNumber)) {
      if (completeHands.size >= COMPLETE_CACHE_LIMIT) {
        const oldest = completeHands.keys().next().value;
        if (oldest !== undefined) completeHands.delete(oldest);
      }
      completeHands.set(cacheKey, lines);
    }
    return lines;
  }
}

/** True once the hand's own "-- ending hand #N --" line is in the log. */
export function isCompleteHand(lines: string[], handNumber: number): boolean {
  const end = `-- ending hand #${handNumber} --`;
  return lines.some(line => line === end);
}

interface LogApiEntry { msg: string; createdAt: string }

/**
 * The endpoint returns a bare array, newest entry first. `createdAt` is a
 * monotonic counter string, so sorting on it is safer than trusting the array
 * order. A wrapped shape is tolerated all the same.
 */
function toEntries(body: unknown): LogApiEntry[] {
  let entries: unknown[] = [];
  if (Array.isArray(body)) {
    entries = body;
  } else if (body && typeof body === 'object') {
    for (const key of ['entries', 'log', 'msgs', 'data']) {
      const val = (body as Record<string, unknown>)[key];
      if (Array.isArray(val)) { entries = val; break; }
    }
  }
  return (entries as LogApiEntry[])
    .filter(e => e && typeof e.msg === 'string' && e.msg.length > 0)
    .sort((a, b) => Number(a.createdAt) - Number(b.createdAt));
}

// ── When a hand was played ───────────────────────────────────────────────────
//
// `createdAt` is the server's clock: milliseconds times 100, the last two
// digits counting entries written in the same millisecond ("179661774418302"
// is 1796617744183 ms, entry 2). The hand database keeps real times from it,
// which the blind levels need (how long each one ran) and the parser cannot
// give (it only sees the text).

/** `createdAt` → epoch milliseconds, or undefined when it does not look like a time. */
export function createdAtMs(v: unknown): number | undefined {
  const n = Number(v);
  if (!Number.isFinite(n) || n <= 0) return undefined;
  const ms = n >= 1e14 ? Math.floor(n / 100) : n >= 1e11 ? n : n * 1000;
  return ms > 1.4e12 && ms < Date.now() + 86_400_000 ? ms : undefined;
}

export interface HandTime { start: number; end?: number }

const handTimes = new Map<string, HandTime>();
const HAND_TIMES_LIMIT = 600;

function noteHandTime(key: string, handNumber: number, entries: LogApiEntry[]): void {
  if (!entries.length) return;
  const startLine = entries.find(e => e.msg.startsWith(`-- starting hand #${handNumber} `)) ?? entries[0];
  const endLine = entries.find(e => e.msg === `-- ending hand #${handNumber} --`);
  const start = createdAtMs(startLine.createdAt);
  if (start === undefined) return;
  const end = endLine ? createdAtMs(endLine.createdAt) : undefined;
  if (handTimes.size >= HAND_TIMES_LIMIT && !handTimes.has(key)) {
    const oldest = handTimes.keys().next().value;
    if (oldest !== undefined) handTimes.delete(oldest);
  }
  handTimes.set(key, end !== undefined ? { start, end } : { start });
}

/** Start (and end, once finished) of a hand fetched from the log API on this page. */
export function handTime(gameId: string, handNumber: number): HandTime | undefined {
  return handTimes.get(`${gameId}:${handNumber}`);
}

// ── Finding the newest hand ──────────────────────────────────────────────────

/**
 * Highest hand number that exists (finished or in play); 0 when the table has
 * not dealt a hand. Hands are numbered 1, 2, 3… without gaps, so existence is
 * monotonic and a gallop plus binary search finds the end in ~2·log2(n)
 * requests. `knownExisting` is a hand number already known to exist (the stored
 * cursor), which makes the usual case a single request.
 */
export async function findLatestHandNumber(gameId: string, knownExisting = 0): Promise<number> {
  let lo = Math.max(0, knownExisting);
  let step = 1;
  let hi = lo + 1;

  for (;;) {
    if (hi > MAX_HAND_NUMBER) break;
    if ((await fetchHand(gameId, hi)).length === 0) break;
    lo = hi;
    step *= 2;
    hi = lo + step;
  }
  hi = Math.min(hi, MAX_HAND_NUMBER + 1);

  while (hi - lo > 1) {
    const mid = lo + Math.floor((hi - lo) / 2);
    if ((await fetchHand(gameId, mid)).length === 0) hi = mid; else lo = mid;
  }
  return lo;
}

// ── Pulls ────────────────────────────────────────────────────────────────────

export interface NewHandsResult {
  /** Completed hands after the cursor, oldest first. */
  hands: Array<{ handNumber: number; lines: string[] }>;
  /** Highest hand number seen to exist (the hand in play counts); `cursor` if none newer. */
  latest: number;
  /** Requests that failed after retries — reported, not thrown. */
  failed: number;
}

/**
 * The normal per-hand path: every completed hand after `cursor`, oldest first,
 * stopping at the hand still in play.
 *
 * Steady state costs one request — hand `cursor + 1` is either not dealt, still
 * in play, or finished. At most `maxHands` per call, so a long absence is
 * caught up on over several pulls without a burst. The first visit to a table
 * (no cursor) does not start at hand 1: it looks up where the table is and
 * starts `maxHands` before that; the manual pull reaches further back.
 */
export async function fetchNewHands(
  gameId: string,
  cursor: number,
  maxHands = AUTO_CATCHUP_HANDS,
): Promise<NewHandsResult> {
  const result: NewHandsResult = { hands: [], latest: cursor, failed: 0 };

  let n = cursor + 1;
  if (cursor === 0) {
    result.latest = await findLatestHandNumber(gameId, 0);
    if (result.latest === 0) return result;
    n = Math.max(1, result.latest - maxHands + 1);
  }

  while (result.hands.length < maxHands) {
    let lines: string[];
    try {
      lines = await fetchHand(gameId, n);
    } catch (e) {
      result.failed++;
      console.warn(`[Copilot] Log fetch failed for hand #${n}:`, e);
      break;                       // keep the sequence gap-free: retry from here next time
    }
    if (lines.length === 0) break; // not dealt yet
    result.latest = Math.max(result.latest, n);
    if (!isCompleteHand(lines, n)) break;   // still in play
    result.hands.push({ handNumber: n, lines });
    n++;
  }
  return result;
}

export interface RecentHandsResult {
  /** Every line collected, oldest hand first — ready for the hand parser. */
  lines: string[];
  /** Hand numbers actually fetched, newest first. */
  handNumbers: number[];
  /** Requests that failed (after retries) — reported, not thrown. */
  failed: number;
  /** Highest hand number that exists; 0 = the API showed no hand at all. */
  latest: number;
}

/**
 * The manual backfill: the last `count` completed hands, whatever the cursor
 * says. Re-reading hands the stats already hold is harmless — the stats engine
 * skips hand ids it has counted.
 */
export async function fetchRecentHands(
  gameId: string,
  count: number,
  cursorHint: number,
  onProgress?: (done: number, total: number) => void,
): Promise<RecentHandsResult> {
  const latest = await findLatestHandNumber(gameId, cursorHint);
  const empty: RecentHandsResult = { lines: [], handNumbers: [], failed: 0, latest };
  if (latest === 0) return empty;

  // The newest hand may still be in play; the newest COMPLETE one is what counts.
  const newest = isCompleteHand(await fetchHand(gameId, latest), latest) ? latest : latest - 1;
  if (newest < 1) return empty;

  const first = Math.max(1, newest - count + 1);
  const total = newest - first + 1;
  const byHand = new Map<number, string[]>();
  let failed = 0;
  onProgress?.(0, total);

  for (let n = first; n <= newest; n++) {
    try {
      const lines = await fetchHand(gameId, n);
      if (lines.length > 0) byHand.set(n, lines);
    } catch (e) {
      failed++;
      console.warn(`[Copilot] Log fetch failed for hand #${n}:`, e);
    }
    onProgress?.(n - first + 1, total);
  }

  const numbers = [...byHand.keys()].sort((a, b) => a - b);
  return {
    lines: numbers.flatMap(n => byHand.get(n) ?? []),
    handNumbers: numbers.slice().reverse(),
    failed,
    latest,
  };
}
