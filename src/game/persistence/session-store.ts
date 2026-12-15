import type { GameState } from '@/game/engine';

import { AutosaveQueue } from './autosave-queue';
import type { SqlDatabase } from './database';
import {
  PersistedGameSnapshotV1,
  SNAPSHOT_VERSION,
  parseGameSnapshot,
  serializeGameSnapshot,
} from './game-snapshot';
import { clearGameSession, loadGameSession, saveGameSession } from './game-repository';
import { createSessionId } from './session-id';
import { PlayerStats, creditProgress, loadPlayerStats } from './stats-repository';

export type SnapshotRecovery = 'none' | 'corrupt-snapshot' | 'unsupported-snapshot';

export const MAX_SESSION_REVISION = Number.MAX_SAFE_INTEGER;

export interface PendingAggregate {
  readonly gamesCount: number;
  readonly highScore: number;
  readonly bestLevel: number;
  readonly totalLines: number;
}

export const EMPTY_PENDING_AGGREGATE: PendingAggregate = {
  gamesCount: 0,
  highScore: 0,
  bestLevel: 0,
  totalLines: 0,
};

export interface SupersededPersistedSession {
  readonly sessionId: string;
  readonly score: number;
  readonly level: number;
  readonly totalLines: number;
}

export interface StartNewGameOptions {
  readonly sessionId?: string;
  readonly expectedPreviousSessionId?: string | null;
  readonly supersededPersisted?: SupersededPersistedSession | null;
  readonly unpersistedAggregate?: PendingAggregate | null;
}

export interface SaveProgressOptions {
  readonly sessionId?: string;
  readonly revision?: number;
}

export interface FinalizeGameOverOptions {
  readonly sessionId?: string;
}

export interface LoadInitialResult {
  readonly snapshot: PersistedGameSnapshotV1 | null;
  readonly stats: PlayerStats;
  readonly accountedLines: number;
  readonly sessionId: string | null;
  readonly revision: number;
  readonly recovery: SnapshotRecovery;
  readonly quarantinedDeleted: boolean;
}

/**
 * Owns all writes to the game session and player stats. Every mutation runs
 * through one serialized queue and a single exclusive SQLite transaction per
 * operation. Sessions carry a unique persisted `sessionId` (independent of
 * RNG seed) and a per-session monotonic `revision`, preventing stale saves,
 * equal-line regressions, or stale finalizations from corrupting newer data.
 */
export class GameSessionStore {
  onSaveError: ((error: unknown) => void) | null = null;
  onSaveSuccess: (() => void) | null = null;

  private readonly queue = new AutosaveQueue();
  private accountedLines = 0;
  private hasSession = false;
  private activeSessionId: string | null = null;
  private revision = 0;

  constructor(
    private readonly db: SqlDatabase,
    private readonly now: () => number = () => Date.now()
  ) {
    this.queue.onError = (error) => {
      this.onSaveError?.(error);
    };
  }

  getAccountedLines(): number {
    return this.accountedLines;
  }

  getActiveSessionId(): string | null {
    return this.activeSessionId;
  }

  getRevision(): number {
    return this.revision;
  }

  async loadInitial(): Promise<LoadInitialResult> {
    const stats = await loadPlayerStats(this.db);
    const record = await loadGameSession(this.db);
    if (record === null) {
      this.resetLocalSession(0);
      return {
        snapshot: null,
        stats,
        accountedLines: 0,
        sessionId: null,
        revision: 0,
        recovery: 'none',
        quarantinedDeleted: false,
      };
    }

    const observedSessionId = record.sessionId;
    const observedRevision = record.revision;

    const parsed = parseGameSnapshot(record.snapshotJson);
    // A gameover snapshot is never a resumable session (finalizing a game
    // deletes its session); treat it like any other unusable snapshot.
    if (!parsed.ok || parsed.snapshot.gameState.status === 'gameover') {
      const quarantinedDeleted = await this.clearInvalidSessionIfMatching(
        observedSessionId,
        observedRevision
      );
      this.resetLocalSession(0);
      const recovery: SnapshotRecovery =
        parsed.ok || parsed.reason === 'unsupported-version'
          ? 'unsupported-snapshot'
          : 'corrupt-snapshot';
      return {
        snapshot: null,
        stats,
        accountedLines: 0,
        sessionId: null,
        revision: 0,
        recovery,
        quarantinedDeleted,
      };
    }

    const metadataValid =
      typeof observedSessionId === 'string' &&
      observedSessionId.trim().length > 0 &&
      Number.isSafeInteger(observedRevision) &&
      observedRevision >= 1 &&
      observedRevision <= MAX_SESSION_REVISION &&
      record.snapshotVersion === parsed.snapshot.snapshotVersion &&
      Number.isSafeInteger(record.accountedLines) &&
      record.accountedLines >= 0 &&
      record.accountedLines <= parsed.snapshot.gameState.totalLines;
    if (!metadataValid) {
      const quarantinedDeleted = await this.clearInvalidSessionIfMatching(
        observedSessionId,
        observedRevision
      );
      this.resetLocalSession(0);
      return {
        snapshot: null,
        stats,
        accountedLines: 0,
        sessionId: null,
        revision: 0,
        recovery: 'corrupt-snapshot',
        quarantinedDeleted,
      };
    }

    this.hasSession = true;
    this.activeSessionId = observedSessionId;
    this.revision = observedRevision;
    this.accountedLines = record.accountedLines;
    return {
      snapshot: parsed.snapshot,
      stats,
      accountedLines: record.accountedLines,
      sessionId: observedSessionId,
      revision: observedRevision,
      recovery: 'none',
      quarantinedDeleted: false,
    };
  }

