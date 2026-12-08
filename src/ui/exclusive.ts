/**
 * Wraps an async job so only one run happens at a time: a call made while a run is still going
 * is ignored (it resolves straight away) rather than starting a second, overlapping run.
 *
 * Starting a match is one such job: it builds a whole island over several frames, and a second
 * start in the middle (Enter pressed twice) would free the first match's physics under it.
 */
export function exclusive<Args extends unknown[]>(job: (...args: Args) => Promise<void>): (...args: Args) => Promise<void> {
  let running = false;
  return async (...args: Args): Promise<void> => {
    if (running) return;
    running = true;
    try {
      await job(...args);
    } finally {
      running = false;
    }
  };
}
