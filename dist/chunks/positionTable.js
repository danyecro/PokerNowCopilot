import { c as cardToString } from "./cardUtils.js";
const SEAT_ORDER = ["EP", "MP", "CO", "BTN", "SB", "BB"];
const RING_ORDER = ["full", "short", "hu"];
const RING_LABEL = {
  full: "Full ring 7+",
  short: "Short 3–6",
  hu: "Heads-up"
};
const THIN = 5;
const n = (v) => v ?? 0;
function esc(s) {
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
  const cols = head.map((h) => typeof h === "string" ? `<th>${h}</th>` : `<th title="${esc(h[1])}">${h[0]}</th>`).join("");
  return `<table class="pos-table"><caption>${esc(title)}</caption><thead><tr>${cols}</tr></thead><tbody>${body.join("")}</tbody>` + (foot ? `<tfoot>${foot}</tfoot>` : "") + "</table>";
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
  return `<span class="${red ? "red" : "blk"}">${esc(cardToString(card))}</span>`;
}
function showdowns(stats, ring) {
  const records = (stats.showdowns ?? []).filter((r) => r.ring === ring).slice(-12).reverse();
  const body = records.map((r) => `<tr><td class="num">#${n(r.handNum)}</td><td class="cards">${r.cards.map(cardHtml).join(" ")}</td><th>${esc(String(r.pos))}</th><td>${esc(String(r.entry))}</td><td>${esc(r.aggressionStreet ?? "–")}</td><td class="${r.won ? "win" : "loss"}">${r.won ? "won" : "lost"}</td><td class="num">${n(r.potBB)}</td></tr>`);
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
export {
  POSITION_LEGEND as P,
  RING_LABEL as R,
  THIN as T,
  renderPostflopTables as a,
  renderSeatTables as b,
  renderShowdownTable as c,
  defaultRing as d,
  ringsWithData as e,
  positionalHands as p,
  renderPositionDetail as r
};
//# sourceMappingURL=positionTable.js.map
