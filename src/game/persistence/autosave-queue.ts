/**
 * Serializes persistence work through a single promise chain so operations
 * always run in submission order. Snapshot saves additionally coalesce: only
 * the newest scheduled save runs; superseded saves become no-ops. A failing
 * task never poisons the chain — later work still runs, and the error is
 * reported through `onError` / `lastError` instead of rejecting `flush()`.
 */
export class AutosaveQueue {
  onError: ((error: unknown) => void) | null = null;
  lastError: unknown = null;

  private chain: Promise<void> = Promise.resolve();
  private latestSaveSequence = 0;

  runExclusive<T>(task: () => Promise<T>): Promise<T> {
    const result = this.chain.then(task);
    this.chain = result.then(
      () => undefined,
      () => undefined
    );
    return result;
  }

  scheduleSave(task: () => Promise<void>): void {
    const sequence = ++this.latestSaveSequence;
    void this.runExclusive(async () => {
      if (sequence < this.latestSaveSequence) {
        // A newer snapshot was scheduled while this one waited; skip it so a
        // stale save can never overwrite a newer one.
        return;
      }
      await task();
    }).catch((error: unknown) => {
      this.lastError = error;
      this.onError?.(error);
    });
  }

  async flush(): Promise<void> {
    // Await the current tail; tasks scheduled while awaiting extend the tail,
    // so loop until the chain stops growing.
    let tail: Promise<void>;
    do {
      tail = this.chain;
      await tail;
    } while (tail !== this.chain);
  }
}
