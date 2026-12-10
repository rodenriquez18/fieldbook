import type { FailResult, Job, QueueClient } from './queue.js';

/** In-memory QueueClient with the same rules as the SQL functions, for unit tests. */
export class FakeQueue implements QueueClient {
  jobs: (Job & { status: string; locked_by: string | null; last_error: string | null })[] = [];
  effects = new Set<string>();

  add(type: string, overrides: Partial<Job> = {}): Job {
    const job = {
      id: `job-${this.jobs.length + 1}`,
      type,
      payload: {},
      idempotency_key: `${type}:${this.jobs.length + 1}`,
      attempts: 0,
      max_attempts: 3,
      timeout_seconds: 5,
      ...overrides,
      status: 'queued',
      locked_by: null,
      last_error: null,
    };
    this.jobs.push(job);
    return job;
  }

  async claim(worker: string, types?: readonly string[]) {
    const job = this.jobs.find(
      (j) =>
        (j.status === 'queued' || j.status === 'failed') &&
        j.attempts < j.max_attempts &&
        (!types || types.includes(j.type)),
    );
    if (!job) return null;
    Object.assign(job, { status: 'running', locked_by: worker, attempts: job.attempts + 1 });
    return { ...job };
  }

  async complete(id: string, worker: string) {
    const job = this.jobs.find(
      (j) => j.id === id && j.status === 'running' && j.locked_by === worker,
    );
    if (!job) return false;
    Object.assign(job, { status: 'succeeded', locked_by: null });
    return true;
  }

  async fail(id: string, worker: string, error: string): Promise<FailResult | null> {
    const job = this.jobs.find(
      (j) => j.id === id && j.status === 'running' && j.locked_by === worker,
    );
    if (!job) return null;
    const status: FailResult = job.attempts >= job.max_attempts ? 'dead' : 'failed';
    Object.assign(job, { status, locked_by: null, last_error: error });
    return status;
  }

  /** Simulate a crashed worker: its lease expires and the job is claimable again. */
  expireLease(id: string) {
    const job = this.jobs.find((j) => j.id === id);
    if (job) Object.assign(job, { status: 'queued', locked_by: null });
  }

  private key(id: string, effect: string) {
    return `${this.jobs.find((j) => j.id === id)?.idempotency_key}|${effect}`;
  }
  async effectDone(id: string, effect: string) {
    return this.effects.has(this.key(id, effect));
  }
  async recordEffect(id: string, effect: string) {
    const k = this.key(id, effect);
    if (this.effects.has(k)) return false;
    this.effects.add(k);
    return true;
  }
}
