'use client';

import {
  confirmEvidence,
  recordEvidenceLocation,
  recordUnscheduledObservation,
  startEvidenceUpload,
  submitObservation,
} from './actions';
import { fromStored, toStored, type StoredItem } from './outbox-codec';
import { resumableUpload, TUS_CHUNK } from './tus';

/**
 * The on-device outbox (spec: Operator experience > Saved on the device vs received by Datafield).
 * A submission is stored in IndexedDB, in a database named for the signed-in user, before anything
 * is sent; it leaves the outbox only once the server has confirmed every value and the photo. A lost
 * connection leaves it "Saved on this device", and it is retried. Each step is idempotent (request
 * ids), so a retry never creates duplicates.
 */
export interface OutboxPhoto {
  readonly requestId: string;
  readonly blob: Blob;
  readonly mimeType: 'image/jpeg' | 'image/png' | 'image/webp' | 'image/heic' | 'image/heif';
  readonly sha256: string;
  readonly width: number | null;
  readonly height: number | null;
  readonly captureMethod: 'in_app' | 'file_picker';
  readonly quality: Record<string, number | string>;
  readonly overrideReason: string | null;
  readonly capturedAt: string;
  readonly captureSessionId: string;
  readonly device: string;
  /** Where it was taken, only when the program requires it and the company consented. */
  readonly location?: { latitude: number; longitude: number; accuracy: number | null } | null;
}

/** A recorded clip (spec: in-app video, at most 60 s and 720p), sent before the observation. */
export interface OutboxVideo {
  readonly requestId: string;
  readonly blob: Blob;
  readonly mimeType: 'video/mp4' | 'video/webm' | 'video/quicktime';
  readonly sha256: string;
  readonly width: number | null;
  readonly height: number | null;
  readonly durationS: number;
  readonly capturedAt: string;
  readonly captureSessionId: string;
  readonly device: string;
}

export interface OutboxItem {
  readonly id: string; // the observation submission's request id
  /** The scheduled observation, or null for an unscheduled check of the sample (QA-034). */
  readonly observationId: string | null;
  readonly runId: string;
  readonly sampleId: string;
  readonly scanMethod: 'camera' | 'typed';
  readonly values: Record<string, { value: unknown; unit?: string; note?: string }>;
  readonly note: string;
  readonly photo: OutboxPhoto | null;
  /** The observation's video, where the design requires one. */
  readonly video?: OutboxVideo | null;
  videoEvidenceId?: string;
  videoUploaded?: boolean;
  /** A resumable upload in progress (its server URL), so a retry continues it. */
  videoUploadUrl?: string;
  photoUploadUrl?: string;
  videoConfirmed?: boolean;
  /** When it was saved on this device (for the unsent-work report). */
  readonly savedAt?: string;
  evidenceId?: string;
  uploaded?: boolean;
  evidenceConfirmed?: boolean;
  lastError?: string;
}

const STORE = 'items';

function open(userId: string): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(`fieldbook-outbox-${userId}`, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE, { keyPath: 'id' });
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error('outbox unavailable'));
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
    req.onerror = () => reject(req.error ?? new Error('outbox error'));
  }).finally(() => db.close());
}

/** Tell on-screen counters (the unsent-work banner) that the outbox changed. */
function changed<T>(p: Promise<T>): Promise<T> {
  return p.then((v) => {
    if (typeof window !== 'undefined') window.dispatchEvent(new Event('fieldbook-outbox'));
    return v;
  });
}

export const outbox = {
  put: async (userId: string, item: OutboxItem) => {
    const stored = await toStored(item);
    return changed(tx(userId, 'readwrite', (s) => s.put(stored)));
  },
  remove: (userId: string, id: string) => changed(tx(userId, 'readwrite', (s) => s.delete(id))),
  all: async (userId: string) =>
    (await tx<StoredItem[]>(userId, 'readonly', (s) => s.getAll() as IDBRequest<StoredItem[]>)).map(
      fromStored,
    ),
};

/**
 * Send the original to storage: resumable (TUS) for every video and for photos over one chunk, so a
 * dropped connection continues where it stopped; a single PUT for ordinary photos.
 */
async function store(
  userId: string,
  item: OutboxItem,
  which: 'photo' | 'video',
  signedUrl: string,
  file: { mimeType: string; blob: Blob },
  onProgress: (p: number) => void,
): Promise<void> {
  if (which === 'photo' && file.blob.size <= TUS_CHUNK) return upload(signedUrl, file, onProgress);
  const key = which === 'video' ? 'videoUploadUrl' : 'photoUploadUrl';
  await resumableUpload({
    signedUrl,
    blob: file.blob,
    mimeType: file.mimeType,
    uploadUrl: item[key],
    onUploadUrl: async (url) => {
      item[key] = url;
      await outbox.put(userId, item);
    },
    onProgress,
    apiKey: process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY,
  });
}

