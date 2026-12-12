import Anthropic from '@anthropic-ai/sdk';
import { initializeApp } from 'firebase-admin/app';
import { FieldValue, getFirestore } from 'firebase-admin/firestore';
import { defineInt, defineSecret, defineString } from 'firebase-functions/params';
import { HttpsError, onCall } from 'firebase-functions/v2/https';

// The crew AI: members of the owner's crew use Claude without a key of their
// own. The owner's Anthropic key is a Secret only this function can read; the
// extension sends the prompt it built, this checks who asks and how often.
//
//   crews/{c}/aiUsage/{uid}_{YYYY-MM-DD}   calls, tokens in/out (UTC day)

initializeApp();
const db = getFirestore();

const ANTHROPIC_API_KEY = defineSecret('ANTHROPIC_API_KEY');
/** Only this account's crews get the AI: anyone can sign up and make a crew. */
const CREW_AI_OWNER = defineString('CREW_AI_OWNER', { description: 'Firebase uid of the crew owner who pays for the crew AI' });
const CREW_AI_MODEL = defineString('CREW_AI_MODEL', { default: 'claude-opus-5-5', description: 'Claude model the crew AI uses' });
const CREW_AI_DAILY = defineInt('CREW_AI_DAILY', { default: 100, description: 'Crew AI calls per member and day' });

interface Ask { kind: 'hand' | 'exploit'; system: string; user: string }
interface Answer { text: string; model: string }

// Thinking and the answer share this budget; the prompt keeps the answer short.
const MAX_TOKENS = 4000;
const MAX_SYSTEM = 20_000;
const MAX_USER = 40_000;

export const crewAi = onCall<Ask, Promise<Answer>, string>({
  region: 'europe-west3',
  secrets: [ANTHROPIC_API_KEY],
  timeoutSeconds: 120,
  maxInstances: 5,
}, async (request, response) => {
  const uid = request.auth?.uid;
  if (!uid) throw new HttpsError('unauthenticated', 'Sign in to use the crew AI.');
  const { kind, system, user } = checkAsk(request.data);

  const crewId = (await db.doc(`users/${uid}`).get()).get('crewId') as string | undefined;
  if (!crewId) throw new HttpsError('permission-denied', 'Join a crew to use the crew AI.');
  const [crew, member] = await Promise.all([db.doc(`crews/${crewId}`).get(), db.doc(`crews/${crewId}/members/${uid}`).get()]);
  if (!member.exists) throw new HttpsError('permission-denied', 'You are no longer in this crew.');
  if (crew.get('owner') !== CREW_AI_OWNER.value()) throw new HttpsError('permission-denied', 'This crew has no crew AI.');

  const usage = db.doc(`crews/${crewId}/aiUsage/${uid}_${new Date().toISOString().slice(0, 10)}`);
  const limit = CREW_AI_DAILY.value();
  await db.runTransaction(async t => {
    const calls = ((await t.get(usage)).get('calls') as number | undefined) ?? 0;
    if (calls >= limit) throw new HttpsError('resource-exhausted', `Crew AI limit reached (${limit} a day). It resets at midnight UTC.`);
    t.set(usage, { calls: calls + 1, uid, updatedAt: FieldValue.serverTimestamp() }, { merge: true });
  });

  const client = new Anthropic({ apiKey: ANTHROPIC_API_KEY.value(), maxRetries: 2 });
  let text = '';
  try {
    const stream = client.beta.messages.stream({
      model: CREW_AI_MODEL.value(),
      max_tokens: MAX_TOKENS,
      system,
      messages: [{ role: 'user', content: user }],
      // Quick on a live decision, more thought for a player read.
      output_config: { effort: kind === 'hand' ? 'low' : 'medium' },
      // A policy decline is answered by another model in the same call.
      betas: ['server-side-fallback-2026-07-01'],
      fallbacks: 'default',
    }, { signal: response?.signal });

    for await (const event of stream) {
      if (event.type === 'content_block_delta' && event.delta.type === 'text_delta') {
        text += event.delta.text;
        if (request.acceptsStreaming) await response?.sendChunk(event.delta.text);
      }
    }
    const msg = await stream.finalMessage();
    await usage.set({
      tokensIn: FieldValue.increment(msg.usage.input_tokens),
      tokensOut: FieldValue.increment(msg.usage.output_tokens),
    }, { merge: true });
    if (msg.stop_reason === 'refusal') throw new HttpsError('failed-precondition', 'The model declined to answer this one. Try again.');
    if (msg.stop_reason === 'max_tokens') text += '\n\n_(answer cut off)_';
    return { text, model: msg.model };
  } catch (err) {
    if (err instanceof HttpsError) throw err;
    if (response?.signal.aborted) throw new HttpsError('cancelled', 'Cancelled.');
    console.error('Anthropic call failed', err);
    throw new HttpsError('unavailable', describe(err));
  }
});

/** The request comes from a client: take nothing on trust. */
function checkAsk(data: unknown): Ask {
  const d = (data ?? {}) as Partial<Ask>;
  if (d.kind !== 'hand' && d.kind !== 'exploit') throw new HttpsError('invalid-argument', 'Unknown kind of request.');
  if (typeof d.system !== 'string' || typeof d.user !== 'string' || !d.user.trim()) {
    throw new HttpsError('invalid-argument', 'Missing prompt.');
  }
  if (d.system.length > MAX_SYSTEM || d.user.length > MAX_USER) throw new HttpsError('invalid-argument', 'Prompt too long.');
  return { kind: d.kind, system: d.system, user: d.user };
}

/** What the member sees; nothing about the key. */
function describe(err: unknown): string {
  if (err instanceof Anthropic.RateLimitError) return 'The crew AI is busy — try again in a moment.';
  if (err instanceof Anthropic.AuthenticationError || err instanceof Anthropic.PermissionDeniedError) {
    return 'The crew AI key is not working — tell the crew owner.';
  }
  if (err instanceof Anthropic.BadRequestError && /credit balance/i.test(err.message)) {
    return 'The crew AI is out of credit — tell the crew owner.';
  }
  if (err instanceof Anthropic.APIError) return `The crew AI failed (${err.status ?? 'error'}). Try again.`;
  return 'The crew AI failed. Try again.';
}
