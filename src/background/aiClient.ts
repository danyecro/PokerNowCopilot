import type { GameState, PlayerStats, Settings } from '../shared/types';
import { getSettings } from '../shared/storage';
import {
  AVAILABLE_MODELS,
  OPENROUTER_BASE_URL,
  OPENAI_BASE_URL,
  MAX_ATTEMPTS,
  RETRYABLE_STATUSES,
  BACKOFF_BASE_MS,
  BACKOFF_CAP_MS,
  MAX_RETRY_AFTER_MS,
  hasReasoningOnByDefault,
  type Provider,
} from '../shared/constants';
import { apiKeyProblem, directCallKeyProblem, providerFromKey, sanitizeApiKey } from '../shared/apiKey';
import { buildRunRequest, getSessionId, resetSession } from './agentEngineClient';
import { buildPrompt, buildExploitPrompt } from './promptBuilder';
import { streamAnthropic } from './anthropicClient';

let currentAbortController: AbortController | null = null;

export type StreamCallback  = (chunk: string)  => void;
export type DoneCallback    = ()               => void;
export type ErrorCallback   = (error: string)  => void;
export type StatusCallback  = (label: string)  => void;

// ── Endpoint resolver ─────────────────────────────────────────────────────────

function resolveProvider(apiKey: string, model: string): Provider {
  // Key prefix is authoritative: an OpenAI key cannot talk to OpenRouter no
  // matter which model is selected. Fall back to the catalog tag for unknown
  // prefixes, then to OpenRouter — the one upstream a vendor-prefixed slug that
  // is not in the catalog can still belong to.
  return providerFromKey(apiKey)
      ?? AVAILABLE_MODELS.find(m => m.id === model)?.provider
      ?? 'openrouter';
}

const PROVIDER_NAME: Record<Provider, string> = {
  openrouter: 'OpenRouter', openai: 'OpenAI', anthropic: 'Anthropic', agentengine: 'Agent Engine',
};
const KEY_HINT: Partial<Record<Provider, string>> = {
  openrouter: 'an OpenRouter key (sk-or-…)',
  anthropic: 'an Anthropic key (sk-ant-…)',
};

/**
 * Catches a saved key that cannot reach the selected model — otherwise the user
 * just gets a bare 404 or 401.
 */
function modelProviderMismatch(provider: Provider, model: string): string | null {
  const known = AVAILABLE_MODELS.find(m => m.id === model);
  if (!known || known.provider === provider) return null;
  return `Model "${model}" runs on ${PROVIDER_NAME[known.provider]}, but the saved API key is a ${PROVIDER_NAME[provider]} key. `
       + `Paste ${KEY_HINT[known.provider] ?? 'a matching key'} in the extension settings, or pick one of the ${PROVIDER_NAME[provider]} models.`;
}

function resolveEndpointAndHeaders(apiKey: string, model: string): {
  provider: Provider;
  url: string;
  headers: Record<string, string>;
  modelId: string;
} {
  const provider = resolveProvider(apiKey, model);

  const headers: Record<string, string> = {
    'Authorization': `Bearer ${apiKey}`,
    'Content-Type':  'application/json',
  };

  if (provider === 'openrouter') {
    headers['HTTP-Referer'] = 'https://www.pokernow.com';
    headers['X-Title']      = 'PokerNow Copilot';
    return { provider, url: OPENROUTER_BASE_URL, headers, modelId: model };
  }

  // OpenAI directly — strip the "openai/" prefix if it came from an OR id.
  const modelId = model.startsWith('openai/') ? model.slice(7) : model;
  return { provider, url: OPENAI_BASE_URL, headers, modelId };
}

// ── Request body ──────────────────────────────────────────────────────────────

/** The OpenAI-shaped chat body that both OpenRouter and OpenAI accept. */
function buildBody(
  provider: Provider,
  modelId: string,
  system: string,
  user: string,
  maxTokens: number,
  temperature: number,
): object {
  const base: Record<string, unknown> = {
    model: modelId,
    messages: [
      { role: 'system', content: system },
      { role: 'user',   content: user },
    ],
    stream: true,
    temperature,
  };

  // Most of OpenRouter's current free models are reasoning models with thinking
  // on by default, and reasoning tokens count against max_tokens. At 400–600
  // tokens the trace can consume the entire budget and the visible answer comes
  // back empty or truncated mid-sentence, so switch it off. Only models whose
  // reasoning is optional carry the flag: a mandatory one rejects the request.
  if (provider === 'openrouter' && hasReasoningOnByDefault(modelId)) {
    base.reasoning = { enabled: false };
  }
  return { ...base, max_tokens: maxTokens };
}

// ── Retry-aware fetch ─────────────────────────────────────────────────────────

