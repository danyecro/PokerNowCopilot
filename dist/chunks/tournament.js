import { S as STORAGE_KEYS } from "./storage.js";
const INVISIBLE = new RegExp(
  "[\\s\\u00A0\\u1680\\u2000-\\u200D\\u2028\\u2029\\u202F\\u205F\\u3000\\uFEFF]",
  "g"
);
const NON_LATIN1 = new RegExp("[^\\u0000-\\u00FF]");
function sanitizeApiKey(raw) {
  return raw.replace(INVISIBLE, "");
}
function apiKeyProblem(key) {
  if (!key) return "No API key configured. Please add it in the extension settings.";
  const match = NON_LATIN1.exec(key);
  if (match) {
    const cp = match[0].codePointAt(0) ?? 0;
    const hex = `U+${cp.toString(16).toUpperCase().padStart(4, "0")}`;
    return `API key contains a character that cannot be sent in an HTTP header (${hex} at position ${key.indexOf(match[0]) + 1} of ${key.length}). Re-enter the key as plain text in the extension settings.`;
  }
  return null;
}
function providerFromKey(apiKey) {
  if (apiKey.startsWith("sk-or-")) return "openrouter";
  if (apiKey.startsWith("sk-ant-")) return "anthropic";
  if (apiKey.startsWith("sk-")) return "openai";
  return null;
}
function isGoogleKey(apiKey) {
  return apiKey.startsWith("AIza") || apiKey.startsWith("AQ.");
}
function directCallKeyProblem(apiKey) {
  const fix = "Paste an OpenRouter key (sk-or-…) in the extension settings — free ones are at openrouter.ai/keys.";
  if (isGoogleKey(apiKey)) return `This is a Google key, but model calls go through OpenRouter now. ${fix}`;
  if (apiKey.startsWith("ng-")) return `Naga is no longer supported. ${fix}`;
  if (apiKey.startsWith("sk-ant-admin")) {
    return "This is an Anthropic Admin key, which cannot call models. Create a normal API key at console.anthropic.com.";
  }
  return null;
}
function engineBaseUrl(resource) {
  const location = resource.match(/\/locations\/([a-z0-9-]+)\//)?.[1];
  if (!location || !/^projects\/[^/]+\/locations\/[^/]+\/reasoningEngines\/[^/]+$/.test(resource)) {
    return null;
  }
  return `https://${location}-aiplatform.googleapis.com/v1beta1/${resource}`;
}
const USER_ID = "pokernow-copilot";
async function getSessionId(resource, apiKey) {
  const cached = await readCachedSession();
  if (cached && cached.resource === resource) return cached.sessionId;
  const sessionId = await createSession(resource, apiKey);
  await chrome.storage.local.set({
    [STORAGE_KEYS.AGENT_ENGINE_SESSION]: { resource, sessionId }
  });
  return sessionId;
}
async function resetSession() {
  await chrome.storage.local.remove(STORAGE_KEYS.AGENT_ENGINE_SESSION);
}
async function readCachedSession() {
  const stored = await chrome.storage.local.get(STORAGE_KEYS.AGENT_ENGINE_SESSION);
  const value = stored[STORAGE_KEYS.AGENT_ENGINE_SESSION];
  return value && typeof value.sessionId === "string" ? value : null;
}
async function createSession(resource, apiKey) {
  const base = engineBaseUrl(resource);
  if (!base) throw new Error(`Not an Agent Engine resource name: "${resource}"`);
  const resp = await fetch(`${base}/sessions`, {
    method: "POST",
    headers: { "x-goog-api-key": apiKey, "Content-Type": "application/json" },
    body: JSON.stringify({ userId: USER_ID })
  });
  if (!resp.ok) {
    throw new Error(`Could not create an agent session (HTTP ${resp.status}): ${await resp.text()}`);
  }
  const body = await resp.json();
  const name = body.response?.name ?? body.name ?? "";
  const sessionId = name.match(/\/sessions\/(\d+)/)?.[1];
  if (!sessionId) throw new Error(`No session id in the response: ${JSON.stringify(body).slice(0, 200)}`);
  return sessionId;
}
function buildRunRequest(resource, sessionId, message) {
  const base = engineBaseUrl(resource);
  if (!base) return null;
  return {
    url: `${base}:streamQuery?alt=sse`,
    body: {
      class_method: "async_stream_query",
      input: { user_id: USER_ID, session_id: sessionId, message }
    }
  };
}
function cardToString(card) {
  const suitSymbols = { h: "♥", d: "♦", c: "♣", s: "♠" };
  return `${card.rank}${suitSymbols[card.suit]}`;
}
function boardToString(board) {
  return board.map(cardToString).join(" ");
}
const DB_NAME = "copilot-hands";
const DB_VERSION = 1;
const STORES = { HANDS: "hands", TOURNAMENTS: "tournaments", TABLES: "tables" };
let dbPromise = null;
function openHandDb() {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORES.HANDS)) {
        const hands = db.createObjectStore(STORES.HANDS, { keyPath: "key" });
        hands.createIndex("gameId", "gameId");
        hands.createIndex("startedAt", "startedAt");
      }
      if (!db.objectStoreNames.contains(STORES.TOURNAMENTS)) db.createObjectStore(STORES.TOURNAMENTS, { keyPath: "slug" });
      if (!db.objectStoreNames.contains(STORES.TABLES)) db.createObjectStore(STORES.TABLES, { keyPath: "gameId" });
    };
    req.onsuccess = () => {
      const db = req.result;
      db.onversionchange = () => {
        db.close();
        dbPromise = null;
      };
      resolve(db);
    };
    req.onerror = () => {
      dbPromise = null;
      reject(req.error);
    };
  });
  return dbPromise;
}
function done(req) {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}
async function store(name, mode) {
  return (await openHandDb()).transaction(name, mode).objectStore(name);
}
async function getOne(name, key) {
  return done((await store(name, "readonly")).get(key));
}
async function getAll(name) {
  return done((await store(name, "readonly")).getAll());
}
async function putOne(name, value) {
  await done((await store(name, "readwrite")).put(value));
}
async function putMany(name, values) {
  if (!values.length) return;
  const tx = (await openHandDb()).transaction(name, "readwrite");
  const os = tx.objectStore(name);
  for (const v of values) os.put(v);
  await new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error);
  });
}
function mergeHand(old, next) {
  if (!old) return next;
  const merged = { ...old, ...next };
  if (!next.decisions.length && old.decisions.length) merged.decisions = old.decisions;
  if (!next.timeFromLog && old.timeFromLog) {
    merged.startedAt = old.startedAt;
    merged.endedAt = old.endedAt;
    merged.timeFromLog = true;
  }
  if (!next.heroId && old.heroId) {
    merged.heroId = old.heroId;
    merged.heroNet = old.heroNet;
    merged.heroCards = old.heroCards;
    merged.by = old.by;
  }
  merged.savedAt = Math.min(old.savedAt, next.savedAt);
  return merged;
}
async function saveHand(rec) {
  const old = await getOne(STORES.HANDS, rec.key);
  const saved = mergeHand(old, rec);
  await putOne(STORES.HANDS, saved);
  return { isNew: !old, saved };
}
const allHands = () => getAll(STORES.HANDS);
async function importHands(list) {
  const existing = new Map((await allHands()).map((h) => [h.key, h]));
  const out = list.filter((h) => h && typeof h.key === "string").map((h) => mergeHand(existing.get(h.key), h));
  await putMany(STORES.HANDS, out);
  return out.length;
}
const getTournament = (slug) => getOne(STORES.TOURNAMENTS, slug);
const allTournaments = () => getAll(STORES.TOURNAMENTS);
const putTournament = (t) => putOne(STORES.TOURNAMENTS, t);
const putTournaments = (list) => putMany(STORES.TOURNAMENTS, list);
const getTable = (gameId) => getOne(STORES.TABLES, gameId);
const allTables = () => getAll(STORES.TABLES);
const putTable = (t) => putOne(STORES.TABLES, t);
const putTables = (list) => putMany(STORES.TABLES, list);
async function clearHandDb() {
  const tx = (await openHandDb()).transaction([STORES.HANDS, STORES.TOURNAMENTS, STORES.TABLES], "readwrite");
  for (const s of [STORES.HANDS, STORES.TOURNAMENTS, STORES.TABLES]) tx.objectStore(s).clear();
  await new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}