/** PUT the original straight to storage through the signed URL, reporting progress. */
function upload(
  signedUrl: string,
  photo: { mimeType: string; blob: Blob },
  onProgress: (p: number) => void,
): Promise<void> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('PUT', signedUrl);
    xhr.setRequestHeader('content-type', photo.mimeType);
    xhr.setRequestHeader('x-upsert', 'false');
    xhr.upload.onprogress = (e) => {
      if (e.lengthComputable) onProgress(Math.round((e.loaded / e.total) * 100));
    };
    xhr.onload = () => {
      // 409/400 "already exists": an earlier attempt stored it; confirm_evidence checks it.
      if ((xhr.status >= 200 && xhr.status < 300) || /exists|Duplicate/i.test(xhr.responseText))
        resolve();
      else reject(new Error(`upload failed (${xhr.status})`));
    };
    xhr.onerror = () => reject(new Error('network'));
    xhr.send(photo.blob);
  });
}

export type SendResult =
  { ok: true; receivedAt: string } | { ok: false; retry: boolean; message: string };

/** Send one item through every step; persists progress so a retry resumes where it stopped. */
export async function send(
  userId: string,
  item: OutboxItem,
  onProgress: (p: number) => void,
): Promise<SendResult> {
  try {
    if (item.photo && !item.evidenceConfirmed) {
      const p = item.photo;
      const started = await startEvidenceUpload({
        // The phone's clock as it sends (ADR 0009), not when the record was made.
        deviceNow: new Date().toISOString(),
        requestId: p.requestId,
        runId: item.runId,
        sampleId: item.sampleId,
        observationId: item.observationId,
        mimeType: p.mimeType,
        byteSize: p.blob.size,
        sha256: p.sha256,
        width: p.width,
        height: p.height,
        captureMethod: p.captureMethod,
        quality: p.quality,
        overrideReason: p.overrideReason,
        capturedAt: p.capturedAt,
        captureSessionId: p.captureSessionId,
        device: p.device,
      });
      if (!started.ok) return { ok: false, retry: false, message: started.message };
      item.evidenceId = started.data.evidenceId;
      await outbox.put(userId, item);
      // Best effort: a refusal (consent withdrawn meanwhile) leaves the photo flagged, not lost.
      if (p.location) await recordEvidenceLocation(started.data.evidenceId, p.location);
      if (!item.uploaded) {
        await store(userId, item, 'photo', started.data.signedUrl, p, onProgress);
        item.uploaded = true;
        await outbox.put(userId, item);
      }
      const confirmed = await confirmEvidence(started.data.evidenceId);
      if (!confirmed.ok) return { ok: false, retry: true, message: confirmed.message };
      item.evidenceConfirmed = true;
      await outbox.put(userId, item);
    }
    if (item.video && !item.videoConfirmed) {
      const v = item.video;
      const started = await startEvidenceUpload({
        // The phone's clock as it sends (ADR 0009), not when the record was made.
        deviceNow: new Date().toISOString(),
        kind: 'video',
        requestId: v.requestId,
        runId: item.runId,
        sampleId: item.sampleId,
        observationId: item.observationId,
        mimeType: v.mimeType,
        byteSize: v.blob.size,
        sha256: v.sha256,
        width: v.width,
        height: v.height,
        captureMethod: 'in_app',
        quality: { duration_s: v.durationS },
        overrideReason: null,
        capturedAt: v.capturedAt,
        captureSessionId: v.captureSessionId,
        device: v.device,
      });
      if (!started.ok) return { ok: false, retry: false, message: started.message };
      item.videoEvidenceId = started.data.evidenceId;
      await outbox.put(userId, item);
      if (!item.videoUploaded) {
        await store(userId, item, 'video', started.data.signedUrl, v, onProgress);
        item.videoUploaded = true;
        await outbox.put(userId, item);
      }
      const confirmed = await confirmEvidence(started.data.evidenceId);
      if (!confirmed.ok) return { ok: false, retry: true, message: confirmed.message };
      item.videoConfirmed = true;
      await outbox.put(userId, item);
    }
    onProgress(100);
    const submitted = item.observationId
      ? await submitObservation({
          // The phone's clock as it sends (ADR 0009), not when the record was made.
          deviceNow: new Date().toISOString(),
          observationId: item.observationId,
          requestId: item.id,
          scanMethod: item.scanMethod,
          values: item.values,
          note: item.note,
        })
      : await recordUnscheduledObservation({
          // The phone's clock as it sends (ADR 0009), not when the record was made.
          deviceNow: new Date().toISOString(),
          sampleId: item.sampleId,
          requestId: item.id,
          scanMethod: item.scanMethod,
          values: item.values,
          note: item.note,
        });
    if (!submitted.ok) return { ok: false, retry: false, message: submitted.message };
    await outbox.remove(userId, item.id);
    return { ok: true, receivedAt: new Date().toISOString() };
  } catch (e) {
    // Network errors (fetch or XHR) keep the item on the device for a retry (QA-042).
    return { ok: false, retry: true, message: e instanceof Error ? e.message : 'network' };
  }
}

export async function sha256(blob: Blob): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', await blob.arrayBuffer());
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('');
}
