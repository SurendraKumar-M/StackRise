let sessionSequence = 0;

/**
 * Generates a unique session identifier independent of the 32-bit RNG seed.
 * Uses `crypto.randomUUID()` when available, falling back to a monotonic
 * counter + timestamp + random suffix so consecutive calls in the same
 * millisecond never collide.
 */
export function createSessionId(): string {
  sessionSequence += 1;
  const randomUuid = globalThis.crypto?.randomUUID?.();
  if (typeof randomUuid === 'string' && randomUuid.length > 0) {
    return randomUuid;
  }
  const timePart = Date.now().toString(36);
  const seqPart = sessionSequence.toString(36);
  const randPart = Math.floor(Math.random() * 0xffffffff)
    .toString(36)
    .padStart(6, '0');
  return `sr-${timePart}-${seqPart}-${randPart}`;
}
