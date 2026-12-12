export const DEFAULT_MODEL = 'nvidia/nemotron-3.5-super-vl:free';

/** Which upstream a model is routed to. Explicit tag beats guessing from the key. */
export type Provider = 'openrouter' | 'openai' | 'anthropic' | 'agentengine';

type ModelEntry = {
  id: string;
  label: string;
  provider: Provider;
  /**
   * OpenRouter model whose reasoning is optional (`reasoning.mandatory` is false
   * in /api/v1/models) and may be on by default. Reasoning tokens are billed
   * against `max_tokens`, so with our 400–600 token cap the thinking trace can
   * eat the whole budget and the answer comes back empty. buildBody sends
   * `reasoning: { enabled: false }` for these.
   *
   * Never set it on a model whose reasoning is mandatory: OpenRouter rejects
   * the request instead of ignoring the flag.
   */
  reasoningDefaultOn?: boolean;
};

export const AVAILABLE_MODELS = [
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
  { id: 'nvidia/nemotron-3.5-super-vl:free',                   label: '⭐ Nemotron 3.5 Super 120B (Free)',          provider: 'openrouter', reasoningDefaultOn: true },
  { id: 'nvidia/nemotron-3.5-lightning:free',                 label: 'Nemotron 3.5 Lightning 30B (Free, fast)',   provider: 'openrouter', reasoningDefaultOn: true },
  { id: 'baidu/ernie-5.5-flash-preview:free',                 label: 'ERNIE 5.5 Flash (Free, fast)',              provider: 'openrouter', reasoningDefaultOn: true },
  { id: 'nvidia/nemotron-3-ultra-550b-a55b:free',             label: 'Nemotron 3 Ultra 550B (Free, strongest)',   provider: 'openrouter', reasoningDefaultOn: true },
  { id: 'google/gemma-4-31b-it:free',                         label: 'Gemma 4 31B (Free, no reasoning)',          provider: 'openrouter' },
  { id: 'google/gemma-4-26b-a4b-it:free',                     label: 'Gemma 4 26B (Free, no reasoning)',          provider: 'openrouter' },
  { id: 'nvidia/nemotron-3-nano-omni-30b-a3b-reasoning:free', label: 'Nemotron 3 Nano Omni 30B (Free)',           provider: 'openrouter', reasoningDefaultOn: true },
  { id: 'particle-ai/particle-1:free',                        label: 'Particle-1 (Free, coding-tuned)',           provider: 'openrouter', reasoningDefaultOn: true },
  // The router is not on that page but is a live OpenRouter id (zero-priced in
  // the catalog). It hands the request to any free model that fits it.
  { id: 'openrouter/free',                                    label: 'Free Models Router (random free model)',    provider: 'openrouter' },
  // ── OpenRouter PAID (key: sk-or-...) — both ids confirmed 2026-12-06 ──────
  // NOTE: the old 'anthropic/claude-sonnet-4-5' id used the wrong slug shape;
  // the catalog's canonical slug is 'anthropic/claude-sonnet-5-20260630'.
  // Sonnet 5 reasons by default but accepts reasoning off, so it gets the same
  // switch-off as the free models above.
  { id: 'anthropic/claude-sonnet-5',                          label: 'Claude Sonnet 5 (Paid)',                    provider: 'openrouter', reasoningDefaultOn: true },
  { id: 'openai/gpt-4o',                                      label: 'GPT-4o via OpenRouter (Paid)',              provider: 'openrouter' },
  // ── Anthropic API directly (key: sk-ant-api…) — $ per 1M tokens in / out ──
  { id: 'claude-opus-5-5',                                    label: 'Claude Opus 5.5 — Anthropic ($4 / $20)',      provider: 'anthropic' },
  { id: 'claude-sonnet-5-5',                                  label: 'Claude Sonnet 5.5 — Anthropic ($2 / $10)',    provider: 'anthropic' },
  { id: 'claude-haiku-5-5',                                   label: 'Claude Haiku 5.5 — Anthropic, fastest ($0.10 / $0.50)', provider: 'anthropic' },
] as const satisfies ReadonlyArray<ModelEntry>;

/**
 * Models that were selectable in an earlier version but are dead or removed.
 * Stored settings pointing at these are silently migrated on read, so a user
 * who picked one does not stay stuck on a 404.
 *
 * Gemini and Naga ids are not listed: they carry no vendor prefix, which every
 * OpenRouter slug has, and migrateModel moves any such id to the default.
 */
