'use client';

import { recordRunStep } from './actions';

/**
 * Steps saved on this device and not yet received (ADR 0009; spec: Saved on the device vs received).
 * A step is stored here before anything is sent, then sent; a lost connection leaves it on the
 * device and it is sent again when the phone is back online. The request id makes a resend return
 * the same record. The device's clock is read when the step is actually sent, so the server measures
 * the gap between the two clocks at that moment, and the step's own times stay as the phone read them.
 * One database per user, like the check-in outbox (QA-043).
 */
export interface QueuedStep {
  readonly requestId: string;
  readonly runId: string;
  readonly stepId: string;
  readonly startedAt: string | null;
  readonly endedAt: string | null;
  readonly values: Record<
    string,
    { value: unknown; unit?: string; note?: string; equipment_id?: string }
  >;
  readonly note: string;
  readonly evidence: readonly string[];
  readonly savedAt: string;
  /** Set when the server refused it (not a lost connection): shown, kept until resolved. */
  lastError?: string;
}

const STORE = 'steps';

function open(userId: string): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(`fieldbook-steps-${userId}`, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE, { keyPath: 'requestId' });
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error('step queue unavailable'));
  });
}

async function tx<T>(
  userId: string,
  mode: IDBTransactionMode,
  fn: (s: IDBObjectStore) => IDBRequest<T>,
): Promise<T> {
  const db = await open(userId);
  return new Promise<T>((resolve, reject) => {
    const req = fn(db.transaction(STORE, mode).objectStore(STORE));
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error('step queue error'));
  }).finally(() => db.close());
}

function changed<T>(p: Promise<T>): Promise<T> {
  return p.then((v) => {
    if (typeof window !== 'undefined') window.dispatchEvent(new Event('fieldbook-outbox'));
    return v;
  });
}

export const stepQueue = {
  put: (userId: string, s: QueuedStep) => changed(tx(userId, 'readwrite', (st) => st.put(s))),
  remove: (userId: string, requestId: string) =>
    changed(tx(userId, 'readwrite', (st) => st.delete(requestId))),
  all: (userId: string) =>
    tx<QueuedStep[]>(userId, 'readonly', (st) => st.getAll() as IDBRequest<QueuedStep[]>),
};

export type StepSendResult =
  { ok: true } | { ok: false; offline: true } | { ok: false; offline: false; message: string };

// Steps being sent right now from this page, so the background sender and the step's own save
// never send the same step twice at once.
const inFlight = new Set<string>();

/** Send one queued step now; it leaves the queue only once the server has it. */
export async function sendStep(userId: string, s: QueuedStep): Promise<StepSendResult> {
  if (inFlight.has(s.requestId)) return { ok: false, offline: true };
  inFlight.add(s.requestId);
  try {
    return await sendOnce(userId, s);
  } finally {
    inFlight.delete(s.requestId);
  }
}

async function sendOnce(userId: string, s: QueuedStep): Promise<StepSendResult> {
  let r: Awaited<ReturnType<typeof recordRunStep>>;
  try {
    r = await recordRunStep({
      runId: s.runId,
      stepId: s.stepId,
      requestId: s.requestId,
      startedAt: s.startedAt,
      endedAt: s.endedAt,
      deviceNow: new Date().toISOString(),
      values: s.values,
      note: s.note,
      evidence: [...s.evidence],
    });
  } catch {
    // The request never reached the server: keep it for the next try.
    return { ok: false, offline: true };
  }
  if (r.ok) {
    await stepQueue.remove(userId, s.requestId);
    return { ok: true };
  }
  await stepQueue.put(userId, { ...s, lastError: r.message });
  return { ok: false, offline: false, message: r.message };
}

/** Send every queued step of this user; returns how many were received. */
export async function flushSteps(userId: string): Promise<number> {
  if (typeof indexedDB === 'undefined') return 0;
  const queued = await stepQueue.all(userId).catch(() => []);
  let sent = 0;
  for (const s of queued.sort((a, b) => a.savedAt.localeCompare(b.savedAt))) {
    if (s.lastError) continue;
    const r = await sendStep(userId, s);
    if (r.ok) sent += 1;
    else if (r.offline) break;
  }
  return sent;
}
