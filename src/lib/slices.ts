/**
 * Runs heavy per-item work (decrypting, parsing) in small time slices, so the
 * UI thread never blocks for long: at most `budgetMs` of work, then a pause
 * for touches and rendering, then the next slice.
 */
export function sliceQueue<T>(work: (item: T) => void, budgetMs = 6) {
  const queue: T[] = [];
  let scheduled = false;
  let stopped = false;

  const run = () => {
    scheduled = false;
    if (stopped) return;
    const start = Date.now();
    while (queue.length && Date.now() - start < budgetMs) {
      try {
        work(queue.shift() as T);
      } catch {
        /* one bad item must not stop the rest */
      }
    }
    if (queue.length) schedule();
  };
  const schedule = () => {
    if (scheduled || stopped) return;
    scheduled = true;
    setTimeout(run, 16);
  };

  return {
    push(item: T) {
      queue.push(item);
      schedule();
    },
    stop() {
      stopped = true;
      queue.length = 0;
    },
  };
}

/**
 * Like sliceQueue, for work that waits on something else (e.g. a remote
 * signer decrypting): one item at a time, in order, until stopped.
 */
export function asyncQueue<T>(work: (item: T) => Promise<void>) {
  const queue: T[] = [];
  let running = false;
  let stopped = false;

  const run = async () => {
    if (running) return;
    running = true;
    while (queue.length && !stopped) {
      try {
        await work(queue.shift() as T);
      } catch {
        /* one bad item must not stop the rest */
      }
    }
    running = false;
  };

  return {
    push(item: T) {
      if (stopped) return;
      queue.push(item);
      run();
    },
    stop() {
      stopped = true;
      queue.length = 0;
    },
  };
}
