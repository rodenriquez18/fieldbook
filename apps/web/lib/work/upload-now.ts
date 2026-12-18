'use client';

import { confirmEvidence, recordEvidenceLocation, startEvidenceUpload } from './actions';
import type { OutboxPhoto, OutboxVideo } from './outbox';
import { resumableUpload } from './tus';

/**
 * Send one photo now (a connection is needed): register it, upload the original through the signed
 * URL, confirm it arrived. Used for run-level photos (production and incidents), which attach to
 * the run without a sample check-in (spec: Data model, Evidence). Idempotent through the photo's
 * request id, so a retry never duplicates it.
 */
export async function uploadPhotoNow(
  photo: OutboxPhoto,
  target: { runId: string; sampleId: string | null; observationId: string | null },
): Promise<{ ok: true; evidenceId: string } | { ok: false; message: string }> {
  const started = await startEvidenceUpload({
    // The phone's clock as it sends (ADR 0009), not when the record was made.
    deviceNow: new Date().toISOString(),
    requestId: photo.requestId,
    runId: target.runId,
    sampleId: target.sampleId,
    observationId: target.observationId,
    mimeType: photo.mimeType,
    byteSize: photo.blob.size,
    sha256: photo.sha256,
    width: photo.width,
    height: photo.height,
    captureMethod: photo.captureMethod,
    quality: photo.quality,
    overrideReason: photo.overrideReason,
    capturedAt: photo.capturedAt,
    captureSessionId: photo.captureSessionId,
    device: photo.device,
  });
  if (!started.ok) return { ok: false, message: started.message };
  // Only present when the program requires location and the company consented.
  if (photo.location) await recordEvidenceLocation(started.data.evidenceId, photo.location);
  const put = await fetch(started.data.signedUrl, {
    method: 'PUT',
    headers: { 'content-type': photo.mimeType, 'x-upsert': 'false' },
    body: photo.blob,
  }).catch(() => null);
  if (!put || (!put.ok && !/exists|Duplicate/i.test(await put.text())))
    return { ok: false, message: 'upload' };
  const confirmed = await confirmEvidence(started.data.evidenceId);
  if (!confirmed.ok) return { ok: false, message: confirmed.message };
  return { ok: true, evidenceId: started.data.evidenceId };
}

/**
 * Send one short video now (a step's video, ADR 0009): register it, upload it in resumable pieces,
 * confirm it arrived. Idempotent through the video's request id.
 */
export async function uploadVideoNow(
  video: OutboxVideo,
  target: { runId: string },
  onProgress: (p: number) => void = () => {},
): Promise<{ ok: true; evidenceId: string } | { ok: false; message: string }> {
  const started = await startEvidenceUpload({
    // The phone's clock as it sends (ADR 0009), not when the record was made.
    deviceNow: new Date().toISOString(),
    kind: 'video',
    requestId: video.requestId,
    runId: target.runId,
    sampleId: null,
    observationId: null,
    mimeType: video.mimeType,
    byteSize: video.blob.size,
    sha256: video.sha256,
    width: video.width,
    height: video.height,
    captureMethod: 'in_app',
    quality: { duration_s: video.durationS },
    overrideReason: null,
    capturedAt: video.capturedAt,
    captureSessionId: video.captureSessionId,
    device: video.device,
  });
  if (!started.ok) return { ok: false, message: started.message };
  try {
    await resumableUpload({
      signedUrl: started.data.signedUrl,
      blob: video.blob,
      mimeType: video.mimeType,
      uploadUrl: undefined,
      onUploadUrl: async () => {},
      onProgress,
      apiKey: process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY,
    });
  } catch {
    return { ok: false, message: 'upload' };
  }
  const confirmed = await confirmEvidence(started.data.evidenceId);
  if (!confirmed.ok) return { ok: false, message: confirmed.message };
  return { ok: true, evidenceId: started.data.evidenceId };
}
