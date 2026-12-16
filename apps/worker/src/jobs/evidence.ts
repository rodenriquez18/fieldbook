import { createHash } from 'node:crypto';
import type { SupabaseClient } from '@supabase/supabase-js';
import sharp from 'sharp';
import { measurePhoto } from '@fieldbook/domain';
import type { JobHandler } from '../runner.js';
import { processVideo } from './video.js';

/**
 * evidence.process (spec: Evidence capture; Storage and retention). For one received original:
 * 1. download it and recompute its SHA-256 (a mismatch is flagged by the database);
 * 2. measure photo quality again on the server;
 * 3. write the derivatives: a 400 px thumbnail, a 2,000 px display copy and a metadata-scrubbed
 *    full-size copy for datasets. A video gets a scrubbed copy and three frames (video.ts).
 *    The original is never modified.
 * Every step is idempotent: uploads overwrite the same path, the database ignores repeats.
 */

export interface Derivative {
  readonly kind: 'thumbnail' | 'display' | 'scrubbed' | 'frame_1' | 'frame_2' | 'frame_3';
  readonly storage_path: string;
  readonly width: number;
  readonly height: number;
  readonly byte_size: number;
  readonly sha256: string;
}

const sha256 = (b: Uint8Array) => createHash('sha256').update(b).digest('hex');

/**
 * 64-bit difference hash (dHash): the photo shrunk to 9 × 8 greys, each pixel compared with its
 * right-hand neighbour. Re-saved or re-photographed copies of the same scene differ in a few bits,
 * which the database uses to flag near duplicates across runs (QA-010).
 */
export async function differenceHash(image: Uint8Array): Promise<string> {
  const { data } = await sharp(image)
    .rotate()
    .greyscale()
    .resize(9, 8, { fit: 'fill' })
    .raw()
    .toBuffer({ resolveWithObject: true });
  let bits = 0n;
  for (let y = 0; y < 8; y++)
    for (let x = 0; x < 8; x++) {
      const left = data[y * 9 + x] ?? 0;
      const right = data[y * 9 + x + 1] ?? 0;
      bits = (bits << 1n) | (left > right ? 1n : 0n);
    }
  return bits.toString(16).padStart(16, '0');
}

/** Derivatives and server-side quality for a photo. EXIF orientation is applied, all metadata dropped. */
export async function processPhoto(evidenceId: string, original: Uint8Array) {
  const meta = await sharp(original).metadata();
  const longEdge = Math.max(meta.width ?? 0, meta.height ?? 0);
  const sample = await sharp(original)
    .rotate()
    .resize(512, 512, { fit: 'inside', withoutEnlargement: true })
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });
  const quality = measurePhoto(sample.data, sample.info.width, sample.info.height, longEdge);

  const variants: { kind: Derivative['kind']; size: number | null }[] = [
    { kind: 'thumbnail', size: 400 },
    { kind: 'display', size: 2000 },
    { kind: 'scrubbed', size: null },
  ];
  const files: { derivative: Derivative; bytes: Uint8Array }[] = [];
  for (const v of variants) {
    let image = sharp(original).rotate();
    if (v.size) image = image.resize(v.size, v.size, { fit: 'inside', withoutEnlargement: true });
    const out = await image
      .jpeg({ quality: v.kind === 'thumbnail' ? 75 : 88, mozjpeg: false })
      .toBuffer({ resolveWithObject: true });
    const bytes = new Uint8Array(out.data);
    files.push({
      bytes,
      derivative: {
        kind: v.kind,
        storage_path: `${evidenceId}/${v.kind}.jpg`,
        width: out.info.width,
        height: out.info.height,
        byte_size: bytes.byteLength,
        sha256: sha256(bytes),
      },
    });
  }
  return { quality, files };
}

export function evidenceHandler(
  db: SupabaseClient,
  env: NodeJS.ProcessEnv = process.env,
): JobHandler {
  return async ({ job }) => {
    const id = String(job.payload.evidence_id ?? '');
    const { data: e, error } = await db
      .from('evidence')
      .select('id, kind, storage_path, mime_type')
      .eq('id', id)
      .single();
    if (error || !e) throw new Error(`evidence ${id} not found`);
    const download = await db.storage.from('evidence-originals').download(e.storage_path as string);
    if (download.error) throw new Error(`download failed: ${download.error.message}`);
    const original = new Uint8Array(await download.data.arrayBuffer());

    let quality: unknown = null;
    const derivatives: Derivative[] = [];
    if (e.kind === 'photo') {
      const result = await processPhoto(id, original);
      quality = result.quality;
      for (const f of result.files) {
        const up = await db.storage
          .from('evidence-derivatives')
          .upload(f.derivative.storage_path, f.bytes, { contentType: 'image/jpeg', upsert: true });
        if (up.error) throw new Error(`upload ${f.derivative.kind} failed: ${up.error.message}`);
        derivatives.push(f.derivative);
      }
    }
    if (e.kind === 'video') {
      const result = await processVideo(id, original, String(e.mime_type), env);
      quality = result.quality;
      for (const f of result.files) {
        const up = await db.storage
          .from('evidence-derivatives')
          .upload(f.derivative.storage_path, f.bytes, { contentType: f.contentType, upsert: true });
        if (up.error) throw new Error(`upload ${f.derivative.kind} failed: ${up.error.message}`);
        derivatives.push(f.derivative);
      }
    }
    const rec = await db.rpc('record_evidence_processing', {
      p_evidence: id,
      p_sha256: sha256(original),
      p_server_quality: quality,
      p_derivatives: derivatives,
    });
    if (rec.error) throw new Error(`record_evidence_processing failed: ${rec.error.message}`);
    if (e.kind === 'photo') {
      const ph = await db.rpc('record_evidence_phash', {
        p_evidence: id,
        p_phash: await differenceHash(original),
      });
      if (ph.error) throw new Error(`record_evidence_phash failed: ${ph.error.message}`);
    }
  };
}