/** OpenRouter and OpenAI both wrap errors as { error: { type, message } }. */
function parseApiError(text: string): { type?: string; message?: string; retryAfterSec?: number } {
  try {
    const parsed = JSON.parse(text);
    const err = parsed?.error ?? parsed;
    const retryAfterSec =
      err?.metadata?.retry_after_seconds ??
      err?.metadata?.retry_after_seconds_raw ??
      undefined;
    return {
      type:    typeof err?.type === 'string' ? err.type : undefined,
      message: typeof err?.message === 'string' ? err.message : undefined,
      retryAfterSec: typeof retryAfterSec === 'number' ? retryAfterSec : undefined,
    };
  } catch {
    return {};
  }
}

/** Human-readable label for the terminal (non-retryable) status codes. */
function describeStatus(status: number, model: string): string | null {
  switch (status) {
    case 400: return 'Bad request — the model rejected the payload.';
    case 401: return 'Invalid or missing API key. Check the key in the extension settings.';
    case 402: return 'Insufficient credits on the API account.';
    case 403: return 'Forbidden — this key is not allowed to use this model.';
    case 404: return `Model "${model}" not found on this provider.`;
    case 410: return `Model "${model}" is deprecated — pick another one in settings.`;
    case 422: return 'Validation error — the request body was rejected.';
    default:  return null;
  }
}

/** Capped exponential backoff with jitter; honors Retry-After when present. */
function backoffMs(attempt: number, resp: Response, parsed: { retryAfterSec?: number }): number {
  const header = resp.headers.get('retry-after');
  const headerSec = header && /^\d+$/.test(header.trim()) ? Number(header.trim()) : undefined;
  const explicitSec = headerSec ?? parsed.retryAfterSec;
  if (explicitSec !== undefined) {
    return Math.min(explicitSec * 1000, MAX_RETRY_AFTER_MS);
  }
  const capped = Math.min(BACKOFF_BASE_MS * 2 ** (attempt - 1), BACKOFF_CAP_MS);
  return capped + Math.floor(Math.random() * 250); // jitter
}

/**
 * Fetches a streaming endpoint.
 * Retries the transient statuses (408/429/5xx — a rate limit or upstream
 * failure that a capped backoff can ride out) up to MAX_ATTEMPTS times,
 * calling onStatus each time so the UI can show what's happening. Client errors
 * (400/401/402/403/404/410/422) fail immediately with a readable message.
 */
async function fetchStreamWithRetry(
  url: string,
  body: object,
  headers: Record<string, string>,
  model: string,
  signal: AbortSignal,
  onStatus: StatusCallback,
  onError: ErrorCallback,
): Promise<Response | null> {
  const payload = JSON.stringify(body);
  let lastDetail = '';

  for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
    let resp: Response;
    try {
      resp = await fetch(url, { method: 'POST', headers, body: payload, signal });
    } catch (err) {
      if (err instanceof Error && err.name === 'AbortError') return null;
      lastDetail = err instanceof Error ? err.message : String(err);
      // A TypeError means fetch rejected the request before sending it (bad
      // header value, malformed URL). Retrying cannot change the outcome.
      if (err instanceof TypeError) {
        onError(`Request rejected by the browser: ${lastDetail}`);
        return null;
      }
      // Network-level failure (DNS, TLS, offline) — worth one more try.
      if (attempt >= MAX_ATTEMPTS) {
        onError(`Network error after ${MAX_ATTEMPTS} attempts: ${lastDetail}`);
        return null;
      }
      const waitMs = backoffMs(attempt, new Response(), {});
      onStatus(`🔌 Network error — retrying in ${Math.round(waitMs / 1000)}s… (${attempt}/${MAX_ATTEMPTS - 1})`);
      await sleep(waitMs);
      continue;
    }

    if (resp.ok) return resp;

    const text = await resp.text();
    const parsed = parseApiError(text);
    lastDetail = parsed.message ?? text.slice(0, 300) ?? '';

    // Terminal — retrying cannot help.
    if (!RETRYABLE_STATUSES.includes(resp.status)) {
      const label = describeStatus(resp.status, model) ?? `API error ${resp.status}`;
      onError(lastDetail ? `${label} (${lastDetail})` : label);
      return null;
    }

    if (attempt >= MAX_ATTEMPTS) {
      if (resp.status === 429) {
        onError(
          `Rate limited — ${MAX_ATTEMPTS} attempts exhausted. Free usage is capped ` +
          `(OpenRouter's free models: 20 requests/min and 50/day, 1000/day once 10 credits ` +
          `have been bought), and a busy model can be limited upstream too. ` +
          `Wait a moment or pick another model.` +
          (lastDetail ? ` (${lastDetail})` : ''),
        );
      } else {
        // A 5xx that survives every retry usually means this model's upstream
        // route is down at the provider, not a transient blip.
        onError(
          `Upstream error ${resp.status} on "${model}" after ${MAX_ATTEMPTS} attempts. ` +
          `This model's provider route is likely down — switch model in the extension settings.` +
          (lastDetail ? ` (${lastDetail})` : ''),
        );
      }
      return null;
    }

    const waitMs = backoffMs(attempt, resp, parsed);
    const icon = resp.status === 429 ? '⏳' : '♻️';
    const what = resp.status === 429 ? 'Rate limited' : `Upstream ${resp.status}`;
    onStatus(`${icon} ${what} — retrying in ${Math.round(waitMs / 1000)}s… (${attempt}/${MAX_ATTEMPTS - 1})`);
    await sleep(waitMs);
  }

  onError(`Request failed after ${MAX_ATTEMPTS} attempts${lastDetail ? `: ${lastDetail}` : ''}`);
  return null;
}

