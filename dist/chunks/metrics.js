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
  const fix = "Paste an OpenRouter key (sk-or-…) or an Anthropic key (sk-ant-…) in the extension settings — free OpenRouter keys are at openrouter.ai/keys.";
  if (isGoogleKey(apiKey)) return `Google keys are no longer used. ${fix}`;
  if (apiKey.startsWith("ng-")) return `Naga is no longer supported. ${fix}`;
  if (apiKey.startsWith("sk-ant-admin")) {
    return "This is an Anthropic Admin key, which cannot call models. Create a normal API key at console.anthropic.com.";
  }
  return null;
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
async function store$1(name, mode) {
  return (await openHandDb()).transaction(name, mode).objectStore(name);
}
async function getOne(name, key) {
  return done((await store$1(name, "readonly")).get(key));
}
async function getAll(name) {
  return done((await store$1(name, "readonly")).getAll());
}
async function putOne(name, value) {
  await done((await store$1(name, "readwrite")).put(value));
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
const getHand = (key) => getOne(STORES.HANDS, key);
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
const CREW_NOTES_KEY = "copilot_crew_notes";
const CREW_NOTE_MAX = 2e3;
const CREW_TAGS_MAX = 10;
const CREW_TAG_LEN = 24;
function parseCrewTags(raw) {
  const seen = /* @__PURE__ */ new Set();
  const out = [];
  for (const part of raw.split(",")) {
    const tag = part.trim().replace(/\s+/g, " ").slice(0, CREW_TAG_LEN);
    if (!tag || seen.has(tag.toLowerCase())) continue;
    seen.add(tag.toLowerCase());
    out.push(tag);
  }
  return out.slice(0, CREW_TAGS_MAX);
}
let store = null;
let loaded = null;
const listeners = [];
function watchCrewNotes(changed) {
  listeners.push(changed);
  loaded ??= (async () => {
    store = (await chrome.storage.local.get(CREW_NOTES_KEY))[CREW_NOTES_KEY] ?? null;
    chrome.storage.onChanged.addListener((changes, area) => {
      if (area !== "local" || !(CREW_NOTES_KEY in changes)) return;
      store = changes[CREW_NOTES_KEY].newValue ?? null;
      for (const fn of listeners) fn();
    });
  })();
  return loaded;
}
function inCrew() {
  return store !== null;
}
function crewNoteOf(playerId) {
  return store?.notes[playerId] ?? null;
}
function allCrewNotes() {
  return store?.notes ?? {};
}
function ago(t) {
  const m = Math.round((Date.now() - t) / 6e4);
  if (m < 1) return "just now";
  if (m < 60) return `${m} min ago`;
  const h = Math.round(m / 60);
  if (h < 48) return `${h} h ago`;
  return `${Math.round(h / 24)} days ago`;
}
function ringSize(playersDealt) {
  if (playersDealt <= 2) return "hu";
  return playersDealt <= 6 ? "short" : "full";
}
function positionBucket(label) {
  switch (label) {
    case "BTN":
    case "BTN/SB":
      return "BTN";
    case "SB":
      return "SB";
    case "BB":
      return "BB";
    case "CO":
      return "CO";
    case "UTG":
    case "UTG+1":
      return "EP";
    default:
      return "MP";
  }
}
function postflopRank(label) {
  switch (label) {
    case "SB":
      return 0;
    case "BB":
      return 1;
    case "UTG":
      return 2;
    case "UTG+1":
      return 3;
    case "MP":
      return 4;
    case "HJ":
      return 50;
    case "CO":
      return 51;
    case "BTN":
    case "BTN/SB":
      return 52;
    default: {
      const plus = label.match(/^MP\+(\d+)$/);
      return plus ? 4 + Number(plus[1]) : 4;
    }
  }
}
const emptyTally = () => ({
  bets: 0,
  raises: 0,
  calls: 0,
  checks: 0,
  folds: 0,
  facingBet: 0,
  foldToBet: 0,
  cbetOpp: false,
  cbet: false,
  foldToCbetOpp: false,
  foldToCbet: false
});
function newPlayer(ref, hand, ring) {
  const label = hand.positions[ref] ?? "";
  return {
    ref,
    label,
    bucket: label ? positionBucket(label) : void 0,
    ring,
    vpip: false,
    pfr: false,
    limp: false,
    rfiOpp: false,
    rfi: false,
    raiseLevel: 0,
    entry: "check",
    sawFlop: false,
    showdown: false,
    wonPot: false,
    postflop: {}
  };
}
function moveOf(type) {
  switch (type) {
    case "fold":
      return "fold";
    case "check":
      return "check";
    case "call":
      return "call";
    case "raise":
    case "bet":
    case "allin":
      return "raise";
    default:
      return null;
  }
}
function analyzeHand(hand) {
  const playersDealt = hand.players.length;
  const ring = ringSize(playersDealt);
  const out = {};
  for (const ref of hand.players) out[ref] = newPlayer(ref, hand, ring);
  const bucketOfRef = (ref) => {
    const label = ref ? hand.positions[ref] : void 0;
    return label ? positionBucket(label) : void 0;
  };
  let raises = 0;
  let limpers = 0;
  let opener;
  let lastRaiser;
  const folded = /* @__PURE__ */ new Set();
  const calledARaise = /* @__PURE__ */ new Set();
  for (const a of hand.actions) {
    if (a.street !== "preflop" || a.type === "post") continue;
    const move = moveOf(a.type);
    const p = out[a.player];
    if (!move || !p) continue;
    const facing = raises === 0 ? limpers === 0 ? "unopened" : "limped" : raises === 1 ? "open" : raises === 2 ? "3bet" : "4bet+";
    if (facing === "unopened" && p.label !== "BB" && !p.rfiOpp) {
      p.rfiOpp = true;
      if (move === "raise") p.rfi = true;
    }
    if (facing === "open" && !p.vsOpen) {
      p.vsOpen = { opener: bucketOfRef(opener), move };
    }
    if (facing === "3bet" && !p.vs3bet) {
      p.vs3bet = { move, asOpener: a.player === opener };
    }
    if (move === "call") {
      p.vpip = true;
      if (raises === 0) {
        p.limp = true;
        limpers++;
      } else calledARaise.add(a.player);
    } else if (move === "raise") {
      p.vpip = true;
      p.pfr = true;
      raises++;
      p.raiseLevel = Math.max(p.raiseLevel, raises);
      if (raises === 1) opener = a.player;
      lastRaiser = a.player;
    } else if (move === "fold") {
      folded.add(a.player);
    }
  }
  for (const p of Object.values(out)) {
    p.entry = p.raiseLevel >= 3 ? "4bet" : p.raiseLevel === 2 ? "3bet" : p.raiseLevel === 1 ? "open" : calledARaise.has(p.ref) ? "call" : p.limp ? "limp" : folded.has(p.ref) ? "fold" : "check";
  }
  const streets = ["flop", "turn", "river"];
  const flopSeen = hand.board.length >= 3;
  const stillIn = new Set(hand.players.filter((r) => !folded.has(r)));
  if (flopSeen) for (const ref of stillIn) out[ref].sawFlop = true;
  for (const street of streets) {
    const acts = hand.actions.filter((a) => a.street === street);
    if (acts.length === 0) continue;
    const ranked = [...stillIn].map((ref) => ({ ref, rank: hand.positions[ref] ? postflopRank(hand.positions[ref]) : -1 })).sort((x, y) => y.rank - x.rank);
    const lastToAct = ranked[0]?.rank >= 0 ? ranked[0].ref : void 0;
    let betsOnStreet = 0;
    let firstBettor;
    const cbetResponders = /* @__PURE__ */ new Set();
    const isFlop = street === "flop";
    const aggressor = lastRaiser;
    let cbetOppDecided = false;
    for (const a of acts) {
      const move = moveOf(a.type);
      const p = out[a.player];
      if (!move || !p) continue;
      const role = lastToAct !== void 0 && a.player === lastToAct ? "ip" : "oop";
      const t = p.postflop[role] ??= emptyTally();
      const facingBet = betsOnStreet > 0 && move !== "check";
      if (facingBet) {
        t.facingBet++;
        if (move === "fold") t.foldToBet++;
      }
      if (isFlop && a.player === aggressor && !cbetOppDecided && betsOnStreet === 0) {
        t.cbetOpp = true;
        if (move === "raise") t.cbet = true;
        cbetOppDecided = true;
      }
      if (isFlop && betsOnStreet === 1 && firstBettor === aggressor && a.player !== aggressor && !cbetResponders.has(a.player)) {
        cbetResponders.add(a.player);
        t.foldToCbetOpp = true;
        if (move === "fold") t.foldToCbet = true;
      }
      switch (move) {
        case "fold":
          t.folds++;
          folded.add(a.player);
          stillIn.delete(a.player);
          break;
        case "check":
          t.checks++;
          break;
        case "call":
          t.calls++;
          break;
        case "raise":
          if (betsOnStreet === 0) t.bets++;
          else t.raises++;
          p.lastAggressionStreet = street;
          if (betsOnStreet === 0) firstBettor = a.player;
          betsOnStreet++;
          break;
      }
    }
  }
  const survivors = [...stillIn];
  const wentToShowdown = survivors.length >= 2;
  for (const ref of hand.players) {
    const p = out[ref];
    if (hand.winner.includes(ref)) p.wonPot = true;
    if (wentToShowdown && stillIn.has(ref)) p.showdown = true;
  }
  return { ring, playersDealt, players: out };
}
function showdownRecord(hand, facts) {
  const cards = hand.showdownCards[facts.ref];
  if (!cards || cards.length !== 2 || !facts.bucket || !facts.showdown) return null;
  return {
    handNum: hand.handNum,
    cards,
    pos: facts.bucket,
    ring: facts.ring,
    entry: facts.entry === "fold" ? "check" : facts.entry,
    aggressionStreet: facts.lastAggressionStreet,
    won: facts.wonPot,
    potBB: hand.bigBlind > 0 ? Math.round(hand.pot / hand.bigBlind * 10) / 10 : 0
  };
}
function ratio(numerator, denominator) {
  if (denominator === 0) return 0;
  return Math.round(numerator / denominator * 1e3) / 1e3;
}
const n = (v) => v ?? 0;
function createEmptyStats(playerId, displayName) {
  return {
    playerId,
    displayName,
    handsSeen: 0,
    vpip: 0,
    pfr: 0,
    threeBet: 0,
    foldToCbet: 0,
    af: 0,
    counters: {
      vpipOpp: 0,
      vpipAct: 0,
      pfrOpp: 0,
      pfrAct: 0,
      threeBetOpp: 0,
      threeBetAct: 0,
      cbetOpp: 0,
      cbetFold: 0,
      bets: 0,
      raises: 0,
      calls: 0,
      rfiOpp: 0,
      rfiAct: 0,
      limp: 0,
      fourBetOpp: 0,
      fourBetAct: 0,
      foldTo3betOpp: 0,
      foldTo3betAct: 0,
      cbetMadeOpp: 0,
      cbetMade: 0,
      sawFlop: 0,
      showdowns: 0,
      showdownWins: 0
    },
    positional: {},
    postflop: {},
    showdowns: [],
    showdownRanges: [],
    tags: [],
    lastUpdated: Date.now()
  };
}
function emptyPositionCounters() {
  return {
    hands: 0,
    vpip: 0,
    pfr: 0,
    limp: 0,
    rfiOpp: 0,
    rfi: 0,
    vsOpen: {},
    vs3betOpp: 0,
    vs3betFold: 0,
    vs3betCall: 0,
    vs3bet4bet: 0
  };
}
function emptyPostflopCounters() {
  return {
    bets: 0,
    raises: 0,
    calls: 0,
    checks: 0,
    folds: 0,
    facingBet: 0,
    foldToBet: 0,
    cbetOpp: 0,
    cbet: 0,
    foldToCbetOpp: 0,
    foldToCbet: 0
  };
}
function normalizeStats(stats) {
  const fresh = createEmptyStats(stats.playerId, stats.displayName);
  const legacy = stats.positional === void 0;
  const counters = { ...fresh.counters, ...stats.counters };
  if (legacy) {
    counters.threeBetOpp = 0;
    counters.threeBetAct = 0;
    counters.cbetOpp = 0;
    counters.cbetFold = 0;
    counters.bets = 0;
    counters.raises = 0;
    counters.calls = 0;
  }
  return recomputeRatios({
    ...fresh,
    ...stats,
    counters,
    positional: stats.positional ?? {},
    postflop: stats.postflop ?? {},
    showdowns: stats.showdowns ?? [],
    showdownRanges: stats.showdownRanges ?? []
  });
}
function recomputeRatios(stats) {
  const c = stats.counters;
  return {
    ...stats,
    vpip: ratio(c.vpipAct, c.vpipOpp),
    pfr: ratio(c.pfrAct, c.pfrOpp),
    threeBet: ratio(c.threeBetAct, c.threeBetOpp),
    foldToCbet: ratio(c.cbetFold, c.cbetOpp),
    // Postflop only: bets and raises per call.
    af: c.calls === 0 ? c.bets + c.raises : ratio(c.bets + c.raises, c.calls),
    lastUpdated: Date.now()
  };
}
function addCounters(a, b) {
  const out = { ...a };
  for (const [k, v] of Object.entries(b)) {
    if (typeof v === "number") out[k] = n(out[k]) + v;
  }
  return out;
}
function addPosition(a, b) {
  const vsOpen = { ...a.vsOpen };
  for (const [opener, cell] of Object.entries(b.vsOpen)) {
    vsOpen[opener] = addCounters(vsOpen[opener] ?? { opp: 0, fold: 0, call: 0, threeBet: 0 }, cell);
  }
  const { vsOpen: _a, ...restA } = a;
  const { vsOpen: _b, ...restB } = b;
  return { ...addCounters(restA, restB), vsOpen };
}
function mergeStats(into, from) {
  const a = normalizeStats(into);
  const b = normalizeStats(from);
  const positional = { ...a.positional };
  for (const [key, cell] of Object.entries(b.positional ?? {})) {
    positional[key] = addPosition(positional[key] ?? emptyPositionCounters(), cell);
  }
  const postflop = { ...a.postflop };
  for (const [key, cell] of Object.entries(b.postflop ?? {})) {
    postflop[key] = addCounters(postflop[key] ?? emptyPostflopCounters(), cell);
  }
  return recomputeRatios({
    ...a,
    handsSeen: a.handsSeen + b.handsSeen,
    counters: addCounters(a.counters, b.counters),
    positional,
    postflop,
    showdowns: [...b.showdowns ?? [], ...a.showdowns ?? []].slice(-60),
    showdownRanges: [...b.showdownRanges, ...a.showdownRanges].slice(-20)
  });
}
function ingestHandForPlayer(player, hand, current, facts = analyzeHand(hand)) {
  const f = facts.players[player];
  if (!f) return current;
  const base = normalizeStats(current);
  const stats = {
    ...base,
    counters: { ...base.counters },
    positional: { ...base.positional },
    postflop: { ...base.postflop }
  };
  const c = stats.counters;
  stats.handsSeen++;
  c.vpipOpp++;
  if (f.vpip) c.vpipAct++;
  c.pfrOpp++;
  if (f.pfr) c.pfrAct++;
  if (f.limp) c.limp = n(c.limp) + 1;
  if (f.rfiOpp) {
    c.rfiOpp = n(c.rfiOpp) + 1;
    if (f.rfi) c.rfiAct = n(c.rfiAct) + 1;
  }
  if (f.vsOpen) {
    c.threeBetOpp++;
    if (f.vsOpen.move === "raise") c.threeBetAct++;
  }
  if (f.vs3bet) {
    c.fourBetOpp = n(c.fourBetOpp) + 1;
    if (f.vs3bet.move === "raise") c.fourBetAct = n(c.fourBetAct) + 1;
    if (f.vs3bet.asOpener) {
      c.foldTo3betOpp = n(c.foldTo3betOpp) + 1;
      if (f.vs3bet.move === "fold") c.foldTo3betAct = n(c.foldTo3betAct) + 1;
    }
  }
  if (f.sawFlop) c.sawFlop = n(c.sawFlop) + 1;
  for (const [role, t] of Object.entries(f.postflop)) {
    c.bets += t.bets;
    c.raises += t.raises;
    c.calls += t.calls;
    if (t.cbetOpp) {
      c.cbetMadeOpp = n(c.cbetMadeOpp) + 1;
      if (t.cbet) c.cbetMade = n(c.cbetMade) + 1;
    }
    if (t.foldToCbetOpp) {
      c.cbetOpp++;
      if (t.foldToCbet) c.cbetFold++;
    }
    const key = `${f.ring}:${role}`;
    const cell = { ...stats.postflop?.[key] ?? emptyPostflopCounters() };
    cell.bets += t.bets;
    cell.raises += t.raises;
    cell.calls += t.calls;
    cell.checks += t.checks;
    cell.folds += t.folds;
    cell.facingBet += t.facingBet;
    cell.foldToBet += t.foldToBet;
    if (t.cbetOpp) {
      cell.cbetOpp++;
      if (t.cbet) cell.cbet++;
    }
    if (t.foldToCbetOpp) {
      cell.foldToCbetOpp++;
      if (t.foldToCbet) cell.foldToCbet++;
    }
    stats.postflop[key] = cell;
  }
  if (f.showdown) {
    c.showdowns = n(c.showdowns) + 1;
    if (f.wonPot) c.showdownWins = n(c.showdownWins) + 1;
  }
  if (f.bucket) {
    const key = `${f.ring}:${f.bucket}`;
    const cell = {
      ...stats.positional?.[key] ?? emptyPositionCounters()
    };
    cell.vsOpen = { ...cell.vsOpen };
    cell.hands++;
    if (f.vpip) cell.vpip++;
    if (f.pfr) cell.pfr++;
    if (f.limp) cell.limp++;
    if (f.rfiOpp) {
      cell.rfiOpp++;
      if (f.rfi) cell.rfi++;
    }
    if (f.vsOpen?.opener) {
      const opener = f.vsOpen.opener;
      const v = { ...cell.vsOpen[opener] ?? { opp: 0, fold: 0, call: 0, threeBet: 0 } };
      v.opp++;
      if (f.vsOpen.move === "fold") v.fold++;
      else if (f.vsOpen.move === "call") v.call++;
      else if (f.vsOpen.move === "raise") v.threeBet++;
      cell.vsOpen[opener] = v;
    }
    if (f.vs3bet?.asOpener) {
      cell.vs3betOpp++;
      if (f.vs3bet.move === "fold") cell.vs3betFold++;
      else if (f.vs3bet.move === "call") cell.vs3betCall++;
      else if (f.vs3bet.move === "raise") cell.vs3bet4bet++;
    }
    stats.positional[key] = cell;
  }
  const shown = hand.showdownCards[player];
  if (shown) {
    stats.showdownRanges = [...stats.showdownRanges, shown].slice(-20);
  }
  const record = showdownRecord(hand, f);
  if (record) {
    stats.showdowns = [...stats.showdowns ?? [], record].slice(-60);
  }
  return recomputeRatios(stats);
}
export {
  normalizeStats as A,
  noteHand as B,
  CREW_NOTES_KEY as C,
  parseCrewTags as D,
  providerFromKey as E,
  putTable as F,
  putTables as G,
  putTournament as H,
  putTournaments as I,
  sanitizeApiKey as J,
  saveHand as K,
  watchCrewNotes as L,
  CREW_NOTE_MAX as a,
  ago as b,
  allCrewNotes as c,
  allHands as d,
  allTables as e,
  allTournaments as f,
  analyzeHand as g,
  apiKeyProblem as h,
  boardToString as i,
  cardToString as j,
  clearHandDb as k,
  createEmptyStats as l,
  crewNoteOf as m,
  directCallKeyProblem as n,
  emptyTable as o,
  fillDeadSmallBlinds as p,
  getHand as q,
  getTable as r,
  getTournament as s,
  importHands as t,
  inCrew as u,
  inferTournament as v,
  ingestHandForPlayer as w,
  linkFromReferrer as x,
  mergeStats as y,
  mergeTournament as z
};
//# sourceMappingURL=metrics.js.map