export const RETIRED_MODELS: Readonly<Record<string, string>> = {
  // OpenRouter free ids that left the catalog — confirmed absent from
  // /api/v1/models on 2026-12-06. Successors where the family carried on.
  'nvidia/nemotron-3-super-120b-a12b:free':          'nvidia/nemotron-3.5-super-vl:free',
  'nvidia/nemotron-3-nano-30b-a3b:free':             'nvidia/nemotron-3-nano-omni-30b-a3b-reasoning:free',
  'nvidia/nemotron-nano-9b-v2:free':                 'nvidia/nemotron-3.5-lightning:free',
  'inclusionai/ling-3.0-flash:free':                 DEFAULT_MODEL,
  'openai/gpt-oss-20b:free':                         DEFAULT_MODEL,
  'openai/gpt-oss-120b:free':                        DEFAULT_MODEL,
  'cohere/north-mini-code:free':                     DEFAULT_MODEL,
  'nousresearch/hermes-3-llama-3.1-405b:free':       DEFAULT_MODEL,
  'meta-llama/llama-3.3-70b-instruct:free':          DEFAULT_MODEL,
  'meta-llama/llama-3.2-3b-instruct:free':           DEFAULT_MODEL,
  'moonshotai/kimi-k2.6:free':                       DEFAULT_MODEL,
  'qwen/qwen3-next-80b-a3b-instruct:free':           DEFAULT_MODEL,
  // Wrong slug shape
  'anthropic/claude-sonnet-4-5':                     'anthropic/claude-sonnet-5',
};

export function isKnownModel(id: string): boolean {
  return AVAILABLE_MODELS.some(m => m.id === id);
}

/** True when this OpenRouter model burns max_tokens on a reasoning trace by default. */
export function hasReasoningOnByDefault(id: string): boolean {
  return AVAILABLE_MODELS.some(m => m.id === id && 'reasoningDefaultOn' in m && m.reasoningDefaultOn);
}

export const OPENROUTER_BASE_URL = 'https://openrouter.ai/api/v1/chat/completions';
export const OPENAI_BASE_URL = 'https://api.openai.com/v1/chat/completions';

// ── Retry policy ──────────────────────────────────────────────────────────────
// Rate limits (429), request timeouts (408) and upstream hiccups (5xx) are
// transient and get a capped backoff. 400/401/402/403/404/410/422 are terminal.
export const MAX_ATTEMPTS = 4;
export const RETRYABLE_STATUSES: readonly number[] = [408, 429, 500, 502, 503, 504];
export const BACKOFF_BASE_MS = 1000;
export const BACKOFF_CAP_MS = 8000;
/** Never sleep longer than this for a Retry-After — better to fail fast in-hand. */
export const MAX_RETRY_AFTER_MS = 60_000;

// Stat thresholds for badge coloring
export const THRESHOLDS = {
  VPIP_TIGHT: 20,
  VPIP_LOOSE: 40,
  PFR_PASSIVE: 10,
  PFR_AGGRESSIVE: 25,
  AF_PASSIVE: 1.5,
  AF_AGGRESSIVE: 3.5,
} as const;

// Min hands before showing stats/tags
export const MIN_HANDS_FOR_STATS = 5;
export const MIN_HANDS_FOR_TAGS = 10;

// Log pull timing
export const HAND_END_DEBOUNCE_MS = 600;
export const LOG_MODAL_TIMEOUT_MS = 3000;

// Default hand count of a manual log pull (the popup's Table log dropdown).
export const MANUAL_LOG_PULL_HANDS = 10;

// Ingested hand ids kept on disk. Enough to cover any realistic backfill; the
// oldest are dropped first, and a hand that falls out can at worst be counted
// twice if it is pulled again much later.
export const SEEN_HAND_IDS_LIMIT = 5000;

// Games whose log cursor (last hand pulled) is remembered; least recent drop first.
export const HAND_CURSOR_GAMES_LIMIT = 50;

// Storage keys
export const STORAGE_KEYS = {
  SETTINGS: 'copilot_settings',
  ALL_PLAYER_STATS: 'copilot_player_stats',
  HERO_STATS: 'copilot_hero_stats',
  SESSION_NAME_MAP: 'copilot_name_map',
  SEEN_HAND_IDS: 'copilot_seen_hand_ids',
  HAND_CURSORS: 'copilot_hand_cursors',
  AGENT_ENGINE_SESSION: 'copilot_agent_session',
  /** Where the table overlay's badges and windows were put. */
  LAYOUT: 'copilot_layout',
  /** Your own player tags (name, colour) and who carries which. */
  TAGS: 'copilot_tags',
  PLAYER_NOTE_PREFIX: 'player_note_',
} as const;
