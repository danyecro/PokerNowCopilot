import type { ActionType } from '../shared/types';

export const LOG_PATTERNS = {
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
  DEAD_SB: /^Dead Small Blind$/,
} as const;

// A stack entry looks like `#3 "Name @ id" (1520)`. Anchoring on the ` @ id"`
// keeps a name that itself contains parentheses or digits — `Bob (2)` — from
// being cut short, which a lazy "anything up to (digits)" does.
export const STACK_ENTRY = /#(\d+) ("(?:.+?) @ [A-Za-z0-9_-]+")\s*\((\d+)\)/g;
// Older/other dialects without ids: `#3 Name (1520)`.
const STACK_ENTRY_NO_ID = /#(\d+) (.+?)\s*\((\d+)\)/g;

export type TokenizedLine =
  | { type: 'hand_start'; handNum: number; handId: string; dealer: string }
  | { type: 'hand_end'; handNum: number }
  | { type: 'stacks'; entries: Array<{ seat: number; name: string; stack: number }> }
  | { type: 'hero_cards'; raw: string }
  | { type: 'post'; player: string; amount: number; blind: 'sb' | 'bb' | 'missed_bb' | 'missed_sb'; isAllIn: boolean }
  | { type: 'ante'; player: string; amount: number; isAllIn: boolean }
  | { type: 'action'; player: string; actionType: ActionType; amount?: number; isAllIn: boolean }
  | { type: 'street'; street: 'flop' | 'turn' | 'river'; cardsRaw: string }
  | { type: 'shows'; player: string; cardsRaw: string }
  | { type: 'collected'; player: string; amount: number; handDesc?: string }
  | { type: 'joined'; player: string; stack: number }
  | { type: 'quit'; player: string; stack: number }
  | { type: 'uncalled'; player: string; amount: number }
  | { type: 'blind_change'; blind: 'sb' | 'bb'; from: number; to: number }
  | { type: 'dead_blind' }
  | { type: 'unknown' };

/**
 * Splits a player reference from the log into its display name and stable id.
 *
 * PokerNow writes players as `"Name @ IqQ0nDbXKt"` — quoted, with the same id
 * the DOM exposes via `href="/players/{id}"`. Keying stats on the raw string
 * meant nothing ever matched the seated players read from the DOM, so no
 * opponent was recognised at the table and the prompt never received a profile.
 */
export function parseLogPlayer(raw: string): { displayName: string; playerId: string } {
  const unquoted = raw.trim().replace(/^"(.*)"$/, '$1');
  const at = unquoted.lastIndexOf(' @ ');
  if (at === -1) {
    // No id in the string (older logs / system lines) — fall back to the name.
    return { displayName: unquoted, playerId: unquoted };
  }
  return {
    displayName: unquoted.slice(0, at).trim(),
    playerId: unquoted.slice(at + 3).trim(),
  };
}

