import type { SupabaseClient } from '@supabase/supabase-js';
import { sha256Hex, type DriveClient } from '../drive/client.js';
import type { JobHandler } from '../runner.js';

/**
 * drive.copy and storage.archive (spec: Storage and retention).
 *
 * drive.copy copies one original into the Shared Drive (company → program → run → sample) and
 * records Drive's size and checksum. It never changes or deletes the original, so a failed copy
 * leaves it exactly as it was (QA-021).
 *
 * storage.archive runs a restore test (fetch the Drive copy back, hash it), then asks the database
 * to approve the deletion. The database checks all five conditions and logs the decision first;
 * only an approved decision deletes the Supabase original. A failed check deletes nothing and is
 * reported (QA-022). Thumbnails and other derivatives are never touched.
 */
export interface Folder {
  readonly scope: 'company' | 'program' | 'run' | 'sample';
  readonly ref_id: string;
  readonly name: string;
  readonly drive_folder_id: string | null;
}

export interface CopyContext {
  readonly id: string;
  readonly bucket: string;
  readonly storage_path: string;
  readonly byte_size: number;
  readonly sha256: string;
  readonly drive_status: 'pending' | 'copied' | 'failed' | 'not_configured';
  readonly drive_file_id: string | null;
  readonly archived: boolean;
  readonly file_name: string;
  readonly folders: readonly Folder[];
}

const MIME: Record<string, string> = {
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  png: 'image/png',
  webp: 'image/webp',
  heic: 'image/heic',
  mp4: 'video/mp4',
  mov: 'video/quicktime',
  csv: 'text/csv',
  pdf: 'application/pdf',
};
export const mimeFor = (name: string) =>
  MIME[name.split('.').pop()?.toLowerCase() ?? ''] ?? 'application/octet-stream';

/** Drive names may not be empty; keep them readable and short. */
export const folderName = (s: string | null | undefined) =>
  [...String(s ?? '')]
    .map((ch) => (ch.charCodeAt(0) < 32 || ch === '/' || ch === '\\' ? ' ' : ch))
    .join('')
    .trim()
    .slice(0, 120) || 'Unnamed';

const message = (e: unknown) => (e instanceof Error ? e.message : String(e)).slice(0, 300);

async function context(db: SupabaseClient, id: string): Promise<CopyContext | null> {
  const { data, error } = await db.rpc('drive_copy_context', { p_copy: id });
  if (error) throw new Error(`drive_copy_context failed: ${error.message}`);
  return (data as CopyContext | null) ?? null;
}

async function rpc(
  db: SupabaseClient,
  fn: string,
  args: Record<string, unknown>,
): Promise<unknown> {
  const { data, error } = await db.rpc(fn, args);
  if (error) throw new Error(`${fn} failed: ${error.message}`);
  return data;
}

/** The Drive folder for this file, creating (and recording) any folder that is missing. */
async function ensureFolders(
  db: SupabaseClient,
  drive: DriveClient,
  folders: readonly Folder[],
): Promise<string> {
  let parent = drive.rootId;
  for (const f of folders) {
    if (f.drive_folder_id) {
      parent = f.drive_folder_id;
      continue;
    }
    const created = await drive.createFolder(folderName(f.name), parent);
    // If another job recorded this folder first, its ID wins (tracked by ID, never by name).
    parent = String(
      await rpc(db, 'record_drive_folder', {
        p_scope: f.scope,
        p_ref: f.ref_id,
        p_folder: created,
      }),
    );
  }
  return parent;
}

export function driveCopyHandler(db: SupabaseClient, drive: DriveClient | null): JobHandler {
  return async ({ job }) => {
    const id = String(job.payload.file_copy_id);
    const c = await context(db, id);
    if (!c || c.drive_status === 'copied' || c.archived) return;
    const record = (
      status: string,
      file: { id?: string; size?: number; sha256?: string },
      error: string | null,
    ) =>
      rpc(db, 'record_drive_copy', {
        p_copy: id,
        p_status: status,
        p_drive_file_id: file.id ?? null,
        p_size: file.size ?? null,
        p_sha256: file.sha256 ?? null,
        p_error: error,
      });
    if (!drive) {
      await record('not_configured', {}, 'Google Drive is not configured');
      return;
    }
    try {
      const dl = await db.storage.from(c.bucket).download(c.storage_path);
      if (dl.error || !dl.data)
        throw new Error(`original could not be read: ${dl.error?.message ?? 'missing'}`);
      const bytes = new Uint8Array(await dl.data.arrayBuffer());
      if (bytes.byteLength !== Number(c.byte_size) || sha256Hex(bytes) !== c.sha256)
        throw new Error('the stored original does not match its recorded checksum');
      const parent = await ensureFolders(db, drive, c.folders);
      const file = await drive.upload(folderName(c.file_name), parent, bytes, mimeFor(c.file_name));
      // The database accepts the copy only when Drive's size and checksum match the original.
      await record('copied', file, null);
    } catch (e) {
      // Failed copies are retried by the schedule tick; the original is untouched (QA-021).
      await record('failed', {}, message(e));
    }
  };
}

export function storageArchiveHandler(db: SupabaseClient, drive: DriveClient | null): JobHandler {
  return async ({ job, once }) => {
    const id = String(job.payload.file_copy_id);
    const c = await context(db, id);
    if (!c || c.archived) return;
    // Restore test: fetch the Drive copy back and verify its checksum (spec check 4).
    if (drive && c.drive_status === 'copied' && c.drive_file_id) {
      try {
        const bytes = await drive.download(c.drive_file_id);
        await rpc(db, 'record_restore_test', {
          p_copy: id,
          p_sha256: sha256Hex(bytes),
          p_error: null,
        });
      } catch (e) {
        await rpc(db, 'record_restore_test', { p_copy: id, p_sha256: null, p_error: message(e) });
      }
    }
    // The database checks all five conditions and logs the decision before anything is deleted.
    const approved = (await rpc(db, 'begin_archive', { p_copy: id })) === true;
    if (!approved) return;
    await once(`archive:${id}`, async () => {
      const removed = await db.storage.from(c.bucket).remove([c.storage_path]);
      await rpc(db, 'record_archive', {
        p_copy: id,
        p_deleted: !removed.error,
        p_detail: removed.error ? message(removed.error.message) : `deleted from ${c.bucket}`,
      });
    });
  };
}

/** Schedule tick: retry unproven copies (when Drive is set up) and queue due archive attempts. */
export async function storageTick(
  db: SupabaseClient,
  driveConfigured: boolean,
): Promise<{ requeued: number; archives: number }> {
  const requeued = driveConfigured ? Number(await rpc(db, 'requeue_drive_copies', {})) : 0;
  const archives = Number(await rpc(db, 'enqueue_archive_jobs', {}));
  return { requeued, archives };
}
