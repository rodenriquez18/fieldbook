'use client';

import { confirmEvidence, recordEvidenceLocation, startEvidenceUpload } from './actions';
import type { OutboxPhoto } from './outbox';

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