  /** Schedules a coalescing autosave; returns immediately. */
  scheduleSave(gameState: GameState, options?: SaveProgressOptions): void {
    this.queue.scheduleSave(() => this.saveProgress(gameState, options));
  }

  /** Runs an immediate, non-coalesced save inside the serialized queue. */
  saveSnapshot(gameState: GameState, options?: SaveProgressOptions): Promise<void> {
    return this.queue.runExclusive(() => this.saveProgress(gameState, options));
  }

  /**
   * Starts a genuinely new game, crediting any superseded persisted session
   * and any offline-superseded aggregate in one exclusive transaction.
   * Assigns a new unique `sessionId` and initializes `revision = 1`.
   */
  startNewGame(
    newGameState: GameState,
    previousGameState: GameState | null,
    gamesToCount = 1,
    options?: StartNewGameOptions
  ): Promise<string> {
    const newSessionId = options?.sessionId ?? createSessionId();
    const initialRevision = 1;
    return this.queue.runExclusive(async () => {
      const now = this.now();
      const snapshotJson = serializeGameSnapshot(newGameState, now);
      await this.db.withExclusiveTransactionAsync(async (txn) => {
        const existingRow = await loadGameSession(txn);

        const expectedPrevId =
          options?.expectedPreviousSessionId !== undefined
            ? options.expectedPreviousSessionId
            : this.hasSession
              ? this.activeSessionId
              : null;

        if (existingRow !== null) {
          if (expectedPrevId === null) {
            throw new Error(
              'Stale session replacement refused: an unexpected session already exists.'
            );
          }
          if (existingRow.sessionId !== expectedPrevId) {
            throw new Error('Stale session replacement refused: a newer session already exists.');
          }
        }

        if (options?.supersededPersisted) {
          const superseded = options.supersededPersisted;
          if (existingRow !== null && existingRow.sessionId === superseded.sessionId) {
            const baseAccounted = this.validatedAccountedLines(existingRow.accountedLines);
            await creditProgress(txn, {
              score: superseded.score,
              level: superseded.level,
              linesDelta: superseded.totalLines - baseAccounted,
              now,
            });
          }
        } else if (previousGameState !== null) {
          if (this.hasSession && this.activeSessionId !== null) {
            if (existingRow !== null && existingRow.sessionId === this.activeSessionId) {
              const baseAccounted = this.validatedAccountedLines(existingRow.accountedLines);
              await creditProgress(txn, {
                score: previousGameState.score,
                level: previousGameState.level,
                linesDelta: previousGameState.totalLines - baseAccounted,
                now,
              });
            }
            // If existingRow === null while this.hasSession is true, the
            // previous session was already finalized; do not double-credit.
          } else {
            const baseAccounted =
              existingRow === null
                ? this.accountedLines
                : this.validatedAccountedLines(existingRow.accountedLines);
            await creditProgress(txn, {
              score: previousGameState.score,
              level: previousGameState.level,
              linesDelta: previousGameState.totalLines - baseAccounted,
              now,
            });
          }
        }

        const agg = options?.unpersistedAggregate;
        if (
          agg &&
          (agg.gamesCount > 0 || agg.totalLines > 0 || agg.highScore > 0 || agg.bestLevel > 0)
        ) {
          await creditProgress(txn, {
            score: agg.highScore,
            level: agg.bestLevel,
            linesDelta: agg.totalLines,
            gamesToCount: agg.gamesCount,
            now,
          });
        }

        await creditProgress(txn, {
          score: newGameState.score,
          level: newGameState.level,
          linesDelta: 0,
          now,
          gamesToCount,
        });

        await saveGameSession(txn, {
          sessionId: newSessionId,
          revision: initialRevision,
          snapshotVersion: SNAPSHOT_VERSION,
          snapshotJson,
          accountedLines: 0,
          savedAt: now,
        });
      });
      this.activeSessionId = newSessionId;
      this.revision = initialRevision;
      this.accountedLines = 0;
      this.hasSession = true;
      this.onSaveSuccess?.();
      return newSessionId;
    });
  }

