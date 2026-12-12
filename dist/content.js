(function() {
  "use strict";
  const SEL = {
    // ── Root ─────────────────────────────────────────────────
    GAME_ROOT: ".game-main-container.two-color",
    // ── Pot & Blinds ─────────────────────────────────────────
    POT_VALUE: ".table-pot-size .normal-value",
    BLIND_VALUES: ".blind-value .normal-value",
    // [0]=SB, [1]=BB
    // ── Board ────────────────────────────────────────────────
    BOARD: ".table-cards",
    BOARD_CARDS: ".table-cards .card-container.flipped",
    CARD_VALUE: "span.value",
    // within .card-container
    CARD_SUIT: "span.suit:not(.sub-suit)",
    // within .card-container
    // ── Dealer ───────────────────────────────────────────────
    // extract seat number via /dealer-position-(\d+)/ from className
    DEALER_BUTTON: ".dealer-button-ctn",
    // ── Seats ────────────────────────────────────────────────
    SEATS: ".seats",
    ALL_PLAYERS: ".table-player",
    HERO: ".table-player.you-player",
    // ── Per-seat elements ────────────────────────────────────
    // href="/players/{stableId}" — use as cross-session key. PokerNow dropped this
    // link from the seats (checked on a live table, Dec 2026); the id now only
    // appears in the log and on chat authors. Older tables may still have it.
    PLAYER_NAME_LINK: ".table-player-name a",
    // The visible name, present with or without the link.
    PLAYER_NAME_TEXT: ".table-player-name .table-player-name-text",
    PLAYER_STACK: ".table-player-stack .normal-value",
    // only in DOM when player has active bet > 0
    PLAYER_BET: ".table-player-bet-value .normal-value",
    PLAYER_STATUS: "p.table-player-status-icon",
    PLAYER_WIN_COUNT: ".win-count.signal.numbers-signal",
    // ── Cards ────────────────────────────────────────────────
    HERO_CARDS: ".you-player .table-player-cards .card-container",
    OPPONENT_CARDS: ".table-player:not(.you-player) .table-player-cards .card-container",
    // ── Log modal (NOT in DOM when closed — must be opened programmatically) ─
    LOG_OPEN_BUTTON: ".log-button-container .show-log-button",
    LOG_MODAL: ".modal.log-modal",
    LOG_ENTRIES: ".log-modal-entries",
    LOG_ENTRY: ".log-modal-entries .entry-ctn",
    LOG_ENTRY_CONTENT: "p.content",
    LOG_CLOSE_BUTTON: ".modal-button-close",
    // The log shows ONE hand per page. Paging is the only way back in history —
    // the entry list itself does not scroll into older hands.
    // Labels: "« Hand #304" (newer) and "Hand #302 »" (older).
    LOG_PAGINATION_BUTTON: ".log-modal-controls .pagination-button",
    // ── Hero action buttons ──────────────────────────────────
    // The whole .action-buttons block only exists while it is hero's turn; the
    // buttons carry the legal actions and their sizings ("Call 20").
    HERO_DECISION: ".table-player.you-player.decision-current",
    ACTION_BUTTONS: ".action-buttons",
    ACTION_BUTTON: ".action-buttons button.action-button",
    ACTION_SIGNAL: ".action-buttons .action-signal",
    // ── Player notes popover (opens on seat click) ────────────
    NOTES_POPOVER: ".player-controls-popover",
    NOTES_TEXTAREA: ".player-notes textarea",
    NOTE_COLOR_BUTTONS: ".player-note-colors .player-note-color"
  };
  function healthCheck() {
    const gameRoot = document.querySelector(SEL.GAME_ROOT);
    if (!gameRoot) {
      console.warn("[PokerNow Copilot] GAME_ROOT not found — not on a live game page");
      return false;
    }
    return true;
  }
  function reportMissingSelectors() {
    const checks = [
      ["SEATS", SEL.SEATS],
      ["POT_VALUE", SEL.POT_VALUE],
      ["PLAYER_NAME_TEXT", SEL.PLAYER_NAME_TEXT]
    ];
    const missing = checks.filter(([, selector]) => !document.querySelector(selector)).map(([name]) => name);
    if (missing.length > 0) {
      console.warn(`[PokerNow Copilot] Not on the page (yet): ${missing.join(", ")}`);
    }
    return missing;
  }
  const DEFAULT_MODEL = "nvidia/nemotron-3.5-super-vl:free";
  const AVAILABLE_MODELS = [
    // ── OpenRouter FREE (key: sk-or-...) — catalog checked 2026-12-06 ─────────
    // Source: openrouter.ai/models?variant=free. Each id below was confirmed in
    // the public /api/v1/models catalog (chat completions, max_tokens,
    // temperature) and its `reasoning` block read for the flag.
    // Free limits: 20 requests/min and 50/day, or 1000/day once 10 credits have
    // ever been bought — openrouter.ai/docs/api-reference/limits
    //
    // On that page but left out on purpose:
    //   ~recursive/flint-latest:free, recursive/flint-v1.1:free
    //       reasoning is mandatory — it cannot be switched off, so the trace eats
    //       the whole 400–600 token cap; also a coding-agent model
    //   liquid/lfm-3-1.7b:free       mandatory reasoning, and 1.7B is too small
    //   scaledown/toolcall:free      constrained decoder: only ever returns a tool call
    //   perplexity/pplx-decider-*, antdigital/lingdt-*, respan/span-*
    //       scoring models: they answer with probabilities, not chat text
    //   fish-audio/*, heygen/*       speech
    //   nvidia/nemotron-*-embed-*, nvidia/nemotron-3.5-rerank-8b   embeddings / rerank
    { id: "nvidia/nemotron-3.5-super-vl:free", label: "⭐ Nemotron 3.5 Super 120B (Free)", provider: "openrouter", reasoningDefaultOn: true },
    { id: "nvidia/nemotron-3.5-lightning:free", label: "Nemotron 3.5 Lightning 30B (Free, fast)", provider: "openrouter", reasoningDefaultOn: true },
    { id: "baidu/ernie-5.5-flash-preview:free", label: "ERNIE 5.5 Flash (Free, fast)", provider: "openrouter", reasoningDefaultOn: true },
    { id: "nvidia/nemotron-3-ultra-550b-a55b:free", label: "Nemotron 3 Ultra 550B (Free, strongest)", provider: "openrouter", reasoningDefaultOn: true },
    { id: "google/gemma-4-31b-it:free", label: "Gemma 4 31B (Free, no reasoning)", provider: "openrouter" },
    { id: "google/gemma-4-26b-a4b-it:free", label: "Gemma 4 26B (Free, no reasoning)", provider: "openrouter" },
    { id: "nvidia/nemotron-3-nano-omni-30b-a3b-reasoning:free", label: "Nemotron 3 Nano Omni 30B (Free)", provider: "openrouter", reasoningDefaultOn: true },
    { id: "particle-ai/particle-1:free", label: "Particle-1 (Free, coding-tuned)", provider: "openrouter", reasoningDefaultOn: true },
    // The router is not on that page but is a live OpenRouter id (zero-priced in
    // the catalog). It hands the request to any free model that fits it.
    { id: "openrouter/free", label: "Free Models Router (random free model)", provider: "openrouter" },
    // ── OpenRouter PAID (key: sk-or-...) — both ids confirmed 2026-12-06 ──────
    // NOTE: the old 'anthropic/claude-sonnet-4-5' id used the wrong slug shape;
    // the catalog's canonical slug is 'anthropic/claude-sonnet-5-20260630'.
    // Sonnet 5 reasons by default but accepts reasoning off, so it gets the same
    // switch-off as the free models above.
    { id: "anthropic/claude-sonnet-5", label: "Claude Sonnet 5 (Paid)", provider: "openrouter", reasoningDefaultOn: true },
    { id: "openai/gpt-4o", label: "GPT-4o via OpenRouter (Paid)", provider: "openrouter" },
    // ── Anthropic API directly (key: sk-ant-api…) — $ per 1M tokens in / out ──
    { id: "claude-opus-5-5", label: "Claude Opus 5.5 — Anthropic ($4 / $20)", provider: "anthropic" },
    { id: "claude-sonnet-5-5", label: "Claude Sonnet 5.5 — Anthropic ($2 / $10)", provider: "anthropic" },
    { id: "claude-haiku-5-5", label: "Claude Haiku 5.5 — Anthropic, fastest ($0.10 / $0.50)", provider: "anthropic" }
  ];
  const RETIRED_MODELS = {
    // OpenRouter free ids that left the catalog — confirmed absent from
    // /api/v1/models on 2026-12-06. Successors where the family carried on.
    "nvidia/nemotron-3-super-120b-a12b:free": "nvidia/nemotron-3.5-super-vl:free",
    "nvidia/nemotron-3-nano-30b-a3b:free": "nvidia/nemotron-3-nano-omni-30b-a3b-reasoning:free",
    "nvidia/nemotron-nano-9b-v2:free": "nvidia/nemotron-3.5-lightning:free",
    "inclusionai/ling-3.0-flash:free": DEFAULT_MODEL,
    "openai/gpt-oss-20b:free": DEFAULT_MODEL,
    "openai/gpt-oss-120b:free": DEFAULT_MODEL,
    "cohere/north-mini-code:free": DEFAULT_MODEL,
    "nousresearch/hermes-3-llama-3.1-405b:free": DEFAULT_MODEL,
    "meta-llama/llama-3.3-70b-instruct:free": DEFAULT_MODEL,
    "meta-llama/llama-3.2-3b-instruct:free": DEFAULT_MODEL,
    "moonshotai/kimi-k2.6:free": DEFAULT_MODEL,
    "qwen/qwen3-next-80b-a3b-instruct:free": DEFAULT_MODEL,
    // Wrong slug shape
    "anthropic/claude-sonnet-4-5": "anthropic/claude-sonnet-5"
  };
  function isKnownModel(id) {
    return AVAILABLE_MODELS.some((m) => m.id === id);
  }
  const MIN_HANDS_FOR_STATS = 5;
  const MIN_HANDS_FOR_TAGS = 10;
  const HAND_END_DEBOUNCE_MS = 600;
  const LOG_MODAL_TIMEOUT_MS = 3e3;
  const MANUAL_LOG_PULL_HANDS = 10;
  const HAND_CURSOR_GAMES_LIMIT = 50;
  const STORAGE_KEYS = {
    SETTINGS: "copilot_settings",
    ALL_PLAYER_STATS: "copilot_player_stats",
    HERO_STATS: "copilot_hero_stats",
    SESSION_NAME_MAP: "copilot_name_map",
    SEEN_HAND_IDS: "copilot_seen_hand_ids",
    HAND_CURSORS: "copilot_hand_cursors",
    /** Where the table overlay's badges and windows were put. */
    LAYOUT: "copilot_layout",
    PLAYER_NOTE_PREFIX: "player_note_"
  };
  const SUIT_SYMBOL_MAP = {
    "♥": "h",
    "♦": "d",
    "♣": "c",
    "♠": "s"
  };
  const RANK_NORMALIZE = {
    "10": "T",
    "T": "T",
    "J": "J",
    "Q": "Q",
    "K": "K",
    "A": "A",
    "2": "2",
    "3": "3",
    "4": "4",
    "5": "5",
    "6": "6",
    "7": "7",
    "8": "8",
    "9": "9"
  };
  function parseCard(raw) {
    const match = raw.trim().match(/^(\d{1,2}|[TJQKA])([♥♦♣♠])$/);
    if (!match) return null;
    const rank = RANK_NORMALIZE[match[1]];
    const suit = SUIT_SYMBOL_MAP[match[2]];
    if (!rank || !suit) return null;
    return { rank, suit };
  }
  function parseCards(raw) {
    const cleaned = raw.replace(/[\[\]]/g, "");
    return cleaned.split(",").map((s) => parseCard(s.trim())).filter((c) => c !== null);
  }
  const DIRECT_SUITS = /* @__PURE__ */ new Set(["h", "d", "c", "s"]);
  function cardFromDom(el) {
    const cardFace = el.querySelector(".card") ?? el;
    const valueEl = cardFace.querySelector("span.value");
    const suitEl = cardFace.querySelector("span.suit:not(.sub-suit)");
    if (!valueEl || !suitEl) return null;
    const rankRaw = valueEl.textContent?.trim() ?? "";
    const suitRaw = suitEl.textContent?.trim() ?? "";
    const rank = RANK_NORMALIZE[rankRaw];
    const suit = DIRECT_SUITS.has(suitRaw) ? suitRaw : SUIT_SYMBOL_MAP[suitRaw];
    if (!rank || !suit) return null;
    return { rank, suit };
  }
  function cardToString(card) {
    const suitSymbols = { h: "♥", d: "♦", c: "♣", s: "♠" };
    return `${card.rank}${suitSymbols[card.suit]}`;
  }
  function ringSize(playersDealt) {
    if (playersDealt <= 2) return "hu";
    return playersDealt <= 6 ? "short" : "full";
  }
  function middleLabels(count2) {
    switch (count2) {
      case 0:
        return [];
      case 1:
        return ["CO"];
      case 2:
        return ["UTG", "CO"];
      case 3:
        return ["UTG", "HJ", "CO"];
      case 4:
        return ["UTG", "UTG+1", "HJ", "CO"];
      case 5:
        return ["UTG", "UTG+1", "MP", "HJ", "CO"];
      default: {
        const mid = Array.from({ length: Math.max(0, count2 - 4) }, (_, i) => i === 0 ? "MP" : `MP+${i}`);
        return ["UTG", "UTG+1", ...mid, "HJ", "CO"];
      }
    }
  }
  function positionLabels(n2) {
    if (n2 <= 1) return ["BTN"];
    if (n2 === 2) return ["BTN/SB", "BB"];
    return ["BTN", "SB", "BB", ...middleLabels(n2 - 3)];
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
  function assignHandPositions(input) {
    const players = Object.keys(input.seats).sort((a, b) => input.seats[a] - input.seats[b]);
    const n2 = players.length;
    if (n2 < 2) return {};
    const out2 = {};
    const dealer = input.dealer && input.seats[input.dealer] !== void 0 ? input.dealer : void 0;
    if (n2 === 2) {
      const [a, b] = players;
      const btn = dealer ?? input.smallBlindPoster ?? (input.bigBlindPoster === a ? b : a);
      out2[btn] = "BTN";
      out2[btn === a ? b : a] = "BB";
      return out2;
    }
    let bb = input.bigBlindPoster && input.seats[input.bigBlindPoster] !== void 0 ? input.bigBlindPoster : void 0;
    let inferredSb;
    if (!bb && dealer) {
      const d = players.indexOf(dealer);
      inferredSb = players[(d + 1) % n2];
      bb = players[(d + 2) % n2];
    }
    if (!bb) return {};
    const bbIdx = players.indexOf(bb);
    const clockwise = [];
    for (let i = 1; i < n2; i++) clockwise.push(players[(bbIdx + i) % n2]);
    const sbCandidate = input.smallBlindPoster ?? inferredSb;
    const sbPoster = sbCandidate && clockwise.includes(sbCandidate) ? sbCandidate : void 0;
    out2[bb] = "BB";
    if (sbPoster) out2[sbPoster] = "SB";
    const middle = clockwise.filter((p) => p !== sbPoster && p !== dealer);
    if (dealer && dealer !== bb && dealer !== sbPoster) {
      out2[dealer] = "BTN";
    } else if (!dealer && middle.length > 0) {
      out2[middle.pop()] = "BTN";
    }
    const labels = middleLabels(middle.length);
    middle.forEach((p, i) => {
      out2[p] = labels[i];
    });
    return out2;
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
  function newPlayer(ref, hand, ring2) {
    const label = hand.positions[ref] ?? "";
    return {
      ref,
      label,
      bucket: label ? positionBucket(label) : void 0,
      ring: ring2,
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
    const ring2 = ringSize(playersDealt);
    const out2 = {};
    for (const ref of hand.players) out2[ref] = newPlayer(ref, hand, ring2);
    const bucketOfRef = (ref) => {
      const label = ref ? hand.positions[ref] : void 0;
      return label ? positionBucket(label) : void 0;
    };
    let raises2 = 0;
    let limpers = 0;
    let opener;
    let lastRaiser;
    const folded = /* @__PURE__ */ new Set();
    const calledARaise = /* @__PURE__ */ new Set();
    for (const a of hand.actions) {
      if (a.street !== "preflop" || a.type === "post") continue;
      const move = moveOf(a.type);
      const p = out2[a.player];
      if (!move || !p) continue;
      const facing = raises2 === 0 ? limpers === 0 ? "unopened" : "limped" : raises2 === 1 ? "open" : raises2 === 2 ? "3bet" : "4bet+";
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
        if (raises2 === 0) {
          p.limp = true;
          limpers++;
        } else calledARaise.add(a.player);
      } else if (move === "raise") {
        p.vpip = true;
        p.pfr = true;
        raises2++;
        p.raiseLevel = Math.max(p.raiseLevel, raises2);
        if (raises2 === 1) opener = a.player;
        lastRaiser = a.player;
      } else if (move === "fold") {
        folded.add(a.player);
      }
    }
    for (const p of Object.values(out2)) {
      p.entry = p.raiseLevel >= 3 ? "4bet" : p.raiseLevel === 2 ? "3bet" : p.raiseLevel === 1 ? "open" : calledARaise.has(p.ref) ? "call" : p.limp ? "limp" : folded.has(p.ref) ? "fold" : "check";
    }
    const streets = ["flop", "turn", "river"];
    const flopSeen = hand.board.length >= 3;
    const stillIn = new Set(hand.players.filter((r) => !folded.has(r)));
    if (flopSeen) for (const ref of stillIn) out2[ref].sawFlop = true;
    for (const street2 of streets) {
      const acts = hand.actions.filter((a) => a.street === street2);
      if (acts.length === 0) continue;
      const ranked = [...stillIn].map((ref) => ({ ref, rank: hand.positions[ref] ? postflopRank(hand.positions[ref]) : -1 })).sort((x, y) => y.rank - x.rank);
      const lastToAct = ranked[0]?.rank >= 0 ? ranked[0].ref : void 0;
      let betsOnStreet = 0;
      let firstBettor;
      const cbetResponders = /* @__PURE__ */ new Set();
      const isFlop = street2 === "flop";
      const aggressor = lastRaiser;
      let cbetOppDecided = false;
      for (const a of acts) {
        const move = moveOf(a.type);
        const p = out2[a.player];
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
            p.lastAggressionStreet = street2;
            if (betsOnStreet === 0) firstBettor = a.player;
            betsOnStreet++;
            break;
        }
      }
    }
    const survivors = [...stillIn];
    const wentToShowdown = survivors.length >= 2;
    for (const ref of hand.players) {
      const p = out2[ref];
      if (hand.winner.includes(ref)) p.wonPot = true;
      if (wentToShowdown && stillIn.has(ref)) p.showdown = true;
    }
    return { ring: ring2, playersDealt, players: out2 };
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
  const n$3 = (v) => v ?? 0;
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
    const out2 = { ...a };
    for (const [k, v] of Object.entries(b)) {
      if (typeof v === "number") out2[k] = n$3(out2[k]) + v;
    }
    return out2;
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
    for (const [key2, cell] of Object.entries(b.positional ?? {})) {
      positional[key2] = addPosition(positional[key2] ?? emptyPositionCounters(), cell);
    }
    const postflop = { ...a.postflop };
    for (const [key2, cell] of Object.entries(b.postflop ?? {})) {
      postflop[key2] = addCounters(postflop[key2] ?? emptyPostflopCounters(), cell);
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
  function ingestHandForPlayer(player, hand, current2, facts = analyzeHand(hand)) {
    const f = facts.players[player];
    if (!f) return current2;
    const base = normalizeStats(current2);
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
    if (f.limp) c.limp = n$3(c.limp) + 1;
    if (f.rfiOpp) {
      c.rfiOpp = n$3(c.rfiOpp) + 1;
      if (f.rfi) c.rfiAct = n$3(c.rfiAct) + 1;
    }
    if (f.vsOpen) {
      c.threeBetOpp++;
      if (f.vsOpen.move === "raise") c.threeBetAct++;
    }
    if (f.vs3bet) {
      c.fourBetOpp = n$3(c.fourBetOpp) + 1;
      if (f.vs3bet.move === "raise") c.fourBetAct = n$3(c.fourBetAct) + 1;
      if (f.vs3bet.asOpener) {
        c.foldTo3betOpp = n$3(c.foldTo3betOpp) + 1;
        if (f.vs3bet.move === "fold") c.foldTo3betAct = n$3(c.foldTo3betAct) + 1;
      }
    }
    if (f.sawFlop) c.sawFlop = n$3(c.sawFlop) + 1;
    for (const [role, t] of Object.entries(f.postflop)) {
      c.bets += t.bets;
      c.raises += t.raises;
      c.calls += t.calls;
      if (t.cbetOpp) {
        c.cbetMadeOpp = n$3(c.cbetMadeOpp) + 1;
        if (t.cbet) c.cbetMade = n$3(c.cbetMade) + 1;
      }
      if (t.foldToCbetOpp) {
        c.cbetOpp++;
        if (t.foldToCbet) c.cbetFold++;
      }
      const key2 = `${f.ring}:${role}`;
      const cell = { ...stats.postflop?.[key2] ?? emptyPostflopCounters() };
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
      stats.postflop[key2] = cell;
    }
    if (f.showdown) {
      c.showdowns = n$3(c.showdowns) + 1;
      if (f.wonPot) c.showdownWins = n$3(c.showdownWins) + 1;
    }
    if (f.bucket) {
      const key2 = `${f.ring}:${f.bucket}`;
      const cell = {
        ...stats.positional?.[key2] ?? emptyPositionCounters()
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
      stats.positional[key2] = cell;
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
  function computeTags(stats) {
    if (stats.handsSeen < MIN_HANDS_FOR_TAGS) return [];
    const tags = [];
    if (stats.vpip > 0.4 && stats.pfr < 0.12 && stats.af < 1.5) {
      tags.push("Calling station");
    }
    if (stats.foldToCbet > 0.65 && stats.counters.cbetOpp >= 5) {
      tags.push("Folds to turn pressure");
    }
    if (stats.af > 4 && stats.counters.bets + stats.counters.raises >= 8) {
      tags.push("Bombs river");
    }
    if (stats.af > 3 && stats.pfr > 0.25 && stats.vpip > 0.35) {
      tags.push("Bluffs draws");
    }
    if (stats.vpip > 0.3 && stats.pfr < 0.15 && stats.af > 2.5) {
      tags.push("Slowplays monsters");
    }
    return tags;
  }
  const DEFAULT_HUD = {
    scale: 1,
    theme: "blue",
    marks: true,
    edge: true,
    type: true,
    exploit: false,
    spot: true,
    streetStats: false,
    raiseRange: true
  };
  const DEFAULT_SETTINGS = {
    apiKey: "",
    model: "claude-haiku-5-5",
    autoAnalyze: false,
    showOverlays: true,
    // Never auto-acts unless you switch it on (popup or the AFK chip), and it resets
    // to 'off' the moment you touch the table again.
    afkMode: "off",
    goodHandAlert: false,
    alertEquity: 0.6,
    alertPairs: true,
    alertVolume: 0.25,
    hud: DEFAULT_HUD,
    logPullHands: MANUAL_LOG_PULL_HANDS
  };
  function migrateModel(model) {
    if (!model) return DEFAULT_MODEL;
    if (isKnownModel(model)) return model;
    const retired = RETIRED_MODELS[model];
    if (retired) return retired;
    return model.includes("/") ? model : DEFAULT_MODEL;
  }
  async function getSettings() {
    const result = await chrome.storage.local.get(STORAGE_KEYS.SETTINGS);
    return normalizeSettings(result[STORAGE_KEYS.SETTINGS]);
  }
  function normalizeSettings(raw) {
    const stored = raw && typeof raw === "object" ? raw : {};
    const settings = { ...DEFAULT_SETTINGS, ...stored };
    return {
      ...settings,
      // The key field used to be named after the only provider there was.
      apiKey: settings.apiKey || stored.openRouterApiKey || "",
      model: migrateModel(settings.model),
      // Merged field by field, so a badge option added later gets its default.
      hud: { ...DEFAULT_HUD, ...stored.hud ?? {} }
    };
  }
  async function setSettings(settings) {
    await chrome.storage.local.set({ [STORAGE_KEYS.SETTINGS]: settings });
  }
  async function getAllPlayerStats() {
    const result = await chrome.storage.local.get(STORAGE_KEYS.ALL_PLAYER_STATS);
    return result[STORAGE_KEYS.ALL_PLAYER_STATS] ?? {};
  }
  async function saveAllPlayerStats(stats) {
    await chrome.storage.local.set({ [STORAGE_KEYS.ALL_PLAYER_STATS]: stats });
  }
  async function getHeroStats() {
    const result = await chrome.storage.local.get(STORAGE_KEYS.HERO_STATS);
    return result[STORAGE_KEYS.HERO_STATS] ?? null;
  }
  async function saveHeroStats(stats) {
    await chrome.storage.local.set({ [STORAGE_KEYS.HERO_STATS]: stats });
  }
  async function setPlayerNote(note) {
    const key2 = STORAGE_KEYS.PLAYER_NOTE_PREFIX + note.playerId;
    await chrome.storage.local.set({ [key2]: note });
  }
  async function getSeenHandIds() {
    const result = await chrome.storage.local.get(STORAGE_KEYS.SEEN_HAND_IDS);
    const ids = result[STORAGE_KEYS.SEEN_HAND_IDS];
    return Array.isArray(ids) ? ids.filter((id) => typeof id === "string") : [];
  }
  async function saveSeenHandIds(ids) {
    await chrome.storage.local.set({
      [STORAGE_KEYS.SEEN_HAND_IDS]: ids.slice(-5e3)
    });
  }
  async function getHandCursor(gameId) {
    const result = await chrome.storage.local.get(STORAGE_KEYS.HAND_CURSORS);
    const map = result[STORAGE_KEYS.HAND_CURSORS];
    const n2 = map?.[gameId];
    return typeof n2 === "number" && Number.isFinite(n2) && n2 > 0 ? n2 : 0;
  }
  async function setHandCursor(gameId, handNumber) {
    const result = await chrome.storage.local.get(STORAGE_KEYS.HAND_CURSORS);
    const map = { ...result[STORAGE_KEYS.HAND_CURSORS] ?? {} };
    const next = Math.max(handNumber, map[gameId] ?? 0);
    delete map[gameId];
    map[gameId] = next;
    const ids = Object.keys(map);
    for (const stale of ids.slice(0, Math.max(0, ids.length - HAND_CURSOR_GAMES_LIMIT))) delete map[stale];
    await chrome.storage.local.set({ [STORAGE_KEYS.HAND_CURSORS]: map });
  }
  async function getSessionNameMap() {
    const result = await chrome.storage.local.get(STORAGE_KEYS.SESSION_NAME_MAP);
    return result[STORAGE_KEYS.SESSION_NAME_MAP] ?? {};
  }
  async function setSessionNameMap(map) {
    await chrome.storage.local.set({ [STORAGE_KEYS.SESSION_NAME_MAP]: map });
  }
  const seenHandIds = /* @__PURE__ */ new Set();
  let statsCache = {};
  let heroStats$1 = null;
  let heroPlayerId = null;
  let heroName = null;
  let nameToIdMap = {};
  let nameMapSaveTimer = null;
  function updateNameMap(map) {
    nameToIdMap = { ...nameToIdMap, ...map };
    sweepLegacyKeys();
  }
  function lookupPlayerId(displayName) {
    const exact = nameToIdMap[displayName];
    if (exact && exact !== displayName) return exact;
    if (displayName.length < 6) return void 0;
    const hits = Object.keys(nameToIdMap).filter(
      (known) => known !== displayName && nameToIdMap[known] !== known && (known.startsWith(displayName) || displayName.startsWith(known)) && Math.min(known.length, displayName.length) >= 6
    );
    return hits.length === 1 ? nameToIdMap[hits[0]] : void 0;
  }
  function learnIdentities(hand) {
    let changed = false;
    for (const ref of hand.players) {
      const identity = hand.identities[ref];
      if (!identity || identity.playerId === identity.displayName) continue;
      if (nameToIdMap[identity.displayName] !== identity.playerId) changed = true;
      delete nameToIdMap[identity.displayName];
      nameToIdMap[identity.displayName] = identity.playerId;
    }
    if (changed) scheduleNameMapSave();
  }
  function scheduleNameMapSave() {
    if (nameMapSaveTimer) return;
    nameMapSaveTimer = setTimeout(() => {
      nameMapSaveTimer = null;
      const entries2 = Object.entries(nameToIdMap);
      setSessionNameMap(Object.fromEntries(entries2.slice(-600))).catch(() => {
      });
    }, 1500);
  }
  function setHeroName(name) {
    heroName = name.trim() || null;
  }
  function isHeroPlayer(playerId, displayName) {
    if (heroPlayerId !== null && playerId === heroPlayerId) return true;
    if (heroName !== null && displayName === heroName) {
      if (playerId !== displayName) setHeroPlayerId(playerId);
      return true;
    }
    return false;
  }
  function sweepLegacyKeys() {
    let changed = false;
    for (const [name, id] of Object.entries(nameToIdMap)) {
      if (name === id || !statsCache[name]) continue;
      if (heroPlayerId !== null && id === heroPlayerId) {
        const base = heroStats$1 ?? createEmptyStats(id, name);
        heroStats$1 = { ...absorbLegacy(base, name, id) };
        heroStats$1.tags = computeTags(heroStats$1);
        saveHeroStats(heroStats$1).catch(() => {
        });
      } else {
        const base = statsCache[id] ?? createEmptyStats(id, name);
        statsCache[id] = absorbLegacy(base, name, id);
      }
      changed = true;
    }
    if (changed) saveAllPlayerStats(statsCache).catch(() => {
    });
  }
  function setHeroPlayerId(id) {
    if (!id) return;
    heroPlayerId = id;
    const stray = statsCache[id];
    if (stray) {
      heroStats$1 = heroStats$1 ? mergeStats(heroStats$1, stray) : stray;
      delete statsCache[id];
      saveHeroStats(heroStats$1).catch(() => {
      });
      saveAllPlayerStats(statsCache).catch(() => {
      });
    }
  }
  async function reloadFromStorage() {
    statsCache = {};
    heroStats$1 = null;
    await loadFromStorage();
  }
  async function loadFromStorage() {
    try {
      const stored = await getAllPlayerStats();
      statsCache = Object.fromEntries(
        Object.entries(stored).map(([id, s]) => [id, normalizeStats(s)])
      );
      const hero2 = await getHeroStats();
      heroStats$1 = hero2 ? normalizeStats(hero2) : null;
      if (heroStats$1 && heroStats$1.playerId && heroStats$1.playerId !== heroStats$1.displayName) {
        heroPlayerId = heroStats$1.playerId;
      }
      nameToIdMap = { ...await getSessionNameMap(), ...nameToIdMap };
      for (const id of await getSeenHandIds()) seenHandIds.add(id);
    } catch {
      statsCache = {};
      heroStats$1 = null;
    }
  }
  function resolveIdentity(logRef, hand) {
    const fromLog = hand.identities[logRef];
    const displayName = fromLog?.displayName ?? logRef;
    if (fromLog && fromLog.playerId !== fromLog.displayName) return fromLog;
    const domId = nameToIdMap[displayName];
    return { displayName, playerId: domId ?? displayName };
  }
  function absorbLegacy(target, displayName, playerId) {
    if (displayName === playerId) return target;
    const legacy = statsCache[displayName];
    if (!legacy) return target;
    delete statsCache[displayName];
    console.info(
      `[Copilot] Migrated legacy stats "${displayName}" (n=${legacy.handsSeen}) → ${playerId}`
    );
    return mergeStats(target, legacy);
  }
  function ingestHand(hand) {
    learnIdentities(hand);
    if (seenHandIds.has(hand.handId)) {
      return { opponentStats: { ...statsCache }, heroStats: heroStats$1, ingested: false };
    }
    seenHandIds.add(hand.handId);
    saveSeenHandIds([...seenHandIds]).catch(() => {
    });
    const facts = analyzeHand(hand);
    for (const logRef of hand.players) {
      const { playerId, displayName } = resolveIdentity(logRef, hand);
      const isHero = isHeroPlayer(playerId, displayName);
      if (isHero) {
        let current2 = heroStats$1 ?? createEmptyStats(playerId, displayName);
        current2 = absorbLegacy(current2, displayName, playerId);
        const updated = ingestHandForPlayer(logRef, hand, current2, facts);
        heroStats$1 = { ...updated, playerId, displayName, tags: computeTags(updated) };
        saveHeroStats(heroStats$1).catch(() => {
        });
      } else {
        let current2 = statsCache[playerId] ?? createEmptyStats(playerId, displayName);
        current2 = absorbLegacy(current2, displayName, playerId);
        const updated = ingestHandForPlayer(logRef, hand, current2, facts);
        statsCache[playerId] = { ...updated, playerId, displayName, tags: computeTags(updated) };
      }
    }
    saveAllPlayerStats(statsCache).catch(() => {
    });
    return { opponentStats: { ...statsCache }, heroStats: heroStats$1, ingested: true };
  }
  function getAllStats() {
    return { ...statsCache };
  }
  function heroIdentity() {
    return { playerId: heroPlayerId, name: heroName };
  }
  function getHeroStatsSnapshot() {
    return heroStats$1;
  }
  const KIND_CLASSES = ["fold", "check", "call", "raise", "bet", "allin"];
  function isHeroTurn(root = document) {
    return root.querySelector(SEL.HERO_DECISION) !== null;
  }
  function classifyButton(btn) {
    for (const kind of KIND_CLASSES) {
      if (btn.classList.contains(kind)) return kind;
    }
    const text = btn.textContent?.toLowerCase() ?? "";
    if (/all\s*-?\s*in/.test(text)) return "allin";
    return null;
  }
  function parseAmount(label) {
    const match = label.replace(/,/g, "").match(/(\d+(?:\.\d+)?)/);
    if (!match) return void 0;
    const n2 = parseFloat(match[1]);
    return Number.isFinite(n2) ? n2 : void 0;
  }
  function readAvailableActions(root = document) {
    const options = [];
    root.querySelectorAll(SEL.ACTION_BUTTON).forEach((btn) => {
      const kind = classifyButton(btn);
      if (!kind) return;
      const label = btn.textContent?.trim() ?? "";
      const amount = parseAmount(label);
      options.push({
        kind,
        label,
        ...amount !== void 0 ? { amount } : {},
        disabled: btn.disabled
      });
    });
    return options;
  }
  const HIGHLIGHT_CLASS = "copilot-suggested";
  const STYLE_ID = "copilot-action-style";
  function ensureStyle() {
    if (document.getElementById(STYLE_ID)) return;
    const style = document.createElement("style");
    style.id = STYLE_ID;
    style.textContent = `
    .${HIGHLIGHT_CLASS} {
      outline: 3px solid #34d399 !important;
      outline-offset: 2px !important;
      box-shadow: 0 0 12px rgba(52, 211, 153, 0.9) !important;
      animation: copilot-pulse 1.2s ease-in-out infinite;
    }
    @keyframes copilot-pulse {
      0%, 100% { outline-color: #34d399; }
      50%      { outline-color: #a7f3d0; }
    }
  `;
    document.head.appendChild(style);
  }
  function clearActionHighlight(root = document) {
    root.querySelectorAll(`.${HIGHLIGHT_CLASS}`).forEach((el) => el.classList.remove(HIGHLIGHT_CLASS));
  }
  function findActionButton(kind, root = document) {
    const match = Array.from(root.querySelectorAll(SEL.ACTION_BUTTON)).find(
      (btn) => !btn.disabled && classifyButton(btn) === kind
    );
    return match ?? null;
  }
  function highlightAction(kind, root = document) {
    ensureStyle();
    clearActionHighlight(root);
    const match = findActionButton(kind, root);
    if (!match) return false;
    match.classList.add(HIGHLIGHT_CLASS);
    return true;
  }
  function readSeatIdentity(playerEl) {
    const link = playerEl.querySelector(SEL.PLAYER_NAME_LINK);
    const nameEl = link ?? playerEl.querySelector(SEL.PLAYER_NAME_TEXT);
    const displayName = nameEl?.textContent?.trim() ?? "";
    const domId = link?.getAttribute("href")?.split("/").pop() ?? "";
    return {
      displayName,
      playerId: domId || (displayName ? lookupPlayerId(displayName) ?? "" : ""),
      idFromDom: domId !== ""
    };
  }
  function extractDisplayName(playerEl) {
    return readSeatIdentity(playerEl).displayName;
  }
  function extractNumber(el, selector) {
    const valueEl = el ? el.querySelector(selector) : document.querySelector(selector);
    const text = valueEl?.textContent?.trim().replace(/,/g, "") ?? "0";
    return parseFloat(text) || 0;
  }
  function readCards(containerEl, selector) {
    if (!containerEl) return [];
    const cards = [];
    containerEl.querySelectorAll(selector).forEach((el) => {
      const card = cardFromDom(el);
      if (card) cards.push(card);
    });
    return cards;
  }
  function detectStreet(boardCards) {
    if (boardCards.length === 0) return "preflop";
    if (boardCards.length === 3) return "flop";
    if (boardCards.length === 4) return "turn";
    return "river";
  }
  function extractDealerSeat() {
    const btn = document.querySelector(SEL.DEALER_BUTTON);
    if (!btn) return void 0;
    const match = btn.className.match(/dealer-position-(\d+)/);
    return match ? parseInt(match[1]) : void 0;
  }
  function snapshotGameState() {
    const blindEls = document.querySelectorAll(SEL.BLIND_VALUES);
    const smallBlind = parseFloat(blindEls[0]?.textContent?.trim() ?? "0") || 0;
    const bigBlind = parseFloat(blindEls[1]?.textContent?.trim() ?? "0") || 0;
    const boardCards = readCards(document, SEL.BOARD_CARDS);
    const street2 = detectStreet(boardCards);
    const heroEl = document.querySelector(SEL.HERO);
    const heroCards = heroEl ? (() => {
      const cards = readCards(heroEl, ".table-player-cards .card-container");
      return cards.length === 2 ? [cards[0], cards[1]] : void 0;
    })() : void 0;
    const pot = extractNumber(null, SEL.POT_VALUE);
    const buttonSeat = extractDealerSeat();
    const seats = [];
    const nameToIdMap2 = {};
    document.querySelectorAll(SEL.ALL_PLAYERS).forEach((playerEl) => {
      const identity = readSeatIdentity(playerEl);
      const displayName = identity.displayName;
      if (!displayName) return;
      const playerId = identity.playerId || displayName;
      if (identity.idFromDom) nameToIdMap2[displayName] = playerId;
      const seatMatch = playerEl.className.match(/table-player-(\d+)/);
      const seatIndex = seatMatch ? parseInt(seatMatch[1]) : 0;
      const isHero = playerEl.classList.contains("you-player");
      const hasFolded = playerEl.classList.contains("fold");
      const stack = extractNumber(playerEl, SEL.PLAYER_STACK);
      const currentBet = extractNumber(playerEl, SEL.PLAYER_BET);
      seats.push({
        playerId,
        displayName,
        seatIndex,
        stack,
        currentBet,
        isHero,
        isActive: !hasFolded,
        hasFolded
      });
    });
    const toActEl = document.querySelector(".table-player.decision-current");
    const toAct = toActEl ? extractDisplayName(toActEl) : void 0;
    assignPositions(seats, buttonSeat);
    const heroTurn = isHeroTurn();
    const availableActions = heroTurn ? readAvailableActions() : [];
    return {
      gameState: {
        heroCards,
        board: boardCards,
        pot,
        street: street2,
        toAct,
        buttonSeat,
        seats,
        bigBlind,
        smallBlind,
        isHeroTurn: heroTurn,
        availableActions
      },
      nameToIdMap: nameToIdMap2
    };
  }
  function assignPositions(seats, buttonSeat) {
    if (buttonSeat === void 0 || seats.length < 2) return;
    const occupiedIndices = seats.map((s) => s.seatIndex).sort((a, b) => a - b);
    const n2 = occupiedIndices.length;
    if (n2 < 2) return;
    let btnIdx = occupiedIndices.indexOf(buttonSeat);
    if (btnIdx === -1) {
      for (let i = 0; i < n2; i++) {
        if (occupiedIndices[i] > buttonSeat) {
          btnIdx = i;
          break;
        }
      }
      if (btnIdx === -1) btnIdx = 0;
    }
    const labels = positionLabels(n2);
    for (let i = 0; i < n2; i++) {
      const seatIdx = occupiedIndices[(btnIdx + i) % n2];
      const seat = seats.find((s) => s.seatIndex === seatIdx);
      if (seat) seat.position = labels[i];
    }
  }
  let observer$1 = null;
  let debounceTimer = null;
  let potWasSignificant = false;
  const POT_THRESHOLD = 10;
  function startWatching(onHandEnd2) {
    if (observer$1) return;
    const seatsEl = document.querySelector(SEL.SEATS);
    if (!seatsEl) {
      console.warn("[Copilot] .seats not found, watcher not started");
      return;
    }
    observer$1 = new MutationObserver(() => checkHandEnd(onHandEnd2));
    observer$1.observe(seatsEl, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ["class"]
    });
    const potContainer = document.querySelector(".table-pot-size");
    if (potContainer) {
      observer$1.observe(potContainer, { childList: true, subtree: true, characterData: true });
    }
  }
  function readPot() {
    const text = document.querySelector(SEL.POT_VALUE)?.textContent?.trim().replace(/,/g, "") ?? "0";
    return parseFloat(text) || 0;
  }
  function checkHandEnd(onHandEnd2) {
    const pot = readPot();
    if (pot > POT_THRESHOLD) {
      potWasSignificant = true;
      return;
    }
    if (potWasSignificant && countActiveBets() === 0) {
      potWasSignificant = false;
      scheduleHandEnd(onHandEnd2);
    }
  }
  function countActiveBets() {
    return Array.from(document.querySelectorAll(SEL.PLAYER_BET)).filter((el) => (parseFloat(el.textContent?.replace(/,/g, "") ?? "0") || 0) > 0).length;
  }
  function scheduleHandEnd(onHandEnd2) {
    if (debounceTimer) clearTimeout(debounceTimer);
    debounceTimer = setTimeout(() => {
      debounceTimer = null;
      onHandEnd2();
    }, HAND_END_DEBOUNCE_MS);
  }
  const STREET_CHANGE_DEBOUNCE_MS = 500;
  let streetObserver = null;
  let streetDebounceTimer = null;
  let lastStreet = null;
  function startStreetWatcher(onStreetChange2) {
    if (streetObserver) return;
    const boardEl = document.querySelector(SEL.BOARD);
    if (!boardEl) {
      console.warn("[Copilot] .table-cards not found, street watcher not started");
      return;
    }
    lastStreet = currentStreet();
    streetObserver = new MutationObserver(() => {
      if (streetDebounceTimer) clearTimeout(streetDebounceTimer);
      streetDebounceTimer = setTimeout(() => {
        const street2 = currentStreet();
        if (street2 !== lastStreet) {
          lastStreet = street2;
          onStreetChange2(street2);
        }
      }, STREET_CHANGE_DEBOUNCE_MS);
    });
    streetObserver.observe(boardEl, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ["class"]
    });
  }
  function currentStreet() {
    return detectStreet(readCards(document, SEL.BOARD_CARDS));
  }
  const TURN_SETTLE_MS = 250;
  let turnObserver = null;
  let turnTimer = null;
  let heroWasToAct = false;
  function startTurnWatcher(onHeroTurn2, onTurnEnd2) {
    if (turnObserver) return;
    const seatsEl = document.querySelector(SEL.SEATS);
    if (!seatsEl) {
      console.warn("[Copilot] .seats not found, turn watcher not started");
      return;
    }
    heroWasToAct = document.querySelector(SEL.HERO_DECISION) !== null;
    turnObserver = new MutationObserver(() => {
      const isHeroTurn2 = document.querySelector(SEL.HERO_DECISION) !== null;
      if (!isHeroTurn2) {
        if (heroWasToAct) {
          if (turnTimer) {
            clearTimeout(turnTimer);
            turnTimer = null;
          }
          onTurnEnd2?.();
        }
        heroWasToAct = false;
        return;
      }
      if (heroWasToAct) return;
      heroWasToAct = true;
      if (turnTimer) clearTimeout(turnTimer);
      turnTimer = setTimeout(() => {
        turnTimer = null;
        if (document.querySelector(SEL.HERO_DECISION)) onHeroTurn2();
      }, TURN_SETTLE_MS);
    });
    turnObserver.observe(document.body, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ["class", "disabled"]
    });
  }
  const TABLE_THROTTLE_MS = 350;
  let tableObserver = null;
  let tableTimer = null;
  function startTableWatcher(onChange2) {
    if (tableObserver) return;
    const tableEl = document.querySelector(".table") ?? document.querySelector(SEL.SEATS);
    if (!tableEl) {
      console.warn("[Copilot] .table not found, table watcher not started");
      return;
    }
    tableObserver = new MutationObserver(() => {
      if (tableTimer) return;
      tableTimer = setTimeout(() => {
        tableTimer = null;
        onChange2();
      }, TABLE_THROTTLE_MS);
    });
    tableObserver.observe(tableEl, {
      childList: true,
      subtree: true,
      characterData: true,
      attributes: true,
      attributeFilter: ["class"]
    });
  }
  const AFK_GRACE_MS = 1500;
  const BADGE_ID = "copilot-afk-badge";
  function planAfkAction(mode, actions) {
    if (mode === "off" || !actions) return null;
    const enabled = actions.filter((a) => !a.disabled);
    const check = enabled.find((a) => a.kind === "check") ?? null;
    const fold2 = enabled.find((a) => a.kind === "fold") ?? null;
    return mode === "check-fold" ? check ?? fold2 : fold2 ?? check;
  }
  let pending$1 = null;
  let detachCancel = null;
  function cleanup() {
    if (pending$1) {
      clearTimeout(pending$1);
      pending$1 = null;
    }
    detachCancel?.();
    detachCancel = null;
    document.getElementById(BADGE_ID)?.remove();
  }
  function cancelAfkAction() {
    cleanup();
  }
  function scheduleAfkAction(mode, actions, onUserReturned, findButton) {
    cleanup();
    const plan = planAfkAction(mode, actions);
    if (!plan) return;
    showBadge(plan.label);
    const abort = (e) => {
      if (e.composedPath().some((n2) => n2 instanceof HTMLElement && n2.hasAttribute("data-copilot-afk"))) return;
      cleanup();
      console.log("[Copilot] AFK cancelled — you are back. Auto-action disabled.");
      onUserReturned();
    };
    window.addEventListener("keydown", abort, { capture: true });
    window.addEventListener("pointerdown", abort, { capture: true });
    detachCancel = () => {
      window.removeEventListener("keydown", abort, { capture: true });
      window.removeEventListener("pointerdown", abort, { capture: true });
    };
    pending$1 = setTimeout(() => {
      pending$1 = null;
      const btn = findButton(plan.kind);
      if (!btn || btn.disabled) {
        cleanup();
        return;
      }
      console.log(`[Copilot] AFK: clicking "${plan.label}"`);
      btn.click();
      cleanup();
    }, AFK_GRACE_MS);
  }
  function showBadge(label) {
    document.getElementById(BADGE_ID)?.remove();
    const badge = document.createElement("div");
    badge.id = BADGE_ID;
    badge.textContent = `AFK — "${label}" in ${(AFK_GRACE_MS / 1e3).toFixed(1)}s · press any key to cancel`;
    badge.style.cssText = [
      "position:fixed",
      "top:12px",
      "left:50%",
      "transform:translateX(-50%)",
      "z-index:2147483647",
      "padding:7px 14px",
      "border-radius:6px",
      "background:#7c2d12",
      "color:#fed7aa",
      "border:1px solid #ea580c",
      "font:600 12px/1.2 system-ui,sans-serif",
      "letter-spacing:0.3px",
      "box-shadow:0 2px 12px rgba(0,0,0,0.5)",
      "pointer-events:none"
    ].join(";");
    document.body.appendChild(badge);
  }
  const LOG_PATTERNS = {
    HAND_START: /^-- starting hand #(\d+) \(id: ([a-z0-9]+)\)\s+(.+?) \(dealer: (.+?)\) --$/,
    HAND_START_DEAD: /^-- starting hand #(\d+) \(id: ([a-z0-9]+)\)\s+(.+?) \(dead button\) --$/,
    HAND_END: /^-- ending hand #(\d+) --$/,
    STACKS: /^Player stacks: (.+)$/,
    HERO_CARDS: /^Your hand is (.+)$/,
    // A player who cannot cover the blind posts what he has: "… of 11 and go all in".
    // Missing that suffix dropped the whole post, so the pot came out short and the
    // big blind could not be told from the other players.
    POSTS_SB: /^(.+?) posts a small blind of (\d+)(?: and (?:is|go(?:es)?) all in)?$/,
    POSTS_BB: /^(.+?) posts a big blind of (\d+)(?: and (?:is|go(?:es)?) all in)?$/,
    POSTS_MISSED_BB: /^(.+?) posts a missed big blind of (\d+)(?: and (?:is|go(?:es)?) all in)?$/,
    POSTS_MISSED_SB: /^(.+?) posts a missing small blind of (\d+)(?: and (?:is|go(?:es)?) all in)?$/,
    // Tournament antes: dead money, not a bet.
    POSTS_ANTE: /^(.+?) posts an ante of (\d+)(?: and (?:is|go(?:es)?) all in)?$/,
    RAISES_TO: /^(.+?) raises to (\d+)$/,
    BETS: /^(.+?) bets (\d+)$/,
    CALLS: /^(.+?) calls (\d+)$/,
    FOLDS: /^(.+?) folds$/,
    CHECKS: /^(.+?) checks$/,
    // PokerNow is not consistent here: "and is all in" in some lines, "and go all
    // in" in others. Missing a variant is expensive — the line then matches no
    // pattern at all and the whole raise/call disappears from the hand.
    ALL_IN: /^(.+?) (?:calls|raises to|bets) (\d+) and (?:is|go(?:es)?) all in$/,
    FLOP: /^Flop:\s+\[(.+?)\]$/,
    TURN: /^Turn: .+? \[(.+?)\]$/,
    RIVER: /^River: .+? \[(.+?)\]$/,
    SHOWS: /^(.+?) shows a (.+?)\.$/,
    COLLECTED: /^(.+?) collected (\d+) from pot(?: with (.+?))?$/,
    JOINED: /^The player (.+?) joined the game with a stack of (\d+)\.$/,
    QUITS: /^The player (.+?) quits the game with a stack of (\d+)\.$/,
    // The part of a bet nobody called goes back to the bettor; it was never at risk.
    UNCALLED: /^Uncalled bet of (\d+) returned to (.+)$/,
    // Tournament blind levels. Logged between hands, occasionally inside one's page.
    BLIND_CHANGE: /^The game's (small|big) blind was changed from (\d+) to (\d+)\.$/,
    // Printed when the seat after the button is empty, so nobody posts the small blind.
    DEAD_SB: /^Dead Small Blind$/
  };
  const STACK_ENTRY = /#(\d+) ("(?:.+?) @ [A-Za-z0-9_-]+")\s*\((\d+)\)/g;
  const STACK_ENTRY_NO_ID = /#(\d+) (.+?)\s*\((\d+)\)/g;
  function parseLogPlayer(raw) {
    const unquoted = raw.trim().replace(/^"(.*)"$/, "$1");
    const at = unquoted.lastIndexOf(" @ ");
    if (at === -1) {
      return { displayName: unquoted, playerId: unquoted };
    }
    return {
      displayName: unquoted.slice(0, at).trim(),
      playerId: unquoted.slice(at + 3).trim()
    };
  }
  function tokenizeLine(rawLine) {
    const line = rawLine.trim();
    const p = LOG_PATTERNS;
    let m;
    m = line.match(p.HAND_START);
    if (m) return { type: "hand_start", handNum: +m[1], handId: m[2], dealer: m[4] };
    m = line.match(p.HAND_START_DEAD);
    if (m) return { type: "hand_start", handNum: +m[1], handId: m[2], dealer: "" };
    m = line.match(p.HAND_END);
    if (m) return { type: "hand_end", handNum: +m[1] };
    m = line.match(p.STACKS);
    if (m) return { type: "stacks", entries: parseStackEntries(m[1]) };
    m = line.match(p.HERO_CARDS);
    if (m) return { type: "hero_cards", raw: m[1] };
    const postsAllIn = / all in$/.test(line);
    m = line.match(p.POSTS_SB);
    if (m) return { type: "post", player: m[1], amount: +m[2], blind: "sb", isAllIn: postsAllIn };
    m = line.match(p.POSTS_BB);
    if (m) return { type: "post", player: m[1], amount: +m[2], blind: "bb", isAllIn: postsAllIn };
    m = line.match(p.POSTS_MISSED_BB);
    if (m) return { type: "post", player: m[1], amount: +m[2], blind: "missed_bb", isAllIn: postsAllIn };
    m = line.match(p.POSTS_MISSED_SB);
    if (m) return { type: "post", player: m[1], amount: +m[2], blind: "missed_sb", isAllIn: postsAllIn };
    m = line.match(p.POSTS_ANTE);
    if (m) return { type: "ante", player: m[1], amount: +m[2], isAllIn: postsAllIn };
    m = line.match(p.ALL_IN);
    if (m) {
      const actionType = line.includes("calls") ? "call" : line.includes("raises") ? "raise" : "bet";
      return { type: "action", player: m[1], actionType, amount: +m[2], isAllIn: true };
    }
    m = line.match(p.RAISES_TO);
    if (m) return { type: "action", player: m[1], actionType: "raise", amount: +m[2], isAllIn: false };
    m = line.match(p.BETS);
    if (m) return { type: "action", player: m[1], actionType: "bet", amount: +m[2], isAllIn: false };
    m = line.match(p.CALLS);
    if (m) return { type: "action", player: m[1], actionType: "call", amount: +m[2], isAllIn: false };
    m = line.match(p.FOLDS);
    if (m) return { type: "action", player: m[1], actionType: "fold", isAllIn: false };
    m = line.match(p.CHECKS);
    if (m) return { type: "action", player: m[1], actionType: "check", isAllIn: false };
    m = line.match(p.FLOP);
    if (m) return { type: "street", street: "flop", cardsRaw: m[1] };
    m = line.match(p.TURN);
    if (m) return { type: "street", street: "turn", cardsRaw: m[1] };
    m = line.match(p.RIVER);
    if (m) return { type: "street", street: "river", cardsRaw: m[1] };
    m = line.match(p.SHOWS);
    if (m) return { type: "shows", player: m[1], cardsRaw: m[2] };
    m = line.match(p.COLLECTED);
    if (m) return { type: "collected", player: m[1], amount: +m[2], handDesc: m[3] };
    m = line.match(p.JOINED);
    if (m) return { type: "joined", player: m[1], stack: +m[2] };
    m = line.match(p.QUITS);
    if (m) return { type: "quit", player: m[1], stack: +m[2] };
    m = line.match(p.UNCALLED);
    if (m) return { type: "uncalled", player: m[2], amount: +m[1] };
    m = line.match(p.BLIND_CHANGE);
    if (m) return { type: "blind_change", blind: m[1] === "small" ? "sb" : "bb", from: +m[2], to: +m[3] };
    if (p.DEAD_SB.test(line)) return { type: "dead_blind" };
    return { type: "unknown" };
  }
  function parseStackEntries(text) {
    const read = (source) => {
      const entries2 = [];
      const re = new RegExp(source, "g");
      let entry;
      while ((entry = re.exec(text)) !== null) {
        entries2.push({ seat: +entry[1], name: entry[2], stack: +entry[3] });
      }
      return entries2;
    };
    const withIds = read(STACK_ENTRY.source);
    return withIds.length > 0 ? withIds : read(STACK_ENTRY_NO_ID.source);
  }
  function parseHand(lines) {
    let handId = "";
    let handNum = 0;
    let startedAt = Date.now();
    const players = [];
    const seats = {};
    const stacks = {};
    let dealer;
    let smallBlindPoster;
    let bigBlindPoster;
    let smallBlind = 0;
    let bigBlind = 0;
    let smallBlindShort = false;
    let bigBlindShort = false;
    let heroCards;
    const board = [];
    const actions = [];
    const winner = [];
    const showdownCards = {};
    let currentStreet2 = "preflop";
    let actionOrder = 0;
    let foundStart = false;
    let collectedTotal = 0;
    const collected = {};
    let ante = 0;
    const identities = {};
    let streetBets = {};
    const committed = {};
    const closeStreet = () => {
      for (const [p, v] of Object.entries(streetBets)) committed[p] = (committed[p] ?? 0) + v;
      streetBets = {};
    };
    const note = (raw) => {
      if (!identities[raw]) identities[raw] = parseLogPlayer(raw);
      if (!players.includes(raw)) players.push(raw);
    };
    for (const line of lines) {
      const token = tokenizeLine(line);
      switch (token.type) {
        case "hand_start":
          foundStart = true;
          handId = token.handId;
          handNum = token.handNum;
          startedAt = Date.now();
          dealer = token.dealer || void 0;
          break;
        case "stacks":
          for (const e of token.entries) {
            note(e.name);
            seats[e.name] = e.seat;
            stacks[e.name] = e.stack;
          }
          break;
        case "hero_cards": {
          const cards = parseCards(token.raw);
          if (cards.length === 2) heroCards = [cards[0], cards[1]];
          break;
        }
        case "post":
          actions.push({
            player: token.player,
            street: "preflop",
            type: "post",
            amount: token.amount,
            isAllIn: token.isAllIn,
            order: actionOrder++
          });
          note(token.player);
          if (token.blind === "sb") {
            smallBlindPoster = token.player;
            smallBlind = token.amount;
            smallBlindShort = token.isAllIn;
            streetBets[token.player] = token.amount;
          } else if (token.blind === "bb") {
            bigBlindPoster = token.player;
            bigBlind = token.amount;
            bigBlindShort = token.isAllIn;
            streetBets[token.player] = token.amount;
          } else {
            committed[token.player] = (committed[token.player] ?? 0) + token.amount;
          }
          break;
        case "ante":
          note(token.player);
          committed[token.player] = (committed[token.player] ?? 0) + token.amount;
          if (!token.isAllIn) ante = Math.max(ante, token.amount);
          break;
        case "action":
          note(token.player);
          actions.push({
            player: token.player,
            street: currentStreet2,
            type: token.actionType,
            amount: token.amount,
            isAllIn: token.isAllIn,
            order: actionOrder++
          });
          if (token.amount && (token.actionType === "call" || token.actionType === "bet" || token.actionType === "raise")) {
            streetBets[token.player] = token.amount;
          }
          break;
        case "uncalled":
          streetBets[token.player] = Math.max(0, (streetBets[token.player] ?? 0) - token.amount);
          break;
        case "street": {
          const newCards = parseCards(token.cardsRaw);
          board.push(...newCards);
          closeStreet();
          currentStreet2 = token.street;
          break;
        }
        case "shows":
          note(token.player);
          showdownCards[token.player] = parseCards(token.cardsRaw);
          break;
        case "collected":
          note(token.player);
          if (!winner.includes(token.player)) winner.push(token.player);
          collectedTotal += token.amount;
          collected[token.player] = (collected[token.player] ?? 0) + token.amount;
          break;
      }
    }
    if (!foundStart || !handId) return null;
    closeStreet();
    const built = Object.values(committed).reduce((sum, v) => sum + v, 0);
    const pot = built > 0 ? built : collectedTotal;
    const positions = assignHandPositions({ seats, dealer, smallBlindPoster, bigBlindPoster });
    if (bigBlindShort && !smallBlindShort && smallBlind > 0) bigBlind = Math.max(bigBlind, smallBlind * 2);
    if (smallBlindShort && !bigBlindShort && bigBlind > 0) smallBlind = Math.max(smallBlind, Math.round(bigBlind / 2));
    const hand = {
      handId,
      handNum,
      startedAt,
      players,
      identities,
      positions,
      seats,
      stacks,
      dealer,
      smallBlind,
      bigBlind,
      heroCards,
      board,
      actions,
      pot,
      winner,
      showdownCards,
      collected
    };
    if (built > 0) hand.invested = { ...committed };
    if (ante > 0) hand.ante = ante;
    return hand;
  }
  const START_RE = /^-- starting hand #/;
  const END_RE = /^-- ending hand #/;
  function extractCompletedHandBlocksFromLines(allLines) {
    const blocks = [];
    let startIdx = -1;
    for (let i = 0; i < allLines.length; i++) {
      if (START_RE.test(allLines[i])) {
        startIdx = i;
      } else if (END_RE.test(allLines[i]) && startIdx !== -1) {
        blocks.push(allLines.slice(startIdx, i + 1));
        startIdx = -1;
      }
    }
    return blocks;
  }
  function logEntriesToLines(entries2) {
    return toLines(entries2);
  }
  function toLines(entries2) {
    return [...entries2].reverse().map((el) => el.querySelector("p.content")?.textContent?.trim() ?? "").filter((l) => l.length > 0);
  }
  let pulling = false;
  async function pullLogEntries(opts = {}) {
    const session = await openLog(opts);
    if (!session) return [];
    try {
      return Array.from(session.entries.querySelectorAll(SEL.LOG_ENTRY));
    } finally {
      session.done();
    }
  }
  async function pullLogPages(opts) {
    const session = await openLog(opts);
    if (!session) return [];
    const pages = [];
    let lastOlderNum = Number.POSITIVE_INFINITY;
    try {
      for (let page = 0; page < opts.maxPages; page++) {
        const entries2 = Array.from(session.entries.querySelectorAll(SEL.LOG_ENTRY));
        pages.unshift(logEntriesToLines(entries2));
        if (opts.enough(pages.flat())) break;
        const older = findOlderPageButton(session.modal, lastOlderNum);
        if (!older) break;
        lastOlderNum = older.handNum;
        const before = pageSignature(session.entries);
        reactClick(older.button);
        if (!await waitForPageChange(session.entries, before)) break;
      }
      return pages.flat();
    } finally {
      session.done();
    }
  }
  async function openLog(opts) {
    if (pulling) {
      if (!opts.waitForFree) return null;
      if (!await waitUntilFree(6e3)) return null;
    }
    pulling = true;
    const release = (closeIt) => {
      if (closeIt) closeModal();
      pulling = false;
      removeHideStyle();
    };
    try {
      injectHideStyle();
      const wasOpen = Boolean(document.querySelector(SEL.LOG_MODAL));
      if (!wasOpen && !openLogModal()) {
        release(false);
        return null;
      }
      const modal = await waitForElement(SEL.LOG_MODAL, LOG_MODAL_TIMEOUT_MS);
      if (!modal) {
        console.warn("[Copilot] Log modal did not appear within timeout");
        release(false);
        return null;
      }
      await waitForEntriesStable(modal);
      const entries2 = modal.querySelector(SEL.LOG_ENTRIES);
      if (!entries2) {
        release(!wasOpen);
        return null;
      }
      let released = false;
      return {
        modal,
        entries: entries2,
        done: () => {
          if (!released) {
            released = true;
            release(!wasOpen);
          }
        }
      };
    } catch (e) {
      release(false);
      throw e;
    }
  }
  function openLogModal() {
    const openBtn = document.querySelector(SEL.LOG_OPEN_BUTTON) ?? document.querySelector(".log-button-container button") ?? document.querySelector(".log-button-container");
    if (openBtn) {
      reactClick(openBtn);
      return true;
    }
    console.warn('[Copilot] Log open button not found — trying the "L" shortcut');
    for (const type of ["keydown", "keyup"]) {
      document.dispatchEvent(new KeyboardEvent(type, {
        key: "l",
        code: "KeyL",
        keyCode: 76,
        which: 76,
        bubbles: true,
        cancelable: true
      }));
    }
    return true;
  }
  function findOlderPageButton(modal, below) {
    const candidates = Array.from(
      modal.querySelectorAll(SEL.LOG_PAGINATION_BUTTON)
    ).filter((b) => !b.disabled).map((b) => ({ button: b, handNum: Number(b.textContent?.match(/#(\d+)/)?.[1]) })).filter((c) => Number.isFinite(c.handNum) && c.handNum < below).sort((a, b) => a.handNum - b.handNum);
    return candidates[0] ?? null;
  }
  function pageSignature(entries2) {
    const list = entries2.querySelectorAll(SEL.LOG_ENTRY);
    return `${list.length}|${list[0]?.textContent?.trim() ?? ""}`;
  }
  function waitForPageChange(entries2, before) {
    return new Promise((resolve) => {
      const TIMEOUT = 2500;
      let settle = null;
      const finish = (changed) => {
        if (settle) clearTimeout(settle);
        clearTimeout(deadline);
        observer2.disconnect();
        resolve(changed);
      };
      const observer2 = new MutationObserver(() => {
        if (pageSignature(entries2) === before) return;
        if (settle) clearTimeout(settle);
        settle = setTimeout(() => finish(true), 150);
      });
      observer2.observe(entries2, { childList: true, subtree: true });
      const deadline = setTimeout(() => finish(pageSignature(entries2) !== before), TIMEOUT);
    });
  }
  function waitUntilFree(timeoutMs) {
    return new Promise((resolve) => {
      const deadline = Date.now() + timeoutMs;
      const tick = () => {
        if (!pulling) {
          resolve(true);
          return;
        }
        if (Date.now() >= deadline) {
          resolve(false);
          return;
        }
        setTimeout(tick, 100);
      };
      setTimeout(tick, 100);
    });
  }
  function waitForEntriesStable(modal) {
    return new Promise((resolve) => {
      const MAX_WAIT = 1500;
      const STABLE_DELAY = 200;
      let lastCount = -1;
      let stableTimer = null;
      const deadline = setTimeout(() => {
        if (stableTimer) clearTimeout(stableTimer);
        observer2.disconnect();
        resolve();
      }, MAX_WAIT);
      const observer2 = new MutationObserver(() => {
        const count22 = modal.querySelectorAll(SEL.LOG_ENTRY).length;
        if (count22 !== lastCount) {
          lastCount = count22;
          if (stableTimer) clearTimeout(stableTimer);
          stableTimer = setTimeout(() => {
            clearTimeout(deadline);
            observer2.disconnect();
            resolve();
          }, STABLE_DELAY);
        }
      });
      observer2.observe(modal, { childList: true, subtree: true });
      const count2 = modal.querySelectorAll(SEL.LOG_ENTRY).length;
      lastCount = count2;
      stableTimer = setTimeout(() => {
        clearTimeout(deadline);
        observer2.disconnect();
        resolve();
      }, STABLE_DELAY);
    });
  }
  function reactClick(el) {
    el.dispatchEvent(new MouseEvent("mousedown", { bubbles: true, cancelable: true, view: window }));
    el.dispatchEvent(new MouseEvent("mouseup", { bubbles: true, cancelable: true, view: window }));
    el.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true, view: window }));
  }
  function waitForElement(selector, timeoutMs) {
    return new Promise((resolve) => {
      const existing = document.querySelector(selector);
      if (existing) {
        resolve(existing);
        return;
      }
      const observer2 = new MutationObserver(() => {
        const el = document.querySelector(selector);
        if (el) {
          observer2.disconnect();
          clearTimeout(timer);
          resolve(el);
        }
      });
      observer2.observe(document.body, { childList: true, subtree: true });
      const timer = setTimeout(() => {
        observer2.disconnect();
        resolve(null);
      }, timeoutMs);
    });
  }
  function closeModal() {
    const closeBtn = document.querySelector(SEL.LOG_CLOSE_BUTTON) ?? document.querySelector(".modal.log-modal .modal-button-close") ?? document.querySelector('.log-modal button[class*="close"]');
    if (closeBtn) reactClick(closeBtn);
  }
  const HIDE_STYLE_ID = "copilot-log-hide";
  function injectHideStyle() {
    if (document.getElementById(HIDE_STYLE_ID)) return;
    const style = document.createElement("style");
    style.id = HIDE_STYLE_ID;
    style.textContent = `.modal.log-modal { opacity: 0 !important; pointer-events: none !important; }`;
    document.head.appendChild(style);
  }
  function removeHideStyle() {
    document.getElementById(HIDE_STYLE_ID)?.remove();
  }
  function getGameId() {
    return location.pathname.match(/\/games\/([A-Za-z0-9_-]+)/)?.[1] ?? null;
  }
  class LogApiBusyError extends Error {
    constructor(message) {
      super(message);
      this.name = "LogApiBusyError";
    }
  }
  const AUTO_CATCHUP_HANDS = 25;
  const BASE_GAP_MS = 900;
  const MAX_GAP_MS = 4e3;
  const RETRY_BASE_MS = 2500;
  const RETRY_CAP_MS = 2e4;
  const MAX_RETRIES = 5;
  const MAX_HAND_NUMBER = 2e5;
  const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
  let queue = Promise.resolve();
  let lastStartedAt = 0;
  let gapMs = BASE_GAP_MS;
  function noteResponse(rateLimited) {
    gapMs = rateLimited ? Math.min(gapMs * 2, MAX_GAP_MS) : Math.max(BASE_GAP_MS, Math.round(gapMs * 0.9));
  }
  function enqueue(task) {
    const run = queue.then(async () => {
      const wait = lastStartedAt + gapMs - Date.now();
      if (wait > 0) await sleep(wait);
      lastStartedAt = Date.now();
      return task();
    });
    queue = run.catch(() => void 0);
    return run;
  }
  function retryDelayMs(res, attempt) {
    const retryAfter = Number(res.headers.get("retry-after"));
    if (Number.isFinite(retryAfter) && retryAfter > 0) return Math.min(retryAfter * 1e3, RETRY_CAP_MS);
    return Math.min(RETRY_BASE_MS * 2 ** attempt, RETRY_CAP_MS);
  }
  const completeHands = /* @__PURE__ */ new Map();
  const COMPLETE_CACHE_LIMIT = 300;
  async function fetchHand(gameId, handNumber) {
    const cacheKey = `${gameId}:${handNumber}`;
    const cached = completeHands.get(cacheKey);
    if (cached) return cached;
    for (let attempt = 0; ; attempt++) {
      const res = await enqueue(() => fetch(`/api/games/${gameId}/log_v3?hand_number=${handNumber}`, {
        credentials: "include",
        cache: "no-store",
        headers: { accept: "application/json, text/plain, */*" }
      }));
      noteResponse(res.status === 429);
      if (res.status === 429 || res.status >= 500) {
        if (attempt >= MAX_RETRIES) throw new LogApiBusyError(`log_v3 #${handNumber} → HTTP ${res.status} (gave up)`);
        const wait = retryDelayMs(res, attempt);
        console.info(`[Copilot] log_v3 #${handNumber} → HTTP ${res.status}, waiting ${Math.round(wait / 1e3)}s (attempt ${attempt + 1})`);
        await sleep(wait);
        continue;
      }
      if (!res.ok) throw new Error(`log_v3 #${handNumber} → HTTP ${res.status}`);
      const entries2 = toEntries(await res.json());
      const lines = entries2.map((e) => e.msg);
      noteHandTime(cacheKey, handNumber, entries2);
      if (isCompleteHand(lines, handNumber)) {
        if (completeHands.size >= COMPLETE_CACHE_LIMIT) {
          const oldest = completeHands.keys().next().value;
          if (oldest !== void 0) completeHands.delete(oldest);
        }
        completeHands.set(cacheKey, lines);
      }
      return lines;
    }
  }
  function isCompleteHand(lines, handNumber) {
    const end = `-- ending hand #${handNumber} --`;
    return lines.some((line) => line === end);
  }
  function toEntries(body) {
    let entries2 = [];
    if (Array.isArray(body)) {
      entries2 = body;
    } else if (body && typeof body === "object") {
      for (const key2 of ["entries", "log", "msgs", "data"]) {
        const val = body[key2];
        if (Array.isArray(val)) {
          entries2 = val;
          break;
        }
      }
    }
    return entries2.filter((e) => e && typeof e.msg === "string" && e.msg.length > 0).sort((a, b) => Number(a.createdAt) - Number(b.createdAt));
  }
  function createdAtMs(v) {
    const n2 = Number(v);
    if (!Number.isFinite(n2) || n2 <= 0) return void 0;
    const ms = n2 >= 1e14 ? Math.floor(n2 / 100) : n2 >= 1e11 ? n2 : n2 * 1e3;
    return ms > 14e11 && ms < Date.now() + 864e5 ? ms : void 0;
  }
  const handTimes = /* @__PURE__ */ new Map();
  const HAND_TIMES_LIMIT = 600;
  function noteHandTime(key2, handNumber, entries2) {
    if (!entries2.length) return;
    const startLine = entries2.find((e) => e.msg.startsWith(`-- starting hand #${handNumber} `)) ?? entries2[0];
    const endLine = entries2.find((e) => e.msg === `-- ending hand #${handNumber} --`);
    const start = createdAtMs(startLine.createdAt);
    if (start === void 0) return;
    const end = endLine ? createdAtMs(endLine.createdAt) : void 0;
    if (handTimes.size >= HAND_TIMES_LIMIT && !handTimes.has(key2)) {
      const oldest = handTimes.keys().next().value;
      if (oldest !== void 0) handTimes.delete(oldest);
    }
    handTimes.set(key2, end !== void 0 ? { start, end } : { start });
  }
  function handTime(gameId, handNumber) {
    return handTimes.get(`${gameId}:${handNumber}`);
  }
  async function findLatestHandNumber(gameId, knownExisting = 0) {
    let lo = Math.max(0, knownExisting);
    let step = 1;
    let hi = lo + 1;
    for (; ; ) {
      if (hi > MAX_HAND_NUMBER) break;
      if ((await fetchHand(gameId, hi)).length === 0) break;
      lo = hi;
      step *= 2;
      hi = lo + step;
    }
    hi = Math.min(hi, MAX_HAND_NUMBER + 1);
    while (hi - lo > 1) {
      const mid = lo + Math.floor((hi - lo) / 2);
      if ((await fetchHand(gameId, mid)).length === 0) hi = mid;
      else lo = mid;
    }
    return lo;
  }
  async function fetchNewHands(gameId, cursor, maxHands = AUTO_CATCHUP_HANDS) {
    const result = { hands: [], latest: cursor, failed: 0 };
    let n2 = cursor + 1;
    if (cursor === 0) {
      result.latest = await findLatestHandNumber(gameId, 0);
      if (result.latest === 0) return result;
      n2 = Math.max(1, result.latest - maxHands + 1);
    }
    while (result.hands.length < maxHands) {
      let lines;
      try {
        lines = await fetchHand(gameId, n2);
      } catch (e) {
        result.failed++;
        console.warn(`[Copilot] Log fetch failed for hand #${n2}:`, e);
        break;
      }
      if (lines.length === 0) break;
      result.latest = Math.max(result.latest, n2);
      if (!isCompleteHand(lines, n2)) break;
      result.hands.push({ handNumber: n2, lines });
      n2++;
    }
    return result;
  }
  async function fetchRecentHands(gameId, count2, cursorHint, onProgress) {
    const latest = await findLatestHandNumber(gameId, cursorHint);
    const empty = { lines: [], handNumbers: [], failed: 0, latest };
    if (latest === 0) return empty;
    const newest = isCompleteHand(await fetchHand(gameId, latest), latest) ? latest : latest - 1;
    if (newest < 1) return empty;
    const first = Math.max(1, newest - count2 + 1);
    const total = newest - first + 1;
    const byHand = /* @__PURE__ */ new Map();
    let failed = 0;
    onProgress?.(0, total);
    for (let n2 = first; n2 <= newest; n2++) {
      try {
        const lines = await fetchHand(gameId, n2);
        if (lines.length > 0) byHand.set(n2, lines);
      } catch (e) {
        failed++;
        console.warn(`[Copilot] Log fetch failed for hand #${n2}:`, e);
      }
      onProgress?.(n2 - first + 1, total);
    }
    const numbers = [...byHand.keys()].sort((a, b) => a - b);
    return {
      lines: numbers.flatMap((n2) => byHand.get(n2) ?? []),
      handNumbers: numbers.slice().reverse(),
      failed,
      latest
    };
  }
  const css = `/* Table overlay. Lives in a shadow root: nothing here reaches PokerNow's page,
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
  const HOST_ID = "copilot-root";
  let shadow = null;
  function overlayRoot() {
    const existing = document.getElementById(HOST_ID);
    if (shadow && existing) return shadow;
    const host = document.createElement("div");
    host.id = HOST_ID;
    host.style.cssText = "position:fixed;inset:0;pointer-events:none;z-index:10000;";
    shadow = host.attachShadow({ mode: "open" });
    const style = document.createElement("style");
    style.textContent = css;
    shadow.appendChild(style);
    for (const type of ["keydown", "keyup", "keypress"]) {
      shadow.addEventListener(type, (e) => {
        if (isEditable(e.target)) e.stopPropagation();
      });
    }
    document.body.appendChild(host);
    return shadow;
  }
  function isEditable(target) {
    return target instanceof HTMLElement && (target.matches("input, textarea, select") || target.isContentEditable);
  }
  function setOverlayVisible(on) {
    const host = document.getElementById(HOST_ID);
    if (host) host.style.display = on ? "" : "none";
  }
  const SAVE_DELAY_MS$1 = 400;
  let layout = { widgets: {}, seats: {}, anchors: {} };
  let saveTimer = null;
  function isFiniteNumber(v) {
    return typeof v === "number" && Number.isFinite(v);
  }
  async function loadLayout() {
    const stored = (await chrome.storage.local.get(STORAGE_KEYS.LAYOUT))[STORAGE_KEYS.LAYOUT];
    layout = { widgets: {}, seats: {}, anchors: {} };
    for (const [id, w] of Object.entries(stored?.widgets ?? {})) {
      if (w && isFiniteNumber(w.x) && isFiniteNumber(w.y) && isFiniteNumber(w.w) && isFiniteNumber(w.h)) {
        layout.widgets[id] = { x: w.x, y: w.y, w: w.w, h: w.h, collapsed: Boolean(w.collapsed) };
      }
    }
    for (const [slot, o] of Object.entries(stored?.seats ?? {})) {
      if (o && isFiniteNumber(o.dx) && isFiniteNumber(o.dy)) layout.seats[slot] = { dx: o.dx, dy: o.dy };
    }
    for (const [id, o] of Object.entries(stored?.anchors ?? {})) {
      if (o && isFiniteNumber(o.dx) && isFiniteNumber(o.dy)) layout.anchors[id] = { dx: o.dx, dy: o.dy };
    }
  }
  function scheduleSave() {
    if (saveTimer) clearTimeout(saveTimer);
    saveTimer = setTimeout(() => {
      saveTimer = null;
      void chrome.storage.local.set({ [STORAGE_KEYS.LAYOUT]: layout });
    }, SAVE_DELAY_MS$1);
  }
  function getWidgetLayout(id) {
    const w = layout.widgets[id];
    return w ? { ...w } : void 0;
  }
  function setWidgetLayout(id, w) {
    layout.widgets[id] = { ...w };
    scheduleSave();
  }
  function getSeatOffset(slot) {
    return layout.seats[slot] ?? { dx: 0, dy: 0 };
  }
  function setSeatOffset(slot, offset) {
    layout.seats[slot] = { dx: offset.dx, dy: offset.dy };
    scheduleSave();
  }
  function getAnchorOffset(id) {
    return layout.anchors[id] ?? { dx: 0, dy: 0 };
  }
  function setAnchorOffset(id, offset) {
    layout.anchors[id] = { dx: offset.dx, dy: offset.dy };
    scheduleSave();
  }
  function watchLayoutReset(onReset) {
    chrome.storage.onChanged.addListener((changes, area) => {
      const change = area === "local" ? changes[STORAGE_KEYS.LAYOUT] : void 0;
      if (!change || change.newValue !== void 0) return;
      if (saveTimer) {
        clearTimeout(saveTimer);
        saveTimer = null;
      }
      layout = { widgets: {}, seats: {}, anchors: {} };
      onReset();
    });
  }
  const cache = /* @__PURE__ */ new Map();
  let onChange = () => {
  };
  const keyOf = (playerId) => STORAGE_KEYS.PLAYER_NOTE_PREFIX + playerId;
  function watchNotes(changed) {
    onChange = changed;
    chrome.storage.onChanged.addListener((changes, area) => {
      if (area !== "local") return;
      let any = false;
      for (const [key2, change] of Object.entries(changes)) {
        if (!key2.startsWith(STORAGE_KEYS.PLAYER_NOTE_PREFIX)) continue;
        cache.set(key2.slice(STORAGE_KEYS.PLAYER_NOTE_PREFIX.length), change.newValue ?? null);
        any = true;
      }
      if (any) onChange();
    });
  }
  async function ensureNotes(playerIds) {
    const missing = playerIds.filter((id) => id && !cache.has(id));
    if (missing.length === 0) return false;
    const result = await chrome.storage.local.get(missing.map(keyOf));
    for (const id of missing) cache.set(id, result[keyOf(id)] ?? null);
    return true;
  }
  function noteText(playerId) {
    return cache.get(playerId)?.text ?? "";
  }
  function hasNote(playerId) {
    return noteText(playerId).trim() !== "";
  }
  async function saveNote(playerId, displayName, text) {
    const prev = cache.get(playerId) ?? null;
    const note = {
      playerId,
      displayName,
      text,
      colorHex: prev?.colorHex,
      autoTags: prev?.autoTags ?? [],
      updatedAt: Date.now()
    };
    cache.set(playerId, note);
    await setPlayerNote(note);
  }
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
  function playerType(stats) {
    if (stats.handsSeen < MIN_HANDS_FOR_TYPE) return null;
    const vpip = stats.vpip * 100;
    const pfr = stats.pfr * 100;
    const raiseShare = vpip > 0 ? pfr / vpip : 0;
    const c = stats.counters;
    const postflopActions2 = c.bets + c.raises + c.calls;
    if (vpip >= 40 && pfr >= 28) return "Maniac";
    if (vpip >= 35 && raiseShare < 0.4) {
      return postflopActions2 >= MIN_POSTFLOP_ACTIONS && stats.af < 1.2 ? "Station" : "Fish";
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
  function typicalRange(stat, ring2, seat) {
    if (stat === "RFI") return seat ? TYPICAL_RFI[ring2][seat] ?? null : null;
    return TYPICAL[stat][ring2];
  }
  const Z = 1.645;
  const MIN_TENDENCY = 5;
  const TENDENCY_MARGIN = 2;
  const SELF_MIN = 8;
  const SELF_MARGIN = 0.1;
  const n$2 = (v) => v ?? 0;
  const pct$2 = (num2, den) => den > 0 ? Math.round(num2 / den * 100) : 0;
  function wilson(num2, den) {
    if (den <= 0) return [0, 1];
    const p = num2 / den;
    const z2 = Z * Z;
    const centre = p + z2 / (2 * den);
    const spread = Z * Math.sqrt(p * (1 - p) / den + z2 / (4 * den * den));
    const scale = 1 + z2 / den;
    return [Math.max(0, (centre - spread) / scale), Math.min(1, (centre + spread) / scale)];
  }
  function judge(num2, den, range) {
    if (!range || den < MIN_TENDENCY) return null;
    const lo = range[0] / 100, hi = range[1] / 100;
    const p = num2 / den;
    const [wLo, wHi] = wilson(num2, den);
    if (wLo > hi) return { level: "notable", dir: "high" };
    if (wHi < lo) return { level: "notable", dir: "low" };
    const margin = TENDENCY_MARGIN / 100;
    if (p > hi + margin) return { level: "tendency", dir: "high" };
    if (p < lo - margin) return { level: "tendency", dir: "low" };
    return null;
  }
  const SEATS = ["EP", "MP", "CO", "BTN", "SB", "BB"];
  function ringTotals(stats, ring2) {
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
      const c = stats.positional?.[`${ring2}:${seat}`];
      if (!c) continue;
      t.seats.push({ seat, c });
      t.hands += n$2(c.hands);
      t.vpip += n$2(c.vpip);
      t.pfr += n$2(c.pfr);
      t.limp += n$2(c.limp);
      t.rfi += n$2(c.rfi);
      t.rfiOpp += n$2(c.rfiOpp);
      t.vs3betOpp += n$2(c.vs3betOpp);
      t.vs3betFold += n$2(c.vs3betFold);
      for (const v of Object.values(c.vsOpen ?? {})) {
        t.vsOpenOpp += n$2(v?.opp);
        t.threeBet += n$2(v?.threeBet);
        if (seat === "BB") {
          t.bbOpp += n$2(v?.opp);
          t.bbFold += n$2(v?.fold);
        }
      }
    }
    for (const role of ["ip", "oop"]) {
      const c = stats.postflop?.[`${ring2}:${role}`];
      if (!c) continue;
      t.roles[role] = c;
      t.post.cbet += n$2(c.cbet);
      t.post.cbetOpp += n$2(c.cbetOpp);
      t.post.fcb += n$2(c.foldToCbet);
      t.post.fcbOpp += n$2(c.foldToCbetOpp);
      t.post.fvb += n$2(c.foldToBet);
      t.post.facing += n$2(c.facingBet);
      t.post.aggr += n$2(c.bets) + n$2(c.raises);
      t.post.calls += n$2(c.calls);
    }
    return t;
  }
  function statRead(id, stat, scope, num2, den, ring2, seat) {
    const range = typicalRange(stat, ring2, seat);
    const verdict = judge(num2, den, range);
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
      num: num2,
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
    const out2 = [];
    for (const { seat, c } of t.seats) {
      const restHands = t.hands - n$2(c.hands), restVpip = t.vpip - n$2(c.vpip);
      if ((seat === "EP" || seat === "MP") && clearlyAbove(n$2(c.vpip), n$2(c.hands), restVpip, restHands)) {
        out2.push({
          id: `self:vpip:${seat}`,
          kind: "self",
          level: "notable",
          label: `VPIP ${seat}`,
          scope: `from ${seat}`,
          num: n$2(c.vpip),
          den: n$2(c.hands),
          detail: `${pct$2(n$2(c.vpip), n$2(c.hands))}% from ${seat} vs ${pct$2(restVpip, restHands)}% elsewhere`,
          title: `Looser from ${seat} than from later seats`,
          advice: `Their ${seat} hands are weaker than an ${seat} range should be: isolate and value-bet them there.`,
          edge: `Isolate their ${seat} entries`
        });
      }
      if ((seat === "CO" || seat === "BTN") && clearlyAbove(restVpip, restHands, n$2(c.vpip), n$2(c.hands))) {
        out2.push({
          id: `self:vpip:${seat}`,
          kind: "self",
          level: "notable",
          label: `VPIP ${seat}`,
          scope: `from ${seat}`,
          num: n$2(c.vpip),
          den: n$2(c.hands),
          detail: `${pct$2(n$2(c.vpip), n$2(c.hands))}% from ${seat} vs ${pct$2(restVpip, restHands)}% elsewhere`,
          title: `Tighter from ${seat} than from earlier seats`,
          advice: `They do not use position: when they play from ${seat}, give them credit.`,
          edge: `Respect their ${seat} entries`
        });
      }
    }
    const ip = t.roles.ip, oop = t.roles.oop;
    if (ip && oop) {
      const a = n$2(ip.foldToBet), an = n$2(ip.facingBet), b = n$2(oop.foldToBet), bn = n$2(oop.facingBet);
      if (clearlyAbove(a, an, b, bn)) {
        out2.push({
          id: "self:fvb:ip",
          kind: "self",
          level: "notable",
          label: "FvB IP",
          scope: "in vs out of position",
          num: a,
          den: an,
          detail: `${pct$2(a, an)}% in position vs ${pct$2(b, bn)}% out of position`,
          title: "Folds to bets far more in position",
          advice: "Lead into them when you are out of position; they let go when they act last.",
          edge: "Lead into them"
        });
      } else if (clearlyAbove(b, bn, a, an)) {
        out2.push({
          id: "self:fvb:oop",
          kind: "self",
          level: "notable",
          label: "FvB OOP",
          scope: "out of vs in position",
          num: b,
          den: bn,
          detail: `${pct$2(b, bn)}% out of position vs ${pct$2(a, an)}% in position`,
          title: "Folds to bets far more out of position",
          advice: "Bet when you have position on them.",
          edge: "Bet in position on them"
        });
      }
    }
    return out2;
  }
  function comboReads(t) {
    const out2 = [];
    const vpip = t.hands > 0 ? t.vpip / t.hands : 0;
    const raiseShare = t.vpip > 0 ? t.pfr / t.vpip : 0;
    const fvb = t.post.facing > 0 ? t.post.fvb / t.post.facing : 0;
    const actions = t.post.aggr + t.post.calls;
    const aggr = actions > 0 ? t.post.aggr / actions : 0;
    const vpipSure = wilson(t.vpip, t.hands)[0];
    const fvbText = `FvB ${pct$2(t.post.fvb, t.post.facing)}% (${t.post.fvb}/${t.post.facing})`;
    if (t.hands >= 15 && vpip >= 0.4 && raiseShare < 0.35 && t.post.facing >= MIN_TENDENCY && fvb >= 0.5) {
      out2.push({
        id: "combo:loose-folder",
        kind: "combo",
        level: vpipSure >= 0.4 && wilson(t.post.fvb, t.post.facing)[0] >= 0.4 ? "notable" : "tendency",
        label: "Style",
        scope: "all seats",
        detail: `VPIP ${pct$2(t.vpip, t.hands)}%, PFR ${pct$2(t.pfr, t.hands)}%, ${fvbText}`,
        title: "Calls a lot before the flop, then folds to bets",
        advice: "C-bet and bet when they check; do not slowplay against them.",
        edge: "Bet when they check"
      });
    }
    if (t.hands >= 15 && vpip >= 0.4 && t.post.facing >= SELF_MIN && fvb <= 0.3 && actions >= 10 && aggr <= 0.45) {
      out2.push({
        id: "combo:station",
        kind: "combo",
        level: vpipSure >= 0.4 && wilson(t.post.fvb, t.post.facing)[1] <= 0.4 ? "notable" : "tendency",
        label: "Style",
        scope: "all seats",
        detail: `VPIP ${pct$2(t.vpip, t.hands)}%, ${fvbText}, aggression ${pct$2(t.post.aggr, actions)}%`,
        title: "Calls a lot and rarely folds to a bet",
        advice: "Value-bet thin over several streets; never bluff them.",
        edge: "Thin value, no bluffs"
      });
    }
    if (t.hands >= 15 && vpip >= 0.35 && actions >= 12 && aggr >= 0.75) {
      out2.push({
        id: "combo:maniac",
        kind: "combo",
        level: wilson(t.post.aggr, actions)[0] >= 0.65 ? "notable" : "tendency",
        label: "Style",
        scope: "all seats",
        detail: `VPIP ${pct$2(t.vpip, t.hands)}%, aggression ${pct$2(t.post.aggr, actions)}% (${t.post.aggr}/${actions})`,
        title: "Plays many hands and bets or raises most of them",
        advice: "Call down lighter and trap with strong hands; do not bluff into them.",
        edge: "Trap, call down light"
      });
    }
    for (const { seat, c } of t.seats) {
      const hands = n$2(c.hands), played = n$2(c.vpip), raised = n$2(c.pfr);
      if (seat === "BB" || hands < MIN_TENDENCY || played / hands < 0.6 || raised / Math.max(played, 1) >= 0.25) continue;
      out2.push({
        id: `seat-loose:${seat}`,
        kind: "combo",
        level: wilson(played, hands)[0] >= 0.5 ? "notable" : "tendency",
        label: `VPIP ${seat}`,
        scope: `from ${seat}`,
        num: played,
        den: hands,
        detail: `VPIP ${pct$2(played, hands)}% (${played}/${hands}), PFR ${pct$2(raised, hands)}% from ${seat}`,
        title: `Plays almost every hand from ${seat}, rarely with a raise`,
        advice: `Raise to isolate them when they limp or call from ${seat}; that range is wide and weak.`,
        edge: `Isolate their ${seat} limps`
      });
    }
    const rfi = t.rfiOpp > 0 ? t.rfi / t.rfiOpp : 0;
    const f3b = t.vs3betOpp > 0 ? t.vs3betFold / t.vs3betOpp : 0;
    if (t.rfiOpp >= 10 && rfi >= 0.3 && t.vs3betOpp >= MIN_TENDENCY && f3b >= 0.65) {
      out2.push({
        id: "combo:open-fold",
        kind: "combo",
        level: wilson(t.vs3betFold, t.vs3betOpp)[0] >= 0.55 ? "notable" : "tendency",
        label: "Style",
        scope: "all seats",
        detail: `RFI ${pct$2(t.rfi, t.rfiOpp)}%, F3B ${pct$2(t.vs3betFold, t.vs3betOpp)}% (${t.vs3betFold}/${t.vs3betOpp})`,
        title: "Opens wide but gives up to 3-bets",
        advice: "3-bet their opens, light too.",
        edge: "3-bet their opens"
      });
    }
    return out2;
  }
  function outside(r) {
    if (r.num === void 0 || !r.den || !r.typical) return 0;
    const p = r.num / r.den * 100;
    return p > r.typical[1] ? p - r.typical[1] : r.typical[0] - p;
  }
  function computeReads(stats, ring2) {
    const t = ringTotals(stats, ring2);
    const c = stats.counters;
    const stat = [
      statRead("vpip", "VPIP", "all seats", t.vpip, t.hands, ring2),
      statRead("pfr", "PFR", "all seats", t.pfr, t.hands, ring2),
      statRead("3b", "3B", "all seats", t.threeBet, t.vsOpenOpp, ring2),
      statRead("f3b", "F3B", "all seats", t.vs3betFold, t.vs3betOpp, ring2),
      statRead("limp", "Limp", "all seats", t.limp, t.hands, ring2),
      statRead("bbf", "BBF", "in the big blind", t.bbFold, t.bbOpp, ring2),
      ...t.seats.map(({ seat, c: s }) => statRead(`rfi:${seat}`, "RFI", `from ${seat}`, n$2(s.rfi), n$2(s.rfiOpp), ring2, seat)),
      statRead("cb", "CB", "flop", t.post.cbet, t.post.cbetOpp, ring2),
      statRead("fcb", "FCB", "flop", t.post.fcb, t.post.fcbOpp, ring2),
      statRead("fvb", "FvB", "after the flop", t.post.fvb, t.post.facing, ring2),
      statRead("agg", "AGG", "after the flop", t.post.aggr, t.post.aggr + t.post.calls, ring2),
      // Showdowns are not split by table size; judged against this size's range.
      statRead("wtsd", "WTSD", "all tables", n$2(c.showdowns), n$2(c.sawFlop), ring2),
      statRead("wsd", "W$SD", "all tables", n$2(c.showdownWins), n$2(c.showdowns), ring2)
    ];
    const reads = stat.filter((r) => r !== null);
    for (const role of ["ip", "oop"]) {
      const cell = t.roles[role];
      if (!cell) continue;
      const scope = role === "ip" ? "in position" : "out of position";
      for (const r of [
        statRead(`fvb:${role}`, "FvB", scope, n$2(cell.foldToBet), n$2(cell.facingBet), ring2),
        statRead(`cb:${role}`, "CB", scope, n$2(cell.cbet), n$2(cell.cbetOpp), ring2)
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
  function handsByRing(stats) {
    const out2 = {};
    for (const [key2, cell] of Object.entries(stats.positional ?? {})) {
      const ring2 = key2.split(":")[0];
      out2[ring2] = n$2(out2[ring2]) + n$2(cell.hands);
    }
    return out2;
  }
  const PREFER_TABLE_RING = 8;
  function readRing(stats, tableRing2) {
    const byRing = handsByRing(stats);
    if (tableRing2 && n$2(byRing[tableRing2]) >= PREFER_TABLE_RING) return tableRing2;
    let best, most = 0;
    for (const [ring2, hands] of Object.entries(byRing)) {
      if (hands > most) {
        best = ring2;
        most = hands;
      }
    }
    return best;
  }
  function dominantRing(stats, share = 0.8) {
    const byRing = handsByRing(stats);
    const total = Object.values(byRing).reduce((s, v) => s + n$2(v), 0);
    if (total === 0) return void 0;
    const ring2 = readRing(stats);
    return ring2 && n$2(byRing[ring2]) / total >= share ? ring2 : void 0;
  }
  function summarizeReads(reads) {
    return {
      notable: reads.filter((r) => r.level === "notable").length,
      tendency: reads.filter((r) => r.level === "tendency").length,
      top: reads[0] ?? null
    };
  }
  function vulnerableSpot(reads) {
    for (const r of reads) {
      const seat = /^(?:rfi|seat-loose|self:vpip):(\w+)$/.exec(r.id);
      if (seat) return { where: seat[1], read: r };
      if (r.id === "bbf") return { where: "BB", read: r };
      const role = /^(?:self:)?(?:fvb|cb):(ip|oop)$/.exec(r.id);
      if (role) return { where: role[1].toUpperCase(), read: r };
    }
    return null;
  }
  function readValue(r) {
    if (r.kind !== "stat" || r.num === void 0 || !r.den) return r.detail ?? "";
    return `${pct$2(r.num, r.den)}% (${r.num}/${r.den})`;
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
  function markCell(label, num2, den, ring2) {
    let stat = GRID_STAT[label];
    let a = num2, b = den;
    if (label === "AF") {
      stat = "AGG";
      b = num2 + den;
    }
    if (!stat) return null;
    const range = typicalRange(stat, ring2);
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
  const RANKS$2 = "AKQJT98765432";
  const combos = (h) => h.length === 2 ? 6 : h[2] === "s" ? 4 : 12;
  const rankAt = (r) => RANKS$2.indexOf(r);
  function topHands(share) {
    const want = Math.max(0, Math.min(1, share)) * 1326;
    const out2 = [];
    let have = 0;
    for (const h of HAND_ORDER) {
      if (have >= want - 0.5 * combos(h)) break;
      out2.push(h);
      have += combos(h);
    }
    return out2;
  }
  function rangeText(hands) {
    if (hands.length === 0) return "—";
    if (hands.length === 169) return "any two";
    const set = new Set(hands);
    const parts = [];
    parts.push(...runs(
      [...RANKS$2].map((r, i) => ({ i, label: r + r, on: set.has(r + r) })),
      (a, b, fromTop) => fromTop ? `${b}+` : a === b ? a : `${a}-${b}`
    ));
    for (const kind of ["s", "o"]) {
      for (let hi = 0; hi < 12; hi++) {
        const H = RANKS$2[hi];
        const kickers = [...RANKS$2].slice(hi + 1).map((k, j) => ({ i: j, label: H + k + kind, on: set.has(H + k + kind) }));
        parts.push(...runs(kickers, (a, b, fromTop) => fromTop ? `${b}+` : a === b ? a : `${a}-${b}`));
      }
    }
    return parts.join(", ");
  }
  function runs(items, fmt) {
    const out2 = [];
    let start = -1;
    for (let k = 0; k <= items.length; k++) {
      const on = k < items.length && items[k].on;
      if (on && start < 0) start = k;
      if (!on && start >= 0) {
        const first = items[start].label, last = items[k - 1].label;
        out2.push(start === 0 && k - 1 > 0 ? fmt(first, last, true) : fmt(first, last, false));
        start = -1;
      }
    }
    return out2;
  }
  const MIN_RANGE_SAMPLE = 8;
  function estimate(stats, entry, share, sample, basis, seat) {
    const top = topHands(share);
    const inTop = new Set(top);
    const shown = (stats.showdowns ?? []).filter((r) => r.entry === entry && r.cards.length === 2 && (!seat || r.pos === seat)).map((r) => {
      const cls = handClass$1(r.cards[0].rank, r.cards[1].rank, r.cards[0].suit === r.cards[1].suit);
      return { cls, pos: r.pos, handNum: r.handNum, inside: inTop.has(cls) };
    });
    const outside2 = [...new Set(shown.filter((s) => !s.inside).map((s) => s.cls))];
    const hands = [...top, ...outside2];
    const guess = top.length ? rangeText(top) : "";
    const text = outside2.length ? `${guess ? `${guess} + ` : ""}shown ${outside2.join(", ")}` : guess || "—";
    return { share, sample, basis, hands, text, shown };
  }
  function shownText(shown) {
    const outside2 = [...new Set(shown.filter((s) => !s.inside).map((s) => s.cls))];
    const n2 = `${shown.length} shown hand${shown.length === 1 ? "" : "s"}`;
    if (!outside2.length) return `${n2}, all inside the guess`;
    return `${n2} (${outside2.join(", ")} outside the guess: ${outside2.length * 2 > shown.length ? "they raise other hands than their numbers say" : "a little wider than their numbers say"})`;
  }
  function openingRange(stats, ring2, seat) {
    const cell = ring2 && seat ? stats.positional?.[`${ring2}:${seat}`] : void 0;
    if (cell && cell.rfiOpp >= MIN_RANGE_SAMPLE) {
      return estimate(stats, "open", cell.rfi / cell.rfiOpp, cell.rfiOpp, `open from ${seat}`, seat);
    }
    const c = stats.counters;
    if (c.pfrOpp >= MIN_RANGE_SAMPLE) {
      return estimate(stats, "open", c.pfrAct / c.pfrOpp, c.pfrOpp, "raise before the flop");
    }
    return null;
  }
  function threeBetRange(stats) {
    const c = stats.counters;
    if (c.threeBetOpp < MIN_RANGE_SAMPLE) return null;
    return estimate(stats, "3bet", c.threeBetAct / c.threeBetOpp, c.threeBetOpp, "3-bet");
  }
  function fourBetRange(stats, ring2, seat) {
    const c = stats.counters;
    const opp = c.fourBetOpp ?? 0;
    const open = openingRange(stats, ring2, seat);
    if (opp < MIN_RANGE_SAMPLE || !open) return null;
    return estimate(stats, "4bet", open.share * ((c.fourBetAct ?? 0) / opp), opp, "4-bet");
  }
  const entryOf = (raises2) => raises2 <= 1 ? "open" : raises2 === 2 ? "3bet" : "4bet";
  function raiseRange(stats, raises2, ring2, seat) {
    if (raises2 <= 1) return openingRange(stats, ring2, seat);
    if (raises2 === 2) return threeBetRange(stats);
    return fourBetRange(stats, ring2, seat);
  }
  const TYPICAL_RAISE_SHARE = { open: 0.2, "3bet": 0.07, "4bet": 0.03 };
  function raiseRangeOrTypical(stats, raises2, ring2, seat) {
    const entry = entryOf(raises2);
    return raiseRange(stats, raises2, ring2, seat) ?? estimate(stats, entry, TYPICAL_RAISE_SHARE[entry], 0, "typical player (too few hands on them)");
  }
  function handClass$1(r1, r2, suited) {
    const [a, b] = rankAt(r1) <= rankAt(r2) ? [r1, r2] : [r2, r1];
    return a === b ? a + b : a + b + (suited ? "s" : "o");
  }
  const SEAT_ORDER = ["EP", "MP", "CO", "BTN", "SB", "BB"];
  const RING_ORDER = ["full", "short", "hu"];
  const RING_LABEL = {
    full: "Full ring 7+",
    short: "Short 3–6",
    hu: "Heads-up"
  };
  const THIN = 5;
  const n$1 = (v) => v ?? 0;
  function esc$4(s) {
    return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  }
  function rate(num2, den) {
    if (den <= 0) return '<td class="none">–</td>';
    const pct2 = Math.round(num2 / den * 100);
    return `<td class="rate${den < THIN ? " thin" : ""}"><b>${pct2}%</b> <small>${num2}/${den}</small></td>`;
  }
  const count = (v) => `<td class="num">${n$1(v)}</td>`;
  function table$1(title, head, body, foot = "") {
    if (body.length === 0) return "";
    const cols = head.map((h) => typeof h === "string" ? `<th>${h}</th>` : `<th title="${esc$4(h[1])}">${h[0]}</th>`).join("");
    return `<table class="pos-table"><caption>${esc$4(title)}</caption><thead><tr>${cols}</tr></thead><tbody>${body.join("")}</tbody>` + (foot ? `<tfoot>${foot}</tfoot>` : "") + "</table>";
  }
  function ringsWithData(stats) {
    const hands = {};
    for (const [key2, cell] of Object.entries(stats.positional ?? {})) {
      const ring2 = key2.split(":")[0];
      hands[ring2] = n$1(hands[ring2]) + n$1(cell.hands);
    }
    for (const key2 of Object.keys(stats.postflop ?? {})) {
      const ring2 = key2.split(":")[0];
      if (hands[ring2] === void 0) hands[ring2] = 0;
    }
    return RING_ORDER.filter((r) => hands[r] !== void 0).map((ring2) => ({ ring: ring2, hands: n$1(hands[ring2]) }));
  }
  function positionalHands(stats) {
    return Object.values(stats.positional ?? {}).reduce((sum, cell) => sum + n$1(cell.hands), 0);
  }
  function seatCells(stats, ring2) {
    const out2 = [];
    for (const seat of SEAT_ORDER) {
      const c = stats.positional?.[`${ring2}:${seat}`];
      if (c) out2.push({ seat, c });
    }
    return out2;
  }
  function preflopBySeat(cells) {
    const dealt = cells.filter((x) => n$1(x.c.hands) > 0);
    const sum = { hands: 0, vpip: 0, pfr: 0, rfi: 0, rfiOpp: 0, limp: 0 };
    const body = dealt.map(({ seat, c }) => {
      sum.hands += n$1(c.hands);
      sum.vpip += n$1(c.vpip);
      sum.pfr += n$1(c.pfr);
      sum.rfi += n$1(c.rfi);
      sum.rfiOpp += n$1(c.rfiOpp);
      sum.limp += n$1(c.limp);
      return `<tr><th>${seat}</th>${count(c.hands)}${rate(n$1(c.vpip), n$1(c.hands))}${rate(n$1(c.pfr), n$1(c.hands))}${rate(n$1(c.rfi), n$1(c.rfiOpp))}${rate(n$1(c.limp), n$1(c.hands))}</tr>`;
    });
    const foot = dealt.length > 1 ? `<tr><th>All</th>${count(sum.hands)}${rate(sum.vpip, sum.hands)}${rate(sum.pfr, sum.hands)}${rate(sum.rfi, sum.rfiOpp)}${rate(sum.limp, sum.hands)}</tr>` : "";
    return table$1("Preflop by seat", [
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
    opp: a.opp + n$1(b?.opp),
    fold: a.fold + n$1(b?.fold),
    call: a.call + n$1(b?.call),
    threeBet: a.threeBet + n$1(b?.threeBet)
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
    return table$1("Facing a raise (3-bet spot)", [
      "Raiser",
      ["Faced", "First decision facing exactly one raise"],
      "Fold",
      "Call",
      ["3-bet", "Re-raised"]
    ], body, groups > 1 ? `<tr><th>All</th>${openCells(total)}</tr>` : "");
  }
  function facingA3bet(cells) {
    const rows = cells.filter((x) => n$1(x.c.vs3betOpp) > 0);
    const sum = { opp: 0, fold: 0, call: 0, four: 0 };
    const line = (opp, fold2, call, four) => `${count(opp)}${rate(fold2, opp)}${rate(call, opp)}${rate(four, opp)}`;
    const body = rows.map(({ seat, c }) => {
      sum.opp += n$1(c.vs3betOpp);
      sum.fold += n$1(c.vs3betFold);
      sum.call += n$1(c.vs3betCall);
      sum.four += n$1(c.vs3bet4bet);
      return `<tr><th>${seat}</th>${line(n$1(c.vs3betOpp), n$1(c.vs3betFold), n$1(c.vs3betCall), n$1(c.vs3bet4bet))}</tr>`;
    });
    return table$1("Opened, then faced a 3-bet", [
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
  function roleCells(stats, ring2) {
    const out2 = [];
    for (const { role, label } of ROLES) {
      const c = stats.postflop?.[`${ring2}:${role}`];
      if (c) out2.push({ label, c });
    }
    return out2;
  }
  const POSITION_TIP = "Worked out street by street: in position = last to act among the players still in the hand.";
  function postflopActions(rows) {
    const body = rows.map(({ label, c }) => {
      const aggressive = n$1(c.bets) + n$1(c.raises);
      const af = n$1(c.calls) === 0 ? aggressive > 0 ? "∞" : "–" : (aggressive / n$1(c.calls)).toFixed(1);
      return `<tr><th>${label}</th>${count(c.bets)}${count(c.raises)}${count(c.calls)}${count(c.checks)}${count(c.folds)}<td class="num" title="(bets + raises) / calls">${af}</td></tr>`;
    });
    return table$1("Postflop actions", [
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
    const body = rows.map(({ label, c }) => `<tr><th>${label}</th>${rate(n$1(c.cbet), n$1(c.cbetOpp))}${rate(n$1(c.foldToCbet), n$1(c.foldToCbetOpp))}${rate(n$1(c.foldToBet), n$1(c.facingBet))}</tr>`);
    return table$1("Postflop rates", [
      ["Role", POSITION_TIP],
      ["C-bet", "Preflop aggressor, first to act on the flop with nobody having bet: how often he bet"],
      ["Fold to c-bet", "Facing the preflop aggressor's first flop bet: how often he folded"],
      ["Fold to bet", "Any street: folded when facing a bet or raise"]
    ], body);
  }
  function cardHtml(card) {
    const red = card.suit === "h" || card.suit === "d";
    return `<span class="${red ? "red" : "blk"}">${esc$4(cardToString(card))}</span>`;
  }
  function showdowns(stats, ring2) {
    const records = (stats.showdowns ?? []).filter((r) => r.ring === ring2).slice(-12).reverse();
    const body = records.map((r) => `<tr><td class="num">#${n$1(r.handNum)}</td><td class="cards">${r.cards.map(cardHtml).join(" ")}</td><th>${esc$4(String(r.pos))}</th><td>${esc$4(String(r.entry))}</td><td>${esc$4(r.aggressionStreet ?? "–")}</td><td class="${r.won ? "win" : "loss"}">${r.won ? "won" : "lost"}</td><td class="num">${n$1(r.potBB)}</td></tr>`);
    return table$1("Showdowns, latest first", [
      ["Hand", "Hand number in the table log"],
      "Cards",
      ["Seat", "Where he sat"],
      ["Entry", "How he got into the pot: his highest preflop raise (open, 3bet, 4bet), else call, limp or check"],
      ["Last bet", "Last street he bet or raised on"],
      "Result",
      ["Pot", "Pot in big blinds"]
    ], body);
  }
  function renderSeatTables(stats, ring2) {
    const cells = seatCells(stats, ring2);
    return preflopBySeat(cells) + facingAnOpen(cells) + facingA3bet(cells);
  }
  function renderPostflopTables(stats, ring2) {
    const roles = roleCells(stats, ring2);
    return postflopActions(roles) + postflopRates(roles);
  }
  function renderShowdownTable(stats, ring2) {
    return showdowns(stats, ring2);
  }
  const POSITION_LEGEND = `EP = UTG and UTG+1, MP = the seats in between (MP, HJ), then CO, BTN, SB, BB. Dimmed = fewer than ${THIN} samples. Counted from the table log, so hands seen before the position rework are in the totals above but not in these tables.`;
  const n = (v) => v ?? 0;
  function foldToBet(stats) {
    let num2 = 0, den = 0;
    for (const cell of Object.values(stats.postflop ?? {})) {
      num2 += n(cell.foldToBet);
      den += n(cell.facingBet);
    }
    return { num: num2, den };
  }
  function overallCells(stats) {
    const c = stats.counters;
    const ftb = foldToBet(stats);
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
        num: n(c.foldTo3betAct),
        den: n(c.foldTo3betOpp),
        tip: "Fold to 3-bet: opened, got re-raised, and folded"
      },
      {
        label: "RFI",
        kind: "rate",
        num: n(c.rfiAct),
        den: n(c.rfiOpp),
        tip: "Raised first in: opened a pot nobody had entered"
      },
      {
        label: "Limp",
        kind: "rate",
        num: n(c.limp),
        den: c.vpipOpp,
        tip: "Called into a pot nobody had raised, or completed from the small blind"
      },
      {
        label: "CB",
        kind: "rate",
        num: n(c.cbetMade),
        den: n(c.cbetMadeOpp),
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
        num: n(c.showdowns),
        den: n(c.sawFlop),
        tip: "Went to showdown: of the flops they saw, how many reached a showdown"
      },
      {
        label: "W$SD",
        kind: "rate",
        num: n(c.showdownWins),
        den: n(c.showdowns),
        tip: "Won money at showdown: of their showdowns, how many they won"
      }
    ];
  }
  function esc$3(s) {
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
      return `<div class="${cls}" title="${esc$3(tip)}"><span class="sg-label">${cell.label}</span><span class="sg-value">${value}${cell.kind === "rate" && !empty ? "<i>%</i>" : ""}</span><span class="sg-n">${empty ? "&nbsp;" : sample}</span></div>`;
    }).join("") + "</div>";
  }
  let current = normalizeSettings(void 0);
  const listeners$1 = [];
  async function loadPrefs() {
    current = await getSettings();
    chrome.storage.onChanged.addListener((changes, area) => {
      const change = area === "local" ? changes[STORAGE_KEYS.SETTINGS] : void 0;
      if (!change) return;
      const prev = current;
      current = normalizeSettings(change.newValue);
      for (const fn of listeners$1) fn(current, prev);
    });
  }
  function prefs() {
    return current;
  }
  function onPrefsChange(fn) {
    listeners$1.push(fn);
  }
  const NO_RAISE = { max: 0, raise: null };
  function preflopOrder(label) {
    switch (label) {
      case void 0:
        return 50;
      case "BTN/SB":
        return 0;
      case "UTG":
        return 0;
      case "UTG+1":
        return 1;
      case "HJ":
        return 20;
      case "CO":
        return 21;
      case "BTN":
        return 22;
      case "SB":
        return 23;
      case "BB":
        return 24;
      default: {
        const m = /^MP(?:\+(\d+))?$/.exec(label);
        return m ? 2 + Number(m[1] ?? 0) : 50;
      }
    }
  }
  function nextRaiseState(prev, gs) {
    const bb = gs.bigBlind || 0;
    const base = prev.button !== gs.buttonSeat ? { ...NO_RAISE, button: gs.buttonSeat } : prev;
    if (gs.street !== "preflop") return base;
    if (bb <= 0) return base;
    const bets = gs.seats.map((s) => ({ seat: s.seatIndex, bet: s.currentBet || 0, pos: s.position }));
    const top = bets.reduce((m, b) => Math.max(m, b.bet), 0);
    if (top <= bb) return base.raise ? { ...NO_RAISE, button: gs.buttonSeat } : base;
    if (top <= base.max) return base;
    const floor = Math.max(base.max, bb);
    const levels = new Set(bets.filter((b) => b.bet > floor).map((b) => b.bet)).size;
    const raises2 = (base.raise?.raises ?? 0) + levels;
    const atTop = bets.filter((b) => b.bet === top);
    const candidates = atTop.length > 1 && base.raise ? atTop.filter((b) => b.seat !== base.raise.seat) : atTop;
    const raiser = (candidates.length ? candidates : atTop).slice().sort((a, b) => preflopOrder(a.pos) - preflopOrder(b.pos))[0];
    return { button: gs.buttonSeat, max: top, raise: { seat: raiser.seat, raises: raises2, amount: top } };
  }
  const HERO_PID = "__hero__";
  const CLICK_SLOP$2 = 4;
  const BELOW_SEAT = 18;
  const entries$1 = /* @__PURE__ */ new Map();
  let layer$1 = null;
  let opponents$1 = {};
  let heroStats = null;
  let selectedPid = null;
  let onPick = () => {
  };
  let onExploit = () => {
  };
  let tableRing;
  let street = "preflop";
  let seatPositions = /* @__PURE__ */ new Map();
  let raises = NO_RAISE;
  function initSeatHud(root, pick, exploit) {
    onPick = pick;
    onExploit = exploit;
    layer$1 = document.createElement("div");
    layer$1.className = "seat-layer";
    root.appendChild(layer$1);
    layer$1.addEventListener("click", (e) => {
      const btn = e.target.closest(".sb-x");
      const pid = btn?.closest(".seat-badge")?.dataset.pid;
      if (pid) onExploit(pid);
    });
    applyHudLook();
    window.addEventListener("resize", scheduleReposition, { passive: true });
    window.addEventListener("scroll", scheduleReposition, { passive: true, capture: true });
  }
  function applyHudLook() {
    if (!layer$1) return;
    const { scale, theme } = prefs().hud;
    layer$1.style.setProperty("--hs", String(Math.min(2, Math.max(0.6, scale || 1))));
    layer$1.dataset.theme = theme;
  }
  function setTableSnapshot(gs) {
    street = gs.street;
    seatPositions = new Map(gs.seats.filter((s) => s.position).map((s) => [s.seatIndex, s.position]));
    raises = nextRaiseState(raises, gs);
    syncBadges();
    scheduleReposition();
  }
  function currentTableRing() {
    return tableRing;
  }
  function seatedPlayerIds() {
    return [...entries$1.values()].map((e) => e.pid).filter((pid) => pid !== HERO_PID);
  }
  function updateSeatHud(stats, hero2) {
    opponents$1 = stats;
    heroStats = hero2;
    syncBadges();
    observeTable$1();
    scheduleReposition();
  }
  function setSelectedBadge(pid) {
    selectedPid = pid;
    for (const e of entries$1.values()) e.badge.toggleAttribute("data-selected", e.pid === pid);
  }
  function refreshBadges() {
    syncBadges();
    scheduleReposition();
  }
  function repositionBadges() {
    scheduleReposition();
  }
  function slotOf(seatEl) {
    return Array.from(seatEl.classList).find((c) => /^table-player-\d+$/.test(c)) ?? null;
  }
  function syncBadges() {
    if (!layer$1) return;
    const seen = /* @__PURE__ */ new Set();
    const seats = document.querySelectorAll(SEL.ALL_PLAYERS);
    const occupied = Array.from(seats).filter((el) => readSeatIdentity(el).displayName).length;
    tableRing = occupied > 0 ? ringSize(occupied) : void 0;
    seats.forEach((seatEl) => {
      const slot = slotOf(seatEl);
      if (!slot) return;
      const isHero = seatEl.classList.contains("you-player");
      const pid = isHero ? HERO_PID : readSeatIdentity(seatEl).playerId;
      if (!pid) return;
      seen.add(slot);
      let entry = entries$1.get(slot);
      if (!entry) {
        const badge = document.createElement("div");
        badge.className = "seat-badge";
        layer$1.appendChild(badge);
        entry = { slot, seatEl, pid, badge, html: "" };
        entries$1.set(slot, entry);
        dragOrPick(entry);
      }
      entry.seatEl = seatEl;
      entry.pid = pid;
      paint$2(entry, isHero ? heroStats : opponents$1[pid], isHero);
    });
    for (const [slot, entry] of entries$1) {
      if (!seen.has(slot)) {
        entry.badge.remove();
        entries$1.delete(slot);
      }
    }
  }
  function paint$2(entry, stats, isHero) {
    const { badge, pid } = entry;
    const opt = prefs().hud;
    const name = isHero ? "You" : stats?.displayName ?? readSeatIdentity(entry.seatEl).displayName;
    const hands = stats?.handsSeen ?? 0;
    const type = stats ? playerType(stats) : null;
    const note = !isHero && hasNote(pid);
    const reads = stats && hands >= MIN_HANDS_FOR_STATS ? readsFor(stats) : [];
    const sum = summarizeReads(reads);
    const spot = !isHero && opt.spot ? vulnerableSpot(reads) : null;
    const range = !isHero && stats && opt.raiseRange ? rangeFor(entry, stats) : null;
    const nums = stats && hands >= MIN_HANDS_FOR_STATS ? streetNumbers(stats, opt.streetStats ? street : "preflop") : null;
    let html;
    if (!stats || !nums) {
      html = `<div class="sb-row"><span class="sb-n">n ${hands}</span>${note ? '<span class="sb-note">●</span>' : ""}</div>`;
    } else {
      let mark = "";
      if (opt.marks && sum.notable > 0) mark = `<span class="sb-mark sure">●${sum.notable > 1 ? sum.notable : ""}</span>`;
      else if (opt.marks && sum.tendency > 0) mark = '<span class="sb-mark lean">○</span>';
      html = '<div class="sb-row">' + mark + `<b class="sb-vp">${nums.value}</b>` + (nums.label ? `<span class="sb-lbl">${nums.label}</span>` : "") + (type && opt.type ? `<span class="sb-type t-${type.toLowerCase()}">${type}</span>` : "") + (spot ? `<span class="sb-spot ${spot.read.level}">${esc$2(spot.where)}</span>` : "") + `<span class="sb-n">${hands}</span>` + (note ? '<span class="sb-note">●</span>' : "") + (!isHero && opt.exploit ? '<button class="sb-x" title="Exploit read: the AI says how to play against them">🎯</button>' : "") + "</div>";
      if (opt.edge && !isHero && sum.top) {
        html += `<div class="sb-edge ${sum.top.level}">${esc$2(sum.top.edge)}</div>`;
      }
    }
    if (range) {
      html += `<div class="sb-range"><b>${range.kind} ≈${Math.round(range.share * 100)}%</b> ${esc$2(range.text)}</div>`;
    }
    if (html !== entry.html) {
      badge.innerHTML = html;
      entry.html = html;
    }
    badge.classList.toggle("hero", isHero);
    badge.dataset.type = type ?? "";
    badge.dataset.pid = pid;
    badge.toggleAttribute("data-selected", pid === selectedPid);
    const typeLine = type ? ` · ${type}: ${TYPE_INFO[type].plays}` : "";
    const readLines = reads.slice(0, 3).map((r) => `${r.level === "notable" ? "●" : "○"} ${r.title}: ${readValue(r)}`).join("\n");
    const spotLine = spot ? `
Easiest to exploit: ${spot.where} (${spot.read.title}, ${readValue(spot.read)}) → ${spot.read.edge}` : "";
    const rangeLine = range ? `
${range.kind} range ≈ ${Math.round(range.share * 100)}% of hands, from how often they ${range.basis} (${range.sample} chances): ${range.text}. A guess from their frequency` + (range.shown.length ? `, checked against ${shownText(range.shown)}.` : ", no cards of theirs seen after this raise yet.") : "";
    badge.title = `${name}${typeLine}
${hands} hands · ${nums?.tip ?? "VPIP/PFR"}${note ? " · you have a note" : ""}` + (readLines ? `
${readLines}` : "") + spotLine + rangeLine + "\nClick for details, drag to move.";
  }
  const pctOf = (num2, den) => den > 0 ? String(Math.round(num2 / den * 100)) : "–";
  function streetNumbers(stats, s) {
    const c = stats.counters;
    if (s === "flop") {
      return {
        value: `${pctOf(c.cbetMade ?? 0, c.cbetMadeOpp ?? 0)}/${pctOf(c.cbetFold, c.cbetOpp)}`,
        label: "CB/FCB",
        tip: `c-bet ${c.cbetMade ?? 0}/${c.cbetMadeOpp ?? 0} · folds to a c-bet ${c.cbetFold}/${c.cbetOpp}`
      };
    }
    if (s === "turn" || s === "river" || s === "showdown") {
      const ftb = foldToBet(stats);
      const aggr = c.bets + c.raises;
      return {
        value: `${pctOf(ftb.num, ftb.den)}/${pctOf(aggr, aggr + c.calls)}`,
        label: "FvB/AGG",
        tip: `folds to a bet ${ftb.num}/${ftb.den} · bets or raises ${aggr} of ${aggr + c.calls} times they put chips in`
      };
    }
    return {
      value: `${Math.round(stats.vpip * 100)}/${Math.round(stats.pfr * 100)}`,
      label: prefs().hud.streetStats ? "VPIP/PFR" : "",
      tip: "VPIP/PFR"
    };
  }
  function rangeFor(entry, stats) {
    const r = raises.raise;
    if (!r || entry.slot !== `table-player-${r.seat}`) return null;
    const label = seatPositions.get(r.seat);
    const est = raiseRange(stats, r.raises, tableRing, label ? positionBucket(label) : void 0);
    if (!est) return null;
    const kind = r.raises <= 1 ? "Open" : r.raises === 2 ? "3-bet" : "4-bet";
    return { kind, ...est };
  }
  function lastRaise() {
    const r = raises.raise;
    if (!r) return null;
    const entry = entries$1.get(`table-player-${r.seat}`);
    if (!entry) return null;
    return { pid: entry.pid, seat: r.seat, raises: r.raises, label: seatPositions.get(r.seat) };
  }
  function readsOf(stats) {
    return readsFor(stats);
  }
  const readsCache = /* @__PURE__ */ new Map();
  function readsFor(stats) {
    const ring2 = readRing(stats, tableRing);
    if (!ring2) return [];
    const key2 = `${stats.handsSeen}:${ring2}`;
    const hit = readsCache.get(stats.playerId);
    if (hit?.key === key2) return hit.reads;
    const reads = computeReads(stats, ring2);
    readsCache.set(stats.playerId, { key: key2, reads });
    return reads;
  }
  function esc$2(s) {
    return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  }
  function dragOrPick(entry) {
    const { badge } = entry;
    badge.addEventListener("pointerdown", (e) => {
      if (e.button !== 0) return;
      if (e.target.closest(".sb-x")) return;
      e.preventDefault();
      const startX = e.clientX, startY = e.clientY;
      const seatRect = entry.seatEl.getBoundingClientRect();
      const origin = currentTranslate(badge);
      let moved = false;
      badge.setPointerCapture(e.pointerId);
      const move = (ev) => {
        const dx = ev.clientX - startX, dy = ev.clientY - startY;
        if (!moved && Math.abs(dx) + Math.abs(dy) < CLICK_SLOP$2) return;
        moved = true;
        badge.classList.add("dragging");
        badge.style.transform = `translate(${Math.round(origin.x + dx)}px, ${Math.round(origin.y + dy)}px)`;
      };
      const end = (ev) => {
        badge.removeEventListener("pointermove", move);
        badge.removeEventListener("pointerup", end);
        badge.removeEventListener("pointercancel", end);
        badge.classList.remove("dragging");
        if (!moved) {
          onPick(entry.pid);
          return;
        }
        if (seatRect.width > 0 && seatRect.height > 0) {
          const prev = getSeatOffset(entry.slot);
          setSeatOffset(entry.slot, {
            dx: prev.dx + (ev.clientX - startX) / seatRect.width,
            dy: prev.dy + (ev.clientY - startY) / seatRect.height
          });
        }
      };
      badge.addEventListener("pointermove", move);
      badge.addEventListener("pointerup", end);
      badge.addEventListener("pointercancel", end);
    });
  }
  function currentTranslate(el) {
    const m = /translate\((-?[\d.]+)px, (-?[\d.]+)px\)/.exec(el.style.transform);
    return m ? { x: Number(m[1]), y: Number(m[2]) } : { x: 0, y: 0 };
  }
  let scheduled$1 = false;
  let tableObserved = null;
  function scheduleReposition() {
    if (scheduled$1) return;
    scheduled$1 = true;
    requestAnimationFrame(() => {
      scheduled$1 = false;
      repositionAll();
    });
  }
  function observeTable$1() {
    const table2 = document.querySelector(SEL.SEATS);
    if (!table2 || table2 === tableObserved || typeof ResizeObserver === "undefined") return;
    tableObserved = table2;
    new ResizeObserver(scheduleReposition).observe(table2);
  }
  function repositionAll() {
    const layout2 = [...entries$1.values()].filter((e) => !e.badge.classList.contains("dragging")).map((e) => ({ e, rect: e.seatEl.getBoundingClientRect(), w: e.badge.offsetWidth || 70 }));
    for (const { e, rect, w } of layout2) {
      if (rect.width === 0 && rect.height === 0) {
        e.badge.hidden = true;
        continue;
      }
      e.badge.hidden = false;
      const off = getSeatOffset(e.slot);
      const x = rect.left + rect.width / 2 - w / 2 + off.dx * rect.width;
      const y = rect.bottom - BELOW_SEAT + off.dy * rect.height;
      e.badge.style.transform = `translate(${Math.round(x)}px, ${Math.round(y)}px)`;
    }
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
  const B$1 = 15;
  const CAT$1 = B$1 ** 5;
  const W4 = B$1 ** 4, W3 = B$1 ** 3, W2 = B$1 ** 2;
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
    let flushSuit2 = -1;
    for (let s = 0; s < 4; s++) if (suitCount[s] >= 5) flushSuit2 = s;
    if (flushSuit2 >= 0) {
      const sf = straightHigh(suitMask[flushSuit2]);
      if (sf) return 8 * CAT$1 + sf * W4;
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
      const out2 = [];
      for (let r = 14; r >= 2 && out2.length < n2; r--) {
        if (counts[r] > 0 && r !== ex1 && r !== ex2) out2.push(r);
      }
      return out2;
    };
    if (quad) {
      return 7 * CAT$1 + quad * W4 + (top(1, quad)[0] ?? 0) * W3;
    }
    if (trip1 && (trip2 || pair1)) {
      return 6 * CAT$1 + trip1 * W4 + Math.max(trip2, pair1) * W3;
    }
    if (flushSuit2 >= 0) {
      let s = 5 * CAT$1, w = W4, taken = 0;
      const m = suitMask[flushSuit2];
      for (let r = 14; r >= 2 && taken < 5; r--) {
        if (m & 1 << r) {
          s += r * w;
          w /= B$1;
          taken++;
        }
      }
      return s;
    }
    const st = straightHigh(mask);
    if (st) return 4 * CAT$1 + st * W4;
    if (trip1) {
      const [k1 = 0, k2 = 0] = top(2, trip1);
      return 3 * CAT$1 + trip1 * W4 + k1 * W3 + k2 * W2;
    }
    if (pair1 && pair2) {
      const k = Math.max(pair3, top(1, pair1, pair2)[0] ?? 0);
      return 2 * CAT$1 + pair1 * W4 + pair2 * W3 + k * W2;
    }
    if (pair1) {
      const [k1 = 0, k2 = 0, k3 = 0] = top(3, pair1);
      return CAT$1 + pair1 * W4 + k1 * W3 + k2 * W2 + k3 * B$1;
    }
    const [a = 0, b = 0, c = 0, d = 0, e = 0] = top(5);
    return a * W4 + b * W3 + c * W2 + d * B$1 + e;
  }
  const SUITS$1 = ["h", "d", "c", "s"];
  const RANKS$1 = ["2", "3", "4", "5", "6", "7", "8", "9", "T", "J", "Q", "K", "A"];
  function buildDeck(exclude) {
    const ex = new Set(exclude.map((c) => c.rank + c.suit));
    const deck = [];
    for (const suit of SUITS$1)
      for (const rank of RANKS$1)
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
  function classCombos(cls, dead) {
    const r1 = cls[0];
    const r2 = cls[1];
    const out2 = [];
    for (let i = 0; i < SUITS$1.length; i++) {
      for (let j = 0; j < SUITS$1.length; j++) {
        if (r1 === r2 ? j <= i : cls[2] === "s" ? j !== i : j === i) continue;
        const a = { rank: r1, suit: SUITS$1[i] };
        const b = { rank: r2, suit: SUITS$1[j] };
        if (!dead.has(a.rank + a.suit) && !dead.has(b.rank + b.suit)) out2.push([a, b]);
      }
    }
    return out2;
  }
  function calcEquityVsRange(heroCards, board, range, simulations = 900) {
    const dead = new Set([...heroCards, ...board].map((c) => c.rank + c.suit));
    const combos2 = range.flatMap((h) => classCombos(h, dead));
    if (combos2.length === 0) return calcEquity(heroCards, board, 1, simulations);
    const base = buildDeck([...heroCards, ...board]);
    const boardNeeded = 5 - board.length;
    let wins = 0, ties = 0;
    for (let i = 0; i < simulations; i++) {
      const opp = combos2[Math.floor(Math.random() * combos2.length)];
      const o1 = opp[0].rank + opp[0].suit;
      const o2 = opp[1].rank + opp[1].suit;
      const deck = base.filter((c) => {
        const k = c.rank + c.suit;
        return k !== o1 && k !== o2;
      });
      shuffleFirst(deck, boardNeeded);
      const fullBoard = [...board, ...deck.slice(0, boardNeeded)];
      const h = evaluateBest([...heroCards, ...fullBoard]);
      const v = evaluateBest([...opp, ...fullBoard]);
      if (h > v) wins++;
      else if (h === v) ties += 0.5;
    }
    return (wins + ties) / simulations;
  }
  const READS_SHOWN = 5;
  function esc$1(s) {
    return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  }
  function renderPlayerView(stats, opts) {
    const { isHero } = opts;
    let ring2 = opts.ring;
    const type = playerType(stats);
    const head = type ? `<div class="pp-type"><span class="sb-type t-${type.toLowerCase()}">${type}</span> ${esc$1(TYPE_INFO[type].plays)}</div>` + (isHero ? '<div class="pp-counter">This is how your numbers look to an opponent who tracks you.</div>' : `<div class="pp-counter">${esc$1(TYPE_INFO[type].counter)}</div>`) : `<div class="pp-type muted">${stats.handsSeen < MIN_HANDS_FOR_TYPE ? `Type shown from ${MIN_HANDS_FOR_TYPE} hands.` : "Numbers sit between two types."}</div>`;
    const actions = isHero || false ? "" : `
    <div class="pp-actions">
      <button data-act="exploit" title="Ask the AI how to exploit this player; the answer opens in the AI window">🎯 Exploit read</button>
    </div>`;
    const rings = ringsWithData(stats);
    if (!ring2 || !rings.some((r) => r.ring === ring2)) ring2 = readRing(stats, opts.tableRing) ?? rings[0]?.ring;
    const bySeat = positionalHands(stats);
    const cells = overallCells(stats);
    const marks = {};
    const gridRing = dominantRing(stats);
    if (gridRing) {
      for (const cell of cells) {
        const mark = markCell(cell.label, cell.num, cell.den, gridRing);
        if (mark) marks[cell.label] = mark;
      }
    }
    let split = "";
    if (ring2) {
      const chips = rings.map((r) => `<button class="ring-chip" data-ring="${r.ring}"${r.ring === ring2 ? " data-on" : ""}>${RING_LABEL[r.ring]} <small>${r.hands}</small></button>`).join("");
      const sd = (stats.showdowns ?? []).filter((r) => r.ring === ring2).length;
      split = `<div class="pp-rings">${chips}</div>` + renderReads(computeReads(stats, ring2), ring2, isHero, opts.open) + fold(opts.open, "rng", "Likely ranges", renderRanges(stats, ring2)) + fold(opts.open, "seat", "By seat", renderSeatTables(stats, ring2)) + fold(opts.open, "pos", "In / out of position", renderPostflopTables(stats, ring2)) + fold(opts.open, "sd", `Showdowns <small>${sd}</small>`, renderShowdownTable(stats, ring2)) + `<div class="pos-legend">${POSITION_LEGEND}</div>`;
    } else {
      split = '<p class="placeholder">No seat data yet: it fills in as hands finish.</p>';
    }
    const html = head + `<div class="pp-sub">All seats and table sizes · ${stats.handsSeen} hands` + (bySeat < stats.handsSeen ? ` · ${bySeat} split by seat` : "") + (gridRing ? ` · colours against ${RING_LABEL[gridRing].toLowerCase()} norms` : "") + "</div>" + renderStatGrid(cells, marks) + actions + split;
    return { html, ring: ring2 };
  }
  function renderReads(reads, ring2, isHero, open) {
    const head = `<div class="rd-head">Stand-out numbers <small>at ${RING_LABEL[ring2].toLowerCase()} tables only · ● sure · ○ leaning</small></div>`;
    if (reads.length === 0) {
      return head + '<p class="placeholder">Nothing stands out at this table size yet. A number is only called out once the hands back it.</p>';
    }
    const row = (r) => {
      const value = readValue(r);
      const range = r.typical ? ` · normal ${r.typical[0]}–${r.typical[1]}%` : "";
      const where = r.kind === "stat" ? `${r.label} ${r.scope}` : r.label;
      const tip = [r.measures, r.kind === "stat" ? null : r.detail].filter(Boolean).join("\n");
      return `<div class="rd rd-${r.level}${r.dir ? ` rd-${r.dir}` : ""}"${tip ? ` title="${esc$1(tip)}"` : ""}><span class="rd-mark">${r.level === "notable" ? "●" : "○"}</span><div class="rd-main"><div class="rd-title">${esc$1(r.title)}</div><div class="rd-val">${esc$1(where)}: ${esc$1(value)}${range}</div>` + (isHero ? "" : `<div class="rd-adv">${esc$1(r.advice)}</div>`) + "</div></div>";
    };
    const shown = reads.slice(0, READS_SHOWN).map(row).join("");
    const rest = reads.slice(READS_SHOWN);
    return head + (isHero ? '<div class="pp-counter">Where your own numbers leave the normal range: what a tracking opponent would use.</div>' : "") + shown + (rest.length ? fold(open, "more", `${rest.length} more`, rest.map(row).join("")) : "");
  }
  const OPEN_SEATS = ["EP", "MP", "CO", "BTN", "SB"];
  function renderRanges(stats, ring2) {
    const row = (k, r) => r ? `<div class="rg" title="${esc$1(`${r.text}
${r.sample} chances to ${r.basis}${r.shown.length ? `
${shownText(r.shown)}` : ""}`)}"><span class="rg-k">${k}</span><span class="rg-p">≈${Math.round(r.share * 100)}%</span><span class="rg-t">${esc$1(r.text)}${r.shown.length ? `<br><small>${esc$1(shownText(r.shown))}</small>` : ""}</span></div>` : "";
    const rows = [row("Preflop raise", openingRange(stats))];
    for (const seat of OPEN_SEATS) {
      const cell = stats.positional?.[`${ring2}:${seat}`];
      if (cell && cell.rfiOpp >= MIN_RANGE_SAMPLE) rows.push(row(`Open ${seat}`, openingRange(stats, ring2, seat)));
    }
    rows.push(row("3-bet", threeBetRange(stats)), row("4-bet", fourBetRange(stats)));
    const body = rows.join("");
    return body ? body + `<div class="pp-sub">A guess: the strongest hands that make up how often they raise (from ${MIN_RANGE_SAMPLE} chances), plus every hand they showed down after the same raise. Shown on their badge when they raise before the flop.</div>` : "";
  }
  function fold(openSet, sec, title, inner) {
    const open = openSet.has(sec) ? " open" : "";
    const content2 = inner || '<p class="placeholder">Nothing counted here yet.</p>';
    return `<details data-sec="${sec}"${open}><summary>${title}</summary>${content2}</details>`;
  }
  const CLICK_SLOP$1 = 4;
  const KEEP_VISIBLE = 40;
  const all = [];
  function resetAllWidgets() {
    for (const w of all) w.resetLayout();
  }
  class Widget {
    el;
    body;
    titleEl;
    pill;
    opts;
    layout;
    shown = false;
    constructor(parent, opts) {
      this.opts = opts;
      this.layout = getWidgetLayout(opts.id) ?? { ...opts.defaults };
      this.el = document.createElement("div");
      this.el.className = "cw";
      this.el.dataset.id = opts.id;
      this.el.hidden = true;
      this.el.innerHTML = `
      <div class="cw-head">
        <span class="cw-title"></span>
        <span class="cw-actions">
          <button class="cw-min" title="Collapse">–</button>
          <button class="cw-close" title="Close">×</button>
        </span>
      </div>
      <div class="cw-body"></div>
      <div class="cw-grip" title="Drag to resize"></div>`;
      this.titleEl = this.el.querySelector(".cw-title");
      this.body = this.el.querySelector(".cw-body");
      this.pill = document.createElement("button");
      this.pill.className = "cw-pill";
      this.pill.hidden = true;
      this.pill.title = `Open ${opts.shortTitle} (drag to move)`;
      this.pill.textContent = `+ ${opts.shortTitle}`;
      parent.appendChild(this.el);
      parent.appendChild(this.pill);
      this.el.querySelector(".cw-min").addEventListener("click", () => this.setCollapsed(true));
      if (opts.closable === false) this.el.querySelector(".cw-close").hidden = true;
      this.el.querySelector(".cw-close").addEventListener("click", () => {
        this.close();
        this.opts.onClose?.();
      });
      this.dragToMove(this.el.querySelector(".cw-head"));
      this.dragToMove(this.pill, () => this.setCollapsed(false));
      this.dragToResize(this.el.querySelector(".cw-grip"));
      window.addEventListener("resize", () => {
        if (this.shown) this.place();
      }, { passive: true });
      all.push(this);
    }
    /** Back to the defaults it was made with; not saved until it is moved again. */
    resetLayout() {
      this.layout = { ...this.opts.defaults };
      this.render();
    }
    setTitle(html) {
      if (this.titleEl.innerHTML !== html) this.titleEl.innerHTML = html;
    }
    get isOpen() {
      return this.shown;
    }
    get isCollapsed() {
      return this.layout.collapsed;
    }
    open() {
      this.shown = true;
      this.render();
    }
    close() {
      this.shown = false;
      this.render();
    }
    /** Opens it from the collapsed button as well. */
    expand() {
      this.shown = true;
      if (this.layout.collapsed) this.setCollapsed(false);
      else this.render();
    }
    setCollapsed(collapsed) {
      this.layout.collapsed = collapsed;
      this.save();
      this.render();
    }
    render() {
      this.el.hidden = !this.shown || this.layout.collapsed;
      this.pill.hidden = !this.shown || !this.layout.collapsed;
      if (this.shown) this.place();
    }
    /** Puts the window (or its button) where the layout says, kept on screen; returns where that was. */
    place() {
      const vw = window.innerWidth, vh = window.innerHeight;
      const minW = this.opts.minW ?? 220, minH = this.opts.minH ?? 120;
      const w = Math.max(minW, Math.min(this.layout.w, vw - 8));
      const h = Math.max(minH, Math.min(this.layout.h, vh - 8));
      let x = this.layout.x * vw, y = this.layout.y * vh;
      x = Math.min(Math.max(x, KEEP_VISIBLE - w), vw - KEEP_VISIBLE);
      y = Math.min(Math.max(y, 0), vh - KEEP_VISIBLE);
      x = Math.round(x);
      y = Math.round(y);
      const target = this.layout.collapsed ? this.pill : this.el;
      target.style.transform = `translate(${x}px, ${y}px)`;
      if (!this.layout.collapsed) {
        this.el.style.width = `${Math.round(w)}px`;
        this.el.style.height = `${Math.round(h)}px`;
      }
      return { x, y };
    }
    save() {
      setWidgetLayout(this.opts.id, this.layout);
    }
    /**
     * Dragging `handle` moves the window. A press that does not travel counts as
     * a click and calls `onClick`. Presses on the window's own buttons and fields
     * are left alone.
     */
    dragToMove(handle, onClick) {
      handle.addEventListener("pointerdown", (e) => {
        if (e.button !== 0) return;
        if (handle !== this.pill && e.target.closest("button, input, textarea, select, a")) return;
        e.preventDefault();
        const startX = e.clientX, startY = e.clientY;
        const vw = window.innerWidth, vh = window.innerHeight;
        const origX = this.layout.x * vw, origY = this.layout.y * vh;
        let moved = false;
        handle.setPointerCapture(e.pointerId);
        const move = (ev) => {
          const dx = ev.clientX - startX, dy = ev.clientY - startY;
          if (!moved && Math.abs(dx) + Math.abs(dy) < CLICK_SLOP$1) return;
          moved = true;
          this.layout.x = (origX + dx) / vw;
          this.layout.y = (origY + dy) / vh;
          this.place();
        };
        const end = () => {
          handle.removeEventListener("pointermove", move);
          handle.removeEventListener("pointerup", end);
          handle.removeEventListener("pointercancel", end);
          if (moved) {
            const at = this.place();
            this.layout.x = at.x / vw;
            this.layout.y = at.y / vh;
            this.save();
          } else {
            onClick?.();
          }
        };
        handle.addEventListener("pointermove", move);
        handle.addEventListener("pointerup", end);
        handle.addEventListener("pointercancel", end);
      });
    }
    dragToResize(grip) {
      grip.addEventListener("pointerdown", (e) => {
        if (e.button !== 0) return;
        e.preventDefault();
        const startX = e.clientX, startY = e.clientY;
        const origW = this.el.offsetWidth, origH = this.el.offsetHeight;
        grip.setPointerCapture(e.pointerId);
        const move = (ev) => {
          this.layout.w = Math.max(this.opts.minW ?? 220, origW + ev.clientX - startX);
          this.layout.h = Math.max(this.opts.minH ?? 120, origH + ev.clientY - startY);
          this.place();
        };
        const end = () => {
          grip.removeEventListener("pointermove", move);
          grip.removeEventListener("pointerup", end);
          grip.removeEventListener("pointercancel", end);
          this.save();
        };
        grip.addEventListener("pointermove", move);
        grip.addEventListener("pointerup", end);
        grip.addEventListener("pointercancel", end);
      });
    }
  }
  const CREW_NOTES_KEY = "copilot_crew_notes";
  const CREW_NOTE_MAX = 2e3;
  const CREW_TAGS_MAX = 10;
  const CREW_TAG_LEN = 24;
  function parseCrewTags(raw) {
    const seen = /* @__PURE__ */ new Set();
    const out2 = [];
    for (const part of raw.split(",")) {
      const tag = part.trim().replace(/\s+/g, " ").slice(0, CREW_TAG_LEN);
      if (!tag || seen.has(tag.toLowerCase())) continue;
      seen.add(tag.toLowerCase());
      out2.push(tag);
    }
    return out2.slice(0, CREW_TAGS_MAX);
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
  function ago(t) {
    const m = Math.round((Date.now() - t) / 6e4);
    if (m < 1) return "just now";
    if (m < 60) return `${m} min ago`;
    const h = Math.round(m / 60);
    if (h < 48) return `${h} h ago`;
    return `${Math.round(h / 24)} days ago`;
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
      const tags = note?.tags.join(", ") ?? "";
      if (this.text.value.trim() !== text) this.text.value = text;
      if (parseCrewTags(this.tags.value).join(", ") !== tags) this.tags.value = tags;
      this.meta.textContent = note ? `· ${note.byName}, ${ago(note.at)}` : "";
    }
  }
  const NOTE_SAVE_DELAY_MS = 600;
  let widget$1 = null;
  let deps$1;
  let content;
  let notesBox;
  let notesField;
  let crewBox;
  let currentPid = null;
  let ring;
  let lastHtml = "";
  const openSections = /* @__PURE__ */ new Set(["seat"]);
  let noteTimer = null;
  function initPlayerPanel(root, panelDeps) {
    deps$1 = panelDeps;
    widget$1 = new Widget(root, {
      id: "player",
      shortTitle: "Player",
      defaults: { x: 0.7, y: 0.08, w: 440, h: 600, collapsed: false },
      minW: 300,
      minH: 200,
      onClose: () => select(null)
    });
    widget$1.body.innerHTML = `
    <div class="pp-content"></div>
    <div class="pp-notes">
      <label>Your notes</label>
      <textarea spellcheck="false" placeholder="What you noticed about this player…"></textarea>
    </div>
    <div class="pp-notes pp-crew"></div>`;
    content = widget$1.body.querySelector(".pp-content");
    notesBox = widget$1.body.querySelector(".pp-notes");
    notesField = notesBox.querySelector("textarea");
    crewBox = new CrewNoteBox(widget$1.body.querySelector(".pp-crew"));
    widget$1.body.addEventListener("click", (e) => {
      const el = e.target;
      const chip2 = el.closest(".ring-chip[data-ring]");
      if (chip2) {
        ring = chip2.dataset.ring;
        render();
        return;
      }
      if (el.closest('[data-act="exploit"]') && currentPid) deps$1.onExploit(currentPid);
    });
    widget$1.body.addEventListener("toggle", (e) => {
      const details = e.target;
      const sec = details.dataset?.sec;
      if (!sec) return;
      if (details.open) openSections.add(sec);
      else openSections.delete(sec);
    }, true);
    notesField.addEventListener("input", () => {
      const pid = currentPid;
      if (!pid || pid === HERO_PID) return;
      const name = deps$1.statsOf(pid)?.displayName ?? "";
      if (noteTimer) clearTimeout(noteTimer);
      noteTimer = setTimeout(() => {
        noteTimer = null;
        void saveNote(pid, name, notesField.value);
      }, NOTE_SAVE_DELAY_MS);
    });
  }
  function togglePlayer(pid) {
    if (!widget$1) return;
    if (currentPid === pid && widget$1.isOpen && !widget$1.isCollapsed) {
      widget$1.close();
      select(null);
      return;
    }
    select(pid);
    widget$1.expand();
  }
  function refreshPlayerPanel() {
    if (widget$1?.isOpen && currentPid) render();
  }
  function select(pid) {
    flushNote();
    if (!pid) crewBox.show(null, "");
    if (pid !== currentPid) ring = void 0;
    currentPid = pid;
    lastHtml = "";
    deps$1.onSelect(pid);
    if (!pid) return;
    render();
    void loadNote(pid);
    crewBox.show(pid === HERO_PID ? null : pid, deps$1.statsOf(pid)?.displayName ?? "");
  }
  async function loadNote(pid) {
    notesBox.hidden = pid === HERO_PID;
    if (pid === HERO_PID) return;
    notesField.value = "";
    await ensureNotes([pid]);
    if (currentPid === pid) notesField.value = noteText(pid);
  }
  function flushNote() {
    if (!noteTimer || !currentPid || currentPid === HERO_PID) return;
    clearTimeout(noteTimer);
    noteTimer = null;
    void saveNote(currentPid, deps$1.statsOf(currentPid)?.displayName ?? "", notesField.value);
  }
  function render() {
    if (!widget$1 || !currentPid) return;
    const pid = currentPid;
    const isHero = pid === HERO_PID;
    const stats = deps$1.statsOf(pid);
    const name = isHero ? "You" : stats?.displayName ?? "Player";
    widget$1.setTitle(`${esc$1(name)}${stats ? ` <small>${stats.handsSeen} hands</small>` : ""}`);
    let html = '<p class="placeholder">No hands counted for this player yet.</p>';
    if (stats) {
      const view = renderPlayerView(stats, { isHero, ring, tableRing: currentTableRing(), open: openSections });
      ring = view.ring;
      html = view.html;
    }
    if (html === lastHtml) return;
    lastHtml = html;
    const scroll = widget$1.body.scrollTop;
    content.innerHTML = html;
    widget$1.body.scrollTop = scroll;
  }
  const CLICK_SLOP = 4;
  const entries = [];
  let layer = null;
  let scheduled = false;
  let observed = null;
  function initPinned(root) {
    layer = document.createElement("div");
    layer.className = "pin-layer";
    root.appendChild(layer);
    window.addEventListener("resize", schedulePinned, { passive: true });
    window.addEventListener("scroll", schedulePinned, { passive: true, capture: true });
  }
  function pinChip(id, className, locate, handle) {
    const el = document.createElement("div");
    el.className = className;
    el.hidden = true;
    layer?.appendChild(el);
    const entry = { id, el, locate, shown: false, html: "" };
    entries.push(entry);
    makeDraggable(entry, handle);
    return {
      el,
      setContent(html) {
        if (html === entry.html) return;
        entry.html = html;
        el.innerHTML = html;
        schedulePinned();
      },
      setShown(on) {
        if (on === entry.shown) return;
        entry.shown = on;
        if (!on) el.hidden = true;
        schedulePinned();
      }
    };
  }
  function unionRect(els) {
    let l = Infinity, t = Infinity, r = -Infinity, b = -Infinity;
    for (const el of els) {
      const rect = el.getBoundingClientRect();
      if (rect.width === 0 && rect.height === 0) continue;
      l = Math.min(l, rect.left);
      t = Math.min(t, rect.top);
      r = Math.max(r, rect.right);
      b = Math.max(b, rect.bottom);
    }
    return l === Infinity ? null : new DOMRect(l, t, r - l, b - t);
  }
  function table() {
    return document.querySelector(".table");
  }
  function tableWidth() {
    return table()?.getBoundingClientRect().width || window.innerWidth;
  }
  function schedulePinned() {
    if (scheduled) return;
    scheduled = true;
    requestAnimationFrame(() => {
      scheduled = false;
      repositionPinned();
    });
  }
  function observeTable() {
    const t = table();
    if (!t || t === observed || typeof ResizeObserver === "undefined") return;
    observed = t;
    new ResizeObserver(schedulePinned).observe(t);
  }
  function repositionPinned() {
    observeTable();
    const tw = tableWidth();
    const plan = entries.filter((e) => e.shown && !e.el.classList.contains("dragging")).map((e) => {
      const point = e.locate();
      return { e, point, w: e.el.offsetWidth };
    });
    let again = false;
    for (const { e, point, w } of plan) {
      if (!point) {
        e.el.hidden = true;
        continue;
      }
      if (e.el.hidden) {
        e.el.hidden = false;
        again = true;
      }
      const off = getAnchorOffset(e.id);
      const x = (point.align === "center" ? point.x - w / 2 : point.x) + off.dx * tw;
      const y = point.y + off.dy * tw;
      e.el.style.transform = `translate(${Math.round(x)}px, ${Math.round(y)}px)`;
    }
    if (again) schedulePinned();
  }
  function makeDraggable(entry, handle) {
    const { el } = entry;
    el.addEventListener("pointerdown", (e) => {
      if (e.button !== 0) return;
      const target = e.target;
      if (handle ? !target.closest(handle) : target.closest("button")) return;
      e.preventDefault();
      const startX = e.clientX, startY = e.clientY;
      const origin = /translate\((-?[\d.]+)px, (-?[\d.]+)px\)/.exec(el.style.transform);
      const ox = origin ? Number(origin[1]) : 0, oy = origin ? Number(origin[2]) : 0;
      let moved = false;
      el.setPointerCapture(e.pointerId);
      const move = (ev) => {
        const dx = ev.clientX - startX, dy = ev.clientY - startY;
        if (!moved && Math.abs(dx) + Math.abs(dy) < CLICK_SLOP) return;
        moved = true;
        el.classList.add("dragging");
        el.style.transform = `translate(${Math.round(ox + dx)}px, ${Math.round(oy + dy)}px)`;
      };
      const end = (ev) => {
        el.removeEventListener("pointermove", move);
        el.removeEventListener("pointerup", end);
        el.removeEventListener("pointercancel", end);
        el.classList.remove("dragging");
        if (!moved) return;
        const tw = tableWidth();
        const prev = getAnchorOffset(entry.id);
        setAnchorOffset(entry.id, {
          dx: prev.dx + (ev.clientX - startX) / tw,
          dy: prev.dy + (ev.clientY - startY) / tw
        });
      };
      el.addEventListener("pointermove", move);
      el.addEventListener("pointerup", end);
      el.addEventListener("pointercancel", end);
    });
  }
  const SUITS = ["h", "d", "c", "s"];
  const RANKS = ["2", "3", "4", "5", "6", "7", "8", "9", "T", "J", "Q", "K", "A"];
  const RANK_NAME = {
    2: "2",
    3: "3",
    4: "4",
    5: "5",
    6: "6",
    7: "7",
    8: "8",
    9: "9",
    10: "T",
    11: "J",
    12: "Q",
    13: "K",
    14: "A"
  };
  const PLURAL = {
    2: "deuces",
    3: "threes",
    4: "fours",
    5: "fives",
    6: "sixes",
    7: "sevens",
    8: "eights",
    9: "nines",
    10: "tens",
    11: "jacks",
    12: "queens",
    13: "kings",
    14: "aces"
  };
  const SUIT_SYMBOL = { h: "♥", d: "♦", c: "♣", s: "♠" };
  const B = 15;
  const CAT = B ** 5;
  function digit(score, i) {
    return Math.floor(score / B ** (4 - i)) % B;
  }
  function describeScore(score) {
    const cat = Math.floor(score / CAT);
    const v1 = digit(score, 0), v2 = digit(score, 1);
    switch (cat) {
      case 8:
        return v1 === 14 ? "Royal flush" : `Straight flush, ${RANK_NAME[v1]}-high`;
      case 7:
        return `Quads, ${PLURAL[v1]}`;
      case 6:
        return `Full house, ${PLURAL[v1]} full of ${PLURAL[v2]}`;
      case 5:
        return `Flush, ${RANK_NAME[v1]}-high`;
      case 4:
        return `Straight, ${RANK_NAME[v1]}-high`;
      case 3:
        return `Three ${PLURAL[v1]}`;
      case 2:
        return `Two pair, ${PLURAL[v1]} and ${PLURAL[v2]}`;
      case 1:
        return `Pair of ${PLURAL[v1]}`;
      default:
        return `${RANK_NAME[v1]}-high`;
    }
  }
  const key = (c) => c.rank + c.suit;
  const rankIdx = (c) => RANKS.indexOf(c.rank);
  function cardText(c) {
    return c.rank + SUIT_SYMBOL[c.suit];
  }
  function holdingText(combos2, suited, boardPlays) {
    if (boardPlays) return "board plays";
    const sorted = combos2.map(([a, b]) => rankIdx(a) >= rankIdx(b) ? [a, b] : [b, a]);
    if (suited) {
      const texts = [...new Set(sorted.map(([a, b]) => cardText(a) + cardText(b)))];
      if (texts.length <= 2) return texts.join(" / ");
      const common = sorted[0].find((c) => sorted.every((pair) => pair.some((x) => key(x) === key(c))));
      return common ? `${cardText(common)} + any` : `${texts[0]} +${texts.length - 1}`;
    }
    const order = (r) => RANKS.indexOf(r);
    const patterns = [...new Set(sorted.map(([a, b]) => a.rank + b.rank))].sort((x, y) => order(y[0]) - order(x[0]) || order(y[1]) - order(x[1]));
    if (patterns.length <= 2) return patterns.join(" / ");
    const rank = sorted[0].map((c) => c.rank).find((r) => sorted.every((pair) => pair.some((x) => x.rank === r)));
    return rank ? `${rank} + any` : "many hands";
  }
  function flushSuit(cards) {
    for (const suit of SUITS) if (cards.filter((c) => c.suit === suit).length >= 5) return suit;
    return null;
  }
  function currentNuts(board, hero2) {
    if (board.length < 3 || board.length > 5) return null;
    const used = new Set(board.map(key));
    const deck = [];
    for (const suit2 of SUITS) for (const rank of RANKS) if (!used.has(rank + suit2)) deck.push({ rank, suit: suit2 });
    let best = -1;
    let combos2 = [];
    const hand = [...board, board[0], board[0]];
    const h = board.length;
    for (let i = 0; i < deck.length; i++) {
      hand[h] = deck[i];
      for (let j = i + 1; j < deck.length; j++) {
        hand[h + 1] = deck[j];
        const s = evaluateBest(hand);
        if (s > best) {
          best = s;
          combos2 = [[deck[i], deck[j]]];
        } else if (s === best) combos2.push([deck[i], deck[j]]);
      }
    }
    const category = Math.floor(best / CAT);
    const suited = category === 5 || category === 8;
    const boardPlays = board.length === 5 && evaluateBest(board) === best;
    let label = describeScore(best);
    const suit = suited ? flushSuit([...board, ...combos2[0]]) : null;
    if (suit) label += ` ${SUIT_SYMBOL[suit]}`;
    let heroHasNuts = null, heroHand = null;
    if (hero2 && !hero2.some((c) => used.has(key(c)))) {
      const s = evaluateBest([...board, ...hero2]);
      heroHasNuts = s === best;
      heroHand = describeScore(s);
    }
    return {
      score: best,
      category,
      label,
      holding: holdingText(combos2, suited, boardPlays),
      combos: combos2.length,
      heroHasNuts,
      heroHand
    };
  }
  const TABLE = {
    "22": 0.507,
    "33": 0.533,
    "44": 0.568,
    "55": 0.603,
    "66": 0.629,
    "77": 0.663,
    "88": 0.695,
    "99": 0.725,
    AA: 0.854,
    AKs: 0.666,
    AKo: 0.656,
    AQs: 0.664,
    AQo: 0.645,
    AJs: 0.649,
    AJo: 0.632,
    ATs: 0.648,
    ATo: 0.626,
    A9s: 0.627,
    A9o: 0.602,
    A8s: 0.621,
    A8o: 0.599,
    A7s: 0.612,
    A7o: 0.586,
    A6s: 0.599,
    A6o: 0.573,
    A5s: 0.596,
    A5o: 0.58,
    A4s: 0.589,
    A4o: 0.566,
    A3s: 0.581,
    A3o: 0.559,
    A2s: 0.576,
    A2o: 0.554,
    KK: 0.823,
    KQs: 0.634,
    KQo: 0.618,
    KJs: 0.626,
    KJo: 0.604,
    KTs: 0.62,
    KTo: 0.598,
    K9s: 0.597,
    K9o: 0.574,
    K8s: 0.583,
    K8o: 0.566,
    K7s: 0.577,
    K7o: 0.55,
    K6s: 0.569,
    K6o: 0.537,
    K5s: 0.555,
    K5o: 0.534,
    K4s: 0.55,
    K4o: 0.52,
    K3s: 0.544,
    K3o: 0.514,
    K2s: 0.534,
    K2o: 0.504,
    QQ: 0.8,
    QJs: 0.603,
    QJo: 0.583,
    QTs: 0.598,
    QTo: 0.575,
    Q9s: 0.579,
    Q9o: 0.55,
    Q8s: 0.559,
    Q8o: 0.539,
    Q7s: 0.543,
    Q7o: 0.519,
    Q6s: 0.536,
    Q6o: 0.517,
    Q5s: 0.528,
    Q5o: 0.504,
    Q4s: 0.517,
    Q4o: 0.491,
    Q3s: 0.511,
    Q3o: 0.488,
    Q2s: 0.502,
    Q2o: 0.472,
    JJ: 0.773,
    JTs: 0.577,
    JTo: 0.553,
    J9s: 0.56,
    J9o: 0.534,
    J8s: 0.542,
    J8o: 0.514,
    J7s: 0.526,
    J7o: 0.498,
    J6s: 0.507,
    J6o: 0.479,
    J5s: 0.499,
    J5o: 0.472,
    J4s: 0.488,
    J4o: 0.463,
    J3s: 0.479,
    J3o: 0.45,
    J2s: 0.474,
    J2o: 0.446,
    TT: 0.753,
    T9s: 0.542,
    T9o: 0.512,
    T8s: 0.518,
    T8o: 0.495,
    T7s: 0.503,
    T7o: 0.484,
    T6s: 0.49,
    T6o: 0.461,
    T5s: 0.472,
    T5o: 0.439,
    T4s: 0.47,
    T4o: 0.437,
    T3s: 0.462,
    T3o: 0.427,
    T2s: 0.448,
    T2o: 0.416,
    "98s": 0.509,
    "98o": 0.482,
    "97s": 0.492,
    "97o": 0.463,
    "96s": 0.474,
    "96o": 0.447,
    "95s": 0.457,
    "95o": 0.429,
    "94s": 0.442,
    "94o": 0.409,
    "93s": 0.431,
    "93o": 0.4,
    "92s": 0.424,
    "92o": 0.39,
    "87s": 0.479,
    "87o": 0.451,
    "86s": 0.461,
    "86o": 0.432,
    "85s": 0.444,
    "85o": 0.415,
    "84s": 0.43,
    "84o": 0.393,
    "83s": 0.409,
    "83o": 0.375,
    "82s": 0.404,
    "82o": 0.367,
    "76s": 0.455,
    "76o": 0.421,
    "75s": 0.437,
    "75o": 0.402,
    "74s": 0.419,
    "74o": 0.378,
    "73s": 0.398,
    "73o": 0.368,
    "72s": 0.383,
    "72o": 0.346,
    "65s": 0.431,
    "65o": 0.396,
    "64s": 0.416,
    "64o": 0.378,
    "63s": 0.395,
    "63o": 0.36,
    "62s": 0.376,
    "62o": 0.345,
    "54s": 0.413,
    "54o": 0.38,
    "53s": 0.394,
    "53o": 0.361,
    "52s": 0.377,
    "52o": 0.345,
    "43s": 0.388,
    "43o": 0.352,
    "42s": 0.369,
    "42o": 0.331,
    "32s": 0.361,
    "32o": 0.319
  };
  const ORDER = "AKQJT98765432";
  function handClass(cards) {
    const [a, b] = [...cards].sort((x, y) => ORDER.indexOf(x.rank) - ORDER.indexOf(y.rank));
    if (a.rank === b.rank) return a.rank + b.rank;
    return a.rank + b.rank + (a.suit === b.suit ? "s" : "o");
  }
  function preflopEquity(cards) {
    return TABLE[handClass(cards)] ?? 0.5;
  }
  const GOOD_EQUITY = 0.6;
  function computeHandInfo(gs, equityOf = calcEquity) {
    const hero2 = gs.seats.find((s) => s.isHero);
    if (!gs.heroCards || !hero2 || hero2.hasFolded) return null;
    const preflop = gs.board.length === 0;
    const active = gs.seats.filter((s) => !s.isHero && !s.hasFolded);
    const opponents2 = preflop ? 1 : Math.max(1, active.length);
    const equity = preflop ? preflopEquity(gs.heroCards) : equityOf(gs.heroCards, gs.board, opponents2);
    const bets = gs.seats.reduce((sum, s) => sum + (s.currentBet || 0), 0);
    const potTotal = (gs.pot || 0) + bets;
    const maxBet = gs.seats.reduce((m, s) => Math.max(m, s.currentBet || 0), 0);
    const toCall = Math.max(0, Math.min(maxBet - (hero2.currentBet || 0), hero2.stack || Infinity));
    const needed = toCall > 0 ? toCall / (potTotal + toCall) : void 0;
    let spr;
    if (!preflop && potTotal > 0 && hero2.stack > 0) {
      const deepest = active.reduce((m, s) => Math.max(m, s.stack + (s.currentBet || 0)), 0);
      const effective = Math.min(hero2.stack + (hero2.currentBet || 0), deepest || hero2.stack);
      spr = effective / potTotal;
    }
    return {
      heroCards: gs.heroCards,
      equity,
      opponents: opponents2,
      preflop,
      toCall,
      potTotal,
      needed,
      spr,
      nuts: currentNuts(gs.board, gs.heroCards),
      pocketPair: gs.heroCards[0].rank === gs.heroCards[1].rank
    };
  }
  function goodHandReason(info, rules = { equity: GOOD_EQUITY, pairs: true }) {
    if (info.nuts?.heroHasNuts) return "you hold the nuts";
    if (info.equity >= rules.equity) {
      return `${Math.round(info.equity * 100)}% equity${info.preflop ? "" : ` vs ${info.opponents}`}`;
    }
    if (rules.pairs && info.pocketPair && info.preflop) return "pocket pair";
    return null;
  }
  let equityChip = null;
  let nutsChip = null;
  function initHandChips() {
    equityChip = pinChip("equity", "pin-chip eq-chip", locateHeroCards);
    nutsChip = pinChip("nuts", "pin-chip nuts-chip", locateBoard);
  }
  function locateHeroCards() {
    const hero2 = document.querySelector(".table-player.you-player");
    if (!hero2) return null;
    const cards = unionRect(hero2.querySelectorAll(".table-player-cards .card-container")) ?? hero2.getBoundingClientRect();
    return { x: cards.left + cards.width / 2, y: cards.bottom + 4, align: "center" };
  }
  function locateBoard() {
    const cards = unionRect(document.querySelectorAll(".table-cards .card-container"));
    return cards ? { x: cards.left + cards.width / 2, y: cards.bottom + 6, align: "center" } : null;
  }
  let eqKey = "";
  let eqValue = 0;
  function memoEquity(hero2, board, opponents2) {
    const key2 = `${cardsKey$1(hero2)}|${cardsKey$1(board)}|${opponents2}`;
    if (key2 !== eqKey) {
      eqKey = key2;
      eqValue = calcEquity(hero2, board, opponents2);
    }
    return eqValue;
  }
  let nutsKey = "";
  let nutsValue = null;
  function memoNuts(board, hero2) {
    const key2 = `${cardsKey$1(board)}|${hero2 ? cardsKey$1(hero2) : ""}`;
    if (key2 !== nutsKey) {
      nutsKey = key2;
      nutsValue = currentNuts(board, hero2);
    }
    return nutsValue;
  }
  function cardsKey$1(cards) {
    return cards.map((c) => c.rank + c.suit).join("");
  }
  function cardsText(cards) {
    return cards.map((c) => c.rank + SUIT_SYMBOL[c.suit]).join(" ");
  }
  const pct$1 = (v) => Math.round(v * 100);
  function updateHandChips(gs) {
    const info = computeHandInfo(gs, memoEquity);
    renderEquity(info);
    const nuts = info ? info.nuts : memoNuts(gs.board, gs.heroCards);
    renderNuts(nuts);
    return info;
  }
  function renderEquity(info) {
    if (!equityChip) return;
    if (!info) {
      equityChip.setShown(false);
      return;
    }
    const eq = pct$1(info.equity);
    let tone = eq > 55 ? "good" : eq < 40 ? "bad" : "even";
    if (info.needed !== void 0) {
      tone = info.equity >= info.needed + 0.05 ? "good" : info.equity < info.needed ? "bad" : "even";
    }
    const against = info.preflop ? "HU" : `vs ${info.opponents}`;
    const parts = [`<b class="eq-v ${tone}">${eq}%</b><small>${against}</small>`];
    if (info.needed !== void 0) parts.push(`<span class="eq-need">call needs ${pct$1(info.needed)}%</span>`);
    if (info.spr !== void 0) parts.push(`<span class="eq-spr">SPR ${info.spr < 10 ? info.spr.toFixed(1) : Math.round(info.spr)}</span>`);
    equityChip.setContent(parts.join("<i>·</i>"));
    equityChip.el.title = [
      info.preflop ? "Equity: how often your hand wins at showdown against one random hand." : `Equity: how often your hand wins at showdown against ${info.opponents} random hand(s) still in.`,
      info.needed !== void 0 ? `A call of ${info.toCall} into ${info.potTotal} has to win ${pct$1(info.needed)}% of the time to break even.` : "",
      info.spr !== void 0 ? "SPR: the smaller stack still in, over the pot. Under 3, a pair is often worth all of it." : "",
      "Drag to move."
    ].filter(Boolean).join("\n");
    equityChip.setShown(true);
  }
  function renderNuts(nuts) {
    if (!nutsChip) return;
    if (!nuts) {
      nutsChip.setShown(false);
      return;
    }
    const you = nuts.heroHasNuts ? '<b class="nuts-you">you have it</b>' : nuts.heroHand ? `<small class="nuts-hero">you: ${nuts.heroHand}</small>` : "";
    nutsChip.setContent(
      `<span class="nuts-k">Nuts</span> <b>${nuts.label}</b> <small>${nuts.holding}</small>${you ? `<i>·</i>${you}` : ""}`
    );
    nutsChip.el.classList.toggle("held", nuts.heroHasNuts === true);
    nutsChip.el.title = `The best hand possible on this board: ${nuts.label}, made by ${nuts.holding} (${nuts.combos} card combination${nuts.combos === 1 ? "" : "s"}).
Drag to move.`;
    nutsChip.setShown(true);
  }
  let audio = null;
  let toastLayer = null;
  let toastTimer = null;
  const TOAST_MS = 5e3;
  function initAlerts(root) {
    toastLayer = document.createElement("div");
    toastLayer.className = "toast";
    toastLayer.hidden = true;
    root.appendChild(toastLayer);
    window.addEventListener("pointerdown", unlockAudio, { capture: true, passive: true });
  }
  function unlockAudio() {
    try {
      audio ??= new AudioContext();
      if (audio.state === "suspended") void audio.resume();
    } catch {
      audio = null;
    }
  }
  function playPing(volume = 0.25) {
    if (!audio) return;
    if (audio.state === "suspended") {
      void audio.resume().then(() => {
        if (audio?.state === "running") tones(audio, volume);
      }).catch(() => void 0);
      return;
    }
    if (audio.state === "running") tones(audio, volume);
  }
  function tones(audio2, volume) {
    const now = audio2.currentTime;
    [[880, 0], [1320, 0.14]].forEach(([freq, at]) => {
      const osc = audio2.createOscillator();
      const gain = audio2.createGain();
      osc.type = "sine";
      osc.frequency.value = freq;
      gain.gain.setValueAtTime(1e-4, now + at);
      gain.gain.exponentialRampToValueAtTime(volume, now + at + 0.02);
      gain.gain.exponentialRampToValueAtTime(1e-4, now + at + 0.18);
      osc.connect(gain).connect(audio2.destination);
      osc.start(now + at);
      osc.stop(now + at + 0.2);
    });
  }
  function showToast(html) {
    if (!toastLayer) return;
    toastLayer.innerHTML = html;
    toastLayer.hidden = false;
    if (toastTimer) clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
      if (toastLayer) toastLayer.hidden = true;
    }, TOAST_MS);
  }
  let chip = null;
  let afkOn = false;
  let alertOn = false;
  let alertWhat = "a pocket pair, 60% equity or the nuts";
  function initHeroTools() {
    chip = pinChip("herotools", "pin-chip hero-tools", locateHeroSeat, ".ht-grip");
    chip.el.addEventListener("click", (e) => {
      const btn = e.target.closest("button");
      if (!btn) return;
      if (btn.classList.contains("ht-afk")) void toggleAfk();
      else if (btn.classList.contains("ht-bell")) void toggleAlert();
    });
    chrome.storage.onChanged.addListener((changes, area) => {
      if (area !== "local" || !changes[STORAGE_KEYS.SETTINGS]) return;
      apply(changes[STORAGE_KEYS.SETTINGS].newValue);
    });
    void getSettings().then(apply);
  }
  function locateHeroSeat() {
    const hero2 = document.querySelector(".table-player.you-player");
    if (!hero2) return null;
    const r = hero2.getBoundingClientRect();
    if (r.width === 0 && r.height === 0) return null;
    return { x: r.right + 10, y: r.top + r.height * 0.2, align: "left" };
  }
  function refreshHeroTools() {
    chip?.setShown(document.querySelector(".table-player.you-player") !== null);
  }
  function apply(s) {
    afkOn = (s?.afkMode ?? "off") !== "off";
    alertOn = Boolean(s?.goodHandAlert);
    const eq = `${Math.round((s?.alertEquity ?? 0.6) * 100)}% equity`;
    alertWhat = s?.alertPairs ?? true ? `${eq}, any pocket pair or the nuts` : `${eq} or the nuts`;
    paint$1();
  }
  function paint$1() {
    chip?.setContent(
      `<span class="ht-grip" title="Drag to move">⋮</span><button class="ht-afk${afkOn ? " on" : ""}" data-copilot-afk title="${afkOn ? "AFK is on: checks when free, folds otherwise. Click, or touch the table during the countdown, to stop." : "AFK: check when it is free, fold otherwise, while you are away."}">${afkOn ? "AFK on" : "AFK"}</button><button class="ht-bell${alertOn ? " on" : ""}" title="${alertOn ? `Strong-hand alert is on: ping and AFK off on ${alertWhat}. Click to turn off.` : `Strong-hand alert: ping and switch AFK off on ${alertWhat}.`}">${alertOn ? "🔔" : "🔕"}</button>`
    );
  }
  async function toggleAfk() {
    const s = await getSettings();
    await setSettings({ ...s, afkMode: s.afkMode === "off" ? "check-fold" : "off" });
  }
  async function toggleAlert() {
    unlockAudio();
    const s = await getSettings();
    const on = !s.goodHandAlert;
    await setSettings({ ...s, goodHandAlert: on });
    if (on) playPing(s.alertVolume);
  }
  let widget = null;
  let deps;
  let out;
  let status;
  let analyzeBtn;
  let autoBtn;
  let port = null;
  let buffer = "";
  let streaming = false;
  let openOnStart = false;
  function initAiWidget(root, aiDeps) {
    deps = aiDeps;
    widget = new Widget(root, {
      id: "ai",
      shortTitle: "AI",
      defaults: { x: 0.01, y: 0.14, w: 380, h: 360, collapsed: true },
      minW: 260,
      minH: 140,
      closable: false
    });
    widget.setTitle("AI");
    widget.body.innerHTML = `
    <div class="ai-bar">
      <button class="ai-analyze" title="Read the table and ask the AI what to do now">Analyze</button>
      <button class="ai-auto" title="">Auto</button>
      <span class="ai-status"></span>
    </div>
    <div class="ai-out"><p class="placeholder">Analyze a decision here, or press 🎯 on a player for an exploit read.</p></div>`;
    out = widget.body.querySelector(".ai-out");
    status = widget.body.querySelector(".ai-status");
    analyzeBtn = widget.body.querySelector(".ai-analyze");
    autoBtn = widget.body.querySelector(".ai-auto");
    analyzeBtn.addEventListener("click", () => {
      if (streaming) return;
      openOnStart = true;
      setStatus("Reading the table…");
      deps.onAnalyze();
    });
    autoBtn.addEventListener("click", async () => {
      const s = await getSettings();
      await setSettings({ ...s, autoAnalyze: !s.autoAnalyze });
    });
    chrome.storage.onChanged.addListener((changes, area) => {
      if (area !== "local" || !changes[STORAGE_KEYS.SETTINGS]) return;
      paintAuto(Boolean(changes[STORAGE_KEYS.SETTINGS].newValue?.autoAnalyze));
    });
    void getSettings().then((s) => paintAuto(s.autoAnalyze));
    widget.open();
  }
  function aiListening() {
    return widget?.isOpen ?? false;
  }
  function aiRequest(msg, fromClick = false) {
    if (fromClick) openOnStart = true;
    try {
      ensurePort().postMessage(msg);
    } catch {
      port = null;
      try {
        ensurePort().postMessage(msg);
      } catch (e) {
        showError(`Could not reach the extension: ${String(e)}`);
      }
    }
  }
  function ensurePort() {
    if (port) return port;
    const p = chrome.runtime.connect({ name: "overlay" });
    p.onMessage.addListener(onMessage);
    p.onDisconnect.addListener(() => {
      if (port === p) port = null;
      if (streaming) {
        streaming = false;
        setBusy(false);
        setStatus("Connection lost — try again.", "error");
      }
    });
    port = p;
    return p;
  }
  function onMessage(msg) {
    switch (msg.type) {
      case "AI_STREAM_START":
        if (!streaming) buffer = "";
        streaming = true;
        setBusy(true);
        setStatus(msg.label ?? "Thinking…");
        if (openOnStart) {
          openOnStart = false;
          widget?.expand();
        }
        paint();
        break;
      case "AI_STREAM_CHUNK":
        buffer += msg.chunk;
        paint();
        break;
      case "AI_STREAM_DONE":
        streaming = false;
        setBusy(false);
        setStatus("");
        paint();
        break;
      case "AI_STREAM_ERROR":
        showError(msg.error);
        break;
    }
  }
  function showError(error) {
    streaming = false;
    openOnStart = false;
    setBusy(false);
    setStatus(error, "error");
  }
  function paintAuto(on) {
    autoBtn.classList.toggle("on", on);
    autoBtn.textContent = on ? "Auto on" : "Auto";
    autoBtn.title = on ? "Analyzes every decision on its own while this window or its button is on the table. Click to stop." : "Analyze every decision on its own when it is your turn.";
  }
  function setBusy(on) {
    analyzeBtn.disabled = on;
    analyzeBtn.textContent = on ? "Thinking…" : "Analyze";
    widget?.el.classList.toggle("busy", on);
  }
  function setStatus(text, tone = "") {
    status.textContent = text;
    status.className = `ai-status ${tone}`;
  }
  function esc(s) {
    return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  }
  function paint() {
    const html = esc(buffer).replace(/\*\*([^*\n]+)\*\*/g, "<b>$1</b>").replace(/^\s*(ACTION:.*)$/im, '<span class="ai-action">$1</span>');
    out.innerHTML = html || (streaming ? '<p class="placeholder">…</p>' : "");
    out.scrollTop = out.scrollHeight;
  }
  let opponents = {};
  let hero = null;
  let started = false;
  async function startOverlay({ onExploit: onExploit2, onAnalyze }) {
    if (started) return;
    started = true;
    await Promise.all([loadLayout(), loadPrefs()]);
    const root = overlayRoot();
    setOverlayVisible(prefs().showOverlays);
    initSeatHud(root, (pid) => togglePlayer(pid), onExploit2);
    initPlayerPanel(root, {
      statsOf: (pid) => pid === HERO_PID ? hero : opponents[pid] ?? null,
      onExploit: onExploit2,
      onSelect: setSelectedBadge
    });
    watchNotes(() => refreshBadges());
    initPinned(root);
    initAlerts(root);
    initHandChips();
    initHeroTools();
    initAiWidget(root, { onAnalyze });
    onPrefsChange((next, prev) => {
      if (next.showOverlays !== prev.showOverlays) setOverlayVisible(next.showOverlays);
      if (JSON.stringify(next.hud) !== JSON.stringify(prev.hud)) {
        applyHudLook();
        refreshBadges();
      }
    });
    watchLayoutReset(() => {
      resetAllWidgets();
      repositionBadges();
      schedulePinned();
    });
  }
  function updateOverlayStats(stats, heroStats2) {
    if (!started) return;
    opponents = stats;
    hero = heroStats2;
    updateSeatHud(stats, heroStats2);
    refreshPlayerPanel();
    void ensureNotes(seatedPlayerIds()).then((loaded2) => {
      if (loaded2) refreshBadges();
    });
  }
  function updateOverlayGame(gs) {
    if (!started) return null;
    setTableSnapshot(gs);
    refreshHeroTools();
    return updateHandChips(gs);
  }
  function decisionContext(gs, info) {
    const reads = [];
    for (const seat of gs.seats) {
      if (seat.isHero || seat.hasFolded) continue;
      const s2 = opponents[seat.playerId];
      if (!s2) continue;
      const o = { id: s2.playerId, name: s2.displayName, n: s2.handsSeen, vpip: s2.vpip, pfr: s2.pfr };
      const type = playerType(s2);
      if (type) o.type = type;
      const top = summarizeReads(readsOf(s2)).top;
      if (top) {
        o.read = `${top.title}: ${readValue(top)}`;
        o.readAdvice = top.edge;
      }
      reads.push(o);
    }
    const r = lastRaise();
    if (!info.preflop || info.toCall <= 0 || !r || r.pid === HERO_PID) return { reads };
    const s = opponents[r.pid];
    if (!s) return { reads };
    const est = raiseRangeOrTypical(s, r.raises, currentTableRing(), r.label ? positionBucket(r.label) : void 0);
    const hands = est.hands;
    if (!hands.length) return { reads };
    return {
      reads,
      vsRange: {
        id: s.playerId,
        name: s.displayName,
        kind: r.raises <= 1 ? "Open" : r.raises === 2 ? "3-bet" : "4-bet",
        share: est.share,
        sample: est.sample,
        basis: est.basis,
        text: est.text,
        equity: calcEquityVsRange(info.heroCards, gs.board, hands)
      }
    };
  }
  function alertGoodHand(info, reason, afkStopped) {
    playPing(prefs().alertVolume);
    showToast(`<b>🔔 ${cardsText(info.heroCards)}</b> ${reason}${afkStopped ? ' · <span class="t-afk">AFK off</span>' : ""}`);
  }
  const RECORD_VERSION = 1;
  const cardsKey = (cards) => cards.map((c) => c.rank + c.suit).join("");
  const STREETS = ["preflop", "flop", "turn", "river"];
  function heroRef(hand, heroId, heroName2) {
    const refs = Object.keys(hand.seats);
    return refs.find((r) => heroId && hand.identities[r]?.playerId === heroId) ?? refs.find((r) => heroName2 && hand.identities[r]?.displayName === heroName2);
  }
  function buildHandRecord(hand, ctx) {
    const idOf = (ref) => hand.identities[ref]?.playerId || hand.identities[ref]?.displayName || ref;
    const nameOf = (ref) => hand.identities[ref]?.displayName || ref;
    const net = (ref) => hand.invested && hand.collected ? (hand.collected[ref] ?? 0) - (hand.invested[ref] ?? 0) : void 0;
    const players = Object.keys(hand.seats).sort((a, b) => hand.seats[a] - hand.seats[b]).map((ref) => {
      const p = { id: idOf(ref), name: nameOf(ref), seat: hand.seats[ref], stack: hand.stacks[ref] ?? 0 };
      if (hand.positions[ref]) p.pos = hand.positions[ref];
      if (hand.showdownCards[ref]?.length) p.shown = hand.showdownCards[ref];
      const n2 = net(ref);
      if (n2 !== void 0) p.net = n2;
      return p;
    });
    const actions = hand.actions.map((a) => {
      const r = { p: idOf(a.player), st: a.street, t: a.type };
      if (a.amount !== void 0) r.a = a.amount;
      if (a.isAllIn) r.ai = true;
      return r;
    });
    const hero2 = heroRef(hand, ctx.heroId, ctx.heroName);
    const heroActions = hero2 ? hand.actions.filter((a) => a.player === hero2 && a.type !== "post") : [];
    const decisions = hero2 ? matchDecisions(dedupeSnapshots(ctx.decisions), heroActions).map((d) => {
      const verdict = judgeDecision(d);
      return verdict ? { ...d, verdict } : d;
    }) : [];
    const rec = {
      v: RECORD_VERSION,
      key: `${ctx.gameId}:${hand.handNum}`,
      gameId: ctx.gameId,
      handNumber: hand.handNum,
      handId: hand.handId,
      startedAt: ctx.time?.start ?? ctx.now,
      timeFromLog: Boolean(ctx.time),
      sb: hand.smallBlind,
      bb: hand.bigBlind,
      players,
      board: hand.board,
      actions,
      pot: hand.pot,
      winners: [...new Set(hand.winner.map(idOf))],
      decisions,
      savedAt: ctx.now
    };
    if (ctx.time?.end) rec.endedAt = ctx.time.end;
    if (hand.ante) rec.ante = hand.ante;
    if (hand.dealer) rec.dealer = idOf(hand.dealer);
    if (hero2) {
      rec.heroId = idOf(hero2);
      rec.by = rec.heroId;
      const n2 = net(hero2);
      if (n2 !== void 0) rec.heroNet = n2;
    }
    if (hand.heroCards) rec.heroCards = hand.heroCards;
    return rec;
  }
  function dedupeSnapshots(snaps) {
    const sorted = [...snaps].sort((a, b) => a.at - b.at);
    return sorted.filter((s, i) => {
      const next = sorted[i + 1];
      return !(next && next.street === s.street && next.toCall === s.toCall && next.potTotal === s.potTotal && next.at - s.at < 5e3);
    });
  }
  function fits(s, a) {
    if (a.type === "check" || a.type === "bet") return s.toCall === 0;
    if (a.type === "call") return s.toCall > 0;
    return true;
  }
  function matchDecisions(snaps, heroActions) {
    const out2 = [];
    for (const st of STREETS) {
      const acts = heroActions.filter((a) => a.street === st);
      let i = 0;
      for (const s of snaps.filter((x) => x.street === st)) {
        while (i < acts.length && !fits(s, acts[i])) i++;
        if (i >= acts.length) break;
        const a = acts[i++];
        const d = { ...s, action: a.type };
        if (a.amount !== void 0) d.amount = a.amount;
        out2.push(d);
      }
    }
    return out2;
  }
  const VERDICT_MARGIN = 0.05;
  const pct = (x) => `${Math.round(x * 100)}%`;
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
        text: `${d.action === "call" ? "Called" : "Folded"} with ${pct(eq)} against a random hand; not judged, because before the flop only a raiser's range says what that is worth.`
      };
    }
    if (d.toCall > 0) {
      const needed = d.toCall / (d.potTotal + d.toCall);
      const evCall = eq * (d.potTotal + d.toCall) - d.toCall;
      if (d.action === "call") {
        if (eq < needed - VERDICT_MARGIN) {
          return { kind: "loose-call", text: `Called with ${pct(eq)} ${basis}; the price needed ${pct(needed)}.`, evLoss: -evCall };
        }
        if (eq < needed) return { kind: "close", text: `Called with ${pct(eq)}, just under the ${pct(needed)} the price needed.`, evLoss: -evCall };
        return { kind: "good", text: `Called with ${pct(eq)} ${basis}; the price needed ${pct(needed)}.` };
      }
      if (d.action === "fold") {
        if (eq > needed + VERDICT_MARGIN) {
          return { kind: "tight-fold", text: `Folded ${pct(eq)} ${basis}; a call needed only ${pct(needed)}.`, evLoss: evCall };
        }
        if (eq > needed) return { kind: "close", text: `Folded ${pct(eq)}, a little over the ${pct(needed)} a call needed.`, evLoss: evCall };
        return { kind: "good", text: `Folded ${pct(eq)} ${basis}; a call needed ${pct(needed)}.` };
      }
      return {
        kind: "info",
        text: eq >= needed ? `Raised with ${pct(eq)} ${basis}; a call alone needed ${pct(needed)}.` : `Raised with ${pct(eq)} ${basis}, less than the ${pct(needed)} a call needed: a bluff that needs folds.`
      };
    }
    if (d.action === "fold") {
      return { kind: "tight-fold", text: `Folded when checking was free, giving up ${pct(eq)} of the pot.`, evLoss: eq * d.potTotal };
    }
    if (d.action === "check") {
      return { kind: "info", text: eq >= 0.7 ? `Checked ${pct(eq)} ${basis}: strong enough to bet for value, unless trapping.` : `Checked with ${pct(eq)} ${basis}.` };
    }
    const what = eq >= 0.6 ? "for value" : eq >= 0.4 ? "thin" : "as a bluff";
    return { kind: "info", text: `Bet ${what} with ${pct(eq)} ${basis}.` };
  }
  const MAX_PENDING = 150;
  const MAX_AGE_MS = 60 * 6e4;
  const SKEW_MS = 15e3;
  let pending = [];
  function noteDecision(s) {
    const cutoff = s.at - MAX_AGE_MS;
    pending = pending.filter((p) => p.at >= cutoff);
    pending.push(s);
    if (pending.length > MAX_PENDING) pending = pending.slice(-MAX_PENDING);
  }
  function takeDecisions(cards, start, end) {
    if (!cards && start === void 0) return [];
    const from = start !== void 0 ? start - SKEW_MS : -Infinity;
    const to = end !== void 0 ? end + SKEW_MS : Infinity;
    const mine = (p) => (!cards || p.cards === cards) && p.at >= from && p.at <= to;
    const taken = pending.filter(mine);
    pending = pending.filter((p) => !mine(p));
    return taken.sort((a, b) => a.at - b.at);
  }
  function lobbySlug(path) {
    const club = /^\/clubs\/mtt\/lobby\/([A-Za-z0-9_-]+)\/?$/.exec(path);
    if (club) return club[1];
    const plain = /^\/mtt\/([A-Za-z0-9_-]+)\/?$/.exec(path);
    if (plain && !["new-tournament", "my-tournaments", "my-participations"].includes(plain[1])) return plain[1];
    return null;
  }
  const num = (v) => {
    const n2 = typeof v === "string" && v.trim() !== "" ? Number(v) : typeof v === "number" ? v : NaN;
    return Number.isFinite(n2) ? n2 : void 0;
  };
  const time = (v) => {
    if (v == null || v === "") return void 0;
    const n2 = num(v);
    if (n2 !== void 0) return n2 > 1e12 ? n2 : n2 > 1e9 ? n2 * 1e3 : void 0;
    const t = Date.parse(String(v));
    return Number.isFinite(t) ? t : void 0;
  };
  function parseBlindSchedule(raw) {
    if (!Array.isArray(raw)) return [];
    const out2 = [];
    for (const e of raw) {
      let sb, bb, minutes, ante;
      if (Array.isArray(e)) {
        [sb, bb, minutes, ante] = [num(e[0]), num(e[1]), num(e[2]), num(e[3])];
      } else if (e && typeof e === "object") {
        const o = e;
        sb = num(o.small_blind ?? o.smallBlind ?? o.sb);
        bb = num(o.big_blind ?? o.bigBlind ?? o.bb);
        minutes = num(o.duration ?? o.minutes ?? o.time);
        ante = num(o.ante);
      }
      if (!sb || !bb) continue;
      out2.push({ sb, bb, minutes: minutes && minutes > 0 ? minutes : null, ...ante ? { ante } : {} });
    }
    return out2;
  }
  function parseTournament(slug, cfg, summary, now) {
    const levels = parseBlindSchedule(cfg.blind_schedule);
    const startingStack = num(cfg.default_stack_value) ?? 0;
    if (!levels.length || startingStack <= 0) return null;
    const buyIn = summary?.buyIn;
    const t = { slug, startingStack, levels, fetchedAt: now };
    const set = (k, v) => {
      if (v !== void 0) t[k] = v;
    };
    set("id", typeof summary?.tournamentId === "string" ? summary.tournamentId : void 0);
    set("name", typeof summary?.tournamentName === "string" ? summary.tournamentName : void 0);
    set("club", typeof summary?.clubSlug === "string" ? summary.clubSlug : void 0);
    set("startedAt", time(summary?.startedAt));
    set("scheduledStart", time(cfg.scheduled_start));
    set("buyIn", num(buyIn?.value));
    set("rebuys", num(cfg.max_rebuy_count));
    set("lateRegLevel", cfg.allow_late_reg ? num(cfg.max_blind_level_allow_late_reg) : void 0);
    set("decisionSeconds", num(cfg.decision_time_seconds));
    set("maxPerTable", num(cfg.max_players_per_table));
    const status2 = summary?.tournamentStatus ?? cfg.status;
    set("status", typeof status2 === "string" ? status2 : void 0);
    return t;
  }
  const send = (msg) => chrome.runtime.sendMessage(msg).catch(() => void 0);
  function captureDecision(gs, info) {
    const hero2 = gs.seats.find((s) => s.isHero);
    if (!hero2 || !gs.heroCards) return;
    try {
      const street2 = gs.street === "showdown" ? "river" : gs.street;
      noteDecision({
        at: Date.now(),
        cards: cardsKey(gs.heroCards),
        street: street2,
        board: gs.board,
        equity: info.equity,
        opponents: info.opponents,
        toCall: info.toCall,
        potTotal: info.potTotal,
        ...info.needed !== void 0 ? { needed: info.needed } : {},
        ...info.spr !== void 0 ? { spr: info.spr } : {},
        stack: (hero2.stack || 0) + (hero2.currentBet || 0),
        sb: gs.smallBlind,
        bb: gs.bigBlind,
        seated: gs.seats.length,
        ...decisionContext(gs, info)
      });
    } catch (e) {
      console.warn("[Copilot] Could not keep the decision:", e);
    }
  }
  function recordHand(hand) {
    const gameId = getGameId();
    if (!gameId) return;
    const time2 = handTime(gameId, hand.handNum);
    const { playerId, name } = heroIdentity();
    const cards = hand.heroCards ? cardsKey(hand.heroCards) : void 0;
    const record = buildHandRecord(hand, {
      gameId,
      heroId: playerId,
      heroName: name,
      time: time2,
      decisions: takeDecisions(cards, time2?.start, time2?.end),
      now: Date.now()
    });
    void send({ type: "HAND_RECORD", record });
  }
  async function announceTable() {
    const gameId = getGameId();
    if (!gameId) return;
    const res = await send({ type: "TABLE_SEEN", gameId, referrer: document.referrer });
    if (res?.tournament) await captureTournament(res.tournament);
  }
  async function captureTournament(slug) {
    const get = async (path) => {
      const res = await fetch(`/api/mtt/${encodeURIComponent(slug)}/${path}`, {
        credentials: "include",
        headers: { accept: "application/json" }
      });
      if (!res.ok) return null;
      const body = await res.json();
      return body && typeof body === "object" ? body : null;
    };
    try {
      const cfg = await get("current-configs");
      if (!cfg) return;
      const summary = await get("summary-info").catch(() => null);
      const tournament = parseTournament(slug, cfg, summary, Date.now());
      if (!tournament) {
        console.warn("[Copilot] Tournament structure not understood:", Object.keys(cfg));
        return;
      }
      await send({ type: "TOURNAMENT_INFO", tournament });
      console.log(`[Copilot] Tournament ${tournament.name ?? slug}: ${tournament.levels.length} levels, starting stack ${tournament.startingStack}`);
    } catch (e) {
      console.warn("[Copilot] Could not read the tournament structure:", e);
    }
  }
  const POKERNOW_COLORS = {
    red: "#e41a1c",
    // Loose Aggressive / Maniac
    blue: "#377eb8",
    // Tight Aggressive (TAG)
    green: "#4daf4a",
    // Solid / Balanced
    purple: "#984ea3",
    // 3Bet heavy / PF aggressor
    orange: "#ff7f00",
    // Loose Passive
    yellow: "#ffff33",
    // Calling Station / Fish
    brown: "#a65628",
    // Tricky / Slowplayer
    pink: "#f781bf"
    // Unknown / too few hands
  };
  const COPILOT_MARKER = "📊Copilot:";
  const SEPARATOR = "\n---\n";
  function selectColorForPlayer(stats) {
    if (stats.handsSeen < MIN_HANDS_FOR_STATS) return "pink";
    const { vpip, pfr, af, threeBet } = stats;
    if (stats.tags.includes("Slowplays monsters")) return "brown";
    if (vpip > 0.38 && af > 3) return "red";
    if (threeBet > 0.12 && pfr > 0.22) return "purple";
    if (vpip < 0.24 && pfr > 0.15 && af > 1.8) return "blue";
    if (vpip > 0.38 && af < 1.5) return "yellow";
    if (vpip > 0.32 && pfr < 0.12) return "orange";
    if (vpip >= 0.2 && vpip <= 0.34 && pfr >= 0.12) return "green";
    if (vpip < 0.2) return "blue";
    return "pink";
  }
  function formatStatsBlock(stats) {
    if (stats.handsSeen < 3) {
      return `${COPILOT_MARKER} n=${stats.handsSeen} (collecting)`;
    }
    const vpip = Math.round(stats.vpip * 100);
    const pfr = Math.round(stats.pfr * 100);
    const tbet = Math.round(stats.threeBet * 100);
    const fcbet = Math.round(stats.foldToCbet * 100);
    const af = stats.af.toFixed(1);
    const tags = stats.tags.length > 0 ? ` | ${stats.tags.join(", ")}` : "";
    const date = (/* @__PURE__ */ new Date()).toISOString().slice(0, 10);
    return `${COPILOT_MARKER} n=${stats.handsSeen} V:${vpip}% P:${pfr}% 3B:${tbet}% AF:${af} F↳:${fcbet}%${tags} [${date}]`;
  }
  function mergeNotes(existing, newStatsLine) {
    const markerIdx = existing.indexOf(COPILOT_MARKER);
    if (markerIdx === -1) {
      return existing.trim() ? `${newStatsLine}${SEPARATOR}${existing.trim()}` : newStatsLine;
    }
    const beforeMarker = existing.slice(0, markerIdx);
    const afterMarker = existing.slice(markerIdx);
    const sepIdx = afterMarker.indexOf(SEPARATOR);
    const userNotes = sepIdx !== -1 ? afterMarker.slice(sepIdx + SEPARATOR.length) : "";
    return userNotes.trim() ? `${beforeMarker}${newStatsLine}${SEPARATOR}${userNotes.trim()}` : `${beforeMarker}${newStatsLine}`;
  }
  let paywallReported = false;
  function notesArePaywalled(popover) {
    const textarea = popover.querySelector(".player-notes textarea");
    if (textarea?.disabled) return true;
    return popover.querySelector(".player-notes .paywall-element.only-plus") !== null;
  }
  function writeStatsToOpenPopover(popover, stats) {
    const textarea = popover.querySelector(".player-notes textarea");
    if (!textarea) return;
    if (notesArePaywalled(popover)) {
      if (!paywallReported) {
        paywallReported = true;
        console.info(
          "[Copilot] PokerNow notes are Plus-only on this account — skipping note/colour sync. Stats keep updating in the seat overlays and the player database."
        );
      }
      return;
    }
    const statsLine = formatStatsBlock(stats);
    const merged = mergeNotes(textarea.value, statsLine);
    const setter = Object.getOwnPropertyDescriptor(
      window.HTMLTextAreaElement.prototype,
      "value"
    )?.set;
    if (setter) setter.call(textarea, merged);
    textarea.dispatchEvent(new Event("input", { bubbles: true }));
    const color = selectColorForPlayer(stats);
    const hex = POKERNOW_COLORS[color];
    const colorBtn = popover.querySelector(
      `.player-note-color[aria-label="Set player color ${hex}"]`
    );
    if (colorBtn) {
      colorBtn.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true }));
    }
  }
  let observer = null;
  function startPopoverWatcher(getStats) {
    if (observer) return;
    observer = new MutationObserver((mutations) => {
      for (const mutation of mutations) {
        for (const node of Array.from(mutation.addedNodes)) {
          if (!(node instanceof Element)) continue;
          const popover = node.matches(SEL.NOTES_POPOVER) ? node : node.querySelector(SEL.NOTES_POPOVER);
          if (!popover) continue;
          const seatEl = popover.closest(".table-player");
          if (!seatEl) continue;
          const playerId = readSeatIdentity(seatEl).playerId;
          if (!playerId) continue;
          const stats = getStats();
          const playerStats = stats[playerId];
          if (!playerStats) continue;
          setTimeout(() => writeStatsToOpenPopover(popover, playerStats), 150);
        }
      }
    });
    const seatsEl = document.querySelector(SEL.SEATS);
    if (seatsEl) {
      observer.observe(seatsEl, { childList: true, subtree: true });
    }
  }
  const SEATS_WAIT_MS = 3e4;
  function detectHero() {
    const heroEl = document.querySelector(SEL.HERO);
    if (!heroEl) return;
    const { displayName, playerId } = readSeatIdentity(heroEl);
    if (displayName) setHeroName(displayName);
    if (playerId) setHeroPlayerId(playerId);
  }
  async function init() {
    const lobby = lobbySlug(location.pathname);
    if (lobby) {
      await captureTournament(lobby);
      return;
    }
    await waitForGameRoot();
    if (!healthCheck()) return;
    await loadFromStorage();
    detectHero();
    void announceTable();
    await startOverlay({ onExploit: requestExploit, onAnalyze: () => requestAnalysis(true) });
    updateOverlayStats(getAllStats(), getHeroStatsSnapshot());
    setTimeout(autoPull, INITIAL_PULL_DELAY_MS);
    setInterval(() => {
      if (Date.now() - lastPullAt >= SAFETY_POLL_MS) autoPull();
    }, SAFETY_POLL_MS);
    chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
      if (msg.type === "LOG_PULL_REQUEST") {
        const { minHands } = msg;
        sendResponse({ started: true });
        void runLogPull({ minHands }).catch((e) => {
          console.warn("[Copilot] Manual log pull failed:", e);
          return { found: 0, ingested: 0 };
        }).then(({ found, ingested }) => {
          chrome.runtime.sendMessage({ type: "LOG_PULL_RESULT", found, ingested });
        });
        return false;
      }
      if (msg.type === "STATS_RELOAD") {
        void reloadFromStorage().then(() => updateOverlayStats(getAllStats(), getHeroStatsSnapshot()));
        return false;
      }
      if (msg.type === "AI_RECOMMENDATION") {
        const shown = highlightAction(msg.kind);
        console.log(`[Copilot] Suggested: ${msg.line}${shown ? "" : " (button no longer available)"}`);
      }
    });
    await waitForSelector(SEL.SEATS, SEATS_WAIT_MS);
    reportMissingSelectors();
    detectHero();
    updateOverlayStats(getAllStats(), getHeroStatsSnapshot());
    startWatching(onHandEnd);
    startStreetWatcher(onStreetChange);
    startTurnWatcher(onHeroTurn, onTurnEnd);
    startTableWatcher(() => {
      void onGameUpdate(snapshotGameState().gameState);
    });
    startPopoverWatcher(getAllStats);
    watchAfkSetting();
    void onGameUpdate(snapshotGameState().gameState);
    const heroEl = document.querySelector(SEL.HERO);
    console.log("[PokerNow Copilot] Active — hero:", heroEl ? readSeatIdentity(heroEl).displayName || "(unnamed)" : "(not seated)");
  }
  function requestExploit(playerId) {
    aiRequest({ type: "EXPLOIT_REQUEST", playerId, stats: getAllStats() }, true);
  }
  function requestAnalysis(fromClick, snapshot) {
    const gameState = snapshot ?? snapshotGameState().gameState;
    const msg = { type: "AI_ANALYZE_REQUEST", gameState, stats: getAllStats() };
    if (fromClick || aiListening()) aiRequest(msg, fromClick);
  }
  const MIN_PULL_INTERVAL_MS = 6e3;
  const SAFETY_POLL_MS = 2e4;
  const INITIAL_PULL_DELAY_MS = 1500;
  let lastPullAt = 0;
  let pullPending = null;
  let handEndsSeen = 0;
  async function onHandEnd() {
    handEndsSeen++;
    await requestPull();
  }
  async function requestPull() {
    const since = Date.now() - lastPullAt;
    if (since < MIN_PULL_INTERVAL_MS) {
      if (pullPending) return;
      pullPending = setTimeout(() => {
        pullPending = null;
        autoPull();
      }, MIN_PULL_INTERVAL_MS - since);
      return;
    }
    autoPull();
  }
  let pullChain = Promise.resolve();
  let autoPullQueued = false;
  function queuePull(task) {
    const run = pullChain.then(task);
    pullChain = run.catch(() => void 0);
    return run;
  }
  function autoPull() {
    if (autoPullQueued) return;
    autoPullQueued = true;
    queuePull(() => {
      autoPullQueued = false;
      return pullLog({});
    }).catch((e) => console.warn("[Copilot] Log pull failed:", e));
  }
  function runLogPull(opts) {
    return queuePull(() => pullLog(opts));
  }
  async function readLog(minHands) {
    const gameId = getGameId();
    if (gameId) {
      try {
        const known = await getHandCursor(gameId);
        if (minHands) {
          const result = await fetchRecentHands(gameId, minHands, known, (done, total) => {
            if (total > 5) {
              chrome.runtime.sendMessage({ type: "LOG_PULL_PROGRESS", done, total });
            }
          });
          if (result.failed > 0) {
            console.warn(`[Copilot] ${result.failed} of ${minHands} hand logs failed to load`);
          }
          if (result.latest > 0) {
            const nums = result.handNumbers;
            console.log(
              `[Copilot] Log API: ${result.lines.length} lines from ${nums.length} hands` + (nums.length ? ` (#${nums[nums.length - 1]}–#${nums[0]})` : "") + `, table at #${result.latest}`
            );
            return { lines: result.lines, cursor: nums[0] ?? null };
          }
        } else {
          const result = await fetchNewHands(gameId, known);
          if (result.failed > 0) {
            console.warn(`[Copilot] ${result.failed} hand log request(s) failed — retrying from there next time`);
          }
          if (result.latest > 0) {
            const hands = result.hands;
            if (hands.length > 0) {
              console.log(
                `[Copilot] Log API: ${hands.length} new hand(s) #${hands[0].handNumber}–#${hands[hands.length - 1].handNumber}, table at #${result.latest}`
              );
            }
            return {
              lines: hands.flatMap((h) => h.lines),
              cursor: hands.length > 0 ? hands[hands.length - 1].handNumber : null
            };
          }
        }
        if (!minHands && handEndsSeen === 0) return { lines: [], cursor: null };
        console.warn("[Copilot] Log API showed no hand at all — falling back to the modal");
      } catch (e) {
        if (e instanceof LogApiBusyError) {
          console.warn(`[Copilot] ${e.message} — will retry on the next pull`);
          return { lines: [], cursor: null };
        }
        console.warn("[Copilot] Log API failed — falling back to the modal:", e);
      }
    }
    const lines = minHands ? await pullLogPages({
      enough: (ls) => extractCompletedHandBlocksFromLines(ls).length >= minHands,
      maxPages: minHands * 3,
      waitForFree: true
    }) : logEntriesToLines(await pullLogEntries());
    return { lines, cursor: null };
  }
  async function pullLog(opts) {
    lastPullAt = Date.now();
    if (!getGameId()) return { found: 0, ingested: 0 };
    detectHero();
    const { gameState, nameToIdMap: nameToIdMap2 } = snapshotGameState();
    updateNameMap(nameToIdMap2);
    const log = await readLog(opts.minHands);
    if (log.lines.length === 0) return { found: 0, ingested: 0 };
    const blocks = extractCompletedHandBlocksFromLines(log.lines);
    if (blocks.length === 0) {
      console.warn(`[Copilot] No completed hand among ${log.lines.length} log lines`);
      return { found: 0, ingested: 0 };
    }
    let opponentStats = getAllStats();
    let heroStats2 = getHeroStatsSnapshot();
    let ingested = 0;
    for (const lines of blocks) {
      const hand = parseHand(lines);
      if (!hand) {
        console.warn("[Copilot] Could not parse hand", lines);
        continue;
      }
      const result = ingestHand(hand);
      opponentStats = result.opponentStats;
      heroStats2 = result.heroStats;
      recordHand(hand);
      if (result.ingested) {
        ingested++;
        const seen = hand.players.map((ref) => hand.identities[ref]?.displayName ?? ref).map((name) => Object.values(opponentStats).find((s) => s.displayName === name)).filter((s) => Boolean(s)).map((s) => `${s.displayName}(${s.playerId})=n${s.handsSeen}`);
        console.log(`[Copilot] Hand #${hand.handNum} → ${seen.join(" ")}`);
      }
    }
    console.log(`[Copilot] Log pull: ${blocks.length} completed hands, ${ingested} new`);
    detectHero();
    const gameId = getGameId();
    if (gameId && log.cursor !== null) await setHandCursor(gameId, log.cursor);
    updateOverlayStats(opponentStats, heroStats2);
    void onGameUpdate(gameState);
    chrome.runtime.sendMessage({ type: "GAME_STATE_UPDATE", gameState });
    return { found: blocks.length, ingested };
  }
  async function onStreetChange() {
    const { gameState, nameToIdMap: nameToIdMap2 } = snapshotGameState();
    updateNameMap(nameToIdMap2);
    chrome.runtime.sendMessage({ type: "GAME_STATE_UPDATE", gameState });
    void onGameUpdate(gameState);
  }
  function onTurnEnd() {
    cancelAfkAction();
    clearActionHighlight();
  }
  async function onHeroTurn() {
    const { gameState, nameToIdMap: nameToIdMap2 } = snapshotGameState();
    updateNameMap(nameToIdMap2);
    clearActionHighlight();
    chrome.runtime.sendMessage({ type: "GAME_STATE_UPDATE", gameState });
    const info = await onGameUpdate(gameState);
    if (info) captureDecision(gameState, info);
    const settings = await getSettings();
    if (settings.afkMode !== "off") {
      scheduleAfkAction(
        settings.afkMode,
        gameState.availableActions,
        () => {
          void disableAfkMode();
        },
        findActionButton
      );
      return;
    }
    if (!settings.autoAnalyze) return;
    console.log("[Copilot] Hero to act — actions:", gameState.availableActions);
    requestAnalysis(false, gameState);
  }
  let alertedFor = "";
  async function onGameUpdate(gameState) {
    const info = updateOverlayGame(gameState);
    if (!info) return null;
    const key2 = info.heroCards.map((c) => c.rank + c.suit).join("");
    if (key2 === alertedFor) return info;
    const { alertEquity, alertPairs } = prefs();
    const reason = goodHandReason(info, { equity: alertEquity, pairs: alertPairs });
    if (!reason) return info;
    const settings = await getSettings();
    if (!settings.goodHandAlert || key2 === alertedFor) return info;
    alertedFor = key2;
    cancelAfkAction();
    const afkWasOn = settings.afkMode !== "off";
    if (afkWasOn) await setSettings({ ...settings, afkMode: "off" });
    alertGoodHand(info, reason, afkWasOn);
    console.log(`[Copilot] Strong hand (${reason})${afkWasOn ? " — AFK switched off" : ""}`);
    return info;
  }
  function watchAfkSetting() {
    chrome.storage.onChanged.addListener((changes, area) => {
      const change = area === "local" ? changes[STORAGE_KEYS.SETTINGS] : void 0;
      if (!change) return;
      const before = change.oldValue?.afkMode ?? "off";
      const after = change.newValue?.afkMode ?? "off";
      if (before === after) return;
      if (after === "off") cancelAfkAction();
      else if (before === "off" && isHeroTurn()) void onHeroTurn();
    });
  }
  async function disableAfkMode() {
    const settings = await getSettings();
    if (settings.afkMode === "off") return;
    await setSettings({ ...settings, afkMode: "off" });
  }
  function waitForSelector(selector, timeoutMs) {
    return new Promise((resolve) => {
      if (document.querySelector(selector)) {
        resolve(true);
        return;
      }
      const obs = new MutationObserver(() => {
        if (document.querySelector(selector)) {
          obs.disconnect();
          clearTimeout(timer);
          resolve(true);
        }
      });
      const timer = setTimeout(() => {
        obs.disconnect();
        resolve(false);
      }, timeoutMs);
      obs.observe(document.body, { childList: true, subtree: true });
    });
  }
  async function waitForGameRoot() {
    await waitForSelector(".game-main-container", 1e4);
  }
  init().catch(console.error);
})();
//# sourceMappingURL=content.js.map