// ── SSE stream reader ─────────────────────────────────────────────────────────

/**
 * Pulls the visible text out of one streamed event.
 *
 * The OpenAI-shaped providers put it in choices[0].delta.content — a reasoning
 * model streams its trace separately, in delta.reasoning, which is ignored
 * here. Agent Engine sends raw ADK events instead. Returns the text plus
 * whether this event ends the stream.
 */
function extractStreamChunk(payload: any, provider: Provider): { text: string; final: boolean } {
  if (provider === 'agentengine') {
    // Raw ADK events in snake_case. Sub-agents answer under their own `author`,
    // which is fine — their format is the contract for those requests.
    const parts = payload?.content?.parts;
    const text = Array.isArray(parts)
      ? parts
          .filter((p: any) => p?.thought !== true)   // never surface the trace
          .map((p: any) => (typeof p?.text === 'string' ? p.text : ''))
          .join('')
      : '';
    return { text, final: Boolean(payload?.finish_reason) };
  }

  const choice = payload?.choices?.[0];
  return {
    text: typeof choice?.delta?.content === 'string' ? choice.delta.content : '',
    // Some upstreams close the stream after a chunk carrying finish_reason
    // instead of sending the [DONE] sentinel, so treat that as terminal too.
    final: Boolean(choice?.finish_reason),
  };
}

async function readSSEStream(
  body: ReadableStream<Uint8Array>,
  provider: Provider,
  onChunk: StreamCallback,
  onDone: DoneCallback,
  onError: ErrorCallback,
): Promise<void> {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';

  /** Returns true when the stream is finished and the caller should stop. */
  const handleLine = (line: string): boolean => {
    // Some providers omit the space after "data:"; ": keep-alive" comments
    // and empty lines are skipped. Agent Engine answers `?alt=sse` with bare
    // newline-delimited JSON and no `data:` framing at all, so accept both.
    const trimmed = line.trim();
    const data = trimmed.startsWith('data:')
      ? trimmed.slice(5).trim()
      : trimmed.startsWith('{') ? trimmed : '';
    if (!data) return false;
    if (data === '[DONE]') { onDone(); return true; }

    let payload: any;
    try {
      payload = JSON.parse(data);
    } catch {
      return false; // skip malformed line
    }
    // Errors can arrive mid-stream after a 200 — surface them instead of
    // ending with an empty answer.
    if (payload?.error) {
      onError(payload.error.message ?? `Stream error: ${JSON.stringify(payload.error)}`);
      return true;
    }
    const { text, final } = extractStreamChunk(payload, provider);
    if (text) onChunk(text);
    if (final) { onDone(); return true; }
    return false;
  };

  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;

      buffer += decoder.decode(value, { stream: true });
      const lines = buffer.split('\n');
      buffer = lines.pop() ?? '';

      for (const line of lines) {
        if (handleLine(line)) return;
      }
    }
    // Flush a trailing line left over when the body ends without a newline.
    if (buffer.trim() && handleLine(buffer)) return;
    onDone();
  } catch (err) {
    if (err instanceof Error && err.name === 'AbortError') return;
    onError(err instanceof Error ? err.message : String(err));
  } finally {
    reader.releaseLock();
  }
}

// ── Public API ────────────────────────────────────────────────────────────────

interface Callbacks {
  onChunk:  StreamCallback;
  onDone:   DoneCallback;
  onError:  ErrorCallback;
  onStatus: StatusCallback;
}

export async function analyzeHand(
  gameState: GameState,
  stats: Record<string, PlayerStats>,
  onChunk:  StreamCallback,
  onDone:   DoneCallback,
  onError:  ErrorCallback,
  onStatus: StatusCallback,
): Promise<void> {
  const { system, user } = buildPrompt(gameState, stats);
  await run('hand', system, user, 600, 0.3, { onChunk, onDone, onError, onStatus });
}

