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
function hasReasoningOnByDefault(id) {
  return AVAILABLE_MODELS.some((m) => m.id === id && "reasoningDefaultOn" in m && m.reasoningDefaultOn);
}
const OPENROUTER_BASE_URL = "https://openrouter.ai/api/v1/chat/completions";
const OPENAI_BASE_URL = "https://api.openai.com/v1/chat/completions";
const MAX_ATTEMPTS = 4;
const RETRYABLE_STATUSES = [408, 429, 500, 502, 503, 504];
const BACKOFF_BASE_MS = 1e3;
const BACKOFF_CAP_MS = 8e3;
const MAX_RETRY_AFTER_MS = 6e4;
const MIN_HANDS_FOR_TAGS = 10;
const MANUAL_LOG_PULL_HANDS = 10;
const STORAGE_KEYS = {
  SETTINGS: "copilot_settings",
  ALL_PLAYER_STATS: "copilot_player_stats",
  HERO_STATS: "copilot_hero_stats",
  SESSION_NAME_MAP: "copilot_name_map",
  SEEN_HAND_IDS: "copilot_seen_hand_ids",
  HAND_CURSORS: "copilot_hand_cursors",
  /** Where the table overlay's badges and windows were put. */
  LAYOUT: "copilot_layout",
  /** Your own player tags (name, colour) and who carries which. */
  TAGS: "copilot_tags",
  PLAYER_NOTE_PREFIX: "player_note_"
};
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
async function getSessionNameMap() {
  const result = await chrome.storage.local.get(STORAGE_KEYS.SESSION_NAME_MAP);
  return result[STORAGE_KEYS.SESSION_NAME_MAP] ?? {};
}
async function setSessionNameMap(map) {
  await chrome.storage.local.set({ [STORAGE_KEYS.SESSION_NAME_MAP]: map });
}
export {
  AVAILABLE_MODELS as A,
  BACKOFF_BASE_MS as B,
  MANUAL_LOG_PULL_HANDS as M,
  OPENAI_BASE_URL as O,
  RETRYABLE_STATUSES as R,
  STORAGE_KEYS as S,
  BACKOFF_CAP_MS as a,
  MAX_ATTEMPTS as b,
  MAX_RETRY_AFTER_MS as c,
  MIN_HANDS_FOR_TAGS as d,
  OPENROUTER_BASE_URL as e,
  getHeroStats as f,
  getAllPlayerStats as g,
  getSeenHandIds as h,
  getSessionNameMap as i,
  getSettings as j,
  hasReasoningOnByDefault as k,
  saveHeroStats as l,
  saveSeenHandIds as m,
  normalizeSettings as n,
  setSessionNameMap as o,
  setSettings as p,
  saveAllPlayerStats as s
};
//# sourceMappingURL=storage.js.map