  /**
   * Credits final progress and removes the unfinished session atomically.
   * Idempotent and supersede-safe: with no session row (already finalized)
   * or a row belonging to a different `sessionId` (superseded by a newer
   * game, even with an identical RNG seed), this is a no-op.
   */
  finalizeGameOver(gameState: GameState, options?: FinalizeGameOverOptions): Promise<void> {
    const targetSessionId = options?.sessionId ?? this.activeSessionId;
    return this.queue.runExclusive(async () => {
      const now = this.now();
      await this.db.withExclusiveTransactionAsync(async (txn) => {
        const row = await loadGameSession(txn);
        if (row === null) {
          if (this.activeSessionId === targetSessionId) {
            this.resetLocalSession(gameState.totalLines);
          }
          return;
        }
        if (targetSessionId === null || row.sessionId !== targetSessionId) {
          return;
        }
        const baseAccounted = this.validatedAccountedLines(row.accountedLines);
        await creditProgress(txn, {
          score: gameState.score,
          level: gameState.level,
          linesDelta: gameState.totalLines - baseAccounted,
          now,
        });
        await clearGameSession(txn);
      });
      if (this.activeSessionId === targetSessionId) {
        this.resetLocalSession(gameState.totalLines);
      }
      this.onSaveSuccess?.();
    });
  }

  flush(): Promise<void> {
    return this.queue.flush();
  }

  private async saveProgress(gameState: GameState, options?: SaveProgressOptions): Promise<void> {
    const now = this.now();
    const targetSessionId = options?.sessionId ?? this.activeSessionId;
    if (targetSessionId === null || targetSessionId.trim().length === 0) {
      throw new Error('Cannot save progress without an active session identity.');
    }
    const nextRevision = options?.revision ?? this.revision + 1;
    if (
      !Number.isSafeInteger(nextRevision) ||
      nextRevision <= 0 ||
      nextRevision > MAX_SESSION_REVISION
    ) {
      throw new Error('Session revision exhausted; refusing unsafe save.');
    }

    const snapshotJson = serializeGameSnapshot(gameState, now);
    await this.db.withExclusiveTransactionAsync(async (txn) => {
      const existingRow = await loadGameSession(txn);
      if (existingRow === null) {
        throw new Error('Game session no longer exists; refusing to resurrect it.');
      }
      if (existingRow.sessionId !== targetSessionId) {
        throw new Error('Stale save refused: a newer session already exists.');
      }
      if (!Number.isSafeInteger(existingRow.revision) || existingRow.revision < 1) {
        throw new Error('Persisted session revision is invalid.');
      }
      if (nextRevision <= existingRow.revision) {
        throw new Error('Stale save refused: persisted session has an equal or newer revision.');
      }
      const baseAccounted = this.validatedAccountedLines(existingRow.accountedLines);
      if (gameState.totalLines < baseAccounted) {
        throw new Error('Stale save refused: totalLines regressed below accounted_lines.');
      }
      await creditProgress(txn, {
        score: gameState.score,
        level: gameState.level,
        linesDelta: gameState.totalLines - baseAccounted,
        now,
      });
      await saveGameSession(txn, {
        sessionId: targetSessionId,
        revision: nextRevision,
        snapshotVersion: SNAPSHOT_VERSION,
        snapshotJson,
        accountedLines: gameState.totalLines,
        savedAt: now,
      });
    });

    if (this.activeSessionId === targetSessionId) {
      this.hasSession = true;
      if (nextRevision > this.revision) {
        this.revision = nextRevision;
      }
      this.accountedLines = gameState.totalLines;
    }
    this.onSaveSuccess?.();
  }

  private async clearInvalidSessionIfMatching(
    observedSessionId: string,
    observedRevision: number
  ): Promise<boolean> {
    let deleted = false;
    await this.db.withExclusiveTransactionAsync(async (txn) => {
      const currentRow = await loadGameSession(txn);
      if (
        currentRow !== null &&
        Object.is(currentRow.sessionId, observedSessionId) &&
        Object.is(currentRow.revision, observedRevision)
      ) {
        await clearGameSession(txn);
        deleted = true;
      }
    });
    return deleted;
  }

  private resetLocalSession(accountedLines: number): void {
    this.hasSession = false;
    this.activeSessionId = null;
    this.revision = 0;
    this.accountedLines = accountedLines;
  }

  private validatedAccountedLines(accountedLines: number): number {
    if (!Number.isSafeInteger(accountedLines) || accountedLines < 0) {
      throw new Error('Persisted accounted_lines is invalid; refusing to credit lines unsafely.');
    }
    return accountedLines;
  }
}