export async function analyzeExploit(
  target: import('../shared/types').PlayerStats,
  gameState: import('../shared/types').GameState | null,
  onChunk:  StreamCallback,
  onDone:   DoneCallback,
  onError:  ErrorCallback,
  onStatus: StatusCallback,
): Promise<void> {
  const { system, user } = buildExploitPrompt(target, gameState);
  await run('exploit', system, user, 400, 0.25, { onChunk, onDone, onError, onStatus });
}

/**
 * One request, to whichever backend the settings point at.
 *
 * The two paths differ in more than the URL: a deployed agent already carries
 * its own instruction, so it is sent the context block alone — passing our
 * system prompt too would fight with the agent's own.
 */
async function run(
  kind: 'hand' | 'exploit',
  system: string,
  user: string,
  maxTokens: number,
  temperature: number,
  cb: Callbacks,
): Promise<void> {
  currentAbortController?.abort();
  currentAbortController = new AbortController();
  const signal = currentAbortController.signal;

  const settings = await getSettings();
  const apiKey = sanitizeApiKey(settings.apiKey);
  const keyProblem = apiKeyProblem(apiKey);
  if (keyProblem) { cb.onError(keyProblem); return; }

  if (usesAgentEngine(settings, kind)) {
    await runOnAgentEngine(settings.agentEngineResource, apiKey, user, signal, cb);
    return;
  }

  // A key left over from a provider this build no longer calls must not go out
  // on the model request — see directCallKeyProblem.
  const staleKey = directCallKeyProblem(apiKey);
  if (staleKey) { cb.onError(staleKey); return; }

  const { provider, url, headers, modelId } = resolveEndpointAndHeaders(apiKey, settings.model);
  const mismatch = modelProviderMismatch(provider, settings.model);
  if (mismatch) { cb.onError(mismatch); return; }

  if (provider === 'anthropic') {
    // Current Claude models reject a non-default temperature; effort steers
    // instead: quick on a live decision, more thought for a player read.
    await streamAnthropic({
      apiKey, model: modelId, system, user, signal,
      effort: kind === 'hand' ? 'low' : 'medium',
      onChunk: cb.onChunk, onDone: cb.onDone, onError: cb.onError,
    });
    return;
  }

  try {
    const resp = await fetchStreamWithRetry(
      url,
      buildBody(provider, modelId, system, user, maxTokens, temperature),
      headers,
      modelId,
      signal,
      cb.onStatus,
      cb.onError,
    );
    if (!resp) return;
    if (!resp.body) { cb.onError('No response body'); return; }
    await readSSEStream(resp.body, provider, cb.onChunk, cb.onDone, cb.onError);
  } catch (err) {
    if (err instanceof Error && err.name === 'AbortError') return;
    cb.onError(err instanceof Error ? err.message : String(err));
  }
}

function usesAgentEngine(settings: Settings, kind: 'hand' | 'exploit'): boolean {
  if (!settings.agentEngineResource) return false;
  return settings.agentEngineMode === 'all'
      || (settings.agentEngineMode === 'exploit' && kind === 'exploit');
}

/**
 * Runs the request against the deployed agent.
 *
 * A session has to exist before the agent will answer — the run call fails
 * without one — and it is reused across requests so the agent keeps context
 * between hands. A session that has gone away is recreated once rather than
 * surfaced as an error.
 */
async function runOnAgentEngine(
  resource: string,
  apiKey: string,
  message: string,
  signal: AbortSignal,
  cb: Callbacks,
  isRetry = false,
): Promise<void> {
  try {
    cb.onStatus(isRetry ? '🤖 Agent — new session…' : '🤖 Agent…');
    const sessionId = await getSessionId(resource, apiKey);
    const request = buildRunRequest(resource, sessionId, message);
    if (!request) {
      cb.onError(`Not an Agent Engine resource name: "${resource}"`);
      return;
    }

    const resp = await fetchStreamWithRetry(
      request.url,
      request.body,
      { 'x-goog-api-key': apiKey, 'Content-Type': 'application/json' },
      'agent',
      signal,
      cb.onStatus,
      // Swallow the first failure: it is usually a session that expired, and
      // the retry below is the fix. Only the second attempt reports.
      isRetry ? cb.onError : () => {},
    );

    if (!resp) {
      if (isRetry) return;
      await resetSession();
      await runOnAgentEngine(resource, apiKey, message, signal, cb, true);
      return;
    }
    if (!resp.body) { cb.onError('No response body'); return; }
    await readSSEStream(resp.body, 'agentengine', cb.onChunk, cb.onDone, cb.onError);
  } catch (err) {
    if (err instanceof Error && err.name === 'AbortError') return;
    cb.onError(err instanceof Error ? err.message : String(err));
  }
}

export function cancelAnalysis(): void {
  currentAbortController?.abort();
  currentAbortController = null;
}

// ── Helpers ───────────────────────────────────────────────────────────────────

function sleep(ms: number): Promise<void> {
  return new Promise(resolve => setTimeout(resolve, ms));
}
