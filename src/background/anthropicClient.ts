import Anthropic from '@anthropic-ai/sdk';

// Claude through the Anthropic API, with the user's own key.
//
// The SDK runs in the service worker. `dangerouslyAllowBrowser` is meant for
// exactly this: a key that belongs to the person using the extension, never
// shipped in the build. The SDK retries 429/5xx itself, so the OpenRouter
// retry loop is not used here.

export interface AnthropicCall {
  apiKey: string;
  model: string;
  system: string;
  user: string;
  /** How hard the model thinks: low for a live decision, more for reads. */
  effort: 'low' | 'medium' | 'high';
  /** Thinking plus answer; default 4000. */
  maxTokens?: number;
  signal: AbortSignal;
  onChunk: (text: string) => void;
  onDone: () => void;
  onError: (error: string) => void;
}

/** Claude requests go through this endpoint instead of api.anthropic.com; the key is sent there. */
const BASE_URL = 'https://api.oneprovider.dev';

// Thinking and the answer share this budget; the prompt keeps the answer short.
const MAX_TOKENS = 4000;

export async function streamAnthropic(c: AnthropicCall): Promise<void> {
  const client = new Anthropic({ apiKey: c.apiKey, baseURL: BASE_URL, dangerouslyAllowBrowser: true, maxRetries: 2 });
  try {
    const stream = client.beta.messages.stream({
      model: c.model,
      max_tokens: c.maxTokens ?? MAX_TOKENS,
      system: c.system,
      messages: [{ role: 'user', content: c.user }],
      output_config: { effort: c.effort },
      // A policy decline is answered by another model in the same call. On a
      // model without fallbacks (Haiku) the request simply runs alone.
      betas: ['server-side-fallback-2026-07-01'],
      fallbacks: 'default',
    }, { signal: c.signal });

    for await (const event of stream) {
      if (event.type === 'content_block_delta' && event.delta.type === 'text_delta') {
        c.onChunk(event.delta.text);
      }
    }

    const msg = await stream.finalMessage();
    const u = msg.usage;
    console.log(`[Copilot] ${msg.model}: ${u.input_tokens} in, ${u.output_tokens} out`
      + (u.cache_read_input_tokens ? `, ${u.cache_read_input_tokens} cached` : '')
      + ` (${msg.stop_reason})`);

    if (msg.stop_reason === 'refusal') {
      c.onError('The model declined to answer this one. Try again or pick another model in the settings.');
      return;
    }
    if (msg.stop_reason === 'max_tokens') c.onChunk('\n\n_(answer cut off)_');
    c.onDone();
  } catch (err) {
    if (c.signal.aborted || err instanceof Anthropic.APIUserAbortError) return;
    c.onError(describe(err));
  }
}

function describe(err: unknown): string {
  if (err instanceof Anthropic.AuthenticationError) return 'Invalid Anthropic API key. Check it in the extension settings.';
  if (err instanceof Anthropic.PermissionDeniedError) return 'This Anthropic key may not use this model.';
  if (err instanceof Anthropic.NotFoundError) return 'Model not found on the Anthropic API — pick another one in the settings.';
  if (err instanceof Anthropic.RateLimitError) return 'Rate limited by the Anthropic API — wait a moment and try again.';
  if (err instanceof Anthropic.BadRequestError) {
    return /credit balance/i.test(err.message)
      ? 'Your Anthropic credit balance is too low — top it up at console.anthropic.com.'
      : `The Anthropic API rejected the request (${err.message}).`;
  }
  if (err instanceof Anthropic.APIConnectionError) return 'Could not reach the Anthropic API — check the connection.';
  if (err instanceof Anthropic.APIError) return `Anthropic API error ${err.status ?? ''}: ${err.message}`;
  return err instanceof Error ? err.message : String(err);
}
