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
import { PlayerStats, creditProgress, loadPlayerStats } from './stats-repository';

export type SnapshotRecovery = 'none' | 'corrupt-snapshot' | 'unsupported-snapshot';

export interface LoadInitialResult {
  readonly snapshot: PersistedGameSnapshotV1 | null;
  readonly stats: PlayerStats;
  readonly accountedLines: number;
  readonly recovery: SnapshotRecovery;
}

/**
 * Owns all writes to the game session and player stats. Every mutation runs
 * through one serialized queue and a single SQLite transaction per operation,
 * so concurrent autosaves can never overwrite newer snapshots and lifetime
 * lines are credited exactly once (the session row's `accounted_lines` and
 * the stats update commit or roll back together).
 */
export class GameSessionStore {
  onSaveError: ((error: unknown) => void) | null = null;
  onSaveSuccess: (() => void) | null = null;

  private readonly queue = new AutosaveQueue();
  private accountedLines = 0;
  private hasSession = false;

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

  async loadInitial(): Promise<LoadInitialResult> {
    const stats = await loadPlayerStats(this.db);
    const record = await loadGameSession(this.db);
    if (record === null) {
      this.hasSession = false;
      this.accountedLines = 0;
      return { snapshot: null, stats, accountedLines: 0, recovery: 'none' };
    }

    const parsed = parseGameSnapshot(record.snapshotJson);
    // A gameover snapshot is never a resumable session (finalizing a game
    // deletes its session); treat it like any other unusable snapshot.
    if (!parsed.ok || parsed.snapshot.gameState.status === 'gameover') {
      await clearGameSession(this.db);
      this.hasSession = false;
      this.accountedLines = 0;
      const recovery: SnapshotRecovery =
        parsed.ok || parsed.reason === 'unsupported-version'
          ? 'unsupported-snapshot'
          : 'corrupt-snapshot';
      return { snapshot: null, stats, accountedLines: 0, recovery };
    }

    // The row metadata must agree with the snapshot it describes: the row
    // version must match the parsed snapshot version, and accounted_lines
    // must be a safe nonnegative integer no greater than the snapshot's
    // total lines. Anything else is an inconsistent session — quarantine
    // it like a corrupt snapshot (statistics are preserved) rather than
    // restoring with accounting that could double-count or lose lines.
    const metadataValid =
      record.snapshotVersion === parsed.snapshot.snapshotVersion &&
      Number.isSafeInteger(record.accountedLines) &&
      record.accountedLines >= 0 &&
      record.accountedLines <= parsed.snapshot.gameState.totalLines;
    if (!metadataValid) {
      await clearGameSession(this.db);
      this.hasSession = false;
      this.accountedLines = 0;
      return { snapshot: null, stats, accountedLines: 0, recovery: 'corrupt-snapshot' };
    }

    this.hasSession = true;
    this.accountedLines = record.accountedLines;
    return {
      snapshot: parsed.snapshot,
      stats,
      accountedLines: record.accountedLines,
      recovery: 'none',
    };
  }

  /** Schedules a coalescing autosave; returns immediately. */
  scheduleSave(gameState: GameState): void {
    this.queue.scheduleSave(() => this.saveProgress(gameState));
  }

