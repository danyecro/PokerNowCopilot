import { c as cardToString, b as boardToString } from "./chunks/cardUtils.js";
import { d as MIN_HANDS_FOR_STATS, T as THRESHOLDS, g as getSettings, s as setSettings, S as STORAGE_KEYS, M as MANUAL_LOG_PULL_HANDS } from "./chunks/storage.js";
function getBadgeColor(stats) {
  if (stats.handsSeen < MIN_HANDS_FOR_STATS) return "gray";
  const isAggressive = stats.vpip > THRESHOLDS.VPIP_LOOSE / 100 && stats.af > THRESHOLDS.AF_AGGRESSIVE;
  const isTight = stats.vpip < THRESHOLDS.VPIP_TIGHT / 100;
  const isCallingStation = stats.vpip > THRESHOLDS.VPIP_LOOSE / 100 && stats.af < THRESHOLDS.AF_PASSIVE;
  if (isAggressive) return "red";
  if (isTight) return "blue";
  if (isCallingStation) return "yellow";
  return "gray";
}
const FOLD_TO_CBET_THRESHOLD = 0.55;
const AF_MANIAC = 3.5;
const VPIP_FISH = 0.42;
const SPR_LOW = 3;
const SPR_HIGH = 12;
function computeEdgeHints(gameState, stats) {
  const hints = [];
  const hero = gameState.seats.find((s) => s.isHero);
  const actives = gameState.seats.filter((s) => !s.isHero && s.isActive && !s.hasFolded);
  if (!hero) return hints;
  if (hero.position) {
    const latePositions = ["BTN", "CO", "HJ"];
    if (latePositions.includes(hero.position)) {
      hints.push({ type: "positive", icon: "📍", text: `In position (${hero.position}) — play wider, control pot size` });
    } else if (hero.position === "BTN") {
      hints.push({ type: "positive", icon: "🎯", text: "Button — maximum positional advantage" });
    } else if (["SB", "BB"].includes(hero.position)) {
      hints.push({ type: "neutral", icon: "📍", text: `Out of position (${hero.position}) — tighten range, play fit-or-fold` });
    }
  }
  if (gameState.pot > 0 && hero.stack > 0) {
    const spr = hero.stack / gameState.pot;
    if (spr < SPR_LOW) {
      hints.push({ type: "warning", icon: "⚠️", text: `Low SPR ${spr.toFixed(1)} — commit or fold, no more implied odds` });
    } else if (spr > SPR_HIGH) {
      hints.push({ type: "info", icon: "📊", text: `Deep SPR ${spr.toFixed(1)} — speculative hands gain value` });
    }
  }
  for (const opp of actives) {
    const s = stats[opp.playerId];
    if (!s || s.handsSeen < MIN_HANDS_FOR_STATS) continue;
    if (s.foldToCbet > FOLD_TO_CBET_THRESHOLD && s.counters.cbetOpp >= 5) {
      hints.push({
        type: "positive",
        icon: "💰",
        text: `${opp.displayName} folds to CBet ${Math.round(s.foldToCbet * 100)}% — fire the flop`
      });
    }
    if (s.tags.includes("Calling station")) {
      hints.push({
        type: "info",
        icon: "🎣",
        text: `${opp.displayName} is a calling station — skip bluffs, bet thin value`
      });
    }
    if (s.tags.includes("Bombs river") && gameState.street === "river") {
      const riverBet = opp.currentBet;
      if (riverBet > gameState.pot * 0.5) {
        hints.push({
          type: "warning",
          icon: "💣",
          text: `${opp.displayName} bombs river with strong hands — this big bet is likely not a bluff`
        });
      } else {
        hints.push({
          type: "warning",
          icon: "💣",
          text: `${opp.displayName} bombs rivers — be cautious if they overbbet`
        });
      }
    }
    if (s.tags.includes("Slowplays monsters")) {
      hints.push({
        type: "warning",
        icon: "🐢",
        text: `${opp.displayName} slowplays — flat-calls often mean strong hand, not weakness`
      });
    }
    if (s.af > AF_MANIAC && s.handsSeen >= 10) {
      hints.push({
        type: "positive",
        icon: "🎭",
        text: `${opp.displayName} is aggressive (AF ${s.af.toFixed(1)}) — look for spots to trap`
      });
    }
    if (s.vpip > VPIP_FISH && s.pfr < 0.12 && s.handsSeen >= 10) {
      hints.push({
        type: "info",
        icon: "🐟",
        text: `${opp.displayName} plays wide and passive — charge them to see turns/rivers`
      });
    }
  }
  if (gameState.pot > 0) {
    const heroFacing = hero.currentBet === 0 ? actives.reduce((max, s) => Math.max(max, s.currentBet), 0) : 0;
    if (heroFacing > 0) {
      const odds = heroFacing / (gameState.pot + heroFacing);
      hints.push({
        type: "neutral",
        icon: "🧮",
        text: `Pot odds: need ${Math.round(odds * 100)}% equity to call (call ${heroFacing} into ${gameState.pot})`
      });
    }
  }
  if (actives.length >= 3) {
    hints.push({
      type: "warning",
      icon: "👥",
      text: `${actives.length} opponents — bluffing EV drops, tighten value threshold`
    });
  }
  return hints;
}
const RANK_VAL = {
  "2": 2,
  "3": 3,
  "4": 4,
  "5": 5,
  "6": 6,
  "7": 7,
  "8": 8,
  "9": 9,
  "T": 10,
  "J": 11,
  "Q": 12,
  "K": 13,
  "A": 14
};
const SUIT_IDX = { h: 0, d: 1, c: 2, s: 3 };
const B = 15;
const CAT = B ** 5;
const W4 = B ** 4, W3 = B ** 3, W2 = B ** 2;
const counts = new Int8Array(15);
const suitCount = [0, 0, 0, 0];
const suitMask = [0, 0, 0, 0];
function straightHigh(mask) {
  const m = mask & 1 << 14 ? mask | 1 << 1 : mask;
  for (let high = 14; high >= 5; high--) {
    if ((m >> high - 4 & 31) === 31) return high;
  }
  return 0;
}
function evaluateBest(cards) {
  counts.fill(0);
  suitCount[0] = suitCount[1] = suitCount[2] = suitCount[3] = 0;
  suitMask[0] = suitMask[1] = suitMask[2] = suitMask[3] = 0;
  let mask = 0;
  for (let i = 0; i < cards.length; i++) {
    const r = RANK_VAL[cards[i].rank], s = SUIT_IDX[cards[i].suit];
    counts[r]++;
    suitCount[s]++;
    suitMask[s] |= 1 << r;
    mask |= 1 << r;
  }
  let flushSuit = -1;
  for (let s = 0; s < 4; s++) if (suitCount[s] >= 5) flushSuit = s;
  if (flushSuit >= 0) {
    const sf = straightHigh(suitMask[flushSuit]);
    if (sf) return 8 * CAT + sf * W4;
  }
  let quad = 0, trip1 = 0, trip2 = 0, pair1 = 0, pair2 = 0, pair3 = 0;
  for (let r = 14; r >= 2; r--) {
    const c2 = counts[r];
    if (c2 === 4) quad = r;
    else if (c2 === 3) {
      if (!trip1) trip1 = r;
      else if (!trip2) trip2 = r;
    } else if (c2 === 2) {
      if (!pair1) pair1 = r;
      else if (!pair2) pair2 = r;
      else if (!pair3) pair3 = r;
    }
  }
  const top = (n2, ex1 = 0, ex2 = 0) => {
    const out = [];
    for (let r = 14; r >= 2 && out.length < n2; r--) {
      if (counts[r] > 0 && r !== ex1 && r !== ex2) out.push(r);
    }
    return out;
  };
  if (quad) {
    return 7 * CAT + quad * W4 + (top(1, quad)[0] ?? 0) * W3;
  }
  if (trip1 && (trip2 || pair1)) {
    return 6 * CAT + trip1 * W4 + Math.max(trip2, pair1) * W3;
  }
  if (flushSuit >= 0) {
    let s = 5 * CAT, w = W4, taken = 0;
    const m = suitMask[flushSuit];
    for (let r = 14; r >= 2 && taken < 5; r--) {
      if (m & 1 << r) {
        s += r * w;
        w /= B;
        taken++;
      }
    }
    return s;
  }
  const st = straightHigh(mask);
  if (st) return 4 * CAT + st * W4;
  if (trip1) {
    const [k1 = 0, k2 = 0] = top(2, trip1);
    return 3 * CAT + trip1 * W4 + k1 * W3 + k2 * W2;
  }
  if (pair1 && pair2) {
    const k = Math.max(pair3, top(1, pair1, pair2)[0] ?? 0);
    return 2 * CAT + pair1 * W4 + pair2 * W3 + k * W2;
  }
  if (pair1) {
    const [k1 = 0, k2 = 0, k3 = 0] = top(3, pair1);
    return CAT + pair1 * W4 + k1 * W3 + k2 * W2 + k3 * B;
  }
  const [a = 0, b = 0, c = 0, d = 0, e = 0] = top(5);
  return a * W4 + b * W3 + c * W2 + d * B + e;
}
const SUITS = ["h", "d", "c", "s"];
const RANKS = ["2", "3", "4", "5", "6", "7", "8", "9", "T", "J", "Q", "K", "A"];
function buildDeck(exclude) {
  const ex = new Set(exclude.map((c) => c.rank + c.suit));
  const deck = [];
  for (const suit of SUITS)
    for (const rank of RANKS)
      if (!ex.has(rank + suit)) deck.push({ rank, suit });
  return deck;
}
function shuffleFirst(deck, n2) {
  const len = deck.length;
  for (let i = 0; i < n2; i++) {
    const j = i + Math.floor(Math.random() * (len - i));
    const tmp = deck[i];
    deck[i] = deck[j];
    deck[j] = tmp;
  }
}
function calcEquity(heroCards, board, numOpponents = 1, simulations = 900) {
  const known = [...heroCards, ...board];
  const deck = buildDeck(known);
  const boardNeeded = 5 - board.length;
  const cardsPerSim = numOpponents * 2 + boardNeeded;
  let wins = 0, ties = 0;
  for (let i = 0; i < simulations; i++) {
    shuffleFirst(deck, cardsPerSim);
    let pos = 0;
    const oppHands = [];
    for (let j = 0; j < numOpponents; j++) {
      oppHands.push([deck[pos++], deck[pos++]]);
    }
    const fullBoard = [...board, ...deck.slice(pos, pos + boardNeeded)];
    const heroScore = evaluateBest([...heroCards, ...fullBoard]);
    let maxOpp = 0, tieCount = 0;
    for (const opp of oppHands) {
      const s = evaluateBest([...opp, ...fullBoard]);
      if (s > maxOpp) {
        maxOpp = s;
        tieCount = 1;
      } else if (s === maxOpp) tieCount++;
    }
    if (heroScore > maxOpp) wins++;
    else if (heroScore === maxOpp) ties += 1 / (tieCount + 1);
  }
  return (wins + ties) / simulations;
}
const SEAT_ORDER = ["EP", "MP", "CO", "BTN", "SB", "BB"];
const RING_ORDER = ["full", "short", "hu"];
const RING_LABEL = {
  full: "Full ring 7+",
  short: "Short 3–6",
  hu: "Heads-up"
};
const THIN = 5;
const n = (v) => v ?? 0;
function esc$1(s) {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}
function rate(num, den) {
  if (den <= 0) return '<td class="none">–</td>';
  const pct = Math.round(num / den * 100);
  return `<td class="rate${den < THIN ? " thin" : ""}"><b>${pct}%</b> <small>${num}/${den}</small></td>`;
}
const count = (v) => `<td class="num">${n(v)}</td>`;
function table(title, head, body, foot = "") {
  if (body.length === 0) return "";
  const cols = head.map((h) => typeof h === "string" ? `<th>${h}</th>` : `<th title="${esc$1(h[1])}">${h[0]}</th>`).join("");
  return `<table class="pos-table"><caption>${esc$1(title)}</caption><thead><tr>${cols}</tr></thead><tbody>${body.join("")}</tbody>` + (foot ? `<tfoot>${foot}</tfoot>` : "") + "</table>";
}
function ringsWithData(stats) {
  const hands = {};
  for (const [key, cell] of Object.entries(stats.positional ?? {})) {
    const ring = key.split(":")[0];
    hands[ring] = n(hands[ring]) + n(cell.hands);
  }
  for (const key of Object.keys(stats.postflop ?? {})) {
    const ring = key.split(":")[0];
    if (hands[ring] === void 0) hands[ring] = 0;
  }
  return RING_ORDER.filter((r) => hands[r] !== void 0).map((ring) => ({ ring, hands: n(hands[ring]) }));
}
function defaultRing(rings) {
  return [...rings].sort((a, b) => b.hands - a.hands)[0]?.ring;
}
function positionalHands(stats) {
  return Object.values(stats.positional ?? {}).reduce((sum, cell) => sum + n(cell.hands), 0);
}
function seatCells(stats, ring) {
  const out = [];
  for (const seat of SEAT_ORDER) {
    const c = stats.positional?.[`${ring}:${seat}`];
    if (c) out.push({ seat, c });
  }
  return out;
}
function preflopBySeat(cells) {
  const dealt = cells.filter((x) => n(x.c.hands) > 0);
  const sum = { hands: 0, vpip: 0, pfr: 0, rfi: 0, rfiOpp: 0, limp: 0 };
  const body = dealt.map(({ seat, c }) => {
    sum.hands += n(c.hands);
    sum.vpip += n(c.vpip);
    sum.pfr += n(c.pfr);
    sum.rfi += n(c.rfi);
    sum.rfiOpp += n(c.rfiOpp);
    sum.limp += n(c.limp);
    return `<tr><th>${seat}</th>${count(c.hands)}${rate(n(c.vpip), n(c.hands))}${rate(n(c.pfr), n(c.hands))}${rate(n(c.rfi), n(c.rfiOpp))}${rate(n(c.limp), n(c.hands))}</tr>`;
  });
  const foot = dealt.length > 1 ? `<tr><th>All</th>${count(sum.hands)}${rate(sum.vpip, sum.hands)}${rate(sum.pfr, sum.hands)}${rate(sum.rfi, sum.rfiOpp)}${rate(sum.limp, sum.hands)}</tr>` : "";
  return table("Preflop by seat", [
    "Seat",
    ["Hands", "Hands dealt in from this seat"],
    ["VPIP", "Put money in voluntarily (a call or a raise, not a blind posted)"],
    ["PFR", "Raised preflop"],
    ["RFI", "Raised first in: opened a pot nobody had entered. The opportunity is every time the action reached him with nobody in yet (never counted for the big blind)."],
    ["Limp", "Called into a pot nobody had raised, or completed from the small blind"]
  ], body, foot);
}
const zeroOpen = () => ({ opp: 0, fold: 0, call: 0, threeBet: 0 });
const addOpen = (a, b) => ({
  opp: a.opp + n(b?.opp),
  fold: a.fold + n(b?.fold),
  call: a.call + n(b?.call),
  threeBet: a.threeBet + n(b?.threeBet)
});
const openCells = (o) => `${count(o.opp)}${rate(o.fold, o.opp)}${rate(o.call, o.opp)}${rate(o.threeBet, o.opp)}`;
function facingAnOpen(cells) {
  const body = [];
  let total = zeroOpen();
  let groups = 0;
  for (const opener of SEAT_ORDER) {
    const defenders = cells.map(({ seat, c }) => ({ seat, v: addOpen(zeroOpen(), c.vsOpen?.[opener]) })).filter((x) => x.v.opp > 0);
    if (defenders.length === 0) continue;
    const sum = defenders.reduce((acc, x) => addOpen(acc, x.v), zeroOpen());
    total = addOpen(total, sum);
    groups++;
    body.push(`<tr class="grp"><th>vs ${opener} open</th>${openCells(sum)}</tr>`);
    for (const d of defenders) body.push(`<tr class="sub"><th>in ${d.seat}</th>${openCells(d.v)}</tr>`);
  }
  return table("Facing a raise (3-bet spot)", [
    "Raiser",
    ["Faced", "First decision facing exactly one raise"],
    "Fold",
    "Call",
    ["3-bet", "Re-raised"]
  ], body, groups > 1 ? `<tr><th>All</th>${openCells(total)}</tr>` : "");
}
function facingA3bet(cells) {
  const rows = cells.filter((x) => n(x.c.vs3betOpp) > 0);
  const sum = { opp: 0, fold: 0, call: 0, four: 0 };
  const line = (opp, fold, call, four) => `${count(opp)}${rate(fold, opp)}${rate(call, opp)}${rate(four, opp)}`;
  const body = rows.map(({ seat, c }) => {
    sum.opp += n(c.vs3betOpp);
    sum.fold += n(c.vs3betFold);
    sum.call += n(c.vs3betCall);
    sum.four += n(c.vs3bet4bet);
    return `<tr><th>${seat}</th>${line(n(c.vs3betOpp), n(c.vs3betFold), n(c.vs3betCall), n(c.vs3bet4bet))}</tr>`;
  });
  return table("Opened, then faced a 3-bet", [
    ["Seat", "The seat he opened from"],
    "Faced",
    "Fold",
    "Call",
    ["4-bet", "Re-raised the 3-bet"]
  ], body, rows.length > 1 ? `<tr><th>All</th>${line(sum.opp, sum.fold, sum.call, sum.four)}</tr>` : "");
}
const ROLES = [
  { role: "ip", label: "In position" },
  { role: "oop", label: "Out of position" }
];
function roleCells(stats, ring) {
  const out = [];
  for (const { role, label } of ROLES) {
    const c = stats.postflop?.[`${ring}:${role}`];
    if (c) out.push({ label, c });
  }
  return out;
}
const POSITION_TIP = "Worked out street by street: in position = last to act among the players still in the hand.";
function postflopActions(rows) {
  const body = rows.map(({ label, c }) => {
    const aggressive = n(c.bets) + n(c.raises);
    const af = n(c.calls) === 0 ? aggressive > 0 ? "∞" : "–" : (aggressive / n(c.calls)).toFixed(1);
    return `<tr><th>${label}</th>${count(c.bets)}${count(c.raises)}${count(c.calls)}${count(c.checks)}${count(c.folds)}<td class="num" title="(bets + raises) / calls">${af}</td></tr>`;
  });
  return table("Postflop actions", [
    ["Role", POSITION_TIP],
    "Bet",
    "Raise",
    "Call",
    "Check",
    "Fold",
    ["AF", "(bets + raises) / calls"]
  ], body);
}
function postflopRates(rows) {
  const body = rows.map(({ label, c }) => `<tr><th>${label}</th>${rate(n(c.cbet), n(c.cbetOpp))}${rate(n(c.foldToCbet), n(c.foldToCbetOpp))}${rate(n(c.foldToBet), n(c.facingBet))}</tr>`);
  return table("Postflop rates", [
    ["Role", POSITION_TIP],
    ["C-bet", "Preflop aggressor, first to act on the flop with nobody having bet: how often he bet"],
    ["Fold to c-bet", "Facing the preflop aggressor's first flop bet: how often he folded"],
    ["Fold to bet", "Any street: folded when facing a bet or raise"]
  ], body);
}
function cardHtml(card) {
  const red = card.suit === "h" || card.suit === "d";
  return `<span class="${red ? "red" : "blk"}">${esc$1(cardToString(card))}</span>`;
}
function showdowns(stats, ring) {
  const records = (stats.showdowns ?? []).filter((r) => r.ring === ring).slice(-12).reverse();
  const body = records.map((r) => `<tr><td class="num">#${n(r.handNum)}</td><td class="cards">${r.cards.map(cardHtml).join(" ")}</td><th>${esc$1(String(r.pos))}</th><td>${esc$1(String(r.entry))}</td><td>${esc$1(r.aggressionStreet ?? "–")}</td><td class="${r.won ? "win" : "loss"}">${r.won ? "won" : "lost"}</td><td class="num">${n(r.potBB)}</td></tr>`);
  return table("Showdowns, latest first", [
    ["Hand", "Hand number in the table log"],
    "Cards",
    ["Seat", "Where he sat"],
    ["Entry", "How he got into the pot: his highest preflop raise (open, 3bet, 4bet), else call, limp or check"],
    ["Last bet", "Last street he bet or raised on"],
    "Result",
    ["Pot", "Pot in big blinds"]
  ], body);
}
function renderSeatTables(stats, ring) {
  const cells = seatCells(stats, ring);
  return preflopBySeat(cells) + facingAnOpen(cells) + facingA3bet(cells);
}
function renderPostflopTables(stats, ring) {
  const roles = roleCells(stats, ring);
  return postflopActions(roles) + postflopRates(roles);
}
function renderShowdownTable(stats, ring) {
  return showdowns(stats, ring);
}
const POSITION_LEGEND = `EP = UTG and UTG+1, MP = the seats in between (MP, HJ), then CO, BTN, SB, BB. Dimmed = fewer than ${THIN} samples. Counted from the table log, so hands seen before the position rework are in the totals above but not in these tables.`;
function renderPositionDetail(stats, ring) {
  const tables = renderSeatTables(stats, ring) + renderPostflopTables(stats, ring) + renderShowdownTable(stats, ring);
  if (!tables) {
    return '<span class="placeholder">No seat data at this table size yet — it fills in as hands finish.</span>';
  }
  return tables + `<div class="pos-legend">${POSITION_LEGEND}</div>`;
}
let port = null;
let currentStats = {};
let currentHeroStats = null;
let currentGameState = null;
let aiBuffer = "";
let analyzing = false;
let totalHands = 0;
const HERO_ID = "__hero__";
let selectedId = null;
let selectedRing = null;
let lastDetailHtml = "";
function connect() {
  port = chrome.runtime.connect({ name: "sidepanel" });
  port.onMessage.addListener(onMessage);
  port.onDisconnect.addListener(() => {
    port = null;
    setTimeout(connect, 1e3);
  });
}
function onMessage(msg) {
  switch (msg.type) {
    case "STATS_UPDATE":
      currentStats = msg.stats;
      totalHands = Math.max(0, ...Object.values(msg.stats).map((s) => s.handsSeen));
      renderOpponents();
      renderEdgeHints();
      renderDetail();
      break;
    case "HERO_STATS_UPDATE":
      currentHeroStats = msg.stats;
      renderHeroStats();
      renderDetail();
      break;
    case "GAME_STATE_UPDATE":
    case "PULL_RESPONSE":
      currentGameState = msg.gameState;
      renderHandBar();
      renderEdgeHints();
      renderOpponents();
      unlockPullButtons();
      if (analyzeAfterPull) {
        analyzeAfterPull = false;
        if (pullTimeout) {
          clearTimeout(pullTimeout);
          pullTimeout = null;
        }
        requestAnalysis();
      }
      break;
    case "LOG_PULL_PROGRESS":
      setStatus(`Reading the table log — ${msg.done}/${msg.total} hands…`, "streaming");
      break;
    case "LOG_PULL_RESULT": {
      if (logPullTimeout) {
        clearTimeout(logPullTimeout);
        logPullTimeout = null;
      }
      setLogPulling(false);
      setStatus(
        msg.found === 0 ? "No completed hand in the log yet." : msg.ingested === 0 ? `Log: ${msg.found} hands — all already counted.` : `Log: +${msg.ingested} new of ${msg.found} hands.`
      );
      setTimeout(() => {
        if (!analyzing) setStatus("");
      }, 5e3);
      break;
    }
    case "AI_STREAM_START": {
      const output = document.getElementById("ai-output");
      if (output) output.textContent = "";
      aiBuffer = "";
      setAnalyzing(true);
      setStatus(msg.label ?? "Streaming…", "streaming");
      break;
    }
    case "AI_STREAM_CHUNK":
      appendAiChunk(msg.chunk);
      break;
    case "AI_STREAM_DONE":
      setAnalyzing(false);
      setStatus("");
      break;
    case "AI_STREAM_ERROR":
      if (logPullTimeout) {
        clearTimeout(logPullTimeout);
        logPullTimeout = null;
      }
      setLogPulling(false);
      setAnalyzing(false);
      setStatus(msg.error, "error");
      break;
  }
}
document.querySelectorAll(".pull-btn[data-pull]").forEach((btn) => {
  btn.addEventListener("click", () => {
    const target = btn.dataset["pull"];
    btn.classList.add("pulling");
    btn.disabled = true;
    chrome.runtime.sendMessage({ type: "PULL_REQUEST", target });
    setTimeout(() => {
      btn.classList.remove("pulling");
      btn.disabled = false;
    }, 3e3);
  });
});
function unlockPullButtons() {
  document.querySelectorAll(".pull-btn[data-pull]").forEach((b) => {
    b.classList.remove("pulling");
    b.disabled = false;
  });
}
const logBtn = document.getElementById("btn-pull-log");
const logCount = document.getElementById("log-count");
let logPullTimeout = null;
function selectedLogHands() {
  const n2 = Number(logCount?.value);
  return Number.isFinite(n2) && n2 > 0 ? n2 : MANUAL_LOG_PULL_HANDS;
}
function setLogPulling(on) {
  if (logCount) logCount.disabled = on;
  if (!logBtn) return;
  logBtn.disabled = on;
  logBtn.classList.toggle("pulling", on);
  logBtn.textContent = on ? "📜 …" : "📜 Log";
}
function logPullTimeoutMs(hands) {
  return 1e4 + hands * 700;
}
logBtn?.addEventListener("click", () => {
  const hands = selectedLogHands();
  setLogPulling(true);
  setStatus(`Reading the table log (${hands} hands)…`, "streaming");
  chrome.runtime.sendMessage({ type: "LOG_PULL_REQUEST", minHands: hands });
  if (logPullTimeout) clearTimeout(logPullTimeout);
  logPullTimeout = setTimeout(() => {
    setLogPulling(false);
    setStatus("Log pull timed out — is the PokerNow tab still open?", "error");
  }, logPullTimeoutMs(hands));
});
logCount?.addEventListener("change", async () => {
  const settings = await getSettings();
  await setSettings({ ...settings, logPullHands: selectedLogHands() });
});
function renderHandBar() {
  const gs = currentGameState;
  if (!gs) return;
  setText("val-hero-cards", gs.heroCards ? `${cardToString(gs.heroCards[0])} ${cardToString(gs.heroCards[1])}` : "—");
  setText("val-board", gs.board.length > 0 ? boardToString(gs.board) : "—");
  setText("val-pot", gs.pot > 0 ? String(gs.pot) : "—");
  setText("val-street", gs.street);
  renderEquity(gs);
}
function renderEquity(gs) {
  const el = document.getElementById("val-equity");
  if (!el) return;
  if (!gs.heroCards) {
    el.textContent = "—";
    el.className = "equity-value";
    return;
  }
  const isPreflop = gs.board.length === 0;
  const numOpponents = isPreflop ? 1 : Math.max(1, gs.seats.filter((s) => !s.isHero && s.isActive && !s.hasFolded).length);
  const eq = calcEquity(gs.heroCards, gs.board, numOpponents);
  const pct = Math.round(eq * 100);
  const label = isPreflop ? `${pct}% HU` : `${pct}% vs${numOpponents}`;
  el.textContent = label;
  el.className = "equity-value " + (pct > 55 ? "eq-good" : pct < 40 ? "eq-bad" : "eq-neutral");
}
function renderEdgeHints() {
  const el = document.getElementById("edge-list");
  if (!el) return;
  if (!currentGameState) {
    el.innerHTML = '<span class="placeholder">Pull the table state to see edge hints.</span>';
    return;
  }
  const hints = computeEdgeHints(currentGameState, currentStats);
  if (hints.length === 0) {
    el.innerHTML = '<span class="placeholder">No specific edges detected — play standard.</span>';
    return;
  }
  el.innerHTML = hints.map(
    (h) => `<div class="edge-hint ${h.type}"><span class="edge-icon">${h.icon}</span><span>${esc(h.text)}</span></div>`
  ).join("");
}
function renderOpponents() {
  const list = document.getElementById("opponent-list");
  const label = document.getElementById("hands-seen-label");
  if (!list) return;
  if (label) label.textContent = totalHands > 0 ? `(${totalHands} hands)` : "";
  const seated = (currentGameState?.seats ?? []).filter((s) => !s.isHero);
  const atTableIds = new Set(seated.map((s) => s.playerId));
  const opponents = [
    ...seated.map((s) => currentStats[s.playerId] ?? { ...emptyRow(s.playerId, s.displayName) }),
    ...Object.values(currentStats).filter((s) => !atTableIds.has(s.playerId))
  ];
  if (opponents.length === 0) {
    list.innerHTML = '<span class="placeholder" style="padding:6px 10px">Open a PokerNow table — seated players appear here.</span>';
    return;
  }
  const seatedCount = seated.length;
  const history = opponents.slice(seatedCount).sort((a, b) => b.handsSeen - a.handsSeen);
  opponents.length = seatedCount;
  opponents.push(...history);
  let lastWasAtTable = true;
  list.innerHTML = opponents.map((s) => {
    const isAtTable = atTableIds.has(s.playerId);
    let separator = "";
    if (lastWasAtTable && !isAtTable && atTableIds.size > 0) {
      separator = `<div class="opp-separator">── history ──</div>`;
    }
    lastWasAtTable = isAtTable;
    const color = getBadgeColor(s);
    const dot = colorToCss(color);
    const hasData = s.handsSeen >= 3;
    const pick = `data-pid="${escAttr(s.playerId)}"${selectedId === s.playerId ? " data-selected" : ""}`;
    if (!hasData) return `${separator}
      <div class="opp-row no-data" ${pick}>
        <div class="opp-name"><span class="opp-color-dot" style="background:${dot}"></span>${esc(s.displayName)}</div>
        <div class="opp-stats">n=${s.handsSeen} — collecting</div>
        <div></div>
      </div>`;
    const v = Math.round(s.vpip * 100), p = Math.round(s.pfr * 100);
    const tb = Math.round(s.threeBet * 100), fc = Math.round(s.foldToCbet * 100);
    const af = s.af.toFixed(1);
    const vC = v > 42 ? "call" : v < 20 ? "cold" : "";
    const pC = p > 25 ? "hot" : "";
    const afC = parseFloat(af) > 3 ? "hot" : "";
    const tags = s.tags.slice(0, 2).join(" · ");
    return `${separator}<div class="opp-row${isAtTable ? " at-table" : ""}" ${pick}>
      <div class="opp-name"><span class="opp-color-dot" style="background:${dot}"></span>${esc(s.displayName)}</div>
      <div class="opp-stats">
        <div class="opp-stat-row">
          <span class="stat-chip ${vC}" title="VPIP">V${v}%</span>
          <span class="stat-chip ${pC}" title="PFR">P${p}%</span>
          <span class="stat-chip" title="3Bet">3B${tb}%</span>
          <span class="stat-chip ${afC}" title="Aggression Factor">AF${af}</span>
          <span class="stat-chip" title="Fold to CBet">F↳${fc}%</span>
        </div>
        ${tags ? `<div class="opp-tags">${esc(tags)}</div>` : ""}
      </div>
      <div class="opp-n">n=${s.handsSeen}</div>
    </div>`;
  }).join("");
}
function renderHeroStats() {
  const el = document.getElementById("hero-stats-content");
  if (!el) return;
  const s = currentHeroStats;
  if (!s || s.handsSeen < 1) {
    el.innerHTML = '<span class="placeholder">Play hands to track your own stats.</span>';
    return;
  }
  const v = Math.round(s.vpip * 100), p = Math.round(s.pfr * 100);
  const tb = Math.round(s.threeBet * 100), fc = Math.round(s.foldToCbet * 100);
  const af = s.af.toFixed(1);
  el.innerHTML = `
    <div class="hero-stat-row" data-pid="${HERO_ID}"${selectedId === HERO_ID ? " data-selected" : ""} title="Click for your numbers by seat">
      <span class="stat-chip" title="VPIP">V:${v}%</span>
      <span class="stat-chip" title="PFR">P:${p}%</span>
      <span class="stat-chip" title="3Bet">3B:${tb}%</span>
      <span class="stat-chip" title="AF">AF:${af}</span>
      <span class="stat-chip" title="Fold to CBet">F↳:${fc}%</span>
      <span class="stat-chip" style="color:#6b7280">n=${s.handsSeen}</span>
    </div>
    ${s.tags.length ? `<div class="opp-tags" style="margin-top:3px">You: ${esc(s.tags.join(" · "))}</div>` : ""}
  `;
}
function statsOf(id) {
  return id === HERO_ID ? currentHeroStats : currentStats[id] ?? null;
}
function nameOf(id) {
  if (id === HERO_ID) return currentHeroStats?.displayName ?? "You";
  return currentStats[id]?.displayName ?? currentGameState?.seats.find((s) => s.playerId === id)?.displayName ?? id;
}
function renderDetail() {
  const section = document.getElementById("detail-section");
  const title = document.getElementById("detail-title");
  const rings = document.getElementById("detail-rings");
  const body = document.getElementById("detail-body");
  if (!section || !title || !rings || !body) return;
  if (!selectedId) {
    section.hidden = true;
    return;
  }
  section.hidden = false;
  const s = statsOf(selectedId);
  const available = s ? ringsWithData(s) : [];
  const ring = available.find((r) => r.ring === selectedRing)?.ring ?? defaultRing(available);
  const head = esc(nameOf(selectedId)) + (s ? ` <small>n=${s.handsSeen} · ${positionalHands(s)} counted by seat</small>` : "");
  const chips = available.map((r) => `<button class="ring-chip" data-ring="${r.ring}"${r.ring === ring ? " data-on" : ""}>${RING_LABEL[r.ring]} <small>${r.hands}</small></button>`).join("");
  const content = !s || !ring ? '<span class="placeholder">No hands counted for this player yet.</span>' : renderPositionDetail(s, ring);
  const key = JSON.stringify([head, chips, content]);
  if (key === lastDetailHtml) return;
  lastDetailHtml = key;
  title.innerHTML = head;
  rings.innerHTML = chips;
  body.innerHTML = content;
}
function selectPlayer(id) {
  selectedId = id;
  renderOpponents();
  renderHeroStats();
  renderDetail();
  const section = document.getElementById("detail-section");
  if (section) section.scrollTop = 0;
}
document.addEventListener("click", (event) => {
  const target = event.target;
  if (!target) return;
  const chip = target.closest(".ring-chip[data-ring]");
  if (chip) {
    selectedRing = chip.dataset["ring"];
    renderDetail();
    return;
  }
  if (target.closest("#detail-close")) {
    selectPlayer(null);
    return;
  }
  const row = target.closest("[data-pid]");
  if (row) {
    const id = row.dataset["pid"] ?? null;
    selectPlayer(selectedId === id ? null : id);
  }
});
function appendAiChunk(chunk) {
  const output = document.getElementById("ai-output");
  if (!output) return;
  aiBuffer += chunk;
  output.textContent = aiBuffer;
  setStatus("Streaming…", "streaming");
  output.scrollTop = output.scrollHeight;
}
let analyzeAfterPull = false;
let pullTimeout = null;
document.getElementById("btn-analyze")?.addEventListener("click", () => {
  if (analyzing) return;
  const output = document.getElementById("ai-output");
  if (output) output.textContent = "";
  aiBuffer = "";
  setAnalyzing(true);
  setStatus("Reading table…", "streaming");
  analyzeAfterPull = true;
  chrome.runtime.sendMessage({ type: "PULL_REQUEST", target: "all" });
  if (pullTimeout) clearTimeout(pullTimeout);
  pullTimeout = setTimeout(() => {
    if (!analyzeAfterPull) return;
    analyzeAfterPull = false;
    if (currentGameState) {
      requestAnalysis();
    } else {
      setAnalyzing(false);
      setStatus("No table state — open a PokerNow table and try again.", "error");
    }
  }, 4e3);
});
function requestAnalysis() {
  if (!currentGameState) return;
  setAnalyzing(true);
  setStatus("Requesting analysis…", "streaming");
  chrome.runtime.sendMessage({
    type: "AI_ANALYZE_REQUEST",
    gameState: currentGameState,
    stats: currentStats
  });
}
document.getElementById("btn-settings")?.addEventListener("click", () => {
  chrome.runtime.openOptionsPage();
});
const autoBtn = document.getElementById("btn-auto");
function paintAutoBtn(on) {
  if (!autoBtn) return;
  autoBtn.setAttribute("aria-pressed", String(on));
  autoBtn.title = on ? "Auto-analyze ON — runs on every street change. Click to turn off." : "Auto-analyze OFF — click to analyze automatically on every street change.";
}
autoBtn?.addEventListener("click", async () => {
  autoBtn.disabled = true;
  try {
    const settings = await getSettings();
    const next = !settings.autoAnalyze;
    await setSettings({ ...settings, autoAnalyze: next });
    paintAutoBtn(next);
    setStatus(next ? "Auto-analyze on — every street." : "Auto-analyze off.");
    setTimeout(() => {
      if (!analyzing) setStatus("");
    }, 2500);
  } finally {
    autoBtn.disabled = false;
  }
});
const afkSelect = document.getElementById("afk-mode");
const afkBar = document.getElementById("afk-bar");
function paintAfk(mode) {
  if (afkSelect) afkSelect.value = mode;
  afkBar?.classList.toggle("armed", mode !== "off");
  const state = document.getElementById("afk-state");
  if (state) state.textContent = mode === "off" ? "" : "● ARMED";
}
afkSelect?.addEventListener("change", async () => {
  const mode = afkSelect.value;
  const settings = await getSettings();
  await setSettings({ ...settings, afkMode: mode });
  paintAfk(mode);
  setStatus(
    mode === "off" ? "AFK off." : mode === "fold" ? "AFK armed: folds every hand. Any key at the table cancels." : "AFK armed: checks when free, folds to a bet. Any key at the table cancels."
  );
  setTimeout(() => {
    if (!analyzing) setStatus("");
  }, 4e3);
});
chrome.storage.onChanged.addListener((changes, area) => {
  if (area !== "local") return;
  const next = changes[STORAGE_KEYS.SETTINGS]?.newValue;
  if (!next) return;
  paintAutoBtn(Boolean(next.autoAnalyze));
  paintAfk(next.afkMode ?? "off");
});
getSettings().then((s) => {
  paintAutoBtn(s.autoAnalyze);
  paintAfk(s.afkMode);
  if (logCount && s.logPullHands) logCount.value = String(s.logPullHands);
}).catch(console.error);
function setText(id, text) {
  const el = document.getElementById(id);
  if (el) el.textContent = text;
}
function setStatus(msg, type = "") {
  const el = document.getElementById("ai-status");
  if (!el) return;
  el.textContent = msg;
  el.className = type;
}
function setAnalyzing(on) {
  analyzing = on;
  const btn = document.getElementById("btn-analyze");
  if (btn) {
    btn.disabled = on;
    btn.textContent = on ? "Analyzing…" : "Analyze moves";
  }
}
function emptyRow(playerId, displayName) {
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
      calls: 0
    },
    showdownRanges: [],
    tags: [],
    lastUpdated: 0
  };
}
function esc(s) {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}
function escAttr(s) {
  return esc(s).replace(/"/g, "&quot;");
}
function colorToCss(color) {
  return { red: "#e74c3c", blue: "#3498db", yellow: "#f1c40f", gray: "#6b7280" }[color] ?? "#6b7280";
}
connect();
//# sourceMappingURL=sidepanel.js.map
