import type { GameState, PlayerStats, Settings } from './types';

import type { ActionOption } from './types';
import type { HandRecord, TournamentRecord } from '../hands/types';
import type { CloudOp, CloudProgress, CloudStatus } from '../cloud/types';
import type { CrewNoteInput } from './crewNotes';

export type MessageType =
  | 'GAME_STATE_UPDATE'
  | 'AI_ANALYZE_REQUEST'
  | 'AI_STREAM_START'
  | 'AI_STREAM_CHUNK'
  | 'AI_STREAM_DONE'
  | 'AI_STREAM_ERROR'
  | 'AI_RECOMMENDATION'
  | 'SETTINGS_UPDATED'
  | 'LOG_PULL_REQUEST'
  | 'LOG_PULL_PROGRESS'
  | 'LOG_PULL_RESULT'
  | 'EXPLOIT_REQUEST'
  | 'STATS_RELOAD'
  | 'HAND_RECORD'
  | 'TOURNAMENT_INFO'
  | 'TABLE_SEEN'
  | 'HANDS_CHANGED'
  | 'CLOUD'
  | 'CLOUD_STATUS'
  | 'CLOUD_PROGRESS';

/** The table now; the worker keeps the last one for the 🎯 exploit read. */
export interface GameStateUpdateMessage {
  type: 'GAME_STATE_UPDATE';
  gameState: GameState;
}
export interface AiAnalyzeRequestMessage {
  type: 'AI_ANALYZE_REQUEST';
  gameState: GameState;
  stats: Record<string, PlayerStats>;
}
export interface AiStreamStartMessage   { type: 'AI_STREAM_START'; label?: string; }
export interface AiStreamChunkMessage   { type: 'AI_STREAM_CHUNK'; chunk: string; }
export interface AiStreamDoneMessage    { type: 'AI_STREAM_DONE'; }
export interface AiStreamErrorMessage   { type: 'AI_STREAM_ERROR'; error: string; }
export interface SettingsUpdatedMessage { type: 'SETTINGS_UPDATED'; settings: Settings; }

/**
 * Manual backfill from the popup: read the completed hands in the table log,
 * for when the automatic per-hand pull collected nothing (page reloaded, a
 * pull that ran into a dropped socket).
 */
export interface LogPullRequestMessage {
  type: 'LOG_PULL_REQUEST';
  /** Hands to load before the modal stops being scrolled. Target, not a cap. */
  minHands: number;
}
/** Emitted while a many-hand pull walks the log endpoint. */
export interface LogPullProgressMessage {
  type: 'LOG_PULL_PROGRESS';
  done: number;
  total: number;
}
export interface LogPullResultMessage {
  type: 'LOG_PULL_RESULT';
  /** Completed hands found in the log. */
  found: number;
  /** Of those, how many were new to the stats engine. */
  ingested: number;
}

export interface ExploitRequestMessage {
  type: 'EXPLOIT_REQUEST';
  playerId: string;
  stats: Record<string, PlayerStats>;
}

/**
 * The parsed `ACTION:` line of a finished analysis, sent to the content script
 * so it can ring the matching button. Advisory only — the player still clicks.
 */
export interface AiRecommendationMessage {
  type: 'AI_RECOMMENDATION';
  kind: ActionOption['kind'];
  line: string;
}

/**
 * The player database changed the stored stats (import, delete): open tables
 * read them again instead of writing their older copy back over the change.
 */
export interface StatsReloadMessage {
  type: 'STATS_RELOAD';
}

/** A finished hand for the hand database, built by the content script, stored by the service worker. */
export interface HandRecordMessage {
  type: 'HAND_RECORD';
  record: HandRecord;
}

/** A tournament's structure, read from its lobby. */
export interface TournamentInfoMessage {
  type: 'TOURNAMENT_INFO';
  tournament: TournamentRecord;
}

/**
 * A table page opened, and the page it was opened from: a tournament lobby or
 * the table a player was moved from links it to its tournament. Answered with
 * the table's tournament, if it has one.
 */
export interface TableSeenMessage {
  type: 'TABLE_SEEN';
  gameId: string;
  referrer: string;
}

/** The hand database changed; an open database page reads it again. */
export interface HandsChangedMessage {
  type: 'HANDS_CHANGED';
}

/** A page asks the worker to sign in, out, … — answered with a CloudReply. */
export interface CloudMessage {
  type: 'CLOUD';
  op: CloudOp;
  email?: string;
  password?: string;
  /** 'backup': also when this browser never backed up to an account that has a backup. */
  force?: boolean;
  /** The crew ops' one argument: crew name, invite code or member uid. */
  arg?: string;
  /** 'crewNote': the note to save. */
  note?: CrewNoteInput;
}

/**
 * The AI review of your hands runs over a port named 'review': the page sends
 * one ReviewAsk, the worker answers with ReviewEvents; closing the port cancels.
 */
export interface ReviewAsk { system: string; user: string }
export type ReviewEvent = { chunk: string } | { status: string } | { done: true } | { error: string };

/** Who is signed in changed; sent to open pages. */
export interface CloudStatusMessage {
  type: 'CLOUD_STATUS';
  status: CloudStatus;
}

/** How far the running backup is; sent to open pages. */
export interface CloudProgressMessage {
  type: 'CLOUD_PROGRESS';
  progress: CloudProgress;
}

export type ExtMessage =
  | GameStateUpdateMessage
  | AiAnalyzeRequestMessage
  | AiStreamStartMessage
  | AiStreamChunkMessage
  | AiStreamDoneMessage
  | AiStreamErrorMessage
  | SettingsUpdatedMessage
  | LogPullRequestMessage
  | LogPullProgressMessage
  | LogPullResultMessage
  | ExploitRequestMessage
  | AiRecommendationMessage
  | StatsReloadMessage
  | HandRecordMessage
  | TournamentInfoMessage
  | TableSeenMessage
  | HandsChangedMessage
  | CloudMessage
  | CloudStatusMessage
  | CloudProgressMessage;