  /**
   * Starts a genuinely new game, crediting any replaced session first.
   * `gamesToCount` is how many genuinely started games this resolves (more
   * than one when earlier starts were superseded before storage recovered);
   * the replaced session's lines credit against the transactionally read
   * persisted accounting, never a stale per-instance cache.
   */
  startNewGame(
    newGameState: GameState,
    previousGameState: GameState | null,
    gamesToCount = 1
  ): Promise<void> {
    return this.queue.runExclusive(async () => {
      const now = this.now();
      await this.db.withExclusiveTransactionAsync(async (txn) => {
        if (previousGameState !== null) {
          const baseAccounted = await this.readAccountedLines(txn);
          await creditProgress(txn, {
            score: previousGameState.score,
            level: previousGameState.level,
            linesDelta: previousGameState.totalLines - baseAccounted,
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
        // The new game's own lines have not been credited yet — accounting
        // starts at 0 even when this start resolves a game that was played
        // (and possibly finished) while storage was unavailable. Crediting
        // happens through save/finalize deltas from here on.
        await saveGameSession(txn, {
          snapshotVersion: SNAPSHOT_VERSION,
          snapshotJson: serializeGameSnapshot(newGameState, now),
          accountedLines: 0,
          savedAt: now,
        });
      });
      this.accountedLines = 0;
      this.hasSession = true;
      this.onSaveSuccess?.();
    });
  }

  /**
   * Credits final progress and removes the unfinished session atomically.
   * Idempotent and supersede-safe: with no session row (already finalized)
   * or a row belonging to a different session epoch (different RNG seed —
   * a newer game already replaced this one and credited it as "previous"),
   * this is a no-op rather than a second credit.
   */
  finalizeGameOver(gameState: GameState): Promise<void> {
    return this.queue.runExclusive(async () => {
      const now = this.now();
      await this.db.withExclusiveTransactionAsync(async (txn) => {
        const row = await loadGameSession(txn);
        if (row === null) {
          this.hasSession = false;
          this.accountedLines = gameState.totalLines;
          return;
        }
        const parsedRow = parseGameSnapshot(row.snapshotJson);
        if (!parsedRow.ok || parsedRow.snapshot.gameState.rngSeed !== gameState.rngSeed) {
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
      this.hasSession = false;
      this.accountedLines = gameState.totalLines;
      this.onSaveSuccess?.();
    });
  }

  flush(): Promise<void> {
    return this.queue.flush();
  }

  private async saveProgress(gameState: GameState): Promise<void> {
    const now = this.now();
    const snapshotJson = serializeGameSnapshot(gameState, now);
    await this.db.withExclusiveTransactionAsync(async (txn) => {
      // Authoritative accounting comes from the persisted row read inside
      // this transaction — never from this instance's cache — so two store
      // instances sharing one database cannot credit the same lines twice.
      // If this store knows a session existed but the row is gone, another
      // writer finalized/superseded it: fail the save (rolled back) rather
      // than resurrecting a stale session or re-crediting its lines.
      const existingRow = await loadGameSession(txn);
      if (existingRow === null && this.hasSession) {
        throw new Error('Game session no longer exists; refusing to resurrect it.');
      }
      if (existingRow !== null) {
        const parsedRow = parseGameSnapshot(existingRow.snapshotJson);
        if (
          parsedRow.ok &&
          (parsedRow.snapshot.gameState.rngSeed !== gameState.rngSeed ||
            parsedRow.snapshot.gameState.totalLines > gameState.totalLines)
        ) {
          // A newer (or different-epoch) snapshot is already persisted;
          // writing this older state would regress accounting.
          throw new Error('Stale save refused: a newer session snapshot already exists.');
        }
      }
      const baseAccounted =
        existingRow === null
          ? this.accountedLines
          : this.validatedAccountedLines(existingRow.accountedLines);
      await creditProgress(txn, {
        score: gameState.score,
        level: gameState.level,
        linesDelta: gameState.totalLines - baseAccounted,
        now,
      });
      await saveGameSession(txn, {
        snapshotVersion: SNAPSHOT_VERSION,
        snapshotJson,
        accountedLines: gameState.totalLines,
        savedAt: now,
      });
    });
    // Only advance the cached accounting after the transaction committed,
    // so a failed save retries the same delta instead of losing or
    // double-counting it.
    this.hasSession = true;
    this.accountedLines = gameState.totalLines;
    this.onSaveSuccess?.();
  }

  /**
   * Reads the authoritative accounted-lines value from inside the current
   * transaction. Falls back to this instance's cache only when no session
   * row exists yet (the new-game recovery path, where the previous game
   * was played before any row could be written).
   */
  private async readAccountedLines(txn: SqlDatabase): Promise<number> {
    const row = await loadGameSession(txn);
    if (row === null) {
      return this.accountedLines;
    }
    return this.validatedAccountedLines(row.accountedLines);
  }

  private validatedAccountedLines(accountedLines: number): number {
    if (!Number.isSafeInteger(accountedLines) || accountedLines < 0) {
      throw new Error('Persisted accounted_lines is invalid; refusing to credit lines unsafely.');
    }
    return accountedLines;
  }
}
