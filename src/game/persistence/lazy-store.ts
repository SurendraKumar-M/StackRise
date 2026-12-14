import type { GameSessionStore } from './session-store';

/**
 * Lazily opens the session store exactly once on success, dedupes concurrent
 * callers onto one in-flight attempt, and — critically — clears the
 * in-flight promise on failure so a later `ensure()` retries opening and
 * initializing storage instead of being stuck without a store forever.
 * Returns null when the attempt fails; the caller decides how to surface it.
 */
export class LazyStoreLoader {
  private store: GameSessionStore | null = null;
  private inFlight: Promise<GameSessionStore | null> | null = null;

  constructor(private readonly openStore: () => Promise<GameSessionStore>) {}

  get current(): GameSessionStore | null {
    return this.store;
  }

  ensure(): Promise<GameSessionStore | null> {
    if (this.store !== null) {
      return Promise.resolve(this.store);
    }
    if (this.inFlight === null) {
      this.inFlight = this.openStore()
        .then(
          (store) => {
            this.store = store;
            return store;
          },
          () => null
        )
        .finally(() => {
          this.inFlight = null;
        });
    }
    return this.inFlight;
  }
}
