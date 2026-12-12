import { S as STORAGE_KEYS, j as getSettings, A as AVAILABLE_MODELS, p as setSettings } from "./chunks/storage.js";
import { j as cardToString, h as apiKeyProblem, J as sanitizeApiKey, d as allHands, e as allTables, f as allTournaments, p as fillDeadSmallBlinds, r as getTable, F as putTable, E as providerFromKey, n as directCallKeyProblem, a as CREW_NOTE_MAX, L as watchCrewNotes, D as parseCrewTags, u as inCrew, m as crewNoteOf, b as ago$1, A as normalizeStats, k as clearHandDb, c as allCrewNotes, t as importHands, I as putTournaments, z as mergeTournament, G as putTables } from "./chunks/metrics.js";
const MIN_HANDS_FOR_TYPE = 20;
const MIN_POSTFLOP_ACTIONS = 10;
const TYPE_INFO = {
  Maniac: {
    plays: "Plays a lot of hands and raises most of them.",
    counter: "Call down lighter, let them bluff, and 3-bet your strong hands for value."
  },
  LAG: {
    plays: "Loose and aggressive: many hands, mostly raised.",
    counter: "Defend a bit wider against their opens and do not fold too easily to one bet."
  },
  TAG: {
    plays: "Tight and aggressive: few hands, usually raised.",
    counter: "Respect their raises; steal when they fold their blinds too often."
  },
  Rock: {
    plays: "Tight and passive: few hands, rarely raised.",
    counter: "Steal their blinds; when they bet or raise, believe them."
  },
  Nit: {
    plays: "Plays very few hands.",
    counter: "Steal often and fold to their 3-bets unless you are strong."
  },
  Station: {
    plays: "Plays many hands and calls rather than raises, before and after the flop.",
    counter: "Value-bet thinner and do not bluff: they call."
  },
  Fish: {
    plays: "Plays many hands, mostly by calling or limping.",
    counter: "Isolate them preflop and value-bet; bluff less."
  }
};
function playerType(stats2) {
  if (stats2.handsSeen < MIN_HANDS_FOR_TYPE) return null;
  const vpip = stats2.vpip * 100;
  const pfr = stats2.pfr * 100;
  const raiseShare = vpip > 0 ? pfr / vpip : 0;
  const c = stats2.counters;
  const postflopActions2 = c.bets + c.raises + c.calls;
  if (vpip >= 40 && pfr >= 28) return "Maniac";
  if (vpip >= 35 && raiseShare < 0.4) {
    return postflopActions2 >= MIN_POSTFLOP_ACTIONS && stats2.af < 1.2 ? "Station" : "Fish";
  }
  if (vpip >= 28 && raiseShare >= 0.6) return "LAG";
  if (vpip <= 12) return "Nit";
  if (vpip <= 22 && raiseShare < 0.5) return "Rock";
  if (vpip >= 14 && vpip < 28 && raiseShare >= 0.6) return "TAG";
  return null;
}
const STAT_MEANING = {
  VPIP: {
    label: "VPIP",
    measures: "Put money in voluntarily before the flop (a call or a raise, not a blind posted)",
    high: { title: "Plays too many hands", advice: "Value-bet thinner and bluff less; isolate them with good hands.", edge: "Isolate, value-bet thin" },
    low: { title: "Plays very few hands", advice: "Steal their blinds; when they do put money in, give them credit.", edge: "Steal their blinds" }
  },
  PFR: {
    label: "PFR",
    measures: "Raised before the flop",
    high: { title: "Raises a lot before the flop", advice: "3-bet them lighter for value and call their opens wider.", edge: "3-bet them for value" },
    low: { title: "Rarely raises before the flop", advice: "When they do raise it is strong; isolate their limps and calls.", edge: "Their raise = strong" }
  },
  "3B": {
    label: "3B",
    measures: "3-bet: re-raised when facing exactly one raise",
    high: { title: "3-bets a lot", advice: "Open a bit tighter in front of them and 4-bet your strong hands.", edge: "4-bet your strong hands" },
    low: { title: "Rarely 3-bets", advice: "A 3-bet from them is strong; open wider in front of them.", edge: "Their 3-bet = strong" }
  },
  F3B: {
    label: "F3B",
    measures: "Fold to 3-bet: opened, got re-raised, and folded",
    high: { title: "Folds to 3-bets a lot", advice: "3-bet them more, bluffs included.", edge: "3-bet them light" },
    low: { title: "Rarely folds to a 3-bet", advice: "3-bet them for value only, not as a bluff.", edge: "3-bet for value only" }
  },
  Limp: {
    label: "Limp",
    measures: "Called into a pot nobody had raised, or completed from the small blind",
    high: { title: "Limps a lot", advice: "Raise to isolate them and take the pot after the flop.", edge: "Raise their limps" },
    low: { title: "Hardly ever limps", advice: "Nothing to adjust: limping little is normal.", edge: "Nothing to adjust" }
  },
  RFI: {
    label: "RFI",
    measures: "Raised first in: opened a pot nobody had entered, from this seat",
    high: { title: "Opens a lot from here", advice: "3-bet their opens from this seat lighter, and defend wider.", edge: "3-bet their opens" },
    low: { title: "Opens little from here", advice: "Respect an open from this seat; steal when they fold.", edge: "Respect their opens" }
  },
  BBF: {
    label: "BB fold",
    measures: "In the big blind facing an open: folded",
    high: { title: "Folds the big blind to opens a lot", advice: "Open wider when only they are left behind you.", edge: "Steal from their BB" },
    low: { title: "Defends the big blind very wide", advice: "Open a little tighter and bet your good hands after the flop.", edge: "Value-bet vs their BB" }
  },
  CB: {
    label: "CB",
    measures: "C-bet: raised before the flop, then bet the flop with the first chance to",
    high: { title: "C-bets almost every flop", advice: "Their c-bets are often air: call or raise them more.", edge: "Float and raise c-bets" },
    low: { title: "Rarely c-bets", advice: "A c-bet from them means a hand; take the pot when they check.", edge: "Their c-bet = a hand" }
  },
  FCB: {
    label: "FCB",
    measures: "Fold to c-bet: folded to the preflop raiser's first flop bet",
    high: { title: "Folds to c-bets a lot", advice: "C-bet them often, with weak hands too.", edge: "C-bet them often" },
    low: { title: "Rarely folds to a c-bet", advice: "C-bet them for value and give up your bluffs.", edge: "C-bet for value only" }
  },
  FvB: {
    label: "FvB",
    measures: "Fold to a bet: folded when facing a bet or raise after the flop, any street",
    high: { title: "Folds to bets a lot after the flop", advice: "Bet when they check; bluff them more.", edge: "Bet, bluff them more" },
    low: { title: "Rarely folds to a bet", advice: "Value-bet thinner and stop bluffing them.", edge: "No bluffs, thin value" }
  },
  AGG: {
    label: "Aggr",
    measures: "Postflop aggression: bets and raises out of bets, raises and calls",
    high: { title: "Very aggressive after the flop", advice: "Call down lighter and let them bluff into your good hands.", edge: "Call down lighter" },
    low: { title: "Passive after the flop", advice: "Their bets and raises mean strength; bet your own hands for value.", edge: "Their bets = strong" }
  },
  WTSD: {
    label: "WTSD",
    measures: "Went to showdown: of the flops they saw, how many reached a showdown",
    high: { title: "Goes to showdown a lot", advice: "Value-bet more streets; bluff less.", edge: "Value-bet, no bluffs" },
    low: { title: "Rarely goes to showdown", advice: "Keep betting: they give up before the river.", edge: "Keep betting" }
  },
  "W$SD": {
    label: "W$SD",
    measures: "Won money at showdown: of their showdowns, how many they won",
    high: { title: "Usually has it at showdown", advice: "Respect their river bets and raises.", edge: "Respect river bets" },
    low: { title: "Often loses at showdown", advice: "They call or bluff with weak hands: value-bet thinner.", edge: "Value-bet thinner" }
  }
};
const TYPICAL = {
  VPIP: { full: [14, 30], short: [20, 34], hu: [45, 80] },
  PFR: { full: [9, 22], short: [14, 27], hu: [35, 75] },
  "3B": { full: [3, 9], short: [4, 11], hu: [8, 22] },
  F3B: { full: [40, 70], short: [40, 70], hu: [35, 65] },
  Limp: { full: [0, 10], short: [0, 10], hu: null },
  BBF: { full: [30, 60], short: [25, 55], hu: [15, 45] },
  CB: { full: [45, 75], short: [45, 75], hu: [45, 80] },
  FCB: { full: [30, 60], short: [30, 60], hu: [25, 55] },
  FvB: { full: [30, 60], short: [30, 60], hu: [25, 55] },
  AGG: { full: [45, 75], short: [45, 75], hu: [45, 78] },
  WTSD: { full: [22, 35], short: [22, 35], hu: [25, 40] },
  "W$SD": { full: [44, 60], short: [44, 60], hu: [44, 60] }
};
const TYPICAL_RFI = {
  full: { EP: [8, 18], MP: [12, 24], CO: [20, 35], BTN: [30, 55], SB: [20, 45] },
  short: { EP: [12, 24], MP: [16, 28], CO: [22, 38], BTN: [35, 60], SB: [25, 50] },
  hu: {}
};
function typicalRange(stat, ring, seat) {
  if (stat === "RFI") return seat ? TYPICAL_RFI[ring][seat] ?? null : null;
  return TYPICAL[stat][ring];
}
const Z = 1.645;
const MIN_TENDENCY = 5;
const TENDENCY_MARGIN = 2;
const SELF_MIN = 8;
const SELF_MARGIN = 0.1;
const n$3 = (v) => v ?? 0;
const pct$4 = (num, den) => den > 0 ? Math.round(num / den * 100) : 0;
function wilson(num, den) {
  if (den <= 0) return [0, 1];
  const p = num / den;
  const z2 = Z * Z;
  const centre = p + z2 / (2 * den);
  const spread = Z * Math.sqrt(p * (1 - p) / den + z2 / (4 * den * den));
  const scale = 1 + z2 / den;
  return [Math.max(0, (centre - spread) / scale), Math.min(1, (centre + spread) / scale)];
}
function judge(num, den, range) {
  if (!range || den < MIN_TENDENCY) return null;
  const lo = range[0] / 100, hi = range[1] / 100;
  const p = num / den;
  const [wLo, wHi] = wilson(num, den);
  if (wLo > hi) return { level: "notable", dir: "high" };
  if (wHi < lo) return { level: "notable", dir: "low" };
  const margin = TENDENCY_MARGIN / 100;
  if (p > hi + margin) return { level: "tendency", dir: "high" };
  if (p < lo - margin) return { level: "tendency", dir: "low" };
  return null;
}
const SEATS = ["EP", "MP", "CO", "BTN", "SB", "BB"];
function ringTotals(stats2, ring) {
  const t = {
    seats: [],
    hands: 0,
    vpip: 0,
    pfr: 0,
    limp: 0,
    rfi: 0,
    rfiOpp: 0,
    vsOpenOpp: 0,
    threeBet: 0,
    vs3betOpp: 0,
    vs3betFold: 0,
    bbOpp: 0,
    bbFold: 0,
    roles: {},
    post: { cbet: 0, cbetOpp: 0, fcb: 0, fcbOpp: 0, fvb: 0, facing: 0, aggr: 0, calls: 0 }
  };
  for (const seat of SEATS) {
    const c = stats2.positional?.[`${ring}:${seat}`];
    if (!c) continue;
    t.seats.push({ seat, c });
    t.hands += n$3(c.hands);
    t.vpip += n$3(c.vpip);
    t.pfr += n$3(c.pfr);
    t.limp += n$3(c.limp);
    t.rfi += n$3(c.rfi);
    t.rfiOpp += n$3(c.rfiOpp);
    t.vs3betOpp += n$3(c.vs3betOpp);
    t.vs3betFold += n$3(c.vs3betFold);
    for (const v of Object.values(c.vsOpen ?? {})) {
      t.vsOpenOpp += n$3(v?.opp);
      t.threeBet += n$3(v?.threeBet);
      if (seat === "BB") {
        t.bbOpp += n$3(v?.opp);
        t.bbFold += n$3(v?.fold);
      }
    }
  }
  for (const role of ["ip", "oop"]) {
    const c = stats2.postflop?.[`${ring}:${role}`];
    if (!c) continue;
    t.roles[role] = c;
    t.post.cbet += n$3(c.cbet);
    t.post.cbetOpp += n$3(c.cbetOpp);
    t.post.fcb += n$3(c.foldToCbet);
    t.post.fcbOpp += n$3(c.foldToCbetOpp);
    t.post.fvb += n$3(c.foldToBet);
    t.post.facing += n$3(c.facingBet);
    t.post.aggr += n$3(c.bets) + n$3(c.raises);
    t.post.calls += n$3(c.calls);
  }
  return t;
}
function statRead(id, stat, scope, num, den, ring, seat) {
  const range = typicalRange(stat, ring, seat);
  const verdict = judge(num, den, range);
  if (!verdict || !range) return null;
  const meaning = STAT_MEANING[stat];
  const side = verdict.dir === "high" ? meaning.high : meaning.low;
  return {
    id,
    kind: "stat",
    level: verdict.level,
    dir: verdict.dir,
    stat,
    label: seat ? `${meaning.label} ${seat}` : meaning.label,
    scope,
    num,
    den,
    typical: range,
    title: side.title,
    advice: side.advice,
    edge: side.edge,
    measures: meaning.measures
  };
}
function clearlyAbove(a, an, b, bn) {
  if (an < SELF_MIN || bn < SELF_MIN) return false;
  const p1 = a / an, p2 = b / bn;
  if (p1 - p2 < SELF_MARGIN) return false;
  const p = (a + b) / (an + bn);
  const se = Math.sqrt(p * (1 - p) * (1 / an + 1 / bn));
  return se > 0 && (p1 - p2) / se >= Z;
}
function selfReads(t) {
  const out = [];
  for (const { seat, c } of t.seats) {
    const restHands = t.hands - n$3(c.hands), restVpip = t.vpip - n$3(c.vpip);
    if ((seat === "EP" || seat === "MP") && clearlyAbove(n$3(c.vpip), n$3(c.hands), restVpip, restHands)) {
      out.push({
        id: `self:vpip:${seat}`,
        kind: "self",
        level: "notable",
        label: `VPIP ${seat}`,
        scope: `from ${seat}`,
        num: n$3(c.vpip),
        den: n$3(c.hands),
        detail: `${pct$4(n$3(c.vpip), n$3(c.hands))}% from ${seat} vs ${pct$4(restVpip, restHands)}% elsewhere`,
        title: `Looser from ${seat} than from later seats`,
        advice: `Their ${seat} hands are weaker than an ${seat} range should be: isolate and value-bet them there.`,
        edge: `Isolate their ${seat} entries`
      });
    }
    if ((seat === "CO" || seat === "BTN") && clearlyAbove(restVpip, restHands, n$3(c.vpip), n$3(c.hands))) {
      out.push({
        id: `self:vpip:${seat}`,
        kind: "self",
        level: "notable",
        label: `VPIP ${seat}`,
        scope: `from ${seat}`,
        num: n$3(c.vpip),
        den: n$3(c.hands),
        detail: `${pct$4(n$3(c.vpip), n$3(c.hands))}% from ${seat} vs ${pct$4(restVpip, restHands)}% elsewhere`,
        title: `Tighter from ${seat} than from earlier seats`,
        advice: `They do not use position: when they play from ${seat}, give them credit.`,
        edge: `Respect their ${seat} entries`
      });
    }
  }
  const ip = t.roles.ip, oop = t.roles.oop;
  if (ip && oop) {
    const a = n$3(ip.foldToBet), an = n$3(ip.facingBet), b = n$3(oop.foldToBet), bn = n$3(oop.facingBet);
    if (clearlyAbove(a, an, b, bn)) {
      out.push({
        id: "self:fvb:ip",
        kind: "self",
        level: "notable",
        label: "FvB IP",
        scope: "in vs out of position",
        num: a,
        den: an,
        detail: `${pct$4(a, an)}% in position vs ${pct$4(b, bn)}% out of position`,
        title: "Folds to bets far more in position",
        advice: "Lead into them when you are out of position; they let go when they act last.",
        edge: "Lead into them"
      });
    } else if (clearlyAbove(b, bn, a, an)) {
      out.push({
        id: "self:fvb:oop",
        kind: "self",
        level: "notable",
        label: "FvB OOP",
        scope: "out of vs in position",
        num: b,
        den: bn,
        detail: `${pct$4(b, bn)}% out of position vs ${pct$4(a, an)}% in position`,
        title: "Folds to bets far more out of position",
        advice: "Bet when you have position on them.",
        edge: "Bet in position on them"
      });
    }
  }
  return out;
}
function comboReads(t) {
  const out = [];
  const vpip = t.hands > 0 ? t.vpip / t.hands : 0;
  const raiseShare = t.vpip > 0 ? t.pfr / t.vpip : 0;
  const fvb = t.post.facing > 0 ? t.post.fvb / t.post.facing : 0;
  const actions = t.post.aggr + t.post.calls;
  const aggr = actions > 0 ? t.post.aggr / actions : 0;
  const vpipSure = wilson(t.vpip, t.hands)[0];
  const fvbText = `FvB ${pct$4(t.post.fvb, t.post.facing)}% (${t.post.fvb}/${t.post.facing})`;
  if (t.hands >= 15 && vpip >= 0.4 && raiseShare < 0.35 && t.post.facing >= MIN_TENDENCY && fvb >= 0.5) {
    out.push({
      id: "combo:loose-folder",
      kind: "combo",
      level: vpipSure >= 0.4 && wilson(t.post.fvb, t.post.facing)[0] >= 0.4 ? "notable" : "tendency",
      label: "Style",
      scope: "all seats",
      detail: `VPIP ${pct$4(t.vpip, t.hands)}%, PFR ${pct$4(t.pfr, t.hands)}%, ${fvbText}`,
      title: "Calls a lot before the flop, then folds to bets",
      advice: "C-bet and bet when they check; do not slowplay against them.",
      edge: "Bet when they check"
    });
  }
  if (t.hands >= 15 && vpip >= 0.4 && t.post.facing >= SELF_MIN && fvb <= 0.3 && actions >= 10 && aggr <= 0.45) {
    out.push({
      id: "combo:station",
      kind: "combo",
      level: vpipSure >= 0.4 && wilson(t.post.fvb, t.post.facing)[1] <= 0.4 ? "notable" : "tendency",
      label: "Style",
      scope: "all seats",
      detail: `VPIP ${pct$4(t.vpip, t.hands)}%, ${fvbText}, aggression ${pct$4(t.post.aggr, actions)}%`,
      title: "Calls a lot and rarely folds to a bet",
      advice: "Value-bet thin over several streets; never bluff them.",
      edge: "Thin value, no bluffs"
    });
  }
  if (t.hands >= 15 && vpip >= 0.35 && actions >= 12 && aggr >= 0.75) {
    out.push({
      id: "combo:maniac",
      kind: "combo",
      level: wilson(t.post.aggr, actions)[0] >= 0.65 ? "notable" : "tendency",
      label: "Style",
      scope: "all seats",
      detail: `VPIP ${pct$4(t.vpip, t.hands)}%, aggression ${pct$4(t.post.aggr, actions)}% (${t.post.aggr}/${actions})`,
      title: "Plays many hands and bets or raises most of them",
      advice: "Call down lighter and trap with strong hands; do not bluff into them.",
      edge: "Trap, call down light"
    });
  }
  for (const { seat, c } of t.seats) {
    const hands2 = n$3(c.hands), played = n$3(c.vpip), raised = n$3(c.pfr);
    if (seat === "BB" || hands2 < MIN_TENDENCY || played / hands2 < 0.6 || raised / Math.max(played, 1) >= 0.25) continue;
    out.push({
      id: `seat-loose:${seat}`,
      kind: "combo",
      level: wilson(played, hands2)[0] >= 0.5 ? "notable" : "tendency",
      label: `VPIP ${seat}`,
      scope: `from ${seat}`,
      num: played,
      den: hands2,
      detail: `VPIP ${pct$4(played, hands2)}% (${played}/${hands2}), PFR ${pct$4(raised, hands2)}% from ${seat}`,
      title: `Plays almost every hand from ${seat}, rarely with a raise`,
      advice: `Raise to isolate them when they limp or call from ${seat}; that range is wide and weak.`,
      edge: `Isolate their ${seat} limps`
    });
  }
  const rfi = t.rfiOpp > 0 ? t.rfi / t.rfiOpp : 0;
  const f3b = t.vs3betOpp > 0 ? t.vs3betFold / t.vs3betOpp : 0;
  if (t.rfiOpp >= 10 && rfi >= 0.3 && t.vs3betOpp >= MIN_TENDENCY && f3b >= 0.65) {
    out.push({
      id: "combo:open-fold",
      kind: "combo",
      level: wilson(t.vs3betFold, t.vs3betOpp)[0] >= 0.55 ? "notable" : "tendency",
      label: "Style",
      scope: "all seats",
      detail: `RFI ${pct$4(t.rfi, t.rfiOpp)}%, F3B ${pct$4(t.vs3betFold, t.vs3betOpp)}% (${t.vs3betFold}/${t.vs3betOpp})`,
      title: "Opens wide but gives up to 3-bets",
      advice: "3-bet their opens, light too.",
      edge: "3-bet their opens"
    });
  }
  return out;
}
function outside(r) {
  if (r.num === void 0 || !r.den || !r.typical) return 0;
  const p = r.num / r.den * 100;
  return p > r.typical[1] ? p - r.typical[1] : r.typical[0] - p;
}
function computeReads(stats2, ring) {
  const t = ringTotals(stats2, ring);
  const c = stats2.counters;
  const stat = [
    statRead("vpip", "VPIP", "all seats", t.vpip, t.hands, ring),
    statRead("pfr", "PFR", "all seats", t.pfr, t.hands, ring),
    statRead("3b", "3B", "all seats", t.threeBet, t.vsOpenOpp, ring),
    statRead("f3b", "F3B", "all seats", t.vs3betFold, t.vs3betOpp, ring),
    statRead("limp", "Limp", "all seats", t.limp, t.hands, ring),
    statRead("bbf", "BBF", "in the big blind", t.bbFold, t.bbOpp, ring),
    ...t.seats.map(({ seat, c: s }) => statRead(`rfi:${seat}`, "RFI", `from ${seat}`, n$3(s.rfi), n$3(s.rfiOpp), ring, seat)),
    statRead("cb", "CB", "flop", t.post.cbet, t.post.cbetOpp, ring),
    statRead("fcb", "FCB", "flop", t.post.fcb, t.post.fcbOpp, ring),
    statRead("fvb", "FvB", "after the flop", t.post.fvb, t.post.facing, ring),
    statRead("agg", "AGG", "after the flop", t.post.aggr, t.post.aggr + t.post.calls, ring),
    // Showdowns are not split by table size; judged against this size's range.
    statRead("wtsd", "WTSD", "all tables", n$3(c.showdowns), n$3(c.sawFlop), ring),
    statRead("wsd", "W$SD", "all tables", n$3(c.showdownWins), n$3(c.showdowns), ring)
  ];
  const reads = stat.filter((r) => r !== null);
  for (const role of ["ip", "oop"]) {
    const cell = t.roles[role];
    if (!cell) continue;
    const scope = role === "ip" ? "in position" : "out of position";
    for (const r of [
      statRead(`fvb:${role}`, "FvB", scope, n$3(cell.foldToBet), n$3(cell.facingBet), ring),
      statRead(`cb:${role}`, "CB", scope, n$3(cell.cbet), n$3(cell.cbetOpp), ring)
    ]) {
      if (!r) continue;
      const whole = reads.find((x) => x.kind === "stat" && x.stat === r.stat && x.scope !== scope && !x.scope.includes("position"));
      if (whole && whole.dir === r.dir && (whole.level === "notable" || r.level === "tendency")) continue;
      r.label = `${r.label} ${role.toUpperCase()}`;
      reads.push(r);
    }
  }
  const looseOverall = reads.some((r) => r.id === "vpip" && r.dir === "high");
  const combos2 = comboReads(t).filter((r) => !(looseOverall && r.id.startsWith("seat-loose:") && r.level === "tendency"));
  const looseSeats = new Set(combos2.filter((r) => r.id.startsWith("seat-loose:")).map((r) => r.id.slice("seat-loose:".length)));
  const kept = reads.filter((r) => !(r.id.startsWith("rfi:") && r.dir === "low" && looseSeats.has(r.id.slice(4))));
  const rank = (r) => (r.level === "notable" ? 0 : 10) + (r.kind === "combo" ? 0 : r.kind === "stat" ? 1 : 2);
  return [...combos2, ...kept, ...selfReads(t)].sort((a, b) => rank(a) - rank(b) || outside(b) - outside(a));
}
function handsByRing(stats2) {
  const out = {};
  for (const [key, cell] of Object.entries(stats2.positional ?? {})) {
    const ring = key.split(":")[0];
    out[ring] = n$3(out[ring]) + n$3(cell.hands);
  }
  return out;
}
const PREFER_TABLE_RING = 8;
function readRing(stats2, tableRing) {
  const byRing = handsByRing(stats2);
  if (tableRing && n$3(byRing[tableRing]) >= PREFER_TABLE_RING) return tableRing;
  let best, most = 0;
  for (const [ring, hands2] of Object.entries(byRing)) {
    if (hands2 > most) {
      best = ring;
      most = hands2;
    }
  }
  return best;
}
function dominantRing(stats2, share = 0.8) {
  const byRing = handsByRing(stats2);
  const total = Object.values(byRing).reduce((s, v) => s + n$3(v), 0);
  if (total === 0) return void 0;
  const ring = readRing(stats2);
  return ring && n$3(byRing[ring]) / total >= share ? ring : void 0;
}
function summarizeReads(reads) {
  return {
    notable: reads.filter((r) => r.level === "notable").length,
    tendency: reads.filter((r) => r.level === "tendency").length,
    top: reads[0] ?? null
  };
}
function readValue(r) {
  if (r.kind !== "stat" || r.num === void 0 || !r.den) return r.detail ?? "";
  return `${pct$4(r.num, r.den)}% (${r.num}/${r.den})`;
}
const GRID_STAT = {
  VPIP: "VPIP",
  PFR: "PFR",
  "3B": "3B",
  F3B: "F3B",
  Limp: "Limp",
  CB: "CB",
  FCB: "FCB",
  FvB: "FvB",
  WTSD: "WTSD",
  "W$SD": "W$SD"
};
function markCell(label, num, den, ring) {
  let stat = GRID_STAT[label];
  let a = num, b = den;
  if (label === "AF") {
    stat = "AGG";
    b = num + den;
  }
  if (!stat) return null;
  const range = typicalRange(stat, ring);
  const verdict = judge(a, b, range);
  if (!verdict || !range) return null;
  const side = verdict.dir === "high" ? STAT_MEANING[stat].high : STAT_MEANING[stat].low;
  return { ...verdict, typical: range, title: side.title, advice: side.advice };
}
const HAND_ORDER = [
  "AA",
  "KK",
  "QQ",
  "JJ",
  "TT",
  "99",
  "AKs",
  "AQs",
  "88",
  "AKo",
  "AJs",
  "KQs",
  "ATs",
  "AQo",
  "AJo",
  "77",
  "KJs",
  "KTs",
  "A9s",
  "ATo",
  "KQo",
  "QJs",
  "A8s",
  "66",
  "KJo",
  "A7s",
  "QTs",
  "K9s",
  "A5s",
  "KTo",
  "A9o",
  "A6s",
  "QJo",
  "JTs",
  "A4s",
  "Q9s",
  "A8o",
  "A3s",
  "55",
  "QTo",
  "K8s",
  "K9o",
  "A7o",
  "J9s",
  "K7s",
  "A2s",
  "Q8s",
  "K6s",
  "JTo",
  "A5o",
  "T9s",
  "A6o",
  "A4o",
  "K5s",
  "Q9o",
  "J8s",
  "K8o",
  "44",
  "K4s",
  "Q7s",
  "A3o",
  "J9o",
  "T8s",
  "K3s",
  "T9o",
  "K7o",
  "98s",
  "Q6s",
  "A2o",
  "K2s",
  "K6o",
  "Q8o",
  "J7s",
  "Q5s",
  "T7s",
  "97s",
  "K5o",
  "J8o",
  "33",
  "Q4s",
  "J6s",
  "Q3s",
  "87s",
  "Q7o",
  "T8o",
  "K4o",
  "J5s",
  "K3o",
  "Q2s",
  "T6s",
  "Q6o",
  "98o",
  "J4s",
  "96s",
  "J3s",
  "T7o",
  "J7o",
  "86s",
  "K2o",
  "76s",
  "22",
  "Q5o",
  "T5s",
  "95s",
  "Q4o",
  "J2s",
  "97o",
  "T4s",
  "65s",
  "87o",
  "75s",
  "J6o",
  "85s",
  "T3s",
  "Q3o",
  "T6o",
  "J5o",
  "T2s",
  "Q2o",
  "86o",
  "96o",
  "54s",
  "94s",
  "64s",
  "J4o",
  "76o",
  "74s",
  "93s",
  "84s",
  "J3o",
  "92s",
  "T5o",
  "J2o",
  "T4o",
  "83s",
  "53s",
  "73s",
  "95o",
  "85o",
  "63s",
  "65o",
  "43s",
  "75o",
  "82s",
  "T3o",
  "T2o",
  "52s",
  "94o",
  "54o",
  "42s",
  "62s",
  "72s",
  "93o",
  "84o",
  "74o",
  "64o",
  "92o",
  "32s",
  "53o",
  "83o",
  "73o",
  "63o",
  "82o",
  "43o",
  "52o",
  "62o",
  "72o",
  "42o",
  "32o"
];
const RANKS = "AKQJT98765432";
const combos = (h) => h.length === 2 ? 6 : h[2] === "s" ? 4 : 12;
const rankAt = (r) => RANKS.indexOf(r);
function topHands(share) {
  const want = Math.max(0, Math.min(1, share)) * 1326;
  const out = [];
  let have = 0;
  for (const h of HAND_ORDER) {
    if (have >= want - 0.5 * combos(h)) break;
    out.push(h);
    have += combos(h);
  }
  return out;
}
function rangeText(hands2) {
  if (hands2.length === 0) return "—";
  if (hands2.length === 169) return "any two";
  const set = new Set(hands2);
  const parts = [];
  parts.push(...runs(
    [...RANKS].map((r, i) => ({ i, label: r + r, on: set.has(r + r) })),
    (a, b, fromTop) => fromTop ? `${b}+` : a === b ? a : `${a}-${b}`
  ));
  for (const kind of ["s", "o"]) {
    for (let hi = 0; hi < 12; hi++) {
      const H = RANKS[hi];
      const kickers = [...RANKS].slice(hi + 1).map((k, j) => ({ i: j, label: H + k + kind, on: set.has(H + k + kind) }));
      parts.push(...runs(kickers, (a, b, fromTop) => fromTop ? `${b}+` : a === b ? a : `${a}-${b}`));
    }
  }
  return parts.join(", ");
}
function runs(items, fmt) {
  const out = [];
  let start = -1;
  for (let k = 0; k <= items.length; k++) {
    const on = k < items.length && items[k].on;
    if (on && start < 0) start = k;
    if (!on && start >= 0) {
      const first = items[start].label, last = items[k - 1].label;
      out.push(start === 0 && k - 1 > 0 ? fmt(first, last, true) : fmt(first, last, false));
      start = -1;
    }
  }
  return out;
}
const MIN_RANGE_SAMPLE = 8;
function estimate(stats2, entry, share, sample, basis, seat) {
  const top = topHands(share);
  const inTop = new Set(top);
  const shown = (stats2.showdowns ?? []).filter((r) => r.entry === entry && r.cards.length === 2 && (!seat || r.pos === seat)).map((r) => {
    const cls = handClass(r.cards[0].rank, r.cards[1].rank, r.cards[0].suit === r.cards[1].suit);
    return { cls, pos: r.pos, handNum: r.handNum, inside: inTop.has(cls) };
  });
  const outside2 = [...new Set(shown.filter((s) => !s.inside).map((s) => s.cls))];
  const hands2 = [...top, ...outside2];
  const guess = top.length ? rangeText(top) : "";
  const text = outside2.length ? `${guess ? `${guess} + ` : ""}shown ${outside2.join(", ")}` : guess || "—";
  return { share, sample, basis, hands: hands2, text, shown };
}
function shownText(shown) {
  const outside2 = [...new Set(shown.filter((s) => !s.inside).map((s) => s.cls))];
  const n2 = `${shown.length} shown hand${shown.length === 1 ? "" : "s"}`;
  if (!outside2.length) return `${n2}, all inside the guess`;
  return `${n2} (${outside2.join(", ")} outside the guess: ${outside2.length * 2 > shown.length ? "they raise other hands than their numbers say" : "a little wider than their numbers say"})`;
}
function openingRange(stats2, ring, seat) {
  const cell = ring && seat ? stats2.positional?.[`${ring}:${seat}`] : void 0;
  if (cell && cell.rfiOpp >= MIN_RANGE_SAMPLE) {
    return estimate(stats2, "open", cell.rfi / cell.rfiOpp, cell.rfiOpp, `open from ${seat}`, seat);
  }
  const c = stats2.counters;
  if (c.pfrOpp >= MIN_RANGE_SAMPLE) {
    return estimate(stats2, "open", c.pfrAct / c.pfrOpp, c.pfrOpp, "raise before the flop");
  }
  return null;
}
function threeBetRange(stats2) {
  const c = stats2.counters;
  if (c.threeBetOpp < MIN_RANGE_SAMPLE) return null;
  return estimate(stats2, "3bet", c.threeBetAct / c.threeBetOpp, c.threeBetOpp, "3-bet");
}
function fourBetRange(stats2, ring, seat) {
  const c = stats2.counters;
  const opp = c.fourBetOpp ?? 0;
  const open = openingRange(stats2, ring, seat);
  if (opp < MIN_RANGE_SAMPLE || !open) return null;
  return estimate(stats2, "4bet", open.share * ((c.fourBetAct ?? 0) / opp), opp, "4-bet");
}
function handClass(r1, r2, suited) {
  const [a, b] = rankAt(r1) <= rankAt(r2) ? [r1, r2] : [r2, r1];
  return a === b ? a + b : a + b + (suited ? "s" : "o");
}
const SEAT_ORDER$1 = ["EP", "MP", "CO", "BTN", "SB", "BB"];
const RING_ORDER = ["full", "short", "hu"];
const RING_LABEL = {
  full: "Full ring 7+",
  short: "Short 3–6",
  hu: "Heads-up"
};
const THIN = 5;
const n$2 = (v) => v ?? 0;
function esc$2(s) {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}
function rate$1(num, den) {
  if (den <= 0) return '<td class="none">–</td>';
  const pct2 = Math.round(num / den * 100);
  return `<td class="rate${den < THIN ? " thin" : ""}"><b>${pct2}%</b> <small>${num}/${den}</small></td>`;
}
const count$1 = (v) => `<td class="num">${n$2(v)}</td>`;
function table(title, head, body, foot = "") {
  if (body.length === 0) return "";
  const cols = head.map((h) => typeof h === "string" ? `<th>${h}</th>` : `<th title="${esc$2(h[1])}">${h[0]}</th>`).join("");
  return `<table class="pos-table"><caption>${esc$2(title)}</caption><thead><tr>${cols}</tr></thead><tbody>${body.join("")}</tbody>` + (foot ? `<tfoot>${foot}</tfoot>` : "") + "</table>";
}
function ringsWithData(stats2) {
  const hands2 = {};
  for (const [key, cell] of Object.entries(stats2.positional ?? {})) {
    const ring = key.split(":")[0];
    hands2[ring] = n$2(hands2[ring]) + n$2(cell.hands);
  }
  for (const key of Object.keys(stats2.postflop ?? {})) {
    const ring = key.split(":")[0];
    if (hands2[ring] === void 0) hands2[ring] = 0;
  }
  return RING_ORDER.filter((r) => hands2[r] !== void 0).map((ring) => ({ ring, hands: n$2(hands2[ring]) }));
}
function positionalHands(stats2) {
  return Object.values(stats2.positional ?? {}).reduce((sum, cell) => sum + n$2(cell.hands), 0);
}
function seatCells(stats2, ring) {
  const out = [];
  for (const seat of SEAT_ORDER$1) {
    const c = stats2.positional?.[`${ring}:${seat}`];
    if (c) out.push({ seat, c });
  }
  return out;
}
function preflopBySeat(cells) {
  const dealt = cells.filter((x) => n$2(x.c.hands) > 0);
  const sum = { hands: 0, vpip: 0, pfr: 0, rfi: 0, rfiOpp: 0, limp: 0 };
  const body = dealt.map(({ seat, c }) => {
    sum.hands += n$2(c.hands);
    sum.vpip += n$2(c.vpip);
    sum.pfr += n$2(c.pfr);
    sum.rfi += n$2(c.rfi);
    sum.rfiOpp += n$2(c.rfiOpp);
    sum.limp += n$2(c.limp);
    return `<tr><th>${seat}</th>${count$1(c.hands)}${rate$1(n$2(c.vpip), n$2(c.hands))}${rate$1(n$2(c.pfr), n$2(c.hands))}${rate$1(n$2(c.rfi), n$2(c.rfiOpp))}${rate$1(n$2(c.limp), n$2(c.hands))}</tr>`;
  });
  const foot = dealt.length > 1 ? `<tr><th>All</th>${count$1(sum.hands)}${rate$1(sum.vpip, sum.hands)}${rate$1(sum.pfr, sum.hands)}${rate$1(sum.rfi, sum.rfiOpp)}${rate$1(sum.limp, sum.hands)}</tr>` : "";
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
  opp: a.opp + n$2(b?.opp),
  fold: a.fold + n$2(b?.fold),
  call: a.call + n$2(b?.call),
  threeBet: a.threeBet + n$2(b?.threeBet)
});
const openCells = (o) => `${count$1(o.opp)}${rate$1(o.fold, o.opp)}${rate$1(o.call, o.opp)}${rate$1(o.threeBet, o.opp)}`;
function facingAnOpen(cells) {
  const body = [];
  let total = zeroOpen();
  let groups = 0;
  for (const opener of SEAT_ORDER$1) {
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
  const rows2 = cells.filter((x) => n$2(x.c.vs3betOpp) > 0);
  const sum = { opp: 0, fold: 0, call: 0, four: 0 };
  const line = (opp, fold2, call, four) => `${count$1(opp)}${rate$1(fold2, opp)}${rate$1(call, opp)}${rate$1(four, opp)}`;
  const body = rows2.map(({ seat, c }) => {
    sum.opp += n$2(c.vs3betOpp);
    sum.fold += n$2(c.vs3betFold);
    sum.call += n$2(c.vs3betCall);
    sum.four += n$2(c.vs3bet4bet);
    return `<tr><th>${seat}</th>${line(n$2(c.vs3betOpp), n$2(c.vs3betFold), n$2(c.vs3betCall), n$2(c.vs3bet4bet))}</tr>`;
  });
  return table("Opened, then faced a 3-bet", [
    ["Seat", "The seat he opened from"],
    "Faced",
    "Fold",
    "Call",
    ["4-bet", "Re-raised the 3-bet"]
  ], body, rows2.length > 1 ? `<tr><th>All</th>${line(sum.opp, sum.fold, sum.call, sum.four)}</tr>` : "");
}
const ROLES = [
  { role: "ip", label: "In position" },
  { role: "oop", label: "Out of position" }
];
function roleCells(stats2, ring) {
  const out = [];
  for (const { role, label } of ROLES) {
    const c = stats2.postflop?.[`${ring}:${role}`];
    if (c) out.push({ label, c });
  }
  return out;
}
const POSITION_TIP = "Worked out street by street: in position = last to act among the players still in the hand.";
function postflopActions(rows2) {
  const body = rows2.map(({ label, c }) => {
    const aggressive = n$2(c.bets) + n$2(c.raises);
    const af = n$2(c.calls) === 0 ? aggressive > 0 ? "∞" : "–" : (aggressive / n$2(c.calls)).toFixed(1);
    return `<tr><th>${label}</th>${count$1(c.bets)}${count$1(c.raises)}${count$1(c.calls)}${count$1(c.checks)}${count$1(c.folds)}<td class="num" title="(bets + raises) / calls">${af}</td></tr>`;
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
function postflopRates(rows2) {
  const body = rows2.map(({ label, c }) => `<tr><th>${label}</th>${rate$1(n$2(c.cbet), n$2(c.cbetOpp))}${rate$1(n$2(c.foldToCbet), n$2(c.foldToCbetOpp))}${rate$1(n$2(c.foldToBet), n$2(c.facingBet))}</tr>`);
  return table("Postflop rates", [
    ["Role", POSITION_TIP],
    ["C-bet", "Preflop aggressor, first to act on the flop with nobody having bet: how often he bet"],
    ["Fold to c-bet", "Facing the preflop aggressor's first flop bet: how often he folded"],
    ["Fold to bet", "Any street: folded when facing a bet or raise"]
  ], body);
}
function cardHtml$1(card) {
  const red = card.suit === "h" || card.suit === "d";
  return `<span class="${red ? "red" : "blk"}">${esc$2(cardToString(card))}</span>`;
}
function showdowns(stats2, ring) {
  const records = (stats2.showdowns ?? []).filter((r) => r.ring === ring).slice(-12).reverse();
  const body = records.map((r) => `<tr><td class="num">#${n$2(r.handNum)}</td><td class="cards">${r.cards.map(cardHtml$1).join(" ")}</td><th>${esc$2(String(r.pos))}</th><td>${esc$2(String(r.entry))}</td><td>${esc$2(r.aggressionStreet ?? "–")}</td><td class="${r.won ? "win" : "loss"}">${r.won ? "won" : "lost"}</td><td class="num">${n$2(r.potBB)}</td></tr>`);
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
function renderSeatTables(stats2, ring) {
  const cells = seatCells(stats2, ring);
  return preflopBySeat(cells) + facingAnOpen(cells) + facingA3bet(cells);
}
function renderPostflopTables(stats2, ring) {
  const roles = roleCells(stats2, ring);
  return postflopActions(roles) + postflopRates(roles);
}
function renderShowdownTable(stats2, ring) {
  return showdowns(stats2, ring);
}
const POSITION_LEGEND = `EP = UTG and UTG+1, MP = the seats in between (MP, HJ), then CO, BTN, SB, BB. Dimmed = fewer than ${THIN} samples. Counted from the table log, so hands seen before the position rework are in the totals above but not in these tables.`;
const n$1 = (v) => v ?? 0;
function foldToBet(stats2) {
  let num = 0, den = 0;
  for (const cell of Object.values(stats2.postflop ?? {})) {
    num += n$1(cell.foldToBet);
    den += n$1(cell.facingBet);
  }
  return { num, den };
}
function overallCells(stats2) {
  const c = stats2.counters;
  const ftb = foldToBet(stats2);
  return [
    {
      label: "VPIP",
      kind: "rate",
      num: c.vpipAct,
      den: c.vpipOpp,
      tip: "Put money in voluntarily before the flop (a call or a raise, not a blind posted)"
    },
    {
      label: "PFR",
      kind: "rate",
      num: c.pfrAct,
      den: c.pfrOpp,
      tip: "Raised before the flop"
    },
    {
      label: "3B",
      kind: "rate",
      num: c.threeBetAct,
      den: c.threeBetOpp,
      tip: "3-bet: re-raised when facing exactly one raise"
    },
    {
      label: "F3B",
      kind: "rate",
      num: n$1(c.foldTo3betAct),
      den: n$1(c.foldTo3betOpp),
      tip: "Fold to 3-bet: opened, got re-raised, and folded"
    },
    {
      label: "RFI",
      kind: "rate",
      num: n$1(c.rfiAct),
      den: n$1(c.rfiOpp),
      tip: "Raised first in: opened a pot nobody had entered"
    },
    {
      label: "Limp",
      kind: "rate",
      num: n$1(c.limp),
      den: c.vpipOpp,
      tip: "Called into a pot nobody had raised, or completed from the small blind"
    },
    {
      label: "CB",
      kind: "rate",
      num: n$1(c.cbetMade),
      den: n$1(c.cbetMadeOpp),
      tip: "C-bet: raised preflop, then bet the flop when it was checked to them or they were first"
    },
    {
      label: "FCB",
      kind: "rate",
      num: c.cbetFold,
      den: c.cbetOpp,
      tip: "Fold to c-bet: folded to the preflop raiser's first flop bet"
    },
    {
      label: "FvB",
      kind: "rate",
      num: ftb.num,
      den: ftb.den,
      tip: "Fold to a bet: folded when facing a bet or raise after the flop, any street"
    },
    {
      label: "AF",
      kind: "ratio",
      num: c.bets + c.raises,
      den: c.calls,
      tip: "Aggression factor after the flop: (bets + raises) / calls"
    },
    {
      label: "WTSD",
      kind: "rate",
      num: n$1(c.showdowns),
      den: n$1(c.sawFlop),
      tip: "Went to showdown: of the flops they saw, how many reached a showdown"
    },
    {
      label: "W$SD",
      kind: "rate",
      num: n$1(c.showdownWins),
      den: n$1(c.showdowns),
      tip: "Won money at showdown: of their showdowns, how many they won"
    }
  ];
}
function esc$1(s) {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}
function cellValue(cell) {
  if (cell.kind === "ratio") {
    if (cell.den === 0) return cell.num > 0 ? "∞" : "–";
    return (cell.num / cell.den).toFixed(1);
  }
  return cell.den > 0 ? `${Math.round(cell.num / cell.den * 100)}` : "–";
}
function renderStatGrid(cells, marks = {}) {
  return '<div class="stat-grid">' + cells.map((cell) => {
    const value = cellValue(cell);
    const empty = value === "–";
    const sample = `${cell.num}/${cell.den}`;
    const thin = !empty && (cell.kind === "ratio" ? cell.num + cell.den : cell.den) < THIN;
    const mark = empty ? void 0 : marks[cell.label];
    let tip = `${cell.tip}. ${empty ? "No chances yet." : `${sample}${cell.kind === "rate" ? " chances" : ""}.`}`;
    if (mark) {
      const what = cell.kind === "ratio" ? "aggression share" : "normal";
      tip += `
${mark.level === "notable" ? "Stands out" : "Leaning"}: ${mark.title} (${what} ${mark.typical[0]}–${mark.typical[1]}%).
${mark.advice}`;
    }
    const cls = "sg-cell" + (thin ? " thin" : "") + (empty ? " empty" : "") + (mark ? ` mk-${mark.dir} mk-${mark.level}` : "");
    return `<div class="${cls}" title="${esc$1(tip)}"><span class="sg-label">${cell.label}</span><span class="sg-value">${value}${cell.kind === "rate" && !empty ? "<i>%</i>" : ""}</span><span class="sg-n">${empty ? "&nbsp;" : sample}</span></div>`;
  }).join("") + "</div>";
}
const READS_SHOWN = 5;
function esc(s) {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}
function renderPlayerView(stats2, opts) {
  const { isHero } = opts;
  let ring = opts.ring;
  const type = playerType(stats2);
  const head = type ? `<div class="pp-type"><span class="sb-type t-${type.toLowerCase()}">${type}</span> ${esc(TYPE_INFO[type].plays)}</div>` + (isHero ? '<div class="pp-counter">This is how your numbers look to an opponent who tracks you.</div>' : `<div class="pp-counter">${esc(TYPE_INFO[type].counter)}</div>`) : `<div class="pp-type muted">${stats2.handsSeen < MIN_HANDS_FOR_TYPE ? `Type shown from ${MIN_HANDS_FOR_TYPE} hands.` : "Numbers sit between two types."}</div>`;
  const actions = "";
  const rings = ringsWithData(stats2);
  if (!ring || !rings.some((r) => r.ring === ring)) ring = readRing(stats2, opts.tableRing) ?? rings[0]?.ring;
  const bySeat2 = positionalHands(stats2);
  const cells = overallCells(stats2);
  const marks = {};
  const gridRing = dominantRing(stats2);
  if (gridRing) {
    for (const cell of cells) {
      const mark = markCell(cell.label, cell.num, cell.den, gridRing);
      if (mark) marks[cell.label] = mark;
    }
  }
  let split = "";
  if (ring) {
    const chips = rings.map((r) => `<button class="ring-chip" data-ring="${r.ring}"${r.ring === ring ? " data-on" : ""}>${RING_LABEL[r.ring]} <small>${r.hands}</small></button>`).join("");
    const sd = (stats2.showdowns ?? []).filter((r) => r.ring === ring).length;
    split = `<div class="pp-rings">${chips}</div>` + renderReads(computeReads(stats2, ring), ring, isHero, opts.open) + fold(opts.open, "rng", "Likely ranges", renderRanges(stats2, ring)) + fold(opts.open, "seat", "By seat", renderSeatTables(stats2, ring)) + fold(opts.open, "pos", "In / out of position", renderPostflopTables(stats2, ring)) + fold(opts.open, "sd", `Showdowns <small>${sd}</small>`, renderShowdownTable(stats2, ring)) + `<div class="pos-legend">${POSITION_LEGEND}</div>`;
  } else {
    split = '<p class="placeholder">No seat data yet: it fills in as hands finish.</p>';
  }
  const html = head + `<div class="pp-sub">All seats and table sizes · ${stats2.handsSeen} hands` + (bySeat2 < stats2.handsSeen ? ` · ${bySeat2} split by seat` : "") + (gridRing ? ` · colours against ${RING_LABEL[gridRing].toLowerCase()} norms` : "") + "</div>" + renderStatGrid(cells, marks) + actions + split;
  return { html, ring };
}
function renderReads(reads, ring, isHero, open) {
  const head = `<div class="rd-head">Stand-out numbers <small>at ${RING_LABEL[ring].toLowerCase()} tables only · ● sure · ○ leaning</small></div>`;
  if (reads.length === 0) {
    return head + '<p class="placeholder">Nothing stands out at this table size yet. A number is only called out once the hands back it.</p>';
  }
  const row = (r) => {
    const value = readValue(r);
    const range = r.typical ? ` · normal ${r.typical[0]}–${r.typical[1]}%` : "";
    const where = r.kind === "stat" ? `${r.label} ${r.scope}` : r.label;
    const tip = [r.measures, r.kind === "stat" ? null : r.detail].filter(Boolean).join("\n");
    return `<div class="rd rd-${r.level}${r.dir ? ` rd-${r.dir}` : ""}"${tip ? ` title="${esc(tip)}"` : ""}><span class="rd-mark">${r.level === "notable" ? "●" : "○"}</span><div class="rd-main"><div class="rd-title">${esc(r.title)}</div><div class="rd-val">${esc(where)}: ${esc(value)}${range}</div>` + (isHero ? "" : `<div class="rd-adv">${esc(r.advice)}</div>`) + "</div></div>";
  };
  const shown = reads.slice(0, READS_SHOWN).map(row).join("");
  const rest = reads.slice(READS_SHOWN);
  return head + (isHero ? '<div class="pp-counter">Where your own numbers leave the normal range: what a tracking opponent would use.</div>' : "") + shown + (rest.length ? fold(open, "more", `${rest.length} more`, rest.map(row).join("")) : "");
}
const OPEN_SEATS = ["EP", "MP", "CO", "BTN", "SB"];
function renderRanges(stats2, ring) {
  const row = (k, r) => r ? `<div class="rg" title="${esc(`${r.text}
${r.sample} chances to ${r.basis}${r.shown.length ? `
${shownText(r.shown)}` : ""}`)}"><span class="rg-k">${k}</span><span class="rg-p">≈${Math.round(r.share * 100)}%</span><span class="rg-t">${esc(r.text)}${r.shown.length ? `<br><small>${esc(shownText(r.shown))}</small>` : ""}</span></div>` : "";
  const rows2 = [row("Preflop raise", openingRange(stats2))];
  for (const seat of OPEN_SEATS) {
    const cell = stats2.positional?.[`${ring}:${seat}`];
    if (cell && cell.rfiOpp >= MIN_RANGE_SAMPLE) rows2.push(row(`Open ${seat}`, openingRange(stats2, ring, seat)));
  }
  rows2.push(row("3-bet", threeBetRange(stats2)), row("4-bet", fourBetRange(stats2)));
  const body = rows2.join("");
  return body ? body + `<div class="pp-sub">A guess: the strongest hands that make up how often they raise (from ${MIN_RANGE_SAMPLE} chances), plus every hand they showed down after the same raise. Shown on their badge when they raise before the flop.</div>` : "";
}
function fold(openSet, sec, title, inner) {
  const open = openSet.has(sec) ? " open" : "";
  const content = inner || '<p class="placeholder">Nothing counted here yet.</p>';
  return `<details data-sec="${sec}"${open}><summary>${title}</summary>${content}</details>`;
}
const DEFAULT_TAGS = [
  { id: "fish", name: "Fish", color: "#f59e0b" },
  { id: "reg", name: "Reg", color: "#38bdf8" },
  { id: "nit", name: "Nit", color: "#94a3b8" },
  { id: "maniac", name: "Maniac", color: "#ef4444" },
  { id: "tilter", name: "Tilter", color: "#f472b6" },
  { id: "friend", name: "Friend", color: "#4ade80" },
  { id: "alt", name: "Alt?", color: "#a78bfa" }
];
function isTag(t) {
  const o = t;
  return Boolean(o) && typeof o.id === "string" && typeof o.name === "string" && /^#[0-9a-f]{6}$/i.test(o.color);
}
function normalizeTags(raw) {
  const o = raw && typeof raw === "object" ? raw : {};
  const tags2 = Array.isArray(o.tags) ? o.tags.filter(isTag) : DEFAULT_TAGS.map((t) => ({ ...t }));
  const known = new Set(tags2.map((t) => t.id));
  const assigned = {};
  for (const [pid, ids] of Object.entries(o.assigned ?? {})) {
    const kept = Array.isArray(ids) ? ids.filter((id) => typeof id === "string" && known.has(id)) : [];
    if (kept.length) assigned[pid] = kept;
  }
  return { tags: tags2, assigned };
}
async function getTags() {
  const result = await chrome.storage.local.get(STORAGE_KEYS.TAGS);
  return normalizeTags(result[STORAGE_KEYS.TAGS]);
}
async function saveTags(store) {
  await chrome.storage.local.set({ [STORAGE_KEYS.TAGS]: store });
}
function newTagId(name, tags2) {
  const base = name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "tag";
  let id = base, i = 2;
  while (tags2.some((t) => t.id === id)) id = `${base}-${i++}`;
  return id;
}
const overlayCss = `/* Table overlay. Lives in a shadow root: nothing here reaches PokerNow's page,
   and the page's styles do not reach in (inherited ones are reset on :host). */

:host {
  all: initial;
  --bg: rgba(15, 20, 30, 0.94);
  --bg-soft: rgba(255, 255, 255, 0.05);
  --line: rgba(107, 218, 255, 0.35);
  --line-soft: rgba(255, 255, 255, 0.08);
  --text: #e5e7eb;
  --muted: #8b95a5;
  --dim: #5b6575;
  --accent: #93c5fd;
  font: 13px/1.35 system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif;
  color: var(--text);
}

[hidden] { display: none !important; }

button {
  font: inherit; color: inherit; background: none; border: none; padding: 0; cursor: pointer;
}

.muted { color: var(--muted); }
.placeholder { color: var(--muted); margin: 6px 0; }

/* ── Seat badges ─────────────────────────────────────────────────────────── */

.seat-layer { position: absolute; inset: 0; pointer-events: none; --hs: 1; --badge-line: rgba(107, 218, 255, 0.35); --badge-hover: rgba(107, 218, 255, 0.8); }
/* Badge colours, set in the popup. */
.seat-layer[data-theme="gold"]  { --badge-line: rgba(251, 191, 36, 0.5);  --badge-hover: rgba(251, 191, 36, 0.9); }
.seat-layer[data-theme="green"] { --badge-line: rgba(74, 222, 128, 0.45); --badge-hover: rgba(74, 222, 128, 0.9); }
.seat-layer[data-theme="grey"]  { --badge-line: rgba(203, 213, 225, 0.3); --badge-hover: rgba(203, 213, 225, 0.75); }

/* Sizes scale with --hs (the popup's badge size). */
.seat-badge {
  position: absolute; top: 0; left: 0;
  display: flex; flex-direction: column; align-items: center;
  padding: 1px calc(7px * var(--hs));
  background: rgba(17, 24, 39, 0.9);
  border: 1px solid var(--badge-line);
  border-radius: calc(9px * var(--hs));
  font-size: calc(12px * var(--hs)); line-height: calc(17px * var(--hs)); white-space: nowrap;
  color: var(--text);
  box-shadow: 0 1px 4px rgba(0, 0, 0, 0.5);
  cursor: grab; user-select: none; touch-action: none;
  pointer-events: auto;
}
.seat-badge:hover { border-color: var(--badge-hover); }
.seat-badge.dragging { cursor: grabbing; opacity: 0.85; }
.seat-badge[data-selected] { border-color: #fbbf24; box-shadow: 0 0 0 1px #fbbf24, 0 1px 4px rgba(0, 0, 0, 0.5); }
.seat-badge.hero { border-style: dashed; }
.sb-vp { font-weight: 700; font-variant-numeric: tabular-nums; }
.sb-lbl { color: var(--dim); font-size: calc(8px * var(--hs)); letter-spacing: 0.3px; }
.sb-n { color: var(--muted); font-size: calc(10px * var(--hs)); font-variant-numeric: tabular-nums; }
.sb-note { color: #fbbf24; font-size: calc(8px * var(--hs)); }
.sb-row { display: flex; align-items: center; gap: calc(4px * var(--hs)); }
/* Stand-out markers: filled when sure, hollow while only leaning. */
.sb-mark { font-size: calc(10px * var(--hs)); font-weight: 700; color: #fbbf24; }
.sb-mark.lean { color: #a78b4f; }
/* The seat or role where they are easiest to exploit. */
.sb-spot {
  font-size: calc(9px * var(--hs)); font-weight: 700; letter-spacing: 0.3px;
  padding: 0 calc(3px * var(--hs)); border-radius: 4px;
  color: #fcd34d; border: 1px solid rgba(252, 211, 77, 0.5);
}
.sb-spot.tendency { color: #a8a29e; border-color: rgba(168, 162, 158, 0.45); }
.sb-x { font-size: calc(11px * var(--hs)); line-height: 1; padding: 0 1px; border-radius: 4px; }
.sb-x:hover { background: rgba(255, 255, 255, 0.12); }
.sb-edge {
  max-width: calc(150px * var(--hs)); overflow: hidden; text-overflow: ellipsis;
  font-size: calc(10px * var(--hs)); line-height: calc(14px * var(--hs)); color: #fcd34d;
  border-top: 1px solid var(--line-soft); margin-top: 1px; padding-top: 1px;
}
.sb-edge.tendency { color: #a8a29e; }
/* After a preflop raise: what that raise likely holds. */
.sb-range {
  max-width: calc(190px * var(--hs)); overflow: hidden; text-overflow: ellipsis;
  font-size: calc(10px * var(--hs)); line-height: calc(14px * var(--hs)); color: #c4b5fd;
  border-top: 1px solid var(--line-soft); margin-top: 1px; padding-top: 1px;
}
.sb-range b { color: #ddd6fe; }

/* Player types: targets warm, regulars cool, wild ones red. */
.sb-type {
  font-size: calc(9px * var(--hs, 1)); font-weight: 700; letter-spacing: 0.4px; text-transform: uppercase;
  padding: 0 calc(4px * var(--hs, 1)); border-radius: 4px; background: var(--bg-soft);
}
.t-fish    { color: #f59e0b; }
.t-station { color: #eab308; }
.t-maniac  { color: #ef4444; }
.t-lag     { color: #fb923c; }
.t-tag     { color: #38bdf8; }
.t-rock    { color: #94a3b8; }
.t-nit     { color: #7c8aa0; }

/* ── Windows ─────────────────────────────────────────────────────────────── */

.cw {
  position: absolute; top: 0; left: 0;
  display: flex; flex-direction: column;
  background: var(--bg);
  border: 1px solid var(--line);
  border-radius: 10px;
  box-shadow: 0 8px 28px rgba(0, 0, 0, 0.55);
  overflow: hidden;
  pointer-events: auto;
}
.cw-head {
  display: flex; align-items: center; gap: 8px;
  padding: 6px 8px 6px 10px;
  background: rgba(255, 255, 255, 0.04);
  border-bottom: 1px solid var(--line-soft);
  cursor: move; user-select: none; touch-action: none;
}
.cw-title { flex: 1; font-weight: 700; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.cw-title small { color: var(--muted); font-weight: 400; margin-left: 4px; }
.cw-actions { display: flex; gap: 2px; }
.cw-actions button {
  width: 22px; height: 20px; border-radius: 5px; color: var(--muted); font-size: 14px; line-height: 20px;
}
.cw-actions button:hover { background: var(--bg-soft); color: var(--text); }
.cw-body { flex: 1; overflow: auto; padding: 8px 10px 10px; }
.cw-grip {
  position: absolute; right: 0; bottom: 0; width: 14px; height: 14px; cursor: nwse-resize; touch-action: none;
  background: linear-gradient(135deg, transparent 50%, rgba(107, 218, 255, 0.5) 50%, transparent 60%,
    transparent 70%, rgba(107, 218, 255, 0.5) 70%, transparent 80%);
}
.cw-pill {
  position: absolute; top: 0; left: 0;
  padding: 3px 10px;
  background: var(--bg); border: 1px solid var(--line); border-radius: 14px;
  font-weight: 700; color: var(--accent);
  box-shadow: 0 2px 10px rgba(0, 0, 0, 0.5);
  pointer-events: auto; touch-action: none; user-select: none;
}
.cw-pill:hover { border-color: rgba(107, 218, 255, 0.8); }

/* ── Player panel ────────────────────────────────────────────────────────── */

.pp-type { margin-bottom: 2px; }
.pp-counter { color: var(--muted); margin-bottom: 6px; }
.pp-sub { color: var(--dim); font-size: 10px; margin: 6px 0 4px; }
.pp-actions { display: flex; align-items: center; gap: 8px; margin: 8px 0 4px; font-size: 10px; }
.pp-actions button {
  padding: 3px 9px; border-radius: 6px; font-size: 11px; font-weight: 600;
  background: rgba(37, 99, 235, 0.25); border: 1px solid rgba(96, 165, 250, 0.5); color: #bfdbfe;
}
.pp-actions button:hover { background: rgba(37, 99, 235, 0.4); }
.pp-rings { display: flex; flex-wrap: wrap; gap: 4px; margin: 10px 0 2px; }
.pp-notes { margin-top: 10px; border-top: 1px solid var(--line-soft); padding-top: 8px; }
.pp-notes label { display: block; color: var(--muted); font-size: 10px; text-transform: uppercase; letter-spacing: 0.5px; margin-bottom: 4px; }
.pp-notes textarea {
  box-sizing: border-box; width: 100%; min-height: 64px; resize: vertical;
  background: rgba(0, 0, 0, 0.3); color: var(--text);
  border: 1px solid var(--line-soft); border-radius: 6px; padding: 6px;
  font: inherit;
}
.pp-notes textarea:focus { outline: none; border-color: var(--line); }
.pp-notes label small { text-transform: none; letter-spacing: 0; }
.pp-notes .cn-tags {
  box-sizing: border-box; width: 100%; margin-top: 4px;
  background: rgba(0, 0, 0, 0.3); color: var(--text);
  border: 1px solid var(--line-soft); border-radius: 6px; padding: 4px 6px; font: inherit;
}
.pp-notes .cn-tags:focus { outline: none; border-color: var(--line); }
.pp-notes .cn-msg { color: var(--muted); font-size: 10px; min-height: 12px; }

details { border-top: 1px solid var(--line-soft); margin-top: 6px; }
summary {
  cursor: pointer; padding: 6px 0 2px; font-weight: 700; color: var(--accent); user-select: none;
}
summary small { color: var(--muted); font-weight: 400; }

/* ── Stat grid ───────────────────────────────────────────────────────────── */

.stat-grid { display: grid; grid-template-columns: repeat(4, 1fr); gap: 4px; }
.sg-cell {
  display: flex; flex-direction: column; align-items: flex-start;
  padding: 4px 6px; border-radius: 6px; background: var(--bg-soft);
  cursor: help;
}
.sg-label { font-size: 10px; font-weight: 700; letter-spacing: 0.4px; color: var(--muted); }
.sg-value { font-size: 17px; font-weight: 700; font-variant-numeric: tabular-nums; }
.sg-value i { font-style: normal; font-size: 11px; color: var(--muted); margin-left: 1px; }
.sg-n { font-size: 10px; color: var(--dim); font-family: ui-monospace, Consolas, monospace; }
.sg-cell.thin .sg-value { color: var(--dim); font-weight: 400; }
.sg-cell.empty .sg-value { color: #3a4252; }
/* Outside the normal range: gold above, blue below; a frame when sure. */
.sg-cell.mk-high .sg-value { color: #fbbf24; }
.sg-cell.mk-low .sg-value { color: #60a5fa; }
.sg-cell.mk-high.mk-notable { box-shadow: inset 0 0 0 1px rgba(251, 191, 36, 0.6); }
.sg-cell.mk-low.mk-notable { box-shadow: inset 0 0 0 1px rgba(96, 165, 250, 0.6); }
.sg-cell.mk-tendency .sg-value { opacity: 0.8; }

/* ── Stand-out numbers ───────────────────────────────────────────────────── */

.rd-head {
  margin: 10px 0 4px; font-size: 10px; font-weight: 700; color: var(--muted);
  text-transform: uppercase; letter-spacing: 0.5px;
}
.rd-head small { text-transform: none; letter-spacing: 0; font-weight: 400; color: var(--dim); margin-left: 4px; }
.rd { display: flex; gap: 6px; padding: 4px 0; border-bottom: 1px solid var(--line-soft); }
.rd:last-child { border-bottom: none; }
.rd-mark { flex: none; width: 12px; color: #fbbf24; font-size: 11px; line-height: 17px; }
.rd-tendency .rd-mark { color: #a78b4f; }
.rd-low .rd-mark { color: #60a5fa; }
.rd-low.rd-tendency .rd-mark { color: #5577a0; }
.rd-main { min-width: 0; }
.rd-title { font-weight: 600; }
.rd-tendency .rd-title { color: #cbd5e1; font-weight: 500; }
.rd-val { font-size: 11px; color: var(--muted); font-variant-numeric: tabular-nums; }
.rd-adv { font-size: 12px; color: #fde68a; }
/* Likely ranges. */
.rg { display: grid; grid-template-columns: 86px 40px 1fr; gap: 6px; padding: 3px 0; border-bottom: 1px solid var(--line-soft); align-items: baseline; }
.rg-k { font-size: 11px; color: var(--muted); }
.rg-p { font-weight: 700; font-variant-numeric: tabular-nums; color: #ddd6fe; }
.rg-t { font-size: 11px; color: #c4b5fd; overflow-wrap: anywhere; }
.rg-t small { color: #94a3b8; }
.rd-tendency .rd-adv { color: #b8b09a; }

/* ── Split tables (shared with the player database's look) ───────────────── */

.ring-chip {
  background: #1f2937; color: #9ca3af; border: 1px solid #374151; border-radius: 10px;
  padding: 1px 8px; font-size: 10px;
}
.ring-chip small { color: #6b7280; margin-left: 2px; }
.ring-chip[data-on] { background: #1e3a5f; color: #93c5fd; border-color: #2563eb; }
.ring-chip[data-on] small { color: #93c5fd; }

.pos-table { width: 100%; border-collapse: collapse; margin-top: 8px; font-size: 11px; }
.pos-table caption {
  text-align: left; color: #6b7280; font-size: 10px; font-weight: 700;
  text-transform: uppercase; letter-spacing: 0.5px; padding-bottom: 2px;
}
.pos-table th, .pos-table td {
  padding: 2px 4px; text-align: right; white-space: nowrap; border-bottom: 1px solid #1f2937;
}
.pos-table thead th { color: #6b7280; font-size: 10px; font-weight: 600; }
.pos-table tbody th, .pos-table tfoot th { text-align: left; color: #e5e7eb; font-weight: 600; }
.pos-table tfoot th, .pos-table tfoot td { border-top: 1px solid #374151; border-bottom: none; }
.pos-table td.num { color: #d1d5db; font-family: ui-monospace, Consolas, monospace; }
.pos-table td.rate b { color: #e5e7eb; font-weight: 600; }
.pos-table td.rate small { color: #6b7280; font-size: 10px; font-family: ui-monospace, Consolas, monospace; }
.pos-table td.rate.thin b { color: #6b7280; font-weight: 400; }
.pos-table td.none { color: #374151; }
.pos-table tr.grp th { color: #93c5fd; }
.pos-table tr.sub th { color: #9ca3af; font-weight: 400; padding-left: 12px; }
.pos-table td.cards { font-family: ui-monospace, Consolas, monospace; }
.pos-table td.cards .red { color: #f87171; }
.pos-table td.win { color: #4ade80; }
.pos-table td.loss { color: #f87171; }
.pos-legend { margin-top: 8px; font-size: 10px; line-height: 1.5; color: #5b6575; }

/* ── Pinned chips: equity, nuts, AFK / alert ─────────────────────────────── */

.pin-layer { position: absolute; inset: 0; pointer-events: none; }
.pin-chip {
  position: absolute; top: 0; left: 0;
  display: flex; align-items: center; gap: 5px;
  padding: 3px 11px;
  background: rgba(17, 24, 39, 0.92);
  border: 1px solid var(--line);
  border-radius: 10px;
  font-size: 16px; line-height: 24px; white-space: nowrap;
  box-shadow: 0 1px 6px rgba(0, 0, 0, 0.55);
  cursor: grab; user-select: none; touch-action: none;
  pointer-events: auto;
}
.pin-chip.dragging { cursor: grabbing; opacity: 0.85; }
.pin-chip i { font-style: normal; color: var(--dim); }
.pin-chip small { color: var(--muted); font-size: 13px; }

.eq-v { font-size: 19px; font-variant-numeric: tabular-nums; }
.eq-v.good { color: #4ade80; }
.eq-v.even { color: #fbbf24; }
.eq-v.bad  { color: #f87171; }
.eq-need, .eq-spr { color: #cbd5e1; font-size: 14px; font-variant-numeric: tabular-nums; }

.nuts-k { font-size: 12px; font-weight: 700; letter-spacing: 0.5px; text-transform: uppercase; color: var(--muted); }
.nuts-chip b { font-weight: 600; }
.nuts-chip.held { border-color: #4ade80; box-shadow: 0 0 0 1px #4ade80, 0 1px 6px rgba(0, 0, 0, 0.55); }
.nuts-you { color: #4ade80; }
.nuts-hero { color: var(--muted); }

.hero-tools { gap: 4px; padding: 2px 4px 2px 2px; cursor: default; }
.ht-grip { color: var(--dim); padding: 0 4px; cursor: grab; font-size: 16px; }
.hero-tools button {
  padding: 2px 10px; border-radius: 8px; font-size: 14px; font-weight: 700;
  border: 1px solid #374151; background: #1f2937; color: #9ca3af;
}
.hero-tools button:hover { border-color: var(--line); color: var(--text); }
.ht-afk.on { background: #7c2d12; border-color: #ea580c; color: #fed7aa; }
.ht-bell { font-size: 15px; padding: 2px 7px; filter: grayscale(1); opacity: 0.7; }
.ht-bell.on { filter: none; opacity: 1; border-color: #ca8a04; background: rgba(202, 138, 4, 0.18); }

.toast {
  position: absolute; top: 14%; left: 50%; transform: translateX(-50%);
  padding: 8px 16px; border-radius: 10px;
  background: rgba(20, 30, 20, 0.96); border: 1px solid #4ade80; color: var(--text);
  font-size: 15px; box-shadow: 0 6px 24px rgba(0, 0, 0, 0.6);
  pointer-events: none;
}
.toast b { color: #4ade80; margin-right: 6px; }
.toast .t-afk { color: #fdba74; }

/* ── AI window ───────────────────────────────────────────────────────────── */

.ai-bar { display: flex; align-items: center; gap: 6px; margin-bottom: 8px; }
.ai-bar button {
  padding: 3px 10px; border-radius: 6px; font-size: 12px; font-weight: 600;
  background: #1f2937; border: 1px solid #374151; color: #cbd5e1;
}
.ai-bar button:hover:not(:disabled) { border-color: var(--line); color: var(--text); }
.ai-bar button:disabled { opacity: 0.6; cursor: default; }
.ai-analyze { background: rgba(37, 99, 235, 0.25) !important; border-color: rgba(96, 165, 250, 0.5) !important; color: #bfdbfe !important; }
.ai-auto.on { background: rgba(22, 163, 74, 0.2); border-color: #16a34a; color: #86efac; }
.ai-status { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; color: var(--muted); font-size: 11px; }
.ai-status.error { color: #f87171; }
.ai-out { white-space: pre-wrap; word-wrap: break-word; font-size: 13px; line-height: 1.45; }
.ai-out b { color: #f3f4f6; }
.ai-action {
  display: block; margin: 4px 0; padding: 4px 8px; border-radius: 6px;
  background: rgba(22, 163, 74, 0.15); border: 1px solid rgba(74, 222, 128, 0.5);
  color: #bbf7d0; font-weight: 700;
}
.cw.busy .cw-title::after { content: ' ●'; color: #60a5fa; }
`;
const VERDICT_MARGIN = 0.05;
const pct$3 = (x) => `${Math.round(x * 100)}%`;
function judgedEquity(d) {
  return d.vsRange ? d.vsRange.equity : d.equity;
}
function basisText(d) {
  if (d.vsRange) return `against ${d.vsRange.name}'s likely ${d.vsRange.kind.toLowerCase()} range (${d.vsRange.text})`;
  if (d.street === "preflop") return "against a random hand";
  return `against ${d.opponents} random hand${d.opponents === 1 ? "" : "s"}`;
}
function judgeDecision(d) {
  if (!d.action) return void 0;
  const eq = judgedEquity(d);
  const basis = basisText(d);
  if (d.street === "preflop" && d.toCall > 0 && !d.vsRange && (d.action === "call" || d.action === "fold")) {
    return {
      kind: "info",
      text: `${d.action === "call" ? "Called" : "Folded"} with ${pct$3(eq)} against a random hand; not judged, because before the flop only a raiser's range says what that is worth.`
    };
  }
  if (d.toCall > 0) {
    const needed = d.toCall / (d.potTotal + d.toCall);
    const evCall = eq * (d.potTotal + d.toCall) - d.toCall;
    if (d.action === "call") {
      if (eq < needed - VERDICT_MARGIN) {
        return { kind: "loose-call", text: `Called with ${pct$3(eq)} ${basis}; the price needed ${pct$3(needed)}.`, evLoss: -evCall };
      }
      if (eq < needed) return { kind: "close", text: `Called with ${pct$3(eq)}, just under the ${pct$3(needed)} the price needed.`, evLoss: -evCall };
      return { kind: "good", text: `Called with ${pct$3(eq)} ${basis}; the price needed ${pct$3(needed)}.` };
    }
    if (d.action === "fold") {
      if (eq > needed + VERDICT_MARGIN) {
        return { kind: "tight-fold", text: `Folded ${pct$3(eq)} ${basis}; a call needed only ${pct$3(needed)}.`, evLoss: evCall };
      }
      if (eq > needed) return { kind: "close", text: `Folded ${pct$3(eq)}, a little over the ${pct$3(needed)} a call needed.`, evLoss: evCall };
      return { kind: "good", text: `Folded ${pct$3(eq)} ${basis}; a call needed ${pct$3(needed)}.` };
    }
    return {
      kind: "info",
      text: eq >= needed ? `Raised with ${pct$3(eq)} ${basis}; a call alone needed ${pct$3(needed)}.` : `Raised with ${pct$3(eq)} ${basis}, less than the ${pct$3(needed)} a call needed: a bluff that needs folds.`
    };
  }
  if (d.action === "fold") {
    return { kind: "tight-fold", text: `Folded when checking was free, giving up ${pct$3(eq)} of the pot.`, evLoss: eq * d.potTotal };
  }
  if (d.action === "check") {
    return { kind: "info", text: eq >= 0.7 ? `Checked ${pct$3(eq)} ${basis}: strong enough to bet for value, unless trapping.` : `Checked with ${pct$3(eq)} ${basis}.` };
  }
  const what = eq >= 0.6 ? "for value" : eq >= 0.4 ? "thin" : "as a bluff";
  return { kind: "info", text: `Bet ${what} with ${pct$3(eq)} ${basis}.` };
}
function rejudged(rec) {
  if (!rec.decisions.length) return rec;
  return {
    ...rec,
    decisions: rec.decisions.map((d) => {
      const { verdict: _old, ...rest } = d;
      const verdict = judgeDecision(rest);
      return verdict ? { ...rest, verdict } : rest;
    })
  };
}
const isQuestionable = (d) => d.verdict?.kind === "loose-call" || d.verdict?.kind === "tight-fold";
function evLossOf(rec) {
  return rec.decisions.filter(isQuestionable).reduce((s, d) => s + Math.max(0, d.verdict?.evLoss ?? 0), 0);
}
function heroResult(rec) {
  if (!rec.heroId) return "out";
  const folded = rec.actions.some((a) => a.p === rec.heroId && a.t === "fold");
  const net = rec.heroNet;
  if (net === void 0) return folded ? "folded" : "even";
  if (net > 0) return "won";
  if (folded && net <= 0) return net < 0 ? "lost" : "folded";
  return net < 0 ? "lost" : "even";
}
function heroVpip(rec) {
  return rec.actions.some((a) => a.p === rec.heroId && a.st === "preflop" && (a.t === "call" || a.t === "raise" || a.t === "bet" || a.t === "allin"));
}
function speedOf(doublingMin) {
  if (doublingMin <= 8) return "hyper";
  if (doublingMin <= 16) return "turbo";
  if (doublingMin <= 35) return "regular";
  return "slow";
}
const SPEED_TEXT = {
  hyper: "Hyper: the blinds double every few minutes; there is no time to wait for hands.",
  turbo: "Turbo: the blinds double in about a quarter of an hour; chips won early matter.",
  regular: "Regular: room to play post-flop for a while.",
  slow: "Slow: deep for a long time."
};
const DEFAULT_TABLE = 9;
function orbitCost(sb, bb2, ante = 0, players = DEFAULT_TABLE) {
  return sb + bb2 + ante * players;
}
function doublingMinutes(levels) {
  const pts = [];
  let t = 0;
  for (const l of levels) {
    if (l.bb <= 0) break;
    pts.push([t, Math.log2(l.bb)]);
    if (l.minutes == null || pts.length >= 10) break;
    t += l.minutes;
  }
  if (pts.length < 2) return null;
  const n2 = pts.length;
  const mx = pts.reduce((s, p) => s + p[0], 0) / n2;
  const my = pts.reduce((s, p) => s + p[1], 0) / n2;
  let num = 0, den = 0;
  for (const [x, y] of pts) {
    num += (x - mx) * (y - my);
    den += (x - mx) ** 2;
  }
  if (den === 0 || num <= 0) return null;
  return den / num;
}
function structurePressure(startingStack, levels, players = DEFAULT_TABLE) {
  if (!levels.length || startingStack <= 0 || levels[0].bb <= 0) return null;
  const depth = [];
  let t = 0;
  levels.forEach((l, i) => {
    depth.push({
      level: i + 1,
      startMin: t,
      sb: l.sb,
      bb: l.bb,
      ante: l.ante,
      minutes: l.minutes,
      bbDepth: startingStack / l.bb,
      m: startingStack / orbitCost(l.sb, l.bb, l.ante ?? 0, players)
    });
    t = t === null || l.minutes == null ? null : t + l.minutes;
  });
  const doubling = doublingMinutes(levels);
  const first = (limit) => {
    const d = depth.find((x) => x.bbDepth <= limit);
    return d ? { level: d.level, startMin: d.startMin } : null;
  };
  return {
    startingStack,
    startBB: startingStack / levels[0].bb,
    doublingMin: doubling,
    speed: doubling == null ? null : speedOf(doubling),
    at20bb: first(20),
    at10bb: first(10),
    levels: depth
  };
}
function zoneOf(m) {
  if (m >= 20) return "green";
  if (m >= 10) return "yellow";
  if (m >= 6) return "orange";
  if (m >= 1) return "red";
  return "dead";
}
const ZONE_TEXT = {
  green: "deep enough to play every kind of hand",
  yellow: "speculative hands lose value; raise rather than limp",
  orange: "a push or fold player soon; first in, raise to win the blinds",
  red: "push or fold: one double-up decides",
  dead: "all in with any two that play, before the blinds take the rest"
};
function spotPressure(stack, sb, bb2, ante, players, timing) {
  if (bb2 <= 0 || stack <= 0) return null;
  const m = stack / orbitCost(sb, bb2, ante, Math.max(2, players));
  const out = { bbDepth: stack / bb2, m, zone: zoneOf(m) };
  if (timing && timing.level >= 1) {
    out.level = timing.level;
    const cur = timing.levels[timing.level - 1];
    const next = timing.levels[timing.level];
    if (next) {
      out.bbDepthNext = stack / next.bb;
      out.mNext = stack / orbitCost(next.sb, next.bb, next.ante ?? 0, Math.max(2, players));
    }
    if (cur?.minutes != null && timing.levelStart != null) {
      out.nextInMin = Math.max(0, (timing.levelStart + cur.minutes * 6e4 - timing.at) / 6e4);
    }
  }
  return out;
}
function levelOf(levels, sb, bb2) {
  const exact = levels.findIndex((l) => l.bb === bb2 && l.sb === sb);
  if (exact >= 0) return exact + 1;
  const byBig = levels.findIndex((l) => l.bb === bb2);
  return byBig >= 0 ? byBig + 1 : 0;
}
function levelStartAt(t, level, earliestSeen) {
  const start = t?.startedAt;
  if (t && start) {
    let ms = start;
    for (let i = 0; i < level - 1; i++) {
      const min = t.levels[i]?.minutes;
      if (min == null) return earliestSeen;
      ms += min * 6e4;
    }
    return ms;
  }
  return earliestSeen;
}
function inferredLevels(table2) {
  const seen = table2.levels;
  if (seen.length < 2) return null;
  return seen.map((l, i) => ({
    sb: l.sb,
    bb: l.bb,
    minutes: i + 1 < seen.length ? Math.max(1, Math.round((seen[i + 1].first - l.first) / 6e4)) : null
  }));
}
function minutesText(min) {
  if (min == null || !Number.isFinite(min)) return "—";
  if (min < 60) return `${Math.round(min)} min`;
  const h = Math.floor(min / 60);
  return `${h} h ${String(Math.round(min - h * 60)).padStart(2, "0")}`;
}
function heroStack(rec) {
  return rec.players.find((p) => p.id === rec.heroId)?.stack;
}
function levelSummaries(heroHands, levels) {
  const byKey = /* @__PURE__ */ new Map();
  const sorted = [...heroHands].filter((h) => h.heroId).sort((a, b) => a.startedAt - b.startedAt);
  for (const h of sorted) {
    const level = levels ? levelOf(levels, h.sb, h.bb) : 0;
    const key = level ? `L${level}` : `${h.sb}/${h.bb}`;
    let s = byKey.get(key);
    if (!s) {
      s = { level, sb: h.sb, bb: h.bb, hands: 0, played: 0, net: 0, questionable: 0, evLoss: 0, first: h.startedAt, last: h.startedAt };
      const st = heroStack(h);
      if (st !== void 0) s.startStack = st;
      byKey.set(key, s);
    }
    s.hands++;
    if (heroVpip(h)) s.played++;
    s.net += h.heroNet ?? 0;
    s.questionable += h.decisions.filter(isQuestionable).length;
    s.evLoss += evLossOf(h);
    s.last = h.startedAt;
  }
  return [...byKey.values()].sort((a, b) => a.level && b.level ? a.level - b.level : a.first - b.first);
}
function handsTotals(list) {
  const t = { hands: list.length, heroHands: 0, won: 0, lost: 0, net: 0, netBB: 0, decisions: 0, questionable: 0, evLoss: 0, evLossBB: 0 };
  for (const h of list) {
    if (!h.heroId) continue;
    t.heroHands++;
    const r = heroResult(h);
    if (r === "won") t.won++;
    if (r === "lost") t.lost++;
    const net = h.heroNet ?? 0;
    t.net += net;
    if (h.bb > 0) t.netBB += net / h.bb;
    t.decisions += h.decisions.length;
    t.questionable += h.decisions.filter(isQuestionable).length;
    const loss = evLossOf(h);
    t.evLoss += loss;
    if (h.bb > 0) t.evLossBB += loss / h.bb;
  }
  return t;
}
const MAX_DECISIONS = 12;
const MAX_LOSSES = 6;
const SYSTEM = `You are a poker coach reviewing one player's own hands from PokerNow (No-Limit Hold'em).
Each decision below was judged by the extension by pot odds alone: the player's equity against the price of a call. Equity is against a random hand before the flop, against random hands after it, or against the opponent's likely range when one was known. That is rough: random hands overstate the value of marginal hands against real ranges, and implied odds, position and fold equity are not in it. Weigh it accordingly.
Give 3 to 5 learning points, most costly first. For each: a short bold title, one or two sentences on what the hands show (cite them as #number), and one sentence on what to do instead. Look for patterns across hands rather than retelling single hands. If the sample is too small to say anything, say so in one line.
No preamble, no closing summary. Plain markdown, English.`;
const pct$2 = (x) => `${Math.round(x * 100)}%`;
const cards = (c) => c?.length ? c.map((x) => x.rank + x.suit).join(" ") : "-";
const inBB = (chips, bb2) => bb2 > 0 ? `${(chips / bb2).toFixed(1)} BB` : `${chips}`;
function seatOf(h) {
  return h.players.find((p) => p.id === h.heroId)?.pos ?? "?";
}
function decisionLine(d, h) {
  const bb2 = d.bb || h.bb;
  const eq = judgedEquity(d);
  const basis = d.vsRange ? `vs ${d.vsRange.name}'s likely ${d.vsRange.kind.toLowerCase()} range (${d.vsRange.text})` : d.street === "preflop" ? "vs a random hand" : `vs ${d.opponents} random hand${d.opponents === 1 ? "" : "s"}`;
  const price = d.toCall > 0 ? `${inBB(d.toCall, bb2)} to call into ${inBB(d.potTotal, bb2)} (needs ${pct$2(d.toCall / (d.potTotal + d.toCall))})` : `pot ${inBB(d.potTotal, bb2)}, nothing to call`;
  const did = d.action ? `${d.action}${d.amount ? ` ${inBB(d.amount, bb2)}` : ""}` : "unknown";
  const reads = d.reads.slice(0, 2).map((r) => `${r.name}${r.type ? ` (${r.type})` : ""} ${Math.round(r.vpip * 100)}/${Math.round(r.pfr * 100)} over ${r.n} hands${r.read ? `, ${r.read}` : ""}`);
  return `#${h.handNumber} ${seatOf(h)} ${d.cards}, ${d.street}, board ${cards(d.board)}: ${price}; equity ${pct$2(eq)} ${basis}; stack ${inBB(d.stack, bb2)}; you ${did}. Judged: ${d.verdict?.text ?? d.verdict?.kind ?? "-"}` + (reads.length ? ` Opponents: ${reads.join("; ")}.` : "");
}
function actionsLine(h) {
  const name = (id) => id === h.heroId ? "you" : h.players.find((p) => p.id === id)?.name ?? id;
  const streets = [];
  for (const st of ["preflop", "flop", "turn", "river"]) {
    const acts = h.actions.filter((a) => a.st === st && a.t !== "post");
    if (!acts.length) continue;
    const board = st === "flop" ? cards(h.board.slice(0, 3)) : st === "turn" ? cards(h.board.slice(3, 4)) : st === "river" ? cards(h.board.slice(4, 5)) : "";
    streets.push(`${st}${board ? ` [${board}]` : ""}: ${acts.map((a) => `${name(a.p)} ${a.t}${a.a ? ` ${inBB(a.a, h.bb)}` : ""}${a.ai ? " (all in)" : ""}`).join(", ")}`);
  }
  const shown = h.players.filter((p) => p.shown?.length && p.id !== h.heroId).map((p) => `${p.name} showed ${cards(p.shown)}`);
  return streets.join(" | ") + (shown.length ? ` | ${shown.join(", ")}` : "");
}
function buildReviewPrompt(all, ctx = {}) {
  const mine = all.filter((h) => h.heroId);
  const t = handsTotals(mine);
  const lines = [
    `Hands dealt to the player: ${mine.length}, played (put chips in voluntarily before the flop): ${mine.filter(heroVpip).length}. Result ${t.netBB >= 0 ? "+" : ""}${t.netBB.toFixed(1)} BB. Decisions recorded: ${t.decisions}, flagged as questionable: ${t.questionable}, chips given up by the odds: ${t.evLossBB.toFixed(1)} BB.`
  ];
  if (ctx.tournament) lines.push(`Tournament: ${ctx.tournament}`);
  const flagged = mine.flatMap((h) => h.decisions.filter(isQuestionable).map((d) => ({ h, d }))).sort((a, b) => (b.d.verdict?.evLoss ?? 0) / (b.d.bb || b.h.bb || 1) - (a.d.verdict?.evLoss ?? 0) / (a.d.bb || a.h.bb || 1)).slice(0, MAX_DECISIONS);
  const shown = new Set(flagged.map((x) => x.h.key));
  if (flagged.length) {
    lines.push("", "Questionable decisions, most chips given up first:", ...flagged.map((x) => `- ${decisionLine(x.d, x.h)}`));
  }
  const losses = mine.filter((h) => heroResult(h) === "lost" && h.heroNet !== void 0 && h.bb > 0 && !shown.has(h.key)).sort((a, b) => a.heroNet / a.bb - b.heroNet / b.bb).slice(0, MAX_LOSSES);
  for (const h of losses) shown.add(h.key);
  if (losses.length) {
    lines.push("", "Biggest losses not listed above:", ...losses.map((h) => `- #${h.handNumber} ${seatOf(h)} ${cards(h.heroCards)}, blinds ${h.sb}/${h.bb}, lost ${inBB(-h.heroNet, h.bb)}${evLossOf(h) > 0 ? "" : " (no decision flagged)"}. ${actionsLine(h)}`));
  }
  if (!flagged.length && !losses.length) lines.push("", "No decision was flagged and no hand was lost.");
  const user = lines.join("\n");
  return { system: SYSTEM, user, handsShown: shown.size, estTokens: Math.round((SYSTEM.length + user.length) / 4) };
}
let port = null;
async function openReview(el, hands2, ctx, label) {
  stop();
  const p = buildReviewPrompt(hands2, ctx);
  const settings = await getSettings();
  const keyProblem = apiKeyProblem(sanitizeApiKey(settings.apiKey));
  const model = AVAILABLE_MODELS.find((m) => m.id === settings.model)?.label ?? settings.model;
  el.hidden = false;
  el.innerHTML = `<div class="rv-head"><b>AI review</b> · ${esc(label)}<button class="rv-close" title="Close">✕</button></div>
    <p class="small">${p.handsShown ? `${p.handsShown} hands written out (the questionable decisions and biggest losses) plus the totals` : "Only the totals: no decision was flagged and no hand lost"}.
      About <b>${p.estTokens.toLocaleString("en")}</b> tokens in, plus thinking and the answer, with ${esc(model)}.</p>
    ${keyProblem ? `<p class="small neg">${esc(keyProblem)}</p>` : ""}
    <div class="row"><button class="rv-go"${keyProblem ? " disabled" : ""}>Ask the AI</button><button class="rv-stop" hidden>Stop</button></div>
    <details class="small"><summary>What is sent</summary><pre class="rv-prompt"></pre></details>
    <div class="rv-out"></div><p class="rv-status small muted"></p>`;
  el.querySelector(".rv-prompt").textContent = `${p.system}

${p.user}`;
  el.querySelector(".rv-close").addEventListener("click", () => {
    stop();
    el.hidden = true;
    el.innerHTML = "";
  });
  el.querySelector(".rv-stop").addEventListener("click", () => {
    stop();
    status$1(el, "Stopped.");
    busy$2(el, false);
  });
  el.querySelector(".rv-go").addEventListener("click", () => ask(el, { system: p.system, user: p.user }));
}
function ask(el, req) {
  stop();
  const out = el.querySelector(".rv-out");
  let text = "";
  out.innerHTML = "";
  busy$2(el, true);
  status$1(el, "Thinking… a review can take a minute.");
  const p = chrome.runtime.connect({ name: "review" });
  port = p;
  p.onMessage.addListener((e) => {
    if ("chunk" in e) {
      text += e.chunk;
      out.innerHTML = paint$1(text);
      status$1(el, "Writing…");
    } else if ("status" in e) {
      status$1(el, e.status);
    } else if ("done" in e) {
      status$1(el, "");
      busy$2(el, false);
      stop();
    } else {
      status$1(el, e.error, true);
      busy$2(el, false);
      stop();
    }
  });
  p.onDisconnect.addListener(() => {
    if (port === p) {
      port = null;
      busy$2(el, false);
    }
  });
  p.postMessage(req);
}
function stop() {
  const p = port;
  port = null;
  p?.disconnect();
}
function paint$1(s) {
  return esc(s).replace(/\*\*([^*\n]+)\*\*/g, "<b>$1</b>");
}
function busy$2(el, on) {
  el.querySelector(".rv-go").hidden = on;
  el.querySelector(".rv-stop").hidden = !on;
}
function status$1(el, text, error = false) {
  const s = el.querySelector(".rv-status");
  s.textContent = text;
  s.classList.toggle("neg", error);
}
let hands = [];
let tables = /* @__PURE__ */ new Map();
let tournaments = /* @__PURE__ */ new Map();
let loadedAt = 0;
async function loadHandData() {
  try {
    const [h0, t0, tr] = await Promise.all([allHands(), allTables(), allTournaments()]);
    const { hands: h, tables: t } = fillDeadSmallBlinds(h0.map(rejudged), t0);
    hands = h.sort((a, b) => b.startedAt - a.startedAt);
    tables = new Map(t.map((x) => [x.gameId, x]));
    tournaments = new Map(tr.map((x) => [x.slug, x]));
  } catch (e) {
    console.warn("[Copilot] Hand database unavailable:", e);
    hands = [];
    tables = /* @__PURE__ */ new Map();
    tournaments = /* @__PURE__ */ new Map();
  }
  loadedAt = Date.now();
}
async function handDataForBackup() {
  await loadHandData();
  return { hands, tables: [...tables.values()], tournaments: [...tournaments.values()] };
}
async function keptHands() {
  if (!loadedAt) await loadHandData();
  return hands;
}
function storedHandCount() {
  return hands.length;
}
function tournamentOf(gameId) {
  const slug = tables.get(gameId)?.tournament;
  return slug ? tournaments.get(slug) ?? null : null;
}
function levelsOf(gameId) {
  const t = tournamentOf(gameId);
  if (t) return t.levels;
  const table2 = tables.get(gameId);
  return table2 ? inferredLevels(table2) : null;
}
function levelFirstSeen(t) {
  const out = /* @__PURE__ */ new Map();
  for (const h of hands) {
    if (tables.get(h.gameId)?.tournament !== t.slug) continue;
    const lvl = levelOf(t.levels, h.sb, h.bb);
    if (!lvl) continue;
    const prev = out.get(lvl);
    if (prev === void 0 || h.startedAt < prev) out.set(lvl, h.startedAt);
  }
  return out;
}
const SUIT = { h: "♥", d: "♦", c: "♣", s: "♠" };
function cardHtml(c) {
  return `<span class="cd s-${c.suit}">${c.rank === "T" ? "10" : c.rank}${SUIT[c.suit]}</span>`;
}
function cardsHtml(cards2) {
  return cards2?.length ? cards2.map(cardHtml).join("") : '<span class="dim">—</span>';
}
const pct$1 = (x) => `${Math.round(x * 100)}%`;
function bb$1(chips, bigBlind, signed = false) {
  if (!bigBlind) return chips.toLocaleString("en");
  const v = chips / bigBlind;
  const txt = Math.abs(v) >= 100 ? Math.round(v).toString() : Math.abs(v) >= 10 ? v.toFixed(0) : v.toFixed(1);
  return `${signed && v > 0 ? "+" : ""}${txt} BB`;
}
function when(t) {
  return new Date(t).toLocaleString([], { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" });
}
function clock(t) {
  return new Date(t).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
}
function shortId(id) {
  return id.length > 10 ? `${id.slice(0, 8)}…` : id;
}
function tableLabel(gameId) {
  const t = tournamentOf(gameId);
  return t ? `${esc(t.name ?? t.slug)} <span class="dim">${esc(shortId(gameId))}</span>` : `<code>${esc(shortId(gameId))}</code>`;
}
function blindsText(sb, bigBlind, ante) {
  return `${sb.toLocaleString("en")}/${bigBlind.toLocaleString("en")}${ante ? ` (${ante.toLocaleString("en")})` : ""}`;
}
const RESULT_TEXT = { won: "won", lost: "lost", folded: "folded", even: "even", out: "—" };
function resultCell(h) {
  const r = heroResult(h);
  if (r === "out") return '<span class="dim">not in</span>';
  const net = h.heroNet;
  const cls = r === "won" ? "pos" : r === "lost" ? "neg" : "dim";
  return `<span class="${cls}">${net !== void 0 && net !== 0 ? bb$1(net, h.bb, true) : RESULT_TEXT[r]}</span>`;
}
const STREET_LETTER = { preflop: "P", flop: "F", turn: "T", river: "R", showdown: "R" };
function decisionDots(h) {
  if (!h.decisions.length) {
    if (h.from) return `<span class="dim small" title="Shared by your crew">crew · ${esc(h.from)}</span>`;
    return h.heroId ? '<span class="dim small">no snapshot</span>' : "";
  }
  return h.decisions.map((d) => `<span class="dv dv-${d.verdict?.kind ?? "info"}" title="${esc(`${d.street}: ${d.verdict?.text ?? actionText(d)}`)}">${STREET_LETTER[d.street]}</span>`).join("");
}
function actionText(d) {
  const verb = { fold: "Folded", check: "Checked", call: "Called", bet: "Bet", raise: "Raised to", allin: "All in", post: "Posted" };
  return d.action ? `${verb[d.action] ?? d.action}${d.amount ? ` ${d.amount.toLocaleString("en")}` : ""}` : "No action seen";
}
const ACTION_VERB = {
  fold: "folds",
  check: "checks",
  call: "calls",
  bet: "bets",
  raise: "raises to",
  post: "posts",
  allin: "goes all in"
};
const verdictLabel = {
  "good": "fine by the odds",
  "close": "close",
  "loose-call": "loose call",
  "tight-fold": "tight fold",
  "info": "note"
};
const hv = {
  player: "",
  table: "",
  tournament: "",
  result: "",
  pos: "",
  heroOnly: false,
  questionable: false,
  limit: 200
};
let handsEl = null;
let openKey = null;
async function renderHandsTab(el, _ctx) {
  if (handsEl !== el) {
    handsEl = el;
    el.innerHTML = `
      <div class="toolbar filters">
        <input type="search" id="h-player" placeholder="Player in the hand" autocomplete="off" />
        <label>Table <select id="h-table"></select></label>
        <label>Tournament <select id="h-tourn"></select></label>
        <label>Your result
          <select id="h-result">
            <option value="">any</option><option value="won">won</option><option value="lost">lost</option>
            <option value="folded">folded</option><option value="out">not in the hand</option>
          </select>
        </label>
        <label>Your seat <select id="h-pos"></select></label>
        <label class="check"><input type="checkbox" id="h-hero" /> hands you played</label>
        <label class="check"><input type="checkbox" id="h-q" /> questionable decisions</label>
      </div>
      <div id="h-summary" class="hand-summary"></div>
      <div id="h-review" class="card review" hidden></div>
      <div class="table-wrap">
        <table class="grid hands-grid">
          <thead><tr>
            <th class="th-name">When</th><th class="th-name">Table</th><th>#</th><th>Blinds</th><th>Seat</th>
            <th class="th-name">Cards</th><th class="th-name">Board</th><th>Pot</th><th>You</th><th class="th-name">Decisions</th>
          </tr></thead>
          <tbody id="h-rows"></tbody>
        </table>
        <p class="empty" id="h-empty" hidden></p>
        <button id="h-more" hidden>Show more</button>
      </div>`;
    wireHandsTab(el);
  }
  if (!loadedAt) await loadHandData();
  fillHandFilters();
  renderHandRows();
}
function wireHandsTab(el) {
  const q = (id) => el.querySelector(`#${id}`);
  q("h-player").addEventListener("input", (e) => {
    hv.player = e.target.value.trim().toLowerCase();
    hv.limit = 200;
    renderHandRows();
  });
  const sel = (id, key) => q(id).addEventListener("change", (e) => {
    hv[key] = e.target.value;
    hv.limit = 200;
    renderHandRows();
  });
  sel("h-table", "table");
  sel("h-tourn", "tournament");
  sel("h-result", "result");
  sel("h-pos", "pos");
  q("h-hero").addEventListener("change", (e) => {
    hv.heroOnly = e.target.checked;
    renderHandRows();
  });
  q("h-q").addEventListener("change", (e) => {
    hv.questionable = e.target.checked;
    renderHandRows();
  });
  q("h-more").addEventListener("click", () => {
    hv.limit += 300;
    renderHandRows();
  });
  q("h-summary").addEventListener("click", (e) => {
    if (e.target.closest("#h-ai")) void openReview(q("h-review"), filteredHands(), reviewContext(), reviewLabel());
  });
  q("h-rows").addEventListener("click", (e) => {
    const key = e.target.closest("tr[data-key]")?.dataset.key;
    if (key) openHand(key);
  });
}
function fillHandFilters() {
  if (!handsEl) return;
  const opt = (v, label, cur) => `<option value="${esc(v)}"${v === cur ? " selected" : ""}>${label}</option>`;
  const counts = /* @__PURE__ */ new Map();
  for (const h of hands) counts.set(h.gameId, (counts.get(h.gameId) ?? 0) + 1);
  const games = [...counts.keys()].sort((a, b) => (tables.get(b)?.lastSeen ?? 0) - (tables.get(a)?.lastSeen ?? 0));
  handsEl.querySelector("#h-table").innerHTML = opt("", "all", hv.table) + games.map((g) => opt(g, `${esc(tournamentOf(g)?.name ?? shortId(g))} · ${counts.get(g)}`, hv.table)).join("");
  const ts = [...tournaments.values()].sort((a, b) => b.fetchedAt - a.fetchedAt);
  handsEl.querySelector("#h-tourn").innerHTML = opt("", "any", hv.tournament) + opt("__cash", "none (cash)", hv.tournament) + ts.map((t) => opt(t.slug, esc(t.name ?? t.slug), hv.tournament)).join("");
  const seats = /* @__PURE__ */ new Set();
  for (const h of hands) {
    const p = h.players.find((x) => x.id === h.heroId)?.pos;
    if (p) seats.add(p);
  }
  const order = ["UTG", "UTG+1", "UTG+2", "MP", "MP+1", "LJ", "HJ", "CO", "BTN", "SB", "BB"];
  handsEl.querySelector("#h-pos").innerHTML = opt("", "any", hv.pos) + [...seats].sort((a, b) => order.indexOf(a) - order.indexOf(b)).map((p) => opt(p, p, hv.pos)).join("");
}
function filteredHands() {
  return hands.filter((h) => {
    if (hv.table && h.gameId !== hv.table) return false;
    if (hv.tournament) {
      const slug = tables.get(h.gameId)?.tournament;
      if (hv.tournament === "__cash" ? Boolean(slug) : slug !== hv.tournament) return false;
    }
    if (hv.heroOnly && !h.heroId) return false;
    if (hv.result && heroResult(h) !== hv.result) return false;
    if (hv.pos && h.players.find((p) => p.id === h.heroId)?.pos !== hv.pos) return false;
    if (hv.questionable && !h.decisions.some(isQuestionable)) return false;
    if (hv.player && !h.players.some((p) => p.name.toLowerCase().includes(hv.player) || p.id.toLowerCase() === hv.player)) return false;
    return true;
  });
}
function renderHandRows() {
  if (!handsEl) return;
  const list = filteredHands();
  const t = handsTotals(list);
  const summary = handsEl.querySelector("#h-summary");
  summary.innerHTML = hands.length === 0 ? "" : `<b>${list.length.toLocaleString("en")}</b> of ${hands.length.toLocaleString("en")} hands` + (t.heroHands ? ` · you played <b>${t.heroHands}</b>: <span class="${t.netBB >= 0 ? "pos" : "neg"}">${t.netBB >= 0 ? "+" : ""}${t.netBB.toFixed(1)} BB</span> · ${t.decisions} decisions kept, <span class="${t.questionable ? "warn" : "dim"}">${t.questionable} questionable</span>` + (t.evLossBB > 0.05 ? `, <span class="neg">${t.evLossBB.toFixed(1)} BB</span> given up by the odds` : "") + ' <button id="h-ai" class="small-btn" title="Ask the AI what these hands teach: your questionable decisions and biggest losses">🤖 AI review</button>' : "");
  const rows2 = list.slice(0, hv.limit).map((h) => {
    const me = h.players.find((p) => p.id === h.heroId);
    const lvl = levelsOf(h.gameId);
    const level = lvl ? levelOf(lvl, h.sb, h.bb) : 0;
    return `<tr data-key="${esc(h.key)}"${openKey === h.key ? ' class="sel"' : ""}><td class="nowrap">${when(h.startedAt)}${h.timeFromLog ? "" : '<span class="dim" title="Time the hand was read, not played">*</span>'}</td><td>${tableLabel(h.gameId)}</td><td class="td-num">${h.handNumber}</td><td class="td-num">${blindsText(h.sb, h.bb)}${level ? ` <small>L${level}</small>` : ""}</td><td class="td-num">${esc(me?.pos ?? "")}</td><td class="nowrap">${h.heroCards ? cardsHtml(h.heroCards) : '<span class="dim">—</span>'}</td><td class="nowrap">${cardsHtml(h.board)}</td><td class="td-num">${bb$1(h.pot, h.bb)}</td><td class="td-num">${resultCell(h)}</td><td class="nowrap">${decisionDots(h)}</td></tr>`;
  }).join("");
  handsEl.querySelector("#h-rows").innerHTML = rows2;
  const empty = handsEl.querySelector("#h-empty");
  empty.hidden = list.length > 0;
  empty.textContent = hands.length === 0 ? "No hands kept yet. Every hand read at a PokerNow table from now on lands here, with what you knew at each of your decisions." : "No hand matches these filters.";
  handsEl.querySelector("#h-more").hidden = list.length <= hv.limit;
}
function reviewLabel() {
  const parts = [
    hv.tournament === "__cash" ? "cash tables" : hv.tournament ? tournaments.get(hv.tournament)?.name ?? hv.tournament : "",
    hv.table ? `table ${shortId(hv.table)}` : "",
    hv.pos ? `from ${hv.pos}` : "",
    hv.result ? `hands ${hv.result}` : "",
    hv.player ? `with "${hv.player}"` : ""
  ].filter(Boolean);
  return parts.length ? parts.join(", ") : "all kept hands";
}
function reviewContext() {
  const slugs = new Set(filteredHands().filter((h) => h.heroId).map((h) => tables.get(h.gameId)?.tournament ?? ""));
  const t = slugs.size === 1 ? tournaments.get([...slugs][0]) : void 0;
  if (!t) return {};
  const sp = structurePressure(t.startingStack, t.levels, t.maxPerTable ?? 9);
  return {
    tournament: [
      t.name ?? t.slug,
      sp ? `starts ${Math.round(sp.startBB)} BB deep` : "",
      sp?.doublingMin ? `the big blind doubles every ${minutesText(sp.doublingMin)}${sp.speed ? ` (${sp.speed})` : ""}` : ""
    ].filter(Boolean).join(", ")
  };
}
function handDrawer() {
  let d = document.getElementById("hand-drawer");
  if (d) return d;
  d = document.createElement("aside");
  d.id = "hand-drawer";
  d.className = "drawer hand-drawer";
  d.hidden = true;
  d.innerHTML = `<div class="drawer-head"><div><h2 id="hd-title"></h2><div id="hd-sub" class="muted small"></div></div>
    <button class="icon" id="hd-close" title="Close">×</button></div><div class="drawer-body" id="hd-body"></div>`;
  document.body.appendChild(d);
  d.querySelector("#hd-close").addEventListener("click", closeHandDrawer);
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && openKey) closeHandDrawer();
  });
  return d;
}
function closeHandDrawer() {
  openKey = null;
  const d = document.getElementById("hand-drawer");
  if (d) d.hidden = true;
  document.body.classList.remove("with-drawer");
  handsEl?.querySelectorAll("tr.sel").forEach((tr) => tr.classList.remove("sel"));
}
function openHand(key) {
  const h = hands.find((x) => x.key === key);
  if (!h) return;
  openKey = key;
  handsEl?.querySelectorAll("tr[data-key]").forEach((tr) => tr.classList.toggle("sel", tr.dataset.key === key));
  const d = handDrawer();
  d.hidden = false;
  document.body.classList.add("with-drawer");
  d.querySelector("#hd-title").innerHTML = `Hand #${h.handNumber} · ${tableLabel(h.gameId)}`;
  d.querySelector("#hd-sub").textContent = `${when(h.startedAt)}${h.endedAt ? `–${clock(h.endedAt)}` : ""} · blinds ${blindsText(h.sb, h.bb, h.ante)}`;
  d.querySelector("#hd-body").innerHTML = renderHand(h);
}
function renderHand(h) {
  const nameOf = (id) => id === h.heroId ? "You" : h.players.find((p) => p.id === id)?.name ?? id;
  const parts = [];
  const t = tournamentOf(h.gameId);
  const levels = levelsOf(h.gameId);
  const level = levels ? levelOf(levels, h.sb, h.bb) : 0;
  const me = h.players.find((p) => p.id === h.heroId);
  if (me && levels && level) {
    const start = levelStartAt(t, level, t ? levelFirstSeen(t).get(level) : tables.get(h.gameId)?.levels.find((l) => l.sb === h.sb && l.bb === h.bb)?.first);
    const sp = spotPressure(me.stack, h.sb, h.bb, h.ante ?? 0, h.players.length, { level, levels, levelStart: start, at: h.startedAt });
    if (sp) {
      parts.push(`<div class="d-block pressure z-${sp.zone}"><div class="d-label">Pressure${t ? ` · ${esc(t.name ?? t.slug)}` : ""}</div>Level ${level}${sp.nextInMin !== void 0 ? `, next in ${minutesText(sp.nextInMin)}` : ""}. You started the hand with <b>${sp.bbDepth.toFixed(0)} BB</b>, M <b>${sp.m.toFixed(1)}</b> (${sp.zone}: ${esc(ZONE_TEXT[sp.zone])})` + (sp.bbDepthNext !== void 0 ? `; after the next level the same stack is ${sp.bbDepthNext.toFixed(0)} BB, M ${sp.mNext?.toFixed(1)}.` : ".") + `</div>`);
    }
  }
  if (h.heroId) {
    const r = heroResult(h);
    const q = h.decisions.filter(isQuestionable);
    const loss = evLossOf(h);
    const res = r === "won" || r === "lost" ? `You ${r} ${bb$1(Math.abs(h.heroNet ?? 0), h.bb)}` : r === "folded" ? "You folded" : "Even";
    let verdict;
    if (!h.decisions.length) verdict = "No decision snapshot for this hand (read after it was played, or you were not at the table).";
    else if (!q.length) verdict = r === "lost" ? "Lost, but the decisions held up by the odds: the result, not the play." : "The decisions held up by the odds.";
    else verdict = `${q.length} questionable decision${q.length > 1 ? "s" : ""}, ${bb$1(loss, h.bb)} given up by the odds` + (r === "won" ? ": it won this time, the decision was still off." : ".");
    parts.push(`<div class="d-block"><div class="hand-cards">${cardsHtml(h.heroCards)}<span class="board">${cardsHtml(h.board)}</span></div><div class="hand-result ${r === "won" ? "pos" : r === "lost" ? "neg" : ""}">${res}</div><div class="muted">${verdict}</div></div>`);
  } else {
    parts.push(`<div class="d-block"><div class="hand-cards"><span class="board">${cardsHtml(h.board)}</span></div><div class="muted">You were not dealt in.</div></div>`);
  }
  if (h.decisions.length) {
    parts.push(`<div class="d-block"><div class="d-label">Your decisions</div>${h.decisions.map((d) => renderDecision(d, h)).join("")}</div>`);
  }
  parts.push(`<div class="d-block"><div class="d-label">Players</div><table class="grid mini-grid"><tbody>` + h.players.map((p) => `<tr${p.id === h.heroId ? ' class="me"' : ""}><td class="td-num">${p.seat}</td><td>${esc(p.pos ?? "")}</td><td>${esc(p.id === h.heroId ? `You (${p.name})` : p.name)}</td><td class="td-num">${bb$1(p.stack, h.bb)}</td><td class="nowrap">${p.shown ? cardsHtml(p.shown) : ""}</td><td class="td-num">${p.net !== void 0 && p.net !== 0 ? `<span class="${p.net > 0 ? "pos" : "neg"}">${bb$1(p.net, h.bb, true)}</span>` : ""}</td></tr>`).join("") + `</tbody></table></div>`);
  const streets = [["preflop", 0], ["flop", 3], ["turn", 4], ["river", 5]];
  const lines = streets.map(([st, n2]) => {
    const acts = h.actions.filter((a) => a.st === st);
    if (!acts.length && (st === "preflop" || h.board.length < n2)) return "";
    const board = st === "preflop" ? "" : ` ${cardsHtml(h.board.slice(0, n2))}`;
    const text = acts.map((a) => {
      const who = esc(nameOf(a.p));
      const amt = a.a !== void 0 ? ` ${a.a.toLocaleString("en")}` : "";
      const verb = ACTION_VERB[a.t] ?? a.t;
      return `<span class="${a.p === h.heroId ? "me" : ""}">${who} ${verb}${a.t === "fold" || a.t === "check" ? "" : amt}${a.ai ? " (all in)" : ""}</span>`;
    }).join(", ");
    return `<div class="street"><b>${st[0].toUpperCase()}${st.slice(1)}</b>${board}<div>${text || '<span class="dim">—</span>'}</div></div>`;
  }).join("");
  parts.push(`<div class="d-block"><div class="d-label">Action</div>${lines}<div class="muted small">Pot ${bb$1(h.pot, h.bb)} (${h.pot.toLocaleString("en")})${h.winners.length ? ` · ${h.winners.map((w) => esc(nameOf(w))).join(", ")} won` : ""}</div></div>`);
  parts.push(`<div class="d-block small muted">Key <code>${esc(h.key)}</code> · <a href="https://www.pokernow.com/games/${encodeURIComponent(h.gameId)}" target="_blank" rel="noopener">open the table</a></div>`);
  return parts.join("");
}
function renderDecision(d, h) {
  const eq = judgedEquity(d);
  const needed = d.toCall > 0 ? d.toCall / (d.potTotal + d.toCall) : void 0;
  const sp = spotPressure(d.stack, d.sb || h.sb, d.bb || h.bb, h.ante ?? 0, d.seated || h.players.length);
  const kind = d.verdict?.kind ?? "info";
  const bar = `<div class="eqbar" title="Equity ${pct$1(eq)}${needed !== void 0 ? `, a call needs ${pct$1(needed)}` : ""}"><i style="width:${Math.round(eq * 100)}%"></i>${needed !== void 0 ? `<b style="left:${Math.round(needed * 100)}%"></b>` : ""}</div>`;
  const facts = [
    `equity <b>${pct$1(eq)}</b>${d.vsRange ? ` vs range (${pct$1(d.equity)} vs a random hand)` : ""}`,
    needed !== void 0 ? `call ${d.toCall.toLocaleString("en")} into ${d.potTotal.toLocaleString("en")}: needs <b>${pct$1(needed)}</b>` : `pot ${d.potTotal.toLocaleString("en")}, nothing to call`,
    sp ? `stack ${sp.bbDepth.toFixed(0)} BB, M ${sp.m.toFixed(1)}` : "",
    d.spr !== void 0 ? `SPR ${d.spr < 10 ? d.spr.toFixed(1) : Math.round(d.spr)}` : ""
  ].filter(Boolean).join(" · ");
  const range = d.vsRange ? `<div class="small">Facing ${esc(d.vsRange.name)}'s ${esc(d.vsRange.kind.toLowerCase())}: likely ≈${Math.round(d.vsRange.share * 100)}% <span class="rng">${esc(d.vsRange.text)}</span> <span class="dim">(${d.vsRange.sample ? `from ${esc(d.vsRange.basis)}, ${d.vsRange.sample} chances` : esc(d.vsRange.basis)})</span></div>` : "";
  const reads = d.reads.length ? `<div class="small reads">${d.reads.map((r) => `<span><b>${esc(r.name)}</b> ${r.type ? `<span class="type t-${esc(r.type.toLowerCase())}">${esc(r.type)}</span> ` : ""}<span class="dim">${Math.round(r.vpip * 100)}/${Math.round(r.pfr * 100)} · ${r.n}h</span>${r.read ? ` · ${esc(r.read)}` : ""}</span>`).join("")}</div>` : "";
  return `<div class="decision dk-${kind}">
    <div class="dec-head"><span class="dec-street">${esc(d.street)}</span> ${cardsHtml(d.board)} <b>${esc(actionText(d))}</b>
      <span class="dec-verdict">${esc(verdictLabel[kind])}${d.verdict?.evLoss && isQuestionable(d) ? ` · −${bb$1(d.verdict.evLoss, d.bb || h.bb)}` : ""}</span></div>
    ${bar}<div class="small">${facts}</div>${range}${reads}
    ${d.verdict ? `<div class="small verdict-text">${esc(d.verdict.text)}</div>` : ""}
  </div>`;
}
let tablesEl = null;
const openTournaments = /* @__PURE__ */ new Set();
async function renderTablesTab(el, cursors2) {
  if (tablesEl !== el) {
    tablesEl = el;
    el.addEventListener("click", (e) => {
      const slug = e.target.closest("[data-tourn-toggle]")?.dataset.tournToggle;
      if (!slug) return;
      if (openTournaments.has(slug)) openTournaments.delete(slug);
      else openTournaments.add(slug);
      void renderTablesTab(el, lastCursors);
    });
    el.addEventListener("change", (e) => {
      const sel = e.target.closest("select[data-link]");
      if (sel) void linkTable(sel.dataset.link, sel.value);
    });
  }
  lastCursors = cursors2;
  if (!loadedAt) await loadHandData();
  const ts = [...tournaments.values()].sort((a, b) => (b.startedAt ?? b.scheduledStart ?? b.fetchedAt) - (a.startedAt ?? a.scheduledStart ?? a.fetchedAt));
  const tournHtml = ts.length ? ts.map(renderTournament).join("") : `<p class="muted">None yet. Open a tournament's lobby on PokerNow once (before or during it): its starting stack and blind levels are read from there, and the tables you play are linked to it.</p>`;
  const ids = /* @__PURE__ */ new Set([...tables.keys(), ...Object.keys(cursors2)]);
  const list = [...ids].map((id) => ({ id, t: tables.get(id), cursor: cursors2[id] })).sort((a, b) => (b.t?.lastSeen ?? 0) - (a.t?.lastSeen ?? 0));
  const handCount = /* @__PURE__ */ new Map();
  for (const h of hands) {
    const c = handCount.get(h.gameId) ?? { all: 0, mine: 0 };
    c.all++;
    if (h.heroId) c.mine++;
    handCount.set(h.gameId, c);
  }
  const tournOptions = (cur) => `<option value="">cash / none</option>` + ts.map((t) => `<option value="${esc(t.slug)}"${t.slug === cur ? " selected" : ""}>${esc(t.name ?? t.slug)}</option>`).join("");
  const tableRows = list.map(({ id, t, cursor }) => {
    const c = handCount.get(id) ?? { all: 0, mine: 0 };
    const levels = t?.levels ?? [];
    const lvlText = levels.length ? levels.map((l, i) => `${blindsText(l.sb, l.bb)}${i + 1 < levels.length ? ` <small>${minutesText((levels[i + 1].first - l.first) / 6e4)}</small>` : ""}`).join(" → ") : '<span class="dim">—</span>';
    let pressure = "";
    if (t && !t.tournament) {
      const inf = inferredLevels(t);
      const sp = inf && t.startStack ? structurePressure(t.startStack, inf) : null;
      if (sp?.speed) pressure = `<div class="small">${speedLine(sp)}</div>`;
      else if (inf) pressure = '<div class="small dim">The blinds go up: a tournament without its lobby. Open the lobby to get the full structure.</div>';
    }
    const via = t?.linkedBy ? ` <small class="dim" title="How the table was linked">${{ lobby: "from its lobby", moved: "moved from another table", blinds: "by its blinds", manual: "by you" }[t.linkedBy]}</small>` : "";
    return `<tr><td><code>${esc(shortId(id))}</code> <a href="https://www.pokernow.com/games/${encodeURIComponent(id)}" target="_blank" rel="noopener">open</a></td><td>${ts.length ? `<select data-link="${esc(id)}">${tournOptions(t?.tournament)}</select>${via}` : '<span class="dim">cash</span>'}</td><td>${lvlText}${pressure}</td><td class="td-num">${c.all ? `${c.all}${c.mine ? ` <small>(${c.mine} yours)</small>` : ""}` : '<span class="dim">0</span>'}</td><td class="td-num">${cursor ? `#${cursor}` : "—"}</td><td class="td-num">${t ? when(t.lastSeen) : "—"}</td></tr>`;
  }).join("");
  el.innerHTML = `<h2 class="sec">Tournaments</h2>${tournHtml}
    <h2 class="sec">Tables</h2>
    ${list.length ? `<div class="table-wrap"><table class="grid tables-grid"><thead><tr>
      <th class="th-name">Table</th><th class="th-name">Tournament</th><th class="th-name">Blinds seen (time at each)</th>
      <th>Hands kept</th><th>Log read to</th><th>Last seen</th></tr></thead><tbody>${tableRows}</tbody></table></div>` : '<p class="lead">No tables yet. Open a PokerNow table with the extension running.</p>'}`;
}
let lastCursors = {};
async function linkTable(gameId, slug) {
  const t = await getTable(gameId) ?? { gameId, firstSeen: Date.now(), lastSeen: Date.now(), hands: 0, levels: [] };
  if (slug) {
    t.tournament = slug;
    t.linkedBy = "manual";
  } else {
    delete t.tournament;
    delete t.linkedBy;
  }
  await putTable(t);
  await loadHandData();
  if (tablesEl) await renderTablesTab(tablesEl, lastCursors);
}
function speedLine(sp) {
  const parts = [`Starts <b>${Math.round(sp.startBB)} BB</b> deep`];
  if (sp.doublingMin) parts.push(`the big blind doubles every <b>${minutesText(sp.doublingMin)}</b>${sp.speed ? ` (<b>${sp.speed}</b>)` : ""}`);
  if (sp.at20bb) parts.push(`a starting stack is 20 BB at level ${sp.at20bb.level}${sp.at20bb.startMin != null ? ` (${minutesText(sp.at20bb.startMin)} in)` : ""}`);
  if (sp.at10bb) parts.push(`10 BB at level ${sp.at10bb.level}${sp.at10bb.startMin != null ? ` (${minutesText(sp.at10bb.startMin)})` : ""}`);
  return parts.join(" · ");
}
function renderTournament(t) {
  const sp = structurePressure(t.startingStack, t.levels, t.maxPerTable ?? 9);
  const mine = hands.filter((h) => h.heroId && tables.get(h.gameId)?.tournament === t.slug);
  const sums = levelSummaries(mine, t.levels);
  const byLevel = new Map(sums.map((s) => [s.level, s]));
  const startAt = t.startedAt ?? t.scheduledStart;
  const meta = [
    t.club ? esc(t.club) : "",
    t.buyIn ? `buy-in ${t.buyIn.toLocaleString("en")}` : "",
    `starting stack ${t.startingStack.toLocaleString("en")}`,
    `${t.levels.length} levels`,
    t.rebuys ? `${t.rebuys} rebuys` : "",
    t.lateRegLevel ? `late registration to level ${t.lateRegLevel}` : "",
    t.decisionSeconds ? `${t.decisionSeconds} s to act` : "",
    startAt ? `${t.startedAt ? "started" : "starts"} ${when(startAt)}` : "",
    t.status ? esc(t.status) : ""
  ].filter(Boolean).join(" · ");
  const open = openTournaments.has(t.slug);
  let running = 0;
  const rows2 = sp?.levels.map((l) => {
    const s = byLevel.get(l.level);
    if (s) running += s.evLoss;
    const played = s ? `<td class="td-num">${s.hands}</td><td class="td-num">${s.played}</td><td class="td-num"><span class="${s.net >= 0 ? "pos" : "neg"}">${bb$1(s.net, l.bb, true)}</span></td><td class="td-num">${s.startStack !== void 0 ? bb$1(s.startStack, l.bb) : "—"}</td><td class="td-num">${s.questionable ? `<span class="warn">${s.questionable}</span>` : "0"}</td><td class="td-num">${s.evLoss > 0.5 ? `<span class="neg">−${bb$1(s.evLoss, l.bb)}</span>` : "—"}</td><td class="td-num">${running > 0.5 ? `${Math.round(running / t.startingStack * 1e3) / 10}%` : "—"}</td>` : '<td colspan="7"></td>';
    return `<tr${s ? ' class="played"' : ""}><td class="td-num">${l.level}</td><td class="td-num">${blindsText(l.sb, l.bb, l.ante)}</td><td class="td-num">${minutesText(l.minutes)}</td><td class="td-num">${l.startMin != null ? minutesText(l.startMin) : "—"}</td><td class="td-num depth-${l.bbDepth >= 50 ? "deep" : l.bbDepth >= 20 ? "mid" : l.bbDepth >= 10 ? "short" : "push"}">${Math.round(l.bbDepth)} BB</td><td class="td-num">${l.m.toFixed(1)}</td>${played}</tr>`;
  }).join("") ?? "";
  return `<div class="card tourn">
    <div class="tourn-head"><h2>${esc(t.name ?? t.slug)}</h2>
      <button data-tourn-toggle="${esc(t.slug)}">${open ? "Hide" : "Show"} structure${mine.length ? " and your play" : ""}</button></div>
    <p class="muted small">${meta}</p>
    ${sp ? `<p>${speedLine(sp)}</p>${sp.speed ? `<p class="muted small">${esc(SPEED_TEXT[sp.speed])}</p>` : ""}` : ""}
    ${mine.length ? `<p class="small">You: ${mine.length} hands kept at ${new Set(mine.map((h) => h.gameId)).size} table(s)${running > 0.5 ? `, ${Math.round(running).toLocaleString("en")} chips given up by the odds (${Math.round(running / t.startingStack * 1e3) / 10}% of a starting stack)` : ""}.</p>` : ""}
    ${open && sp ? `<div class="table-wrap"><table class="grid struct-grid"><thead><tr>
      <th>Level</th><th>Blinds (ante)</th><th>Length</th><th>Starts</th><th title="A starting stack in big blinds">Start stack</th><th title="A starting stack over one orbit of blinds and antes">M</th>
      <th title="Hands you were dealt">Hands</th><th title="Hands you played">Played</th><th>Result</th><th title="Your stack at the level's first hand">Your stack</th>
      <th title="Clear calls or folds against the odds">Off</th><th title="Chips given up by the odds, in the level's big blinds">Given up</th>
      <th title="Running total of chips given up, as a share of the starting stack">Total</th></tr></thead><tbody>${rows2}</tbody></table></div>
      <p class="muted small">Chips given up early look small in big blinds at the time; the running total shows them as a share of the stack you started with, which is what the later levels have to be played with.</p>` : ""}
  </div>`;
}
async function refreshHandData() {
  await loadHandData();
  if (handsEl && !handsEl.hidden) {
    fillHandFilters();
    renderHandRows();
  }
  if (tablesEl && !tablesEl.hidden) await renderTablesTab(tablesEl, lastCursors);
}
const $$2 = (id) => document.getElementById(id);
let status = null;
let crew = null;
function initCrewCard() {
  $$2("crew-join-form").addEventListener("submit", (e) => {
    e.preventDefault();
    void run$1("crewJoin", $$2("crew-code").value);
  });
  $$2("crew-create-form").addEventListener("submit", (e) => {
    e.preventDefault();
    void run$1("crewCreate", $$2("crew-name").value);
  });
  $$2("crew-sync").addEventListener("click", () => void run$1("crewSync"));
  $$2("crew-renew").addEventListener("click", () => {
    if (confirm("Make a new invite code? The old one stops working; members stay.")) void run$1("crewCode");
  });
  $$2("crew-leave").addEventListener("click", () => {
    if (confirm("Leave the crew? Hands already counted stay here; new ones are no longer shared.")) void run$1("crewLeave");
  });
  $$2("crew-copy").addEventListener("click", () => {
    if (crew) void navigator.clipboard.writeText(crew.code).then(() => say$1("Code copied."));
  });
  $$2("crew-members").addEventListener("click", (e) => {
    const uid = e.target.closest("button[data-uid]")?.dataset.uid;
    const who = crew?.members.find((m) => m.uid === uid);
    if (uid && who && confirm(`Remove ${who.name} from the crew? Hands they shared stay.`)) void run$1("crewRemove", uid);
  });
}
function paintStatus(s) {
  const crewChanged = s.crewId !== status?.crewId;
  status = s;
  $$2("crew-card").hidden = !s.signedIn;
  $$2("crew-none").hidden = Boolean(s.crewId);
  $$2("crew-in").hidden = !s.crewId;
  if (!s.crewId) crew = null;
  else if (crewChanged || !crew) void run$1("crewInfo", void 0, true);
  paintSync();
}
async function run$1(op, arg, quiet = false) {
  busy$1(true);
  if (!quiet) say$1(op === "crewSync" ? "Exchanging hands…" : "Talking to Firebase…");
  try {
    const reply = await chrome.runtime.sendMessage({ type: "CLOUD", op, arg });
    if (reply.crew) crew = reply.crew;
    paintStatus(reply.status);
    paintCrew();
    if (reply.error) say$1(reply.error, "error");
    else if (reply.note) say$1(reply.note);
    else if (!quiet) say$1("");
  } catch (e) {
    say$1(`The extension did not answer: ${e instanceof Error ? e.message : String(e)}`, "error");
  } finally {
    busy$1(false);
  }
}
function paintCrew() {
  if (!crew || !status?.crewId) return;
  $$2("crew-title").textContent = crew.name;
  $$2("crew-code-v").textContent = crew.code;
  $$2("crew-renew").hidden = !crew.owner;
  const list = $$2("crew-members");
  list.replaceChildren(...crew.members.map((m) => {
    const li = document.createElement("li");
    const name = document.createElement("span");
    name.textContent = m.uid === status?.uid ? `${m.name} (you)` : m.name;
    li.append(name);
    if (crew.owner && m.uid !== status?.uid) {
      const b = document.createElement("button");
      b.className = "small-btn";
      b.dataset.uid = m.uid;
      b.textContent = "Remove";
      li.append(b);
    }
    return li;
  }));
}
function paintSync() {
  const r = status?.crewSync;
  $$2("crew-sync-line").textContent = !r ? "Exchanges hands by itself with every backup." : r.error ? `Last exchange ${new Date(r.at).toLocaleTimeString()} failed: ${r.error}` : `Last exchange ${new Date(r.at).toLocaleTimeString()}: ${r.shared} shared, ${r.pulled} new from the crew` + (r.notes ? `, ${r.notes} note${r.notes === 1 ? "" : "s"} updated.` : ".");
}
function busy$1(on) {
  for (const b of document.querySelectorAll("#crew-card button")) b.disabled = on;
}
function say$1(text, kind = "") {
  const el = $$2("crew-msg");
  el.textContent = text;
  el.classList.toggle("neg", kind === "error");
}
const $$1 = (id) => document.getElementById(id);
function initCloudCard(onLoaded) {
  const form = $$1("cloud-form");
  const email = $$1("cloud-email");
  const password = $$1("cloud-password");
  form.addEventListener("submit", (e) => {
    e.preventDefault();
    void run("signIn", email.value, password.value);
  });
  $$1("cloud-signup").addEventListener("click", () => {
    if (!form.reportValidity()) return;
    void run("signUp", email.value, password.value);
  });
  $$1("cloud-reset").addEventListener("click", () => {
    if (!email.reportValidity() || !email.value) {
      say("Enter your email first.", "error");
      return;
    }
    void run("resetPassword", email.value);
  });
  $$1("cloud-signout").addEventListener("click", () => void run("signOut"));
  $$1("cloud-backup-now").addEventListener("click", () => {
    if (current && !current.linked && current.lastBackupAt && !confirm("This account already has a backup from another browser. Write this browser's data over it? Players and hands only here are added; your own numbers, tags and names in the cloud are replaced by this browser's. To keep them, cancel and use Load from cloud first.")) return;
    void run("backup", void 0, void 0, true);
  });
  $$1("cloud-load").addEventListener("click", () => void (async () => {
    const reply = await run("download");
    if (reply?.backup) onLoaded(reply.backup);
  })());
  initCrewCard();
  chrome.runtime.onMessage.addListener((msg) => {
    if (msg.type === "CLOUD_STATUS") paint(msg.status);
    if (msg.type === "CLOUD_PROGRESS") paintProgress(msg.progress);
  });
  void run("status");
}
let current = null;
function cloudRestored() {
  void run("backup", void 0, void 0, true);
}
async function run(op, email, password, force) {
  busy(true);
  if (op !== "status") say(op === "signOut" ? "Signing out…" : op === "backup" ? "Backing up…" : op === "download" ? "Loading the cloud copy…" : "Talking to Firebase…");
  try {
    const reply = await chrome.runtime.sendMessage({ type: "CLOUD", op, email, password, force });
    paint(reply.status);
    if (reply.error) say(reply.error, "error");
    else if (reply.note) say(reply.note);
    else if (op !== "status") say("");
    if (reply.status.signedIn) $$1("cloud-password").value = "";
    return reply;
  } catch (e) {
    say(`The extension did not answer: ${e instanceof Error ? e.message : String(e)}`, "error");
    return null;
  } finally {
    busy(false);
  }
}
function paint(s) {
  current = s;
  paintStatus(s);
  $$1("cloud-out").hidden = s.signedIn;
  $$1("cloud-in").hidden = !s.signedIn;
  if (!s.signedIn) return;
  $$1("cloud-who").textContent = s.email ?? s.uid ?? "";
  $$1("cloud-backup").textContent = s.lastBackupAt ? new Date(s.lastBackupAt).toLocaleString() : "not yet";
  $$1("cloud-crew").textContent = s.crew ?? "none yet";
}
function paintProgress(p) {
  const bar = $$1("cloud-progress");
  bar.hidden = p.finished || !p.total;
  bar.firstElementChild.style.width = `${p.total ? p.done / p.total * 100 : 0}%`;
  if (p.error) say(`Backup stopped: ${p.error}`, "error");
  else if (!p.finished && p.total) say(`Backing up: ${p.done} of ${p.total}…`);
  else if (p.finished && p.total) say(`Backed up ${p.total} changed item${p.total === 1 ? "" : "s"}.`);
}
function busy(on) {
  for (const b of document.querySelectorAll("#cloud-card button")) b.disabled = on;
}
function say(text, kind = "") {
  const el = $$1("cloud-msg");
  el.textContent = text;
  el.classList.toggle("neg", kind === "error");
}
const PROVIDER_LABEL = {
  openrouter: "OpenRouter",
  openai: "OpenAI",
  anthropic: "Anthropic"
};
function initSettings() {
  const apiKeyInput = document.getElementById("api-key");
  const modelSelect = document.getElementById("model");
  const showOverlays = document.getElementById("show-overlays");
  const saveStatus = document.getElementById("save-status");
  const keyProviderHint = document.getElementById("key-provider");
  function paintModels() {
    const selected = modelSelect.value;
    modelSelect.replaceChildren();
    const providers = [...new Set(AVAILABLE_MODELS.map((m) => m.provider))];
    for (const provider of providers) {
      const group = document.createElement("optgroup");
      group.label = PROVIDER_LABEL[provider];
      for (const m of AVAILABLE_MODELS.filter((x) => x.provider === provider)) {
        const opt = document.createElement("option");
        opt.value = m.id;
        opt.textContent = m.label;
        group.appendChild(opt);
      }
      modelSelect.appendChild(group);
    }
    if (selected) modelSelect.value = selected;
  }
  function ensureOption(id) {
    if (!id || [...modelSelect.options].some((o) => o.value === id)) return;
    const opt = document.createElement("option");
    opt.value = id;
    opt.textContent = `${id} (saved)`;
    modelSelect.appendChild(opt);
  }
  function paintKeyHint() {
    const key = sanitizeApiKey(apiKeyInput.value);
    const provider = providerFromKey(key);
    const modelProvider = AVAILABLE_MODELS.find((m) => m.id === modelSelect.value)?.provider;
    const problem = directCallKeyProblem(key);
    keyProviderHint.textContent = apiKeyInput.value.trim() === "" ? "" : problem ? problem : provider === "openai" && modelProvider === "anthropic" ? "Used for Claude through api.oneprovider.dev." : provider ? `Detected: ${PROVIDER_LABEL[provider]}` + (modelProvider && modelProvider !== provider ? ` — pick one of its models below.` : "") : "Unrecognised key prefix — the model’s provider will be used.";
  }
  apiKeyInput.addEventListener("input", paintKeyHint);
  modelSelect.addEventListener("change", paintKeyHint);
  async function load() {
    paintModels();
    const settings = await getSettings();
    apiKeyInput.value = settings.apiKey;
    ensureOption(settings.model);
    modelSelect.value = settings.model;
    showOverlays.checked = settings.showOverlays;
    paintKeyHint();
  }
  document.getElementById("btn-save").addEventListener("click", async () => {
    const current2 = await getSettings();
    const settings = {
      ...current2,
      apiKey: sanitizeApiKey(apiKeyInput.value),
      model: modelSelect.value,
      showOverlays: showOverlays.checked
    };
    await setSettings(settings);
    chrome.runtime.sendMessage({ type: "SETTINGS_UPDATED", settings });
    saveStatus.textContent = "Saved!";
    saveStatus.className = "";
    setTimeout(() => {
      saveStatus.textContent = "";
    }, 2e3);
  });
  load().catch(console.error);
}
const SOLID_SAMPLE = 30;
const MIN_SPOT = 10;
const MIN_SEAT_HANDS = 30;
const SEAT_VERDICT_HANDS = 200;
const STAT_OF = {
  VPIP: "VPIP",
  PFR: "PFR",
  "3B": "3B",
  F3B: "F3B",
  Limp: "Limp",
  CB: "CB",
  FCB: "FCB",
  FvB: "FvB",
  AF: "AGG",
  WTSD: "WTSD",
  "W$SD": "W$SD"
};
function statBars(hero2, ring) {
  const out = [];
  for (const cell of overallCells(hero2)) {
    const stat = STAT_OF[cell.label];
    if (!stat) continue;
    const num = cell.num;
    const den = cell.label === "AF" ? cell.num + cell.den : cell.den;
    const typical = typicalRange(stat, ring);
    const mark = markCell(cell.label, cell.num, cell.den, ring);
    const value = den > 0 ? num / den * 100 : null;
    const [lo, hi] = wilson(num, den);
    const state = den < 5 ? "thin" : mark ? "leak" : den >= SOLID_SAMPLE ? "solid" : "ok";
    out.push({
      label: cell.label === "AF" ? "AGG" : cell.label,
      tip: cell.label === "AF" ? "Aggression after the flop: bets and raises out of bets, raises and calls" : cell.tip,
      num,
      den,
      value,
      ci: den > 0 ? [lo * 100, hi * 100] : null,
      typical,
      mark,
      state
    });
  }
  return out;
}
const emptySpot = () => ({ judged: 0, good: 0, close: 0, looseCalls: 0, tightFolds: 0, evLossBB: 0 });
function addDecisions(s, h, street) {
  for (const d of h.decisions) {
    if (street && d.street !== street) continue;
    const k = d.verdict?.kind;
    if (k !== "good" && k !== "close" && k !== "loose-call" && k !== "tight-fold") continue;
    s.judged++;
    if (k === "good") s.good++;
    else if (k === "close") s.close++;
    else if (k === "loose-call") s.looseCalls++;
    else s.tightFolds++;
    if (isQuestionable(d) && h.bb > 0) s.evLossBB += Math.max(0, d.verdict?.evLoss ?? 0) / h.bb;
  }
}
const mistakes = (s) => s.looseCalls + s.tightFolds;
const cleanRate = (s) => s.judged ? 1 - mistakes(s) / s.judged : 0;
const STREETS = ["preflop", "flop", "turn", "river"];
function byStreet(heroHands) {
  const out = {};
  for (const st of STREETS) {
    out[st] = emptySpot();
    for (const h of heroHands) addDecisions(out[st], h, st);
  }
  return out;
}
function overall(heroHands) {
  const s = emptySpot();
  for (const h of heroHands) addDecisions(s, h);
  return s;
}
const SEAT_ORDER = ["UTG", "UTG+1", "UTG+2", "EP", "LJ", "MP", "HJ", "CO", "BTN", "SB", "BB"];
function bySeat(heroHands) {
  const m = /* @__PURE__ */ new Map();
  for (const h of heroHands) {
    const pos = h.players.find((p) => p.id === h.heroId)?.pos;
    if (!pos || h.bb <= 0) continue;
    const s = m.get(pos) ?? { pos, hands: 0, played: 0, netBB: 0 };
    s.hands++;
    if (heroVpip(h)) s.played++;
    s.netBB += (h.heroNet ?? 0) / h.bb;
    m.set(pos, s);
  }
  const rank = (p) => {
    const i = SEAT_ORDER.indexOf(p);
    return i < 0 ? 99 : i;
  };
  return [...m.values()].sort((a, b) => rank(a.pos) - rank(b.pos) || a.pos.localeCompare(b.pos));
}
const bbPer100 = (s) => s.hands ? s.netBB / s.hands * 100 : 0;
function dayOf(ms) {
  const d = new Date(ms);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}
function bySession(heroHands) {
  const m = /* @__PURE__ */ new Map();
  for (const h of heroHands) {
    const day = dayOf(h.startedAt);
    const s = m.get(day) ?? { day, hands: 0, netBB: 0, ...emptySpot() };
    s.hands++;
    if (h.bb > 0) s.netBB += (h.heroNet ?? 0) / h.bb;
    addDecisions(s, h);
    m.set(day, s);
  }
  return [...m.values()].sort((a, b) => a.day.localeCompare(b.day));
}
function trend(sessions, recent = 3) {
  const after = sessions.slice(-recent);
  const before = sessions.slice(0, -recent);
  const sum = (list) => list.reduce((s, x) => ({ judged: s.judged + x.judged, bad: s.bad + mistakes(x) }), { judged: 0, bad: 0 });
  const a = sum(after), b = sum(before);
  if (a.judged < MIN_SPOT || b.judged < MIN_SPOT) return null;
  return { before: 1 - b.bad / b.judged, after: 1 - a.bad / a.judged };
}
const RING_TEXT = { full: "full ring", short: "short-handed", hu: "heads-up" };
const pct = (x) => `${Math.round(x * 100)}%`;
const bb = (x) => `${x >= 0 ? "+" : "−"}${Math.abs(x).toFixed(1)} BB`;
const STREET_NAME = { preflop: "Preflop", flop: "Flop", turn: "Turn", river: "River" };
function renderMyGame(el, hero2, allHands2) {
  const heroHands = allHands2.filter((h) => h.heroId);
  if (!hero2 && !heroHands.length) {
    el.innerHTML = `<div class="card"><h2>Nothing about you yet</h2>
      <p>Play a few hands at a PokerNow table with the extension on; your own numbers and judged decisions show up here.</p></div>`;
    return;
  }
  const ring = hero2 ? dominantRing(hero2) ?? readRing(hero2) ?? "short" : "short";
  const bars = hero2 ? statBars(hero2, ring) : [];
  const streets = byStreet(heroHands);
  const all = overall(heroHands);
  const seats = bySeat(heroHands);
  const sessions = bySession(heroHands);
  const strengths = [];
  const leaks = [];
  for (const b of bars) {
    if (b.state === "leak" && b.mark && b.value !== null) {
      leaks.push({
        text: `${b.label} ${Math.round(b.value)}% — opponents read: “${b.mark.title}”`,
        detail: `Normal is ${b.mark.typical[0]}–${b.mark.typical[1]}% (${RING_TEXT[ring]}). How they play against it: ${b.mark.advice}` + (b.mark.level === "tendency" ? " Still a lean, not yet sure." : "")
      });
    } else if (b.state === "solid" && b.value !== null && b.typical) {
      strengths.push({ text: `${b.label} ${Math.round(b.value)}% — inside the normal ${b.typical[0]}–${b.typical[1]}%`, detail: `${b.num}/${b.den} chances; nothing to exploit here.` });
    }
  }
  for (const st of STREETS) {
    const s = streets[st];
    if (s.judged < MIN_SPOT) continue;
    const bad = mistakes(s);
    if (bad / s.judged >= 0.25) {
      const what = s.looseCalls >= s.tightFolds ? "calls the price did not pay for" : "folds that were good enough to call";
      leaks.push({ text: `${STREET_NAME[st]}: ${bad} of ${s.judged} decisions off the odds`, detail: `Mostly ${what}; ${bb(-s.evLossBB)} given up.` });
    } else if (bad / s.judged <= 0.1) {
      strengths.push({ text: `${STREET_NAME[st]}: ${pct(cleanRate(s))} of ${s.judged} calls and folds fit the odds`, detail: `${bad} clear mistake${bad === 1 ? "" : "s"}.` });
    }
  }
  if (mistakes(all) >= 4) {
    if (all.looseCalls >= 2 * all.tightFolds) {
      leaks.push({ text: "You call too much against bets", detail: `${all.looseCalls} loose calls against ${all.tightFolds} tight folds: when the price is wrong, let it go.` });
    } else if (all.tightFolds >= 2 * all.looseCalls) {
      leaks.push({ text: "You fold too much against bets", detail: `${all.tightFolds} tight folds against ${all.looseCalls} loose calls: opponents can bluff you off hands the odds say to call.` });
    }
  }
  for (const s of seats) {
    if (s.hands < SEAT_VERDICT_HANDS) continue;
    const rate2 = bbPer100(s);
    if (rate2 <= -20) leaks.push({ text: `${s.pos}: losing ${Math.abs(Math.round(rate2))} BB per 100 hands`, detail: `${s.hands} hands, playing ${pct(s.played / s.hands)} of them.` });
    else if (rate2 >= 10) strengths.push({ text: `${s.pos}: winning ${Math.round(rate2)} BB per 100 hands`, detail: `${s.hands} hands, playing ${pct(s.played / s.hands)} of them.` });
  }
  const tr = trend(sessions);
  if (tr) {
    const diff = tr.after - tr.before;
    const point = { text: `Last 3 sessions: ${pct(tr.after)} clean decisions, before that ${pct(tr.before)}` };
    if (diff >= 0.05) strengths.push(point);
    else if (diff <= -0.05) leaks.push(point);
  }
  el.innerHTML = [
    `<p class="muted">From ${hero2 ? `${hero2.handsSeen.toLocaleString("en")} hands of your counted numbers (${RING_TEXT[ring]})` : "no counted numbers"} and ${heroHands.length.toLocaleString("en")} kept hands with ${all.judged} judged calls and folds. Judged by the pot odds alone, apart from how each hand ended; implied odds are not counted.</p>`,
    '<div class="me-cols">',
    pointsCard("Strengths", "good", strengths, "Nothing stands out as clearly good yet — it takes a sample."),
    pointsCard("Leaks", "bad", leaks, "No clear leak in the numbers so far."),
    "</div>",
    bars.length ? statsCard(bars, ring) : "",
    all.judged ? streetsCard(streets, all) : "",
    seats.length ? seatsCard(seats) : "",
    sessions.length > 1 ? sessionsCard(sessions) : ""
  ].join("");
}
function pointsCard(title, kind, points, empty) {
  const items = points.length ? points.map((p) => `<li><b>${esc(p.text)}</b>${p.detail ? `<br><span class="muted">${esc(p.detail)}</span>` : ""}</li>`).join("") : `<li class="muted">${empty}</li>`;
  return `<div class="card me-points ${kind}"><h2>${title}</h2><ul>${items}</ul></div>`;
}
function statsCard(bars, ring) {
  const rows2 = bars.map((b) => {
    const band = b.typical ? `<span class="rb-band" style="left:${b.typical[0]}%;width:${b.typical[1] - b.typical[0]}%"></span>` : "";
    const ci = b.ci ? `<span class="rb-ci" style="left:${b.ci[0]}%;width:${Math.max(0.5, b.ci[1] - b.ci[0])}%"></span>` : "";
    const dot = b.value !== null ? `<span class="rb-dot ${b.mark ? `mk-${b.mark.dir}` : b.state}" style="left:${b.value}%"></span>` : "";
    const tip = `${b.tip}. ${b.num}/${b.den} chances.${b.typical ? ` Normal ${b.typical[0]}–${b.typical[1]}%.` : ""}${b.mark ? `
${b.mark.title}: ${b.mark.advice}` : ""}`;
    return `<div class="rb-row" title="${esc(tip)}"><span class="rb-label">${b.label}</span><span class="rb-track">${band}${ci}${dot}</span><span class="rb-val">${b.value === null ? "–" : `${Math.round(b.value)}%`}</span><span class="rb-n">${b.num}/${b.den}</span></div>`;
  }).join("");
  return `<div class="card wide"><h2>Your numbers against the normal range</h2>
    <p class="muted small">Green band: normal for ${RING_TEXT[ring]} play. The dot is you, the faint line how sure the number is (90%).
      Gold = above the range, blue = below, grey = fewer than ${SOLID_SAMPLE} chances.</p>${rows2}</div>`;
}
function stackBar(s) {
  if (!s.judged) return '<span class="sb-track"></span>';
  const w = (n2) => `${n2 / s.judged * 100}%`;
  return `<span class="sb-track"><i class="good" style="width:${w(s.good)}"></i><i class="close" style="width:${w(s.close)}"></i><i class="loose" style="width:${w(s.looseCalls)}"></i><i class="tight" style="width:${w(s.tightFolds)}"></i></span>`;
}
function streetsCard(streets, all) {
  const row = (name, s) => `<tr><td>${name}</td><td class="bar-cell">${stackBar(s)}</td><td class="num">${s.judged ? pct(cleanRate(s)) : "–"}</td><td class="num">${s.judged}</td><td class="num">${s.looseCalls}</td><td class="num">${s.tightFolds}</td><td class="num ${s.evLossBB > 0 ? "neg" : ""}">${s.evLossBB ? bb(-s.evLossBB) : "–"}</td></tr>`;
  return `<div class="card wide"><h2>Calls and folds by street</h2>
    <p class="muted small"><span class="key good"></span>good <span class="key close"></span>close
      <span class="key loose"></span>loose call <span class="key tight"></span>tight fold — bets and raises are not judged.</p>
    <table class="grid me-table"><thead><tr><th></th><th></th><th>Clean</th><th>Judged</th><th>Loose calls</th><th>Tight folds</th><th>Given up</th></tr></thead>
    <tbody>${STREETS.map((st) => row(STREET_NAME[st], streets[st])).join("")}${row("<b>All</b>", all)}</tbody></table></div>`;
}
function seatsCard(seats) {
  const max = Math.max(20, ...seats.map((s) => Math.abs(bbPer100(s))));
  const rows2 = seats.map((s) => {
    const rate2 = bbPer100(s);
    const w = Math.abs(rate2) / max * 50;
    const thin = s.hands < MIN_SEAT_HANDS;
    return `<tr class="${thin ? "thin" : ""}"><td>${s.pos}</td><td class="num">${s.hands}</td><td class="num">${pct(s.played / s.hands)}</td><td class="bar-cell"><span class="dv-track"><i class="${rate2 >= 0 ? "pos" : "neg"}" style="${rate2 >= 0 ? "left:50%" : `left:${50 - w}%`};width:${w}%"></i></span></td><td class="num ${rate2 >= 0 ? "pos" : "neg"}">${rate2 >= 0 ? "+" : "−"}${Math.abs(Math.round(rate2))}</td></tr>`;
  }).join("");
  return `<div class="card wide"><h2>By seat</h2>
    <p class="muted small">Result in big blinds per 100 hands. Seats with fewer than ${MIN_SEAT_HANDS} hands are dimmed. Results swing hard with few hands (one all-in is dozens of BB),
      so a seat only counts as a strength or leak above ${SEAT_VERDICT_HANDS} hands.</p>
    <table class="grid me-table"><thead><tr><th>Seat</th><th>Hands</th><th>Played</th><th></th><th>BB/100</th></tr></thead><tbody>${rows2}</tbody></table></div>`;
}
function sessionsCard(sessions) {
  const shown = sessions.slice(-14);
  const rows2 = shown.map((s) => {
    const rate2 = cleanRate(s);
    const enough = s.judged >= 3;
    return `<tr><td class="nowrap">${s.day}</td><td class="num">${s.hands}</td><td class="bar-cell"><span class="pg-track">${enough ? `<i style="width:${rate2 * 100}%"></i>` : ""}</span></td><td class="num">${enough ? pct(rate2) : "–"}</td><td class="num">${s.judged}</td><td class="num ${s.netBB >= 0 ? "pos" : "neg"}">${bb(s.netBB)}</td></tr>`;
  }).join("");
  return `<div class="card wide"><h2>Progress by session</h2>
    <p class="muted small">Share of judged calls and folds that fit the odds, per day played${sessions.length > shown.length ? ` (last ${shown.length} days)` : ""}.
      Days with fewer than 3 judged decisions show no bar.</p>
    <table class="grid me-table"><thead><tr><th>Day</th><th>Hands</th><th>Clean decisions</th><th></th><th>Judged</th><th>Result</th></tr></thead><tbody>${rows2}</tbody></table></div>`;
}
const SAVE_DELAY_MS = 800;
class CrewNoteBox {
  constructor(box) {
    this.box = box;
    box.innerHTML = `<label>Crew note <small class="cn-meta"></small></label><textarea class="cn-text" spellcheck="false" maxlength="${CREW_NOTE_MAX}" placeholder="What the crew should know about this player…"></textarea><input class="cn-tags" spellcheck="false" placeholder="Crew tags, comma separated: reg, alt?, tilts" /><div class="cn-msg"></div>`;
    this.text = box.querySelector(".cn-text");
    this.tags = box.querySelector(".cn-tags");
    this.meta = box.querySelector(".cn-meta");
    this.msg = box.querySelector(".cn-msg");
    box.hidden = true;
    const edited = () => {
      if (this.timer) clearTimeout(this.timer);
      this.timer = setTimeout(() => this.flush(), SAVE_DELAY_MS);
    };
    this.text.addEventListener("input", edited);
    this.tags.addEventListener("input", edited);
    void watchCrewNotes(() => {
      if (!this.timer) this.fill();
    });
  }
  text;
  tags;
  meta;
  msg;
  pid = null;
  name = "";
  timer = null;
  /** Shows this player's crew note; null (or hero) hides the box. */
  show(pid, name) {
    this.flush();
    this.pid = pid;
    this.name = name;
    this.msg.textContent = "";
    void watchCrewNotes(() => {
    }).then(() => this.fill());
  }
  /** Saves an edit still waiting on its delay. */
  flush() {
    if (!this.timer || !this.pid) return;
    clearTimeout(this.timer);
    this.timer = null;
    const note = { playerId: this.pid, name: this.name, text: this.text.value.trim(), tags: parseCrewTags(this.tags.value) };
    this.msg.textContent = "Saving…";
    void chrome.runtime.sendMessage({ type: "CLOUD", op: "crewNote", note }).then((r) => {
      this.msg.textContent = r.error ? `Not saved: ${r.error}` : "";
    }).catch(() => {
      this.msg.textContent = "Not saved: the extension did not answer.";
    });
  }
  fill() {
    this.box.hidden = !this.pid || !inCrew();
    if (this.box.hidden || !this.pid) return;
    const note = crewNoteOf(this.pid);
    const text = note?.text ?? "";
    const tags2 = note?.tags.join(", ") ?? "";
    if (this.text.value.trim() !== text) this.text.value = text;
    if (parseCrewTags(this.tags.value).join(", ") !== tags2) this.tags.value = tags2;
    this.meta.textContent = note ? `· ${note.byName}, ${ago$1(note.at)}` : "";
  }
}
const HERO_KEY = "__hero__";
const NOTE_SAVE_DELAY_MS = 600;
const LIVE_REFRESH_MS = 1500;
const DAY_MS = 864e5;
let stats = {};
let hero = null;
let notes = {};
let tags = normalizeTags(void 0);
let nameMap = {};
let cursors = {};
let rows = [];
const view = {
  search: "",
  /** '' = all, '__none' = players without a tag, else a tag id. */
  tag: "",
  type: "",
  minHands: 0,
  seenDays: 0,
  ring: "",
  marks: "",
  withNote: false,
  /** '' = all, '__note' = has a crew note or crew tags, else a crew tag. */
  crew: "",
  cols: "overview",
  sortKey: "hands",
  sortDir: -1
};
const $ = (id) => document.getElementById(id);
async function loadAll() {
  const all = await chrome.storage.local.get(null);
  const rawStats = all[STORAGE_KEYS.ALL_PLAYER_STATS] ?? {};
  stats = Object.fromEntries(Object.entries(rawStats).map(([id, s]) => [id, normalizeStats(s)]));
  const rawHero = all[STORAGE_KEYS.HERO_STATS];
  hero = rawHero ? normalizeStats(rawHero) : null;
  notes = {};
  for (const [key, value] of Object.entries(all)) {
    if (key.startsWith(STORAGE_KEYS.PLAYER_NOTE_PREFIX)) notes[key.slice(STORAGE_KEYS.PLAYER_NOTE_PREFIX.length)] = value;
  }
  tags = normalizeTags(all[STORAGE_KEYS.TAGS]);
  nameMap = all[STORAGE_KEYS.SESSION_NAME_MAP] ?? {};
  cursors = all[STORAGE_KEYS.HAND_CURSORS] ?? {};
  buildRows();
}
function buildRows() {
  const aliasesOf = /* @__PURE__ */ new Map();
  for (const [name, id] of Object.entries(nameMap)) {
    if (!aliasesOf.has(id)) aliasesOf.set(id, []);
    aliasesOf.get(id).push(name);
  }
  const crew2 = allCrewNotes();
  const make = (pid, s, isHero) => {
    const ring = readRing(s);
    const reads = ring ? computeReads(s, ring) : [];
    const sum = summarizeReads(reads);
    const noteName = notes[pid]?.displayName;
    const aliases = [.../* @__PURE__ */ new Set([...aliasesOf.get(s.playerId) ?? [], ...noteName ? [noteName] : []])].filter((n2) => n2 && n2 !== s.displayName);
    return {
      pid,
      isHero,
      s,
      name: isHero ? `You (${s.displayName})` : s.displayName,
      aliases,
      type: playerType(s),
      gridRing: dominantRing(s),
      rings: handsByRing(s),
      notable: sum.notable,
      tendency: sum.tendency,
      tags: isHero ? [] : tags.assigned[pid] ?? [],
      note: isHero ? "" : notes[pid]?.text?.trim() ?? "",
      crewNote: isHero ? "" : crew2[pid]?.text ?? "",
      crewTags: isHero ? [] : crew2[pid]?.tags ?? []
    };
  };
  rows = Object.entries(stats).map(([pid, s]) => make(pid, s, false));
  if (hero) rows.push(make(HERO_KEY, hero, true));
  $("summary").textContent = `${plural(Object.keys(stats).length, "player")} · ${rows.reduce((n2, r) => n2 + r.s.handsSeen, 0).toLocaleString("en")} player-hands counted`;
}
const n = (v) => v ?? 0;
function rate(key, label, tip, part, markFn = (a, b, ring) => markCell(label, a, b, ring)) {
  return {
    key,
    label,
    tip,
    get: (r) => {
      const [a, b] = part(r);
      return b > 0 ? a / b : null;
    },
    cell: (r) => {
      const [a, b] = part(r);
      if (b <= 0) return '<span class="dim">–</span>';
      const mark = r.gridRing ? markFn(a, b, r.gridRing) : null;
      const cls = (mark ? `mk-${mark.dir} mk-${mark.level}` : "") + (b < 10 ? " thin" : "");
      const title = `${a}/${b}${mark ? ` · ${mark.title} (normal ${mark.typical[0]}–${mark.typical[1]}%)` : ""}`;
      return `<span class="v ${cls}" title="${esc(title)}">${Math.round(a / b * 100)}</span>`;
    }
  };
}
function count(key, label, tip, get) {
  return { key, label, tip, get, cell: (r) => String(get(r)) };
}
const COL_PLAYER = {
  key: "name",
  label: "Player",
  tip: "Name, earlier names, type and your tags",
  get: () => null,
  cell: (r) => {
    const tagDots = r.tags.map((id) => tags.tags.find((t) => t.id === id)).filter((t) => Boolean(t)).map((t) => `<span class="tag-dot" style="background:${t.color}" title="${esc(t.name)}"></span>`).join("");
    return `<div class="p-name">${esc(r.name)}${r.note ? ' <span class="note-ico" title="You have a note">✎</span>' : ""}${r.crewNote ? ` <span class="note-ico" title="${esc(`Crew note: ${r.crewNote}`)}">👥</span>` : ""}${tagDots}</div>` + (r.crewTags.length ? `<div>${r.crewTags.map((t) => `<span class="crew-tag">${esc(t)}</span>`).join("")}</div>` : "") + (r.aliases.length ? `<div class="p-alias">also ${esc(r.aliases.slice(0, 3).join(", "))}${r.aliases.length > 3 ? " …" : ""}</div>` : "") + (r.type ? `<span class="type t-${r.type.toLowerCase()}">${r.type}</span>` : "");
  }
};
const COL_HANDS = count("hands", "Hands", "Hands they were dealt in, at every table", (r) => r.s.handsSeen);
const C = {
  vpip: rate("vpip", "VPIP", STAT_MEANING.VPIP.measures, (r) => [r.s.counters.vpipAct, r.s.counters.vpipOpp]),
  pfr: rate("pfr", "PFR", STAT_MEANING.PFR.measures, (r) => [r.s.counters.pfrAct, r.s.counters.pfrOpp]),
  threeBet: rate("3b", "3B", STAT_MEANING["3B"].measures, (r) => [r.s.counters.threeBetAct, r.s.counters.threeBetOpp]),
  f3b: rate("f3b", "F3B", STAT_MEANING.F3B.measures, (r) => [n(r.s.counters.foldTo3betAct), n(r.s.counters.foldTo3betOpp)]),
  rfi: rate("rfi", "RFI", "Raised first in: opened a pot nobody had entered", (r) => [n(r.s.counters.rfiAct), n(r.s.counters.rfiOpp)]),
  limp: rate("limp", "Limp", STAT_MEANING.Limp.measures, (r) => [n(r.s.counters.limp), r.s.counters.vpipOpp]),
  cb: rate("cb", "CB", STAT_MEANING.CB.measures, (r) => [n(r.s.counters.cbetMade), n(r.s.counters.cbetMadeOpp)]),
  fcb: rate("fcb", "FCB", STAT_MEANING.FCB.measures, (r) => [r.s.counters.cbetFold, r.s.counters.cbetOpp]),
  fvb: rate("fvb", "FvB", STAT_MEANING.FvB.measures, (r) => {
    const f = foldToBet(r.s);
    return [f.num, f.den];
  }),
  agg: rate(
    "agg",
    "AGG",
    STAT_MEANING.AGG.measures,
    (r) => {
      const c = r.s.counters;
      const a = c.bets + c.raises;
      return [a, a + c.calls];
    },
    // Judged like AF's share form: aggression out of aggression plus calls.
    (a, b, ring) => markCell("AF", a, b - a, ring)
  ),
  wtsd: rate("wtsd", "WTSD", STAT_MEANING.WTSD.measures, (r) => [n(r.s.counters.showdowns), n(r.s.counters.sawFlop)]),
  wsd: rate("wsd", "W$SD", STAT_MEANING["W$SD"].measures, (r) => [n(r.s.counters.showdownWins), n(r.s.counters.showdowns)]),
  af: {
    key: "af",
    label: "AF",
    tip: "Aggression factor after the flop: (bets + raises) / calls",
    get: (r) => {
      const c = r.s.counters;
      return c.calls > 0 ? (c.bets + c.raises) / c.calls : null;
    },
    cell: (r) => {
      const c = r.s.counters, a = c.bets + c.raises;
      if (c.calls === 0) return `<span class="dim">${a > 0 ? "∞" : "–"}</span>`;
      const mark = r.gridRing ? markCell("AF", a, c.calls, r.gridRing) : null;
      return `<span class="v ${mark ? `mk-${mark.dir} mk-${mark.level}` : ""}" title="${a}/${c.calls}">${(a / c.calls).toFixed(1)}</span>`;
    }
  },
  marks: {
    key: "marks",
    label: "Stands out",
    tip: "Numbers outside the normal range: ● sure, ○ leaning",
    get: (r) => r.notable * 100 + r.tendency,
    cell: (r) => (r.notable ? `<span class="mk-sure">●${r.notable}</span> ` : "") + (r.tendency ? `<span class="mk-lean">○${r.tendency}</span>` : "") || '<span class="dim">–</span>'
  },
  last: {
    key: "last",
    label: "Last seen",
    tip: "When their numbers last changed",
    get: (r) => r.s.lastUpdated || null,
    cell: (r) => `<span title="${r.s.lastUpdated ? new Date(r.s.lastUpdated).toLocaleString() : ""}">${ago(r.s.lastUpdated)}</span>`
  },
  open: {
    key: "open",
    label: "Open range",
    tip: "Likely opening range, from how often they raise before the flop",
    get: (r) => openingRange(r.s)?.share ?? null,
    cell: (r) => {
      const est = openingRange(r.s);
      return est ? `<span title="${esc(est.text)}">≈${Math.round(est.share * 100)}% <small>${esc(est.text.split(", ").slice(0, 2).join(", "))}…</small></span>` : '<span class="dim">–</span>';
    }
  },
  sawFlop: count("sawflop", "Flops", "Flops they saw", (r) => n(r.s.counters.sawFlop)),
  showdowns: count("sd", "Showdowns", "Showdowns they reached", (r) => n(r.s.counters.showdowns)),
  shown: count("shown", "Shown", "Showdowns kept with their cards, the material for ranges", (r) => r.s.showdowns?.length ?? 0)
};
const COLS = {
  overview: [COL_PLAYER, COL_HANDS, C.vpip, C.pfr, C.threeBet, C.af, C.wtsd, C.wsd, C.marks, C.last],
  preflop: [COL_PLAYER, COL_HANDS, C.vpip, C.pfr, C.threeBet, C.f3b, C.rfi, C.limp, C.open],
  postflop: [COL_PLAYER, COL_HANDS, C.cb, C.fcb, C.fvb, C.af, C.agg, C.sawFlop],
  showdown: [COL_PLAYER, COL_HANDS, C.wtsd, C.wsd, C.showdowns, C.shown, C.last]
};
function plural(count2, word) {
  return `${count2} ${word}${count2 === 1 ? "" : "s"}`;
}
function ago(t) {
  if (!t) return "–";
  const m = Math.round((Date.now() - t) / 6e4);
  if (m < 1) return "just now";
  if (m < 60) return `${m} min ago`;
  const h = Math.round(m / 60);
  if (h < 24) return `${h} h ago`;
  const d = Math.round(h / 24);
  return d < 60 ? `${d} days ago` : new Date(t).toLocaleDateString();
}
function filtered() {
  const q = view.search.trim().toLowerCase();
  const now = Date.now();
  return rows.filter((r) => {
    if (q && !(r.name.toLowerCase().includes(q) || r.pid.toLowerCase().includes(q) || r.aliases.some((a) => a.toLowerCase().includes(q)) || r.crewTags.some((t) => t.toLowerCase().includes(q)))) return false;
    if (view.tag === "__none" ? r.tags.length > 0 : view.tag && !r.tags.includes(view.tag)) return false;
    if (view.type === "none" ? r.type !== null : view.type && r.type !== view.type) return false;
    if (r.s.handsSeen < view.minHands) return false;
    if (view.seenDays && (!r.s.lastUpdated || now - r.s.lastUpdated > view.seenDays * DAY_MS)) return false;
    if (view.ring && !n(r.rings[view.ring])) return false;
    if (view.marks === "sure" && r.notable === 0) return false;
    if (view.marks === "any" && r.notable + r.tendency === 0) return false;
    if (view.withNote && !r.note) return false;
    if (view.crew === "__note" ? !r.crewNote && !r.crewTags.length : view.crew && !r.crewTags.some((t) => t.toLowerCase() === view.crew)) return false;
    return true;
  });
}
function renderTagChips() {
  const countOf = (id) => rows.filter((r) => r.tags.includes(id)).length;
  const chip = (id, label, color, num) => `<button class="chip${view.tag === id ? " on" : ""}" data-tag="${esc(id)}"${color ? ` style="--c:${color}"` : ""}>` + (color ? '<span class="tag-dot"></span>' : "") + esc(label) + (num !== void 0 ? ` <small>${num}</small>` : "") + "</button>";
  const typeChip = (t) => `<button class="chip${view.type === t ? " on" : ""}" data-type="${t}">${t} <small>${rows.filter((r) => r.type === t).length}</small></button>`;
  const ownTags = tags.tags.filter((t) => countOf(t.id) > 0 || !TYPES.includes(t.name));
  $("tag-chips").innerHTML = chip("", "All") + TYPES.map(typeChip).join("") + ownTags.map((t) => chip(t.id, t.name, t.color, countOf(t.id))).join("") + chip("__none", "No tag");
}
const TYPES = ["Fish", "Station", "Maniac", "LAG", "TAG", "Rock", "Nit"];
function renderCrewFilter() {
  $("f-crew-wrap").hidden = !inCrew();
  const inUse = /* @__PURE__ */ new Map();
  for (const r of rows) for (const t of r.crewTags) if (!inUse.has(t.toLowerCase())) inUse.set(t.toLowerCase(), t);
  const sel = $("f-crew");
  if (view.crew && view.crew !== "__note" && !inUse.has(view.crew)) view.crew = "";
  sel.innerHTML = '<option value="">any</option><option value="__note">has a crew note</option>' + [...inUse].sort((a, b) => a[0].localeCompare(b[0])).map(([key, t]) => `<option value="${esc(key)}">tag: ${esc(t)}</option>`).join("");
  sel.value = view.crew;
}
function renderExplorer() {
  renderTagChips();
  renderCrewFilter();
  for (const b of document.querySelectorAll("#coltabs button")) {
    b.classList.toggle("on", b.dataset.cols === view.cols);
  }
  const cols = COLS[view.cols];
  const col = cols.find((c) => c.key === view.sortKey) ?? COL_HANDS;
  const list = filtered().sort((a, b) => {
    if (col.key === "name") return a.name.localeCompare(b.name) * view.sortDir;
    const va = col.get(a), vb = col.get(b);
    if (va === null && vb === null) return 0;
    if (va === null) return 1;
    if (vb === null) return -1;
    return (va - vb) * view.sortDir;
  });
  const thead = $("players").querySelector("thead");
  thead.innerHTML = "<tr>" + cols.map((c) => {
    const on = c.key === col.key;
    return `<th class="${c.key === "name" ? "th-name" : ""}"><button data-sort="${c.key}" title="${esc(c.tip)}"${on ? ' class="on"' : ""}>${esc(c.label)}${on ? view.sortDir < 0 ? " ▾" : " ▴" : ""}</button></th>`;
  }).join("") + "</tr>";
  const tbody = $("players").querySelector("tbody");
  tbody.innerHTML = list.map((r) => `<tr data-pid="${esc(r.pid)}"${drawerPid === r.pid ? ' class="sel"' : ""}>` + cols.map((c) => `<td class="${c.key === "name" ? "td-name" : "td-num"}">${c.cell(r)}</td>`).join("") + "</tr>").join("");
  $("count").textContent = `${list.length} of ${plural(rows.length, "player")}`;
  const empty = $("players-empty");
  empty.hidden = list.length > 0;
  empty.textContent = rows.length === 0 ? "No players yet. Open a PokerNow table with the extension running; everyone who plays a hand shows up here." : "No player matches these filters.";
}
function wireExplorer() {
  $("search").addEventListener("input", (e) => {
    view.search = e.target.value;
    renderExplorer();
  });
  $("tag-chips").addEventListener("click", (e) => {
    const btn = e.target.closest("[data-tag],[data-type]");
    if (!btn) return;
    if (btn.dataset.type !== void 0) {
      view.type = view.type === btn.dataset.type ? "" : btn.dataset.type;
      $("f-type").value = view.type;
    } else {
      view.tag = btn.dataset.tag ?? "";
      if (view.tag === "") {
        view.type = "";
        $("f-type").value = "";
      }
    }
    renderExplorer();
  });
  const sel = (id, set) => {
    $(id).addEventListener("change", (e) => {
      set(e.target.value);
      renderExplorer();
    });
  };
  sel("f-type", (v) => {
    view.type = v;
  });
  sel("f-hands", (v) => {
    view.minHands = Number(v);
  });
  sel("f-seen", (v) => {
    view.seenDays = Number(v);
  });
  sel("f-ring", (v) => {
    view.ring = v;
  });
  sel("f-marks", (v) => {
    view.marks = v;
  });
  sel("f-crew", (v) => {
    view.crew = v;
  });
  $("f-note").addEventListener("change", (e) => {
    view.withNote = e.target.checked;
    renderExplorer();
  });
  $("coltabs").addEventListener("click", (e) => {
    const cols = e.target.closest("[data-cols]")?.dataset.cols;
    if (!cols) return;
    view.cols = cols;
    if (!COLS[cols].some((c) => c.key === view.sortKey)) {
      view.sortKey = "hands";
      view.sortDir = -1;
    }
    renderExplorer();
  });
  $("players").addEventListener("click", (e) => {
    const sort = e.target.closest("[data-sort]")?.dataset.sort;
    if (sort) {
      if (view.sortKey === sort) view.sortDir = view.sortDir < 0 ? 1 : -1;
      else {
        view.sortKey = sort;
        view.sortDir = sort === "name" ? 1 : -1;
      }
      renderExplorer();
      return;
    }
    const pid = e.target.closest("tr[data-pid]")?.dataset.pid;
    if (pid) openDrawer(pid);
  });
}
let drawerPid = null;
let drawerRing;
const drawerOpen = /* @__PURE__ */ new Set(["rng"]);
let viewRoot;
let viewBody;
let noteTimer = null;
let crewBox;
function initDrawer() {
  crewBox = new CrewNoteBox($("d-crew"));
  const host = $("d-view");
  viewRoot = host.attachShadow({ mode: "open" });
  const style = document.createElement("style");
  style.textContent = overlayCss + "\n:host { display: block; } .pv { padding: 2px 0; }";
  viewRoot.appendChild(style);
  viewBody = document.createElement("div");
  viewBody.className = "pv";
  viewRoot.appendChild(viewBody);
  viewBody.addEventListener("click", (e) => {
    const chip = e.target.closest(".ring-chip[data-ring]");
    if (chip) {
      drawerRing = chip.dataset.ring;
      renderDrawerView();
    }
  });
  viewBody.addEventListener("toggle", (e) => {
    const d = e.target;
    const sec = d.dataset?.sec;
    if (!sec) return;
    if (d.open) drawerOpen.add(sec);
    else drawerOpen.delete(sec);
  }, true);
  $("d-close").addEventListener("click", closeDrawer);
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && drawerPid) closeDrawer();
  });
  $("d-tags").addEventListener("click", (e) => {
    const id = e.target.closest("[data-tag]")?.dataset.tag;
    if (id && drawerPid) void toggleTag(drawerPid, id);
  });
  $("d-note").addEventListener("input", () => {
    const pid = drawerPid;
    if (!pid || pid === HERO_KEY) return;
    if (noteTimer) clearTimeout(noteTimer);
    noteTimer = setTimeout(() => {
      noteTimer = null;
      void saveNote(pid, $("d-note").value);
    }, NOTE_SAVE_DELAY_MS);
  });
  $("d-copy").addEventListener("click", () => {
    const r = rows.find((x) => x.pid === drawerPid);
    if (r) void navigator.clipboard.writeText(r.s.playerId);
  });
  $("d-delete").addEventListener("click", () => {
    if (drawerPid) void deletePlayer(drawerPid);
  });
}
function openDrawer(pid) {
  flushNote();
  if (pid !== drawerPid) drawerRing = void 0;
  drawerPid = pid;
  $("drawer").hidden = false;
  document.body.classList.add("with-drawer");
  $("d-note").value = notes[pid]?.text ?? "";
  crewBox.show(pid === HERO_KEY ? null : pid, rows.find((x) => x.pid === pid)?.s.displayName ?? "");
  renderDrawer();
  renderExplorer();
}
function closeDrawer() {
  flushNote();
  crewBox.show(null, "");
  drawerPid = null;
  $("drawer").hidden = true;
  document.body.classList.remove("with-drawer");
  renderExplorer();
}
function renderDrawer() {
  const r = rows.find((x) => x.pid === drawerPid);
  if (!r) {
    closeDrawer();
    return;
  }
  $("d-name").textContent = r.name;
  $("d-sub").innerHTML = `${esc(r.s.playerId)} · ${r.s.handsSeen} hands · seen ${ago(r.s.lastUpdated)}` + (r.aliases.length ? `<br>Also seen as ${esc(r.aliases.join(", "))}` : "");
  for (const el of document.querySelectorAll("#drawer .d-block")) {
    if (!el.classList.contains("d-danger")) el.hidden = r.isHero;
  }
  $("d-tags").innerHTML = tags.tags.map((t) => `<button class="chip${r.tags.includes(t.id) ? " on" : ""}" data-tag="${esc(t.id)}" style="--c:${t.color}"><span class="tag-dot"></span>${esc(t.name)}</button>`).join("") || '<span class="muted small">No tags yet: add some in the Tags tab.</span>';
  renderDrawerView();
}
function renderDrawerView() {
  const r = rows.find((x) => x.pid === drawerPid);
  if (!r) return;
  const out = renderPlayerView(r.s, { isHero: r.isHero, ring: drawerRing, open: drawerOpen });
  drawerRing = out.ring;
  viewBody.innerHTML = out.html;
}
function flushNote() {
  if (!noteTimer || !drawerPid) return;
  clearTimeout(noteTimer);
  noteTimer = null;
  void saveNote(drawerPid, $("d-note").value);
}
async function saveNote(pid, text) {
  const r = rows.find((x) => x.pid === pid);
  const prev = notes[pid];
  const note = {
    playerId: pid,
    displayName: r?.s.displayName ?? prev?.displayName ?? "",
    text,
    colorHex: prev?.colorHex,
    autoTags: prev?.autoTags ?? [],
    updatedAt: Date.now()
  };
  notes[pid] = note;
  await chrome.storage.local.set({ [STORAGE_KEYS.PLAYER_NOTE_PREFIX + pid]: note });
  if (r) r.note = text.trim();
  renderExplorer();
}
async function toggleTag(pid, tagId) {
  const fresh = await getTags();
  const have = new Set(fresh.assigned[pid] ?? []);
  if (have.has(tagId)) have.delete(tagId);
  else have.add(tagId);
  if (have.size) fresh.assigned[pid] = [...have];
  else delete fresh.assigned[pid];
  tags = fresh;
  await saveTags(tags);
  const r = rows.find((x) => x.pid === pid);
  if (r) r.tags = tags.assigned[pid] ?? [];
  renderDrawer();
  renderExplorer();
}
async function deletePlayer(pid) {
  const r = rows.find((x) => x.pid === pid);
  if (!r) return;
  const what = r.isHero ? "your own numbers" : `${r.s.displayName}'s numbers, note and tags`;
  if (!confirm(`Delete ${what}? This cannot be undone (export a backup first if you may want them back).`)) return;
  if (r.isHero) {
    await chrome.storage.local.remove(STORAGE_KEYS.HERO_STATS);
  } else {
    const all = (await chrome.storage.local.get(STORAGE_KEYS.ALL_PLAYER_STATS))[STORAGE_KEYS.ALL_PLAYER_STATS] ?? {};
    delete all[pid];
    await chrome.storage.local.set({ [STORAGE_KEYS.ALL_PLAYER_STATS]: all });
    await chrome.storage.local.remove(STORAGE_KEYS.PLAYER_NOTE_PREFIX + pid);
    const fresh = await getTags();
    delete fresh.assigned[pid];
    await saveTags(fresh);
  }
  await reloadTables();
  closeDrawer();
  await loadAll();
  renderAll();
}
function renderTagsTab() {
  const countOf = (id) => Object.values(tags.assigned).filter((ids) => ids.includes(id)).length;
  $("tag-list").innerHTML = tags.tags.map((t) => `
    <div class="tag-row" data-id="${esc(t.id)}">
      <input type="color" value="${t.color}" data-act="color" title="Colour" />
      <input type="text" value="${esc(t.name)}" data-act="name" maxlength="24" />
      <span class="muted small">${plural(countOf(t.id), "player")}</span>
      <button class="icon" data-act="delete" title="Delete this tag">×</button>
    </div>`).join("") || '<p class="muted">No tags.</p>';
}
function wireTagsTab() {
  const list = $("tag-list");
  const update = async (id, change) => {
    const fresh = await getTags();
    const t = fresh.tags.find((x) => x.id === id);
    if (!t) return;
    change(t);
    tags = fresh;
    await saveTags(tags);
    buildRows();
    renderTagChips();
  };
  list.addEventListener("change", (e) => {
    const input = e.target;
    const id = input.closest(".tag-row")?.dataset.id;
    if (!id) return;
    if (input.dataset.act === "color") void update(id, (t) => {
      t.color = input.value;
    });
    if (input.dataset.act === "name" && input.value.trim()) void update(id, (t) => {
      t.name = input.value.trim();
    });
  });
  list.addEventListener("click", (e) => {
    const btn = e.target.closest('[data-act="delete"]');
    const id = btn?.closest(".tag-row")?.dataset.id;
    if (!id) return;
    const t = tags.tags.find((x) => x.id === id);
    if (!t || !confirm(`Delete the tag "${t.name}"? Players lose it; nothing else changes.`)) return;
    void (async () => {
      const fresh = await getTags();
      fresh.tags = fresh.tags.filter((x) => x.id !== id);
      tags = normalizeTags(fresh);
      await saveTags(tags);
      buildRows();
      renderAll();
    })();
  });
  $("tag-add").addEventListener("submit", (e) => {
    e.preventDefault();
    const name = $("tag-name").value.trim();
    if (!name) return;
    void (async () => {
      const fresh = await getTags();
      fresh.tags.push({ id: newTagId(name, fresh.tags), name, color: $("tag-color").value });
      tags = fresh;
      await saveTags(tags);
      $("tag-name").value = "";
      renderAll();
    })();
  });
}
let pendingImport = null;
let pendingFromCloud = false;
async function exportBackup() {
  const all = await chrome.storage.local.get([STORAGE_KEYS.SEEN_HAND_IDS]);
  const handData = await handDataForBackup();
  const data = {
    app: "pokernow-copilot",
    version: 2,
    exportedAt: Date.now(),
    stats,
    hero,
    notes,
    tags,
    nameMap,
    seenHandIds: all[STORAGE_KEYS.SEEN_HAND_IDS] ?? [],
    ...handData
  };
  const blob = new Blob([JSON.stringify(data)], { type: "application/json" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = `pokernow-copilot-${(/* @__PURE__ */ new Date()).toISOString().slice(0, 10)}.json`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1e4);
}
function parseBackup(text) {
  const o = JSON.parse(text);
  if (o.app !== "pokernow-copilot" || typeof o.stats !== "object" || !o.stats) {
    throw new Error("This is not a PokerNow Copilot backup.");
  }
  const list = (v, ok) => Array.isArray(v) ? v.filter((x) => x && typeof x === "object" && ok(x)) : [];
  return {
    app: "pokernow-copilot",
    version: o.version === 2 ? 2 : 1,
    exportedAt: Number(o.exportedAt) || 0,
    hands: list(o.hands, (h) => typeof h.key === "string" && Array.isArray(h.players)),
    tables: list(o.tables, (t) => typeof t.gameId === "string" && Array.isArray(t.levels)),
    tournaments: list(o.tournaments, (t) => typeof t.slug === "string" && Array.isArray(t.levels)),
    stats: o.stats,
    hero: o.hero ?? null,
    notes: o.notes && typeof o.notes === "object" ? o.notes : {},
    tags: normalizeTags(o.tags),
    nameMap: o.nameMap && typeof o.nameMap === "object" ? o.nameMap : {},
    seenHandIds: Array.isArray(o.seenHandIds) ? o.seenHandIds.filter((x) => typeof x === "string") : []
  };
}
async function importHandData(b) {
  if (!b.hands.length && !b.tables.length && !b.tournaments.length) return "";
  const n2 = await importHands(b.hands);
  const haveT = new Map((await allTournaments()).map((t) => [t.slug, t]));
  await putTournaments(b.tournaments.map((t) => mergeTournament(t, haveT.get(t.slug) ?? t)));
  const haveTables = new Set((await allTables()).map((t) => t.gameId));
  await putTables(b.tables.filter((t) => !haveTables.has(t.gameId)));
  await refreshHandData();
  return ` ${plural(n2, "hand")} added to the hand database.`;
}
async function importAdd(b) {
  const added = Object.keys(b.stats).filter((pid) => !stats[pid]);
  const nextStats = { ...stats };
  for (const pid of added) nextStats[pid] = normalizeStats(b.stats[pid]);
  const fresh = await getTags();
  for (const t of b.tags.tags) if (!fresh.tags.some((x) => x.id === t.id)) fresh.tags.push(t);
  for (const pid of added) if (b.tags.assigned[pid]) fresh.assigned[pid] = b.tags.assigned[pid];
  const noteWrites = {};
  for (const [pid, note] of Object.entries(b.notes)) {
    if (!notes[pid]?.text?.trim() && note?.text) noteWrites[STORAGE_KEYS.PLAYER_NOTE_PREFIX + pid] = note;
  }
  const seen = (await chrome.storage.local.get(STORAGE_KEYS.SEEN_HAND_IDS))[STORAGE_KEYS.SEEN_HAND_IDS] ?? [];
  await chrome.storage.local.set({
    [STORAGE_KEYS.ALL_PLAYER_STATS]: nextStats,
    [STORAGE_KEYS.TAGS]: normalizeTags(fresh),
    [STORAGE_KEYS.SESSION_NAME_MAP]: { ...b.nameMap, ...nameMap },
    // Hands counted on either side stay counted, so a crew hand later is not counted twice.
    [STORAGE_KEYS.SEEN_HAND_IDS]: [.../* @__PURE__ */ new Set([...b.seenHandIds, ...seen])].slice(-5e3),
    ...noteWrites,
    // Your own numbers only when this browser has none yet.
    ...!hero && b.hero ? { [STORAGE_KEYS.HERO_STATS]: b.hero } : {}
  });
  return `Added ${plural(added.length, "player")} and ${plural(Object.keys(noteWrites).length, "note")}.${await importHandData(b)}`;
}
async function importRestore(b) {
  const oldNoteKeys = Object.keys(notes).map((pid) => STORAGE_KEYS.PLAYER_NOTE_PREFIX + pid);
  await chrome.storage.local.remove(oldNoteKeys);
  const noteWrites = {};
  for (const [pid, note] of Object.entries(b.notes)) noteWrites[STORAGE_KEYS.PLAYER_NOTE_PREFIX + pid] = note;
  await chrome.storage.local.set({
    [STORAGE_KEYS.ALL_PLAYER_STATS]: b.stats,
    [STORAGE_KEYS.TAGS]: b.tags,
    [STORAGE_KEYS.SESSION_NAME_MAP]: { ...nameMap, ...b.nameMap },
    [STORAGE_KEYS.SEEN_HAND_IDS]: b.seenHandIds,
    ...noteWrites
  });
  if (b.hero) await chrome.storage.local.set({ [STORAGE_KEYS.HERO_STATS]: b.hero });
  else await chrome.storage.local.remove(STORAGE_KEYS.HERO_STATS);
  return `Restored ${plural(Object.keys(b.stats).length, "player")} and ${plural(Object.keys(b.notes).length, "note")}.${await importHandData(b)}`;
}
async function reloadTables() {
  const tabs = await chrome.tabs.query({ url: "https://*.pokernow.com/*" });
  const msg = { type: "STATS_RELOAD" };
  await Promise.all(tabs.map((t) => t.id == null ? null : chrome.tabs.sendMessage(t.id, msg).catch(() => void 0)));
}
async function renderStorageUse() {
  const bytes = await chrome.storage.local.getBytesInUse(null);
  const quota = chrome.storage.local.QUOTA_BYTES || 10 * 1024 * 1024;
  $("storage-use").textContent = `Numbers, notes and tags: ${(bytes / 1024 / 1024).toFixed(2)} MB of ${(quota / 1024 / 1024).toFixed(0)} MB.`;
  await refreshHandData();
  const est = await navigator.storage?.estimate?.().catch(() => null);
  $("hands-use").textContent = `Hand database: ${plural(storedHandCount(), "hand")}` + (est?.usage ? `, about ${(est.usage / 1024 / 1024).toFixed(1)} MB` : "") + ".";
}
function offerImport(text, source) {
  const status2 = $("import-status");
  pendingImport = null;
  pendingFromCloud = source === "cloud";
  $("import-add").disabled = true;
  $("import-restore").disabled = true;
  const from = source === "file" ? "the file" : "your cloud copy";
  try {
    pendingImport = parseBackup(text);
    const newOnes = Object.keys(pendingImport.stats).filter((pid) => !stats[pid]).length;
    status2.textContent = `${plural(Object.keys(pendingImport.stats).length, "player")} in ${from} (${newOnes} not here yet), ${plural(Object.keys(pendingImport.notes).length, "note")}, ${plural(pendingImport.hands.length, "hand")}, ${source === "file" ? "exported" : "backed up"} ${pendingImport.exportedAt ? new Date(pendingImport.exportedAt).toLocaleString() : "at an unknown time"}. Choose Add missing players or Restore all.`;
    $("import-add").disabled = false;
    $("import-restore").disabled = false;
    if (source === "cloud") $("import-status").closest(".card")?.scrollIntoView({ behavior: "smooth", block: "center" });
  } catch (err) {
    status2.textContent = `Cannot read ${from}: ${err instanceof Error ? err.message : String(err)}`;
  }
}
function wireDataTab() {
  $("export").addEventListener("click", () => void exportBackup());
  const status2 = $("import-status");
  $("import-file").addEventListener("change", async (e) => {
    const file = e.target.files?.[0];
    if (file) offerImport(await file.text(), "file");
  });
  const run2 = async (fn) => {
    if (!pendingImport) return;
    status2.textContent = await fn(pendingImport);
    if (pendingFromCloud) cloudRestored();
    await reloadTables();
    await loadAll();
    renderAll();
  };
  $("import-add").addEventListener("click", () => void run2(importAdd));
  $("import-restore").addEventListener("click", () => {
    if (!confirm("Replace every player's numbers, your notes and tags here with the backup's? What is here now and not in the backup is lost.")) return;
    void run2(importRestore);
  });
  $("wipe-hands").addEventListener("click", () => {
    if (!confirm("Delete every kept hand, with your decisions, and the tables and tournaments read? The players' numbers stay. This cannot be undone.")) return;
    void (async () => {
      closeHandDrawer();
      await clearHandDb();
      await renderStorageUse();
    })();
  });
  $("wipe").addEventListener("click", () => {
    if (!confirm("Delete every player's numbers, your own included? Notes and tags stay. This cannot be undone.")) return;
    void (async () => {
      await chrome.storage.local.set({ [STORAGE_KEYS.ALL_PLAYER_STATS]: {} });
      await chrome.storage.local.remove(STORAGE_KEYS.HERO_STATS);
      await reloadTables();
      closeDrawer();
      await loadAll();
      renderAll();
    })();
  });
}
function renderHelp() {
  const span = (r) => r ? `${r[0]}–${r[1]}%` : "–";
  const stat = Object.keys(STAT_MEANING).map((k) => {
    const m = STAT_MEANING[k];
    const t = k === "RFI" ? null : TYPICAL[k];
    return `<tr><td><b>${esc(m.label)}</b></td><td>${esc(m.measures)}</td><td class="td-num">${t ? span(t.full) : "by seat"}</td><td class="td-num">${t ? span(t.short) : "by seat"}</td><td><span class="hi">↑</span> ${esc(m.high.title)}<br><span class="lo">↓</span> ${esc(m.low.title)}</td></tr>`;
  }).join("");
  const types = Object.keys(TYPE_INFO).map((t) => `<tr><td><span class="type t-${t.toLowerCase()}">${t}</span></td><td>${esc(TYPE_INFO[t].plays)}</td><td>${esc(TYPE_INFO[t].counter)}</td></tr>`).join("");
  $("tab-help").innerHTML = `
    <h2>Where the numbers come from</h2>
    <p>After every hand the extension reads PokerNow's hand log of the table you have open, as a player or watching,
      and counts each player's decisions: whether they put money in, raised, re-raised, bet the flop after raising, folded to a bet, and so on.
      Every hand is counted once, even if the page is reloaded. A player is kept under their PokerNow id, so a new name does not start them from zero;
      the names an id was seen under are listed as "also".</p>

    <h2>What the numbers mean</h2>
    <p>Each number is a share of the chances a player had: VPIP 30 means they put money in 30 times in 100 hands.
      The small "12/35" behind a number is how many times out of how many chances. Below about 10 chances a number is shown faded:
      it can still swing a lot. Normal ranges are for a solid regular game; home games play looser.</p>
    <table class="grid help-table">
      <thead><tr><th>Stat</th><th>Counts</th><th>Normal, full ring</th><th>Normal, 3–6 players</th><th>High / low means</th></tr></thead>
      <tbody>${stat}</tbody>
    </table>

    <h2>Markers</h2>
    <p>A number is only called out when the hands back it. For each number the extension works out the range the true value most likely lies in (a 90% interval).
      <b>● sure</b>: that whole range lies outside normal, so even with few hands an extreme number counts (8 of 8 hands played).
      <b>○ leaning</b>: the number is outside normal but could still be chance. In the tables, gold means above normal, blue below.</p>

    <h2>Player types</h2>
    <table class="grid help-table"><thead><tr><th>Type</th><th>Plays</th><th>Against them</th></tr></thead><tbody>${types}</tbody></table>
    <p>A type is shown from 20 hands on.</p>

    <h2>Ranges</h2>
    <p>The likely range of a raise is the strongest share of starting hands that matches how often the player raises:
      a player who opens 15% from a seat is taken to open the strongest 15%. It is a first guess, not their actual cards;
      the hands they show down will refine it.</p>

    <h2>Hands and your decisions</h2>
    <p>Every hand read at a table is kept in the Hands tab: who sat where with what stack, the action street by street, what was shown and who won.
      When you are seated, the table is also captured at each of your turns, so the hand shows what you knew when you decided:
      your equity (before the flop against one random hand, or against the raiser's likely range when the raiser has enough hands;
      after it against everyone still in), the price of a call, your stack in big blinds and in M, and the read each opponent's badge showed.</p>
    <p>A decision is judged by the pot odds, apart from how the hand ended. A call needs as much equity as its share of the final pot:
      calling 400 into 1,200 needs 25%. <b>Loose call</b>: at least 5 points less equity than the price needed. <b>Tight fold</b>: at least 5 points more.
      In between is <b>close</b>. "Given up by the odds" is what that costs on average: a call with 20% where 25% was needed loses 5% of the final pot each time.
      Bets and raises only get a note (value, thin or bluff), because what they win depends on folds the odds cannot see.
      Implied odds (what a hit draw wins later) are not counted, so a close fold of a draw can still be right.
      A hand you lost with good decisions is the cards; a hand you won with a loose call was still a mistake. Filter for questionable decisions to find them.</p>

    <h2>Blind pressure</h2>
    <p>Open a tournament's lobby once and its structure is kept: starting stack, blind levels and how long each runs.
      The tables you take a seat at from the lobby, or are moved to, are linked to it; a table whose blinds follow the schedule is linked too.
      In the Tables tab you can link one by hand.</p>
    <p><b>The structure</b>: how many big blinds a starting stack begins with, and how fast the big blind doubles.
      Doubling every 8 minutes or faster is hyper, up to about 16 turbo, up to 35 regular. Also shown is when a starting stack
      that has not grown is down to 20 and to 10 big blinds: the clock everyone plays against.
      <b>Your spot</b>: your stack in big blinds and in M (your stack over one orbit of blinds and antes), with Harrington's zones:
      green from M 20 (play every kind of hand), yellow 10–20 (speculative hands lose value), orange 6–10 (raise first in to win the blinds),
      red 1–5 (push or fold), dead under 1. With the time to the next level and what your stack is worth after it.
      Per level, the tournament card adds up your hands, result and what the odds say you gave up, with a running total as a share of the starting stack:
      a call that costs 10 big blinds at 20/40 is a sixth of what you will have at 480/960.</p>

    <h2>Your data</h2>
    <p>Everything stays in this browser: numbers, notes, tags and kept hands. The only thing that leaves it is what you send to the AI
      (the hand, the numbers of the players at the table), and only when you ask for an analysis or switch on auto-analyze.
      Export a backup in the Data tab before you change computers.</p>

    <h2>Cloud and sharing with friends</h2>
    <p>The plan is a crew: friends each bring the hands from their own tables, and everyone sees the combined numbers.
      Hands are the unit that is shared, keyed by table and hand number, so a hand two friends both watched counts once.
      Similar playing patterns and similar names will be listed as possible second accounts, as a hint to look into, never automatically.
      Signing in (Data tab → Cloud) is the first step: an email and password account in the copilot's Firebase project.
      The backup of your own data and the crew follow in the next updates.</p>`;
}
let activeTab = "explorer";
function showTab(tab) {
  activeTab = tab;
  for (const b of document.querySelectorAll(".tabs [data-tab]")) {
    const on = b.dataset.tab === tab;
    b.classList.toggle("on", on);
    b.setAttribute("aria-selected", String(on));
  }
  for (const id of ["explorer", "hands", "tables", "tags", "me", "data", "settings", "help"]) {
    $(`tab-${id}`).hidden = id !== tab;
  }
  if (tab !== "explorer" && drawerPid) closeDrawer();
  if (tab !== "hands") closeHandDrawer();
  if (location.hash !== `#${tab}`) history.replaceState(null, "", `#${tab}`);
  renderActive();
}
function renderActive() {
  switch (activeTab) {
    case "explorer":
      renderExplorer();
      break;
    case "hands":
      void renderHandsTab($("tab-hands"));
      break;
    case "tables":
      void renderTablesTab($("tab-tables"), cursors);
      break;
    case "tags":
      renderTagsTab();
      break;
    case "me":
      void keptHands().then((h) => {
        if (activeTab === "me") renderMyGame($("tab-me"), hero, h);
      });
      break;
    case "data":
      void renderStorageUse();
      break;
  }
}
function renderAll() {
  renderActive();
  if (drawerPid) renderDrawer();
}
function watchStorage() {
  let timer = null;
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== "local") return;
    const relevant = Object.keys(changes).some((k) => k === STORAGE_KEYS.ALL_PLAYER_STATS || k === STORAGE_KEYS.HERO_STATS || k === STORAGE_KEYS.TAGS || k === STORAGE_KEYS.SESSION_NAME_MAP || k === STORAGE_KEYS.HAND_CURSORS);
    if (!relevant || timer) return;
    timer = setTimeout(() => {
      timer = null;
      void loadAll().then(() => {
        if (activeTab === "explorer" || activeTab === "tables") renderActive();
        if (drawerPid) renderDrawer();
      });
    }, LIVE_REFRESH_MS);
  });
}
async function init() {
  await watchCrewNotes(() => {
    buildRows();
    if (activeTab === "explorer") renderActive();
  });
  await loadAll();
  wireExplorer();
  initDrawer();
  wireTagsTab();
  wireDataTab();
  initCloudCard((json) => offerImport(json, "cloud"));
  initSettings();
  renderHelp();
  document.querySelector(".tabs").addEventListener("click", (e) => {
    const tab = e.target.closest("[data-tab]")?.dataset.tab;
    if (tab) showTab(tab);
  });
  window.addEventListener("hashchange", () => {
    const tab = location.hash.slice(1);
    if (tab && tab !== activeTab && document.getElementById(`tab-${tab}`)) showTab(tab);
  });
  watchStorage();
  chrome.runtime.onMessage.addListener((msg) => {
    if (msg.type === "HANDS_CHANGED") void refreshHandData();
  });
  const start = location.hash.slice(1);
  showTab(document.getElementById(`tab-${start}`) ? start : "explorer");
}
void init();
//# sourceMappingURL=database.js.map
