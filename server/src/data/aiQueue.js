/**
 * Lets one AI request run at a time, for everyone together; the others wait in order. A local model gets
 * slow or fails when several run at once. Background work waits until no person does.
 */
export function createAiQueue() {
  const waiting = [];
  let current = null;

  function next() {
    if (current || !waiting.length) return;
    const first = waiting.findIndex((job) => !job.background);
    [current] = waiting.splice(Math.max(first, 0), 1);
    current.start();
  }

  return {
    /** Runs work() when it is its turn. signal: aborting it leaves the queue; work has to stop itself once it runs. */
    run(work, { signal, background = false } = {}) {
      return new Promise((resolve, reject) => {
        if (signal?.aborted) { reject(signal.reason); return; }
        const leave = () => {
          waiting.splice(waiting.indexOf(job), 1);
          reject(signal.reason);
        };
        const job = {
          signal,
          background,
          async start() {
            signal?.removeEventListener('abort', leave);
            try {
              resolve(await work());
            } catch (err) {
              reject(err);
            } finally {
              current = null;
              next();
            }
          },
        };
        signal?.addEventListener('abort', leave, { once: true });
        waiting.push(job);
        next();
      });
    },

    /** How many requests of people come before the one with this signal, or null when it is not waiting. */
    ahead(signal) {
      const people = waiting.filter((job) => !job.background);
      const place = people.findIndex((job) => job.signal === signal);
      return place < 0 ? null : place + (current && !current.background ? 1 : 0);
    },
  };
}
