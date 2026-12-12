import { FirebaseError } from 'firebase/app';
import { getFunctions, httpsCallable } from 'firebase/functions';
import { app } from '../cloud/firebase';

// Claude through the crew: the Cloud Function `crewAi` (functions/src/index.ts)
// holds the owner's key, checks membership and the daily limit, and streams
// the answer back. Used when there is no key of your own.

interface Ask { kind: 'hand' | 'exploit'; system: string; user: string }
interface Answer { text: string; model: string }

const crewAi = httpsCallable<Ask, Answer, string>(getFunctions(app, 'europe-west3'), 'crewAi');

export interface CrewAiCall extends Ask {
  signal: AbortSignal;
  onChunk: (text: string) => void;
  onDone: () => void;
  onError: (error: string) => void;
}

export async function streamCrewAi(c: CrewAiCall): Promise<void> {
  try {
    const { stream, data } = await crewAi.stream({ kind: c.kind, system: c.system, user: c.user }, { signal: c.signal });
    for await (const chunk of stream) c.onChunk(chunk);
    const answer = await data;
    console.log(`[Copilot] Crew AI: ${answer.model}`);
    c.onDone();
  } catch (err) {
    if (c.signal.aborted) return;
    c.onError(describe(err));
  }
}

function describe(err: unknown): string {
  if (!(err instanceof FirebaseError)) return err instanceof Error ? err.message : String(err);
  // The function's own messages (limit, membership, refusal) are written for the member.
  if (err.code === 'functions/not-found') return 'The crew AI is not set up yet: the crew owner has not deployed it.';
  if (err.code === 'functions/internal') return 'Could not reach the crew AI — check the connection and try again.';
  return err.message;
}
