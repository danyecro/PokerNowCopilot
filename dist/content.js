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
    { id: "openai/gpt-4o", label: "GPT-4o via OpenRouter (Paid)", provider: "openrouter" }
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
  const THRESHOLDS = {
    VPIP_TIGHT: 20,
    VPIP_LOOSE: 40,
    AF_PASSIVE: 1.5,
    AF_AGGRESSIVE: 3.5
  };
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
    HAND_CURSORS: "copilot_hand_cursors"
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
  function ringSize(playersDealt) {
    if (playersDealt <= 2) return "hu";
    return playersDealt <= 6 ? "short" : "full";
  }
  function middleLabels(count) {
    switch (count) {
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
        const mid = Array.from({ length: Math.max(0, count - 4) }, (_, i) => i === 0 ? "MP" : `MP+${i}`);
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
    const out = {};
    const dealer = input.dealer && input.seats[input.dealer] !== void 0 ? input.dealer : void 0;
    if (n2 === 2) {
      const [a, b] = players;
      const btn = dealer ?? input.smallBlindPoster ?? (input.bigBlindPoster === a ? b : a);
      out[btn] = "BTN";
      out[btn === a ? b : a] = "BB";
      return out;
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
    out[bb] = "BB";
    if (sbPoster) out[sbPoster] = "SB";
    const middle = clockwise.filter((p) => p !== sbPoster && p !== dealer);
    if (dealer && dealer !== bb && dealer !== sbPoster) {
      out[dealer] = "BTN";
    } else if (!dealer && middle.length > 0) {
      out[middle.pop()] = "BTN";
    }
    const labels = middleLabels(middle.length);
    middle.forEach((p, i) => {
      out[p] = labels[i];
    });
    return out;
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
  const DEFAULT_SETTINGS = {
    apiKey: "",
    model: DEFAULT_MODEL,
    autoAnalyze: false,
    showOverlays: true,
    showSidePanel: true,
    // Never auto-acts unless you switch it on in the side panel, and it resets
    // to 'off' the moment you touch the table again.
    afkMode: "off",
    logPullHands: MANUAL_LOG_PULL_HANDS,
    agentEngineResource: "",
    agentEngineMode: "exploit"
  };
  function migrateModel(model) {
    if (!model) return DEFAULT_MODEL;
    if (isKnownModel(model)) return model;
    const retired = RETIRED_MODELS[model];
    if (retired) return retired;
    return model.includes("/") ? model : DEFAULT_MODEL;
  }
  async function getSettings() {
    const stored = ((result) => result[STORAGE_KEYS.SETTINGS] ?? {})(
      await chrome.storage.local.get(STORAGE_KEYS.SETTINGS)
    );
    const settings = { ...DEFAULT_SETTINGS, ...stored };
    return {
      ...settings,
      // The key field used to be named after the only provider there was.
      apiKey: settings.apiKey || stored.openRouterApiKey || "",
      model: migrateModel(settings.model)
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
  let heroStats = null;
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
      const entries = Object.entries(nameToIdMap);
      setSessionNameMap(Object.fromEntries(entries.slice(-600))).catch(() => {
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
        const base = heroStats ?? createEmptyStats(id, name);
        heroStats = { ...absorbLegacy(base, name, id) };
        heroStats.tags = computeTags(heroStats);
        saveHeroStats(heroStats).catch(() => {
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
      heroStats = heroStats ? mergeStats(heroStats, stray) : stray;
      delete statsCache[id];
      saveHeroStats(heroStats).catch(() => {
      });
      saveAllPlayerStats(statsCache).catch(() => {
      });
    }
  }
  async function loadFromStorage() {
    try {
      const stored = await getAllPlayerStats();
      statsCache = Object.fromEntries(
        Object.entries(stored).map(([id, s]) => [id, normalizeStats(s)])
      );
      const hero = await getHeroStats();
      heroStats = hero ? normalizeStats(hero) : null;
      if (heroStats && heroStats.playerId && heroStats.playerId !== heroStats.displayName) {
        heroPlayerId = heroStats.playerId;
      }
      nameToIdMap = { ...await getSessionNameMap(), ...nameToIdMap };
      for (const id of await getSeenHandIds()) seenHandIds.add(id);
    } catch {
      statsCache = {};
      heroStats = null;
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
      return { opponentStats: { ...statsCache }, heroStats, ingested: false };
    }
    seenHandIds.add(hand.handId);
    saveSeenHandIds([...seenHandIds]).catch(() => {
    });
    const facts = analyzeHand(hand);
    for (const logRef of hand.players) {
      const { playerId, displayName } = resolveIdentity(logRef, hand);
      const isHero = isHeroPlayer(playerId, displayName);
      if (isHero) {
        let current = heroStats ?? createEmptyStats(playerId, displayName);
        current = absorbLegacy(current, displayName, playerId);
        const updated = ingestHandForPlayer(logRef, hand, current, facts);
        heroStats = { ...updated, playerId, displayName, tags: computeTags(updated) };
        saveHeroStats(heroStats).catch(() => {
        });
      } else {
        let current = statsCache[playerId] ?? createEmptyStats(playerId, displayName);
        current = absorbLegacy(current, displayName, playerId);
        const updated = ingestHandForPlayer(logRef, hand, current, facts);
        statsCache[playerId] = { ...updated, playerId, displayName, tags: computeTags(updated) };
      }
    }
    saveAllPlayerStats(statsCache).catch(() => {
    });
    return { opponentStats: { ...statsCache }, heroStats, ingested: true };
  }
  function getAllStats() {
    return { ...statsCache };
  }
  function getHeroStatsSnapshot() {
    return heroStats;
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
    const street = detectStreet(boardCards);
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
        street,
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
        const street = currentStreet();
        if (street !== lastStreet) {
          lastStreet = street;
          onStreetChange2(street);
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
  const AFK_GRACE_MS = 1500;
  const BADGE_ID = "copilot-afk-badge";
  function planAfkAction(mode, actions) {
    if (mode === "off" || !actions) return null;
    const enabled2 = actions.filter((a) => !a.disabled);
    const check = enabled2.find((a) => a.kind === "check") ?? null;
    const fold = enabled2.find((a) => a.kind === "fold") ?? null;
    return mode === "check-fold" ? check ?? fold : fold ?? check;
  }
  let pending = null;
  let detachCancel = null;
  function cleanup() {
    if (pending) {
      clearTimeout(pending);
      pending = null;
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
    const abort = () => {
      cleanup();
      console.log("[Copilot] AFK cancelled — you are back. Auto-action disabled.");
      onUserReturned();
    };
    window.addEventListener("keydown", abort, { once: true, capture: true });
    window.addEventListener("pointerdown", abort, { once: true, capture: true });
    detachCancel = () => {
      window.removeEventListener("keydown", abort, { capture: true });
      window.removeEventListener("pointerdown", abort, { capture: true });
    };
    pending = setTimeout(() => {
      pending = null;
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
      const entries = [];
      const re = new RegExp(source, "g");
      let entry;
      while ((entry = re.exec(text)) !== null) {
        entries.push({ seat: +entry[1], name: entry[2], stack: +entry[3] });
      }
      return entries;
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
    return {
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
      showdownCards
    };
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
  function logEntriesToLines(entries) {
    return toLines$1(entries);
  }
  function toLines$1(entries) {
    return [...entries].reverse().map((el) => el.querySelector("p.content")?.textContent?.trim() ?? "").filter((l) => l.length > 0);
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
        const entries = Array.from(session.entries.querySelectorAll(SEL.LOG_ENTRY));
        pages.unshift(logEntriesToLines(entries));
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
      const entries = modal.querySelector(SEL.LOG_ENTRIES);
      if (!entries) {
        release(!wasOpen);
        return null;
      }
      let released = false;
      return {
        modal,
        entries,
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
  function pageSignature(entries) {
    const list = entries.querySelectorAll(SEL.LOG_ENTRY);
    return `${list.length}|${list[0]?.textContent?.trim() ?? ""}`;
  }
  function waitForPageChange(entries, before) {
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
        if (pageSignature(entries) === before) return;
        if (settle) clearTimeout(settle);
        settle = setTimeout(() => finish(true), 150);
      });
      observer2.observe(entries, { childList: true, subtree: true });
      const deadline = setTimeout(() => finish(pageSignature(entries) !== before), TIMEOUT);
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
        const count2 = modal.querySelectorAll(SEL.LOG_ENTRY).length;
        if (count2 !== lastCount) {
          lastCount = count2;
          if (stableTimer) clearTimeout(stableTimer);
          stableTimer = setTimeout(() => {
            clearTimeout(deadline);
            observer2.disconnect();
            resolve();
          }, STABLE_DELAY);
        }
      });
      observer2.observe(modal, { childList: true, subtree: true });
      const count = modal.querySelectorAll(SEL.LOG_ENTRY).length;
      lastCount = count;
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
      const lines = toLines(await res.json());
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
  function toLines(body) {
    let entries = [];
    if (Array.isArray(body)) {
      entries = body;
    } else if (body && typeof body === "object") {
      for (const key of ["entries", "log", "msgs", "data"]) {
        const val = body[key];
        if (Array.isArray(val)) {
          entries = val;
          break;
        }
      }
    }
    return entries.filter((e) => e && typeof e.msg === "string" && e.msg.length > 0).sort((a, b) => Number(a.createdAt) - Number(b.createdAt)).map((e) => e.msg);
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
  async function fetchRecentHands(gameId, count, cursorHint, onProgress) {
    const latest = await findLatestHandNumber(gameId, cursorHint);
    const empty = { lines: [], handNumbers: [], failed: 0, latest };
    if (latest === 0) return empty;
    const newest = isCompleteHand(await fetchHand(gameId, latest), latest) ? latest : latest - 1;
    if (newest < 1) return empty;
    const first = Math.max(1, newest - count + 1);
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
  const BADGE_COLORS = {
    red: { bg: "#c0392b", text: "#fff", border: "#922b21" },
    blue: { bg: "#2471a3", text: "#fff", border: "#1a5276" },
    yellow: { bg: "#d4ac0d", text: "#000", border: "#9a7d0a" },
    gray: { bg: "#555", text: "#ccc", border: "#333" }
  };
  const OVERLAY_ID = "copilot-overlay-layer";
  const badgeMap = /* @__PURE__ */ new Map();
  const seatMap = /* @__PURE__ */ new Map();
  let currentStats = {};
  let onExploitFn = () => {
  };
  let enabled = true;
  function setOverlaysEnabled(on) {
    enabled = on;
    const overlay = document.getElementById(OVERLAY_ID);
    if (overlay) overlay.style.display = "block";
  }
  function updateOverlays(stats, onExploit) {
    currentStats = stats;
    onExploitFn = onExploit;
    if (!enabled) return;
    ensureOverlay();
    syncBadges();
    attachRepositionTriggers();
    scheduleReposition();
  }
  function ensureOverlay() {
    let overlay = document.getElementById(OVERLAY_ID);
    if (!overlay) {
      overlay = document.createElement("div");
      overlay.id = OVERLAY_ID;
      Object.assign(overlay.style, {
        position: "fixed",
        inset: "0",
        pointerEvents: "none",
        zIndex: "10000",
        overflow: "hidden"
      });
      document.body.appendChild(overlay);
    }
    return overlay;
  }
  function syncBadges() {
    const overlay = ensureOverlay();
    seatMap.clear();
    document.querySelectorAll(SEL.ALL_PLAYERS).forEach((seatEl) => {
      const pid = readSeatIdentity(seatEl).playerId;
      if (!pid || seatEl.classList.contains("you-player")) return;
      seatMap.set(pid, seatEl);
    });
    for (const [pid, badge] of badgeMap) {
      if (!seatMap.has(pid)) {
        badge.remove();
        badgeMap.delete(pid);
      }
    }
    for (const pid of seatMap.keys()) {
      const stats = currentStats[pid];
      let badge = badgeMap.get(pid);
      if (!badge) {
        badge = document.createElement("div");
        badge.style.position = "absolute";
        badge.style.pointerEvents = "none";
        overlay.appendChild(badge);
        badgeMap.set(pid, badge);
      }
      renderBadge(badge, pid, stats);
    }
  }
  function renderBadge(badge, pid, stats) {
    const color = stats ? getBadgeColor(stats) : "gray";
    const palette = BADGE_COLORS[color] ?? BADGE_COLORS.gray;
    Object.assign(badge.style, {
      background: palette.bg,
      color: palette.text,
      border: `1px solid ${palette.border}`,
      borderRadius: "3px",
      fontSize: "10px",
      fontFamily: "monospace",
      lineHeight: "1.3",
      whiteSpace: "nowrap",
      padding: "1px 5px",
      display: "flex",
      alignItems: "center",
      gap: "3px",
      userSelect: "none"
    });
    if (!stats || stats.handsSeen < MIN_HANDS_FOR_STATS) {
      badge.innerHTML = `<span style="opacity:.7">n=${stats?.handsSeen ?? 0}</span>`;
      return;
    }
    const vpip = Math.round(stats.vpip * 100);
    const pfr = Math.round(stats.pfr * 100);
    const af = stats.af.toFixed(1);
    const tag = stats.tags[0] ? ` ${shortTag(stats.tags[0])}` : "";
    badge.innerHTML = `
    <span>${vpip}/${pfr} AF${af}${tag}</span>
    <button data-pid="${pid}" title="Potential exploits"
      style="background:none;border:none;cursor:pointer;font-size:10px;
             padding:0 1px;line-height:1;opacity:.8;pointer-events:auto;">🎯</button>
  `;
    const btn = badge.querySelector("button[data-pid]");
    if (btn) {
      btn.onclick = (e) => {
        e.stopPropagation();
        onExploitFn(pid);
      };
    }
  }
  function repositionAll() {
    if (!enabled || badgeMap.size === 0) return;
    const layout = [];
    for (const [pid, badge] of badgeMap) {
      const seatEl = seatMap.get(pid);
      if (!seatEl) continue;
      layout.push({
        badge,
        rect: seatEl.getBoundingClientRect(),
        width: badge.offsetWidth || 80
      });
    }
    for (const { badge, rect, width } of layout) {
      if (rect.width === 0 && rect.height === 0) {
        badge.style.display = "none";
        continue;
      }
      badge.style.display = "flex";
      badge.style.left = `${rect.left + rect.width / 2 - width / 2}px`;
      badge.style.top = `${rect.bottom - 18}px`;
    }
  }
  let scheduled = false;
  let listenersAttached = false;
  function scheduleReposition() {
    if (scheduled || !enabled) return;
    scheduled = true;
    requestAnimationFrame(() => {
      scheduled = false;
      repositionAll();
    });
  }
  function attachRepositionTriggers() {
    if (listenersAttached) return;
    listenersAttached = true;
    window.addEventListener("resize", scheduleReposition, { passive: true });
    window.addEventListener("scroll", scheduleReposition, { passive: true, capture: true });
    const table = document.querySelector(SEL.SEATS);
    if (table && typeof ResizeObserver !== "undefined") {
      new ResizeObserver(scheduleReposition).observe(table);
    }
  }
  const TAG_SHORT = {
    "Slowplays monsters": "Slow",
    "Bluffs draws": "Bluff",
    "Bombs river": "Bomb↑",
    "Folds to turn pressure": "F↑Turn",
    "Calling station": "Fish"
  };
  function shortTag(tag) {
    return TAG_SHORT[tag] ?? tag;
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
          "[Copilot] PokerNow notes are Plus-only on this account — skipping note/colour sync. Stats keep updating in the side panel and the seat overlays."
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
    await waitForGameRoot();
    if (!healthCheck()) return;
    await loadFromStorage();
    detectHero();
    setOverlaysEnabled(true);
    updateOverlays(getAllStats(), (pid) => chrome.runtime.sendMessage({ type: "EXPLOIT_REQUEST", playerId: pid, stats: getAllStats() }));
    setTimeout(autoPull, INITIAL_PULL_DELAY_MS);
    setInterval(() => {
      if (Date.now() - lastPullAt >= SAFETY_POLL_MS) autoPull();
    }, SAFETY_POLL_MS);
    chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
      if (msg.type === "PULL_REQUEST") {
        handlePullRequest(sendResponse);
        return true;
      }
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
      if (msg.type === "AI_RECOMMENDATION") {
        const shown = highlightAction(msg.kind);
        console.log(`[Copilot] Suggested: ${msg.line}${shown ? "" : " (button no longer available)"}`);
      }
    });
    await waitForSelector(SEL.SEATS, SEATS_WAIT_MS);
    reportMissingSelectors();
    detectHero();
    startWatching(onHandEnd);
    startStreetWatcher(onStreetChange);
    startTurnWatcher(onHeroTurn, onTurnEnd);
    startPopoverWatcher(getAllStats);
    const heroEl = document.querySelector(SEL.HERO);
    console.log("[PokerNow Copilot] Active — hero:", heroEl ? readSeatIdentity(heroEl).displayName || "(unnamed)" : "(not seated)");
  }
  function handlePullRequest(sendResponse) {
    const { gameState, nameToIdMap: nameToIdMap2 } = snapshotGameState();
    updateNameMap(nameToIdMap2);
    sendResponse({ gameState });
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
    updateOverlays(opponentStats, (pid) => chrome.runtime.sendMessage({ type: "EXPLOIT_REQUEST", playerId: pid, stats: opponentStats }));
    chrome.runtime.sendMessage({ type: "STATS_UPDATE", stats: opponentStats });
    chrome.runtime.sendMessage({ type: "GAME_STATE_UPDATE", gameState });
    if (heroStats2) {
      chrome.runtime.sendMessage({ type: "HERO_STATS_UPDATE", stats: heroStats2 });
    }
    return { found: blocks.length, ingested };
  }
  async function onStreetChange() {
    const { gameState, nameToIdMap: nameToIdMap2 } = snapshotGameState();
    updateNameMap(nameToIdMap2);
    chrome.runtime.sendMessage({ type: "GAME_STATE_UPDATE", gameState });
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
    chrome.runtime.sendMessage({
      type: "AI_ANALYZE_REQUEST",
      gameState,
      stats: getAllStats()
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
