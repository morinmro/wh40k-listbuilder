/// <reference lib="webworker" />
/** Runs list-vs-list simulations off the main thread, posting results in batches. */
import { runJob, type MatchCell, type MatchJob } from './matchup.ts';

self.onmessage = (e: MessageEvent<{ jobs: MatchJob[] }>) => {
  const { jobs } = e.data;
  let batch: MatchCell[] = [];
  let last = performance.now();
  for (const job of jobs) {
    batch.push(runJob(job));
    if (performance.now() - last > 100) {
      self.postMessage({ cells: batch, done: false });
      batch = [];
      last = performance.now();
    }
  }
  self.postMessage({ cells: batch, done: true });
};