export function tokenizeLine(rawLine: string): TokenizedLine {
  // The log is not tidy about trailing blanks: "… posts a big blind of 11 and go
  // all in " really does end in a space, and every `$`-anchored pattern below
  // would miss it, dropping the post from the hand.
  const line = rawLine.trim();
  const p = LOG_PATTERNS;
  let m: RegExpMatchArray | null;

  m = line.match(p.HAND_START);
  if (m) return { type: 'hand_start', handNum: +m[1], handId: m[2], dealer: m[4] };

  m = line.match(p.HAND_START_DEAD);
  if (m) return { type: 'hand_start', handNum: +m[1], handId: m[2], dealer: '' };

  m = line.match(p.HAND_END);
  if (m) return { type: 'hand_end', handNum: +m[1] };

  m = line.match(p.STACKS);
  if (m) return { type: 'stacks', entries: parseStackEntries(m[1]) };

  m = line.match(p.HERO_CARDS);
  if (m) return { type: 'hero_cards', raw: m[1] };

  // A blind posted "and go all in" is the player's whole stack, which is less
  // than the blind itself — the amount is what he put in, not the blind level.
  const postsAllIn = / all in$/.test(line);

  m = line.match(p.POSTS_SB);
  if (m) return { type: 'post', player: m[1], amount: +m[2], blind: 'sb', isAllIn: postsAllIn };

  m = line.match(p.POSTS_BB);
  if (m) return { type: 'post', player: m[1], amount: +m[2], blind: 'bb', isAllIn: postsAllIn };

  m = line.match(p.POSTS_MISSED_BB);
  if (m) return { type: 'post', player: m[1], amount: +m[2], blind: 'missed_bb', isAllIn: postsAllIn };

  m = line.match(p.POSTS_MISSED_SB);
  if (m) return { type: 'post', player: m[1], amount: +m[2], blind: 'missed_sb', isAllIn: postsAllIn };

  m = line.match(p.POSTS_ANTE);
  if (m) return { type: 'ante', player: m[1], amount: +m[2], isAllIn: postsAllIn };

  // All-in must be checked before raises/calls/bets (more specific pattern)
  m = line.match(p.ALL_IN);
  if (m) {
    const actionType: ActionType = line.includes('calls') ? 'call'
      : line.includes('raises') ? 'raise' : 'bet';
    return { type: 'action', player: m[1], actionType, amount: +m[2], isAllIn: true };
  }

  m = line.match(p.RAISES_TO);
  if (m) return { type: 'action', player: m[1], actionType: 'raise', amount: +m[2], isAllIn: false };

  m = line.match(p.BETS);
  if (m) return { type: 'action', player: m[1], actionType: 'bet', amount: +m[2], isAllIn: false };

  m = line.match(p.CALLS);
  if (m) return { type: 'action', player: m[1], actionType: 'call', amount: +m[2], isAllIn: false };

  m = line.match(p.FOLDS);
  if (m) return { type: 'action', player: m[1], actionType: 'fold', isAllIn: false };

  m = line.match(p.CHECKS);
  if (m) return { type: 'action', player: m[1], actionType: 'check', isAllIn: false };

  m = line.match(p.FLOP);
  if (m) return { type: 'street', street: 'flop', cardsRaw: m[1] };

  m = line.match(p.TURN);
  if (m) return { type: 'street', street: 'turn', cardsRaw: m[1] };

  m = line.match(p.RIVER);
  if (m) return { type: 'street', street: 'river', cardsRaw: m[1] };

  m = line.match(p.SHOWS);
  if (m) return { type: 'shows', player: m[1], cardsRaw: m[2] };

  m = line.match(p.COLLECTED);
  if (m) return { type: 'collected', player: m[1], amount: +m[2], handDesc: m[3] };

  m = line.match(p.JOINED);
  if (m) return { type: 'joined', player: m[1], stack: +m[2] };

  m = line.match(p.QUITS);
  if (m) return { type: 'quit', player: m[1], stack: +m[2] };

  m = line.match(p.UNCALLED);
  if (m) return { type: 'uncalled', player: m[2], amount: +m[1] };

  m = line.match(p.BLIND_CHANGE);
  if (m) return { type: 'blind_change', blind: m[1] === 'small' ? 'sb' : 'bb', from: +m[2], to: +m[3] };

  if (p.DEAD_SB.test(line)) return { type: 'dead_blind' };

  return { type: 'unknown' };
}

/** `#1 "A @ x" (1000) | #2 "B @ y" (500)` → seat, name and stack per player. */
function parseStackEntries(text: string): Array<{ seat: number; name: string; stack: number }> {
  const read = (source: string): Array<{ seat: number; name: string; stack: number }> => {
    const entries: Array<{ seat: number; name: string; stack: number }> = [];
    const re = new RegExp(source, 'g');
    let entry: RegExpExecArray | null;
    while ((entry = re.exec(text)) !== null) {
      entries.push({ seat: +entry[1], name: entry[2], stack: +entry[3] });
    }
    return entries;
  };
  const withIds = read(STACK_ENTRY.source);
  return withIds.length > 0 ? withIds : read(STACK_ENTRY_NO_ID.source);
}

export function getLineText(entryEl: Element): string {
  return entryEl.querySelector('p.content')?.textContent?.trim() ?? '';
}
