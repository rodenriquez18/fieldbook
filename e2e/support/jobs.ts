import { aiReviewHandler } from '../../apps/worker/src/jobs/ai-review';
import { evidenceHandler } from '../../apps/worker/src/jobs/evidence';
import { releaseRebuildHandler } from '../../apps/worker/src/jobs/release-v2';
import { releaseHandler } from '../../apps/worker/src/jobs/release';
import { supabaseQueue } from '../../apps/worker/src/queue';
import { runOnce } from '../../apps/worker/src/runner';
import { admin } from './auth';

/**
 * Run the worker's real job handlers in the test process until the queue is empty (the deployed
 * worker does the same in its loop). Other tests' jobs may be processed too; that is harmless.
 */
export async function drainJobs(max = 50): Promise<void> {
  const db = admin();
  const queue = supabaseQueue(db);
  // No Claude key in tests: the review job records that no AI review ran (QA-012).
  const handlers = {
    'evidence.process': evidenceHandler(db),
    'evidence.ai_review': aiReviewHandler(db, {}),
    'release.build': releaseHandler(db),
    'release.rebuild': releaseRebuildHandler(db),
  };
  for (let i = 0; i < max; i++) {
    const outcome = await runOnce(queue, handlers, `e2e-${process.pid}`);
    if (outcome.kind === 'idle') return;
    // A failed attempt is retried later by the queue (callers poll for the result they need).
    if (outcome.kind === 'failed' || outcome.kind === 'dead')
      console.warn(`job ${outcome.job.type}: ${outcome.error}`);
  }
}