function lobbySlug(path) {
  const club = /^\/clubs\/mtt\/lobby\/([A-Za-z0-9_-]+)\/?$/.exec(path);
  if (club) return club[1];
  const plain = /^\/mtt\/([A-Za-z0-9_-]+)\/?$/.exec(path);
  if (plain && !["new-tournament", "my-tournaments", "my-participations"].includes(plain[1])) return plain[1];
  return null;
}
function gameIdOf(path) {
  return /\/games\/([A-Za-z0-9_-]+)/.exec(path)?.[1] ?? null;
}
function mergeTournament(old, next) {
  return old ? { ...old, ...next, startedAt: next.startedAt ?? old.startedAt, name: next.name ?? old.name } : next;
}
function emptyTable(gameId, now) {
  return { gameId, firstSeen: now, lastSeen: now, hands: 0, levels: [] };
}
function fillDeadSmallBlinds(hands, tables) {
  const sbAt = /* @__PURE__ */ new Map();
  for (const h of hands) if (h.sb > 0) sbAt.set(`${h.gameId}:${h.bb}`, h.sb);
  for (const t of tables) for (const l of t.levels) if (l.sb > 0) sbAt.set(`${t.gameId}:${l.bb}`, l.sb);
  const fixedHands = hands.map((h) => {
    const sb = h.sb > 0 ? void 0 : sbAt.get(`${h.gameId}:${h.bb}`);
    return sb ? { ...h, sb } : h;
  });
  const fixedTables = tables.map((t) => {
    if (!t.levels.some((l) => !l.sb)) return t;
    const levels = [];
    for (const l of [...t.levels].sort((a, b) => a.first - b.first)) {
      const sb = l.sb || sbAt.get(`${t.gameId}:${l.bb}`) || 0;
      const same = levels.find((x) => x.bb === l.bb && x.sb === sb);
      if (same) {
        same.first = Math.min(same.first, l.first);
        same.last = Math.max(same.last, l.last);
        same.hands += l.hands;
      } else levels.push({ ...l, sb });
    }
    return { ...t, levels: levels.sort((a, b) => a.first - b.first) };
  });
  return { hands: fixedHands, tables: fixedTables };
}
function noteHand(table, rec, isNew) {
  const t = { ...table, levels: table.levels.map((l) => ({ ...l })) };
  const at = rec.startedAt;
  if (isNew) t.hands++;
  t.firstSeen = Math.min(t.firstSeen, at);
  t.lastSeen = Math.max(t.lastSeen, at);
  if (rec.heroId) t.heroId = rec.heroId;
  if (rec.handNumber === 1 && rec.players.length) t.startStack = Math.max(...rec.players.map((p) => p.stack));
  if (rec.bb > 0) {
    const same = t.levels.find((l) => l.bb === rec.bb && (l.sb === rec.sb || !l.sb || !rec.sb));
    if (same) {
      if (!same.sb) same.sb = rec.sb;
      same.first = Math.min(same.first, at);
      same.last = Math.max(same.last, at);
      if (isNew) same.hands++;
    } else {
      t.levels.push({ sb: rec.sb, bb: rec.bb, first: at, last: at, hands: 1 });
    }
    t.levels.sort((a, b) => a.first - b.first);
  }
  return t;
}
function inferTournament(table, tournaments) {
  const fits = [];
  for (const t of tournaments) {
    if (t.scheduledStart && (table.lastSeen < t.scheduledStart - 36e5 || table.firstSeen > t.scheduledStart + 24 * 36e5)) continue;
    const inSchedule = (sb, bb) => t.levels.some((l) => l.bb === bb && (!sb || l.sb === sb));
    const levelsFit = table.levels.length >= 2 && table.levels.every((l) => inSchedule(l.sb, l.bb));
    const first = table.levels[0];
    const startFits = table.startStack === t.startingStack && first !== void 0 && first.sb === t.levels[0].sb && first.bb === t.levels[0].bb;
    if (levelsFit || startFits) fits.push(t.slug);
  }
  return fits.length === 1 ? fits[0] : null;
}
function linkFromReferrer(referrer) {
  try {
    const u = new URL(referrer);
    if (!/(^|\.)pokernow\.com$/.test(u.hostname)) return {};
    const lobby = lobbySlug(u.pathname);
    if (lobby) return { lobby };
    const game = gameIdOf(u.pathname);
    return game ? { fromGame: game } : {};
  } catch {
    return {};
  }
}
export {
  sanitizeApiKey as A,
  saveHand as B,
  allHands as a,
  allTables as b,
  allTournaments as c,
  apiKeyProblem as d,
  boardToString as e,
  buildRunRequest as f,
  cardToString as g,
  clearHandDb as h,
  directCallKeyProblem as i,
  emptyTable as j,
  engineBaseUrl as k,
  fillDeadSmallBlinds as l,
  getSessionId as m,
  getTable as n,
  getTournament as o,
  importHands as p,
  inferTournament as q,
  linkFromReferrer as r,
  mergeTournament as s,
  noteHand as t,
  providerFromKey as u,
  putTable as v,
  putTables as w,
  putTournament as x,
  putTournaments as y,
  resetSession as z
};
//# sourceMappingURL=tournament.js.map
