import type { SupabaseClient } from '@supabase/supabase-js';
import { describe, expect, it } from 'vitest';
import { sha256Hex, type DriveClient } from '../drive/client.js';
import type { JobContext } from '../runner.js';
import {
  driveCopyHandler,
  folderName,
  mimeFor,
  storageArchiveHandler,
  type CopyContext,
} from './drive.js';

const original = new TextEncoder().encode('original photo bytes');
const base: CopyContext = {
  id: '11111111-1111-4111-8111-111111111111',
  bucket: 'evidence-originals',
  storage_path: 'run/orig.jpg',
  byte_size: original.byteLength,
  sha256: sha256Hex(original),
  drive_status: 'pending',
  drive_file_id: null,
  archived: false,
  file_name: 'FB-001-R001-S01-abcd1234.jpg',
  folders: [
    { scope: 'company', ref_id: 'c', name: 'Acme (MFR-001)', drive_folder_id: null },
    { scope: 'program', ref_id: 'p', name: '001 Coatings', drive_folder_id: 'known-program' },
    { scope: 'run', ref_id: 'r', name: 'FB-001-R001', drive_folder_id: null },
  ],
};

/** Fake database and storage that follow the real rules closely enough to test the jobs. */
function harness(ctx: CopyContext, opts: { approve?: boolean } = {}) {
  const state = {
    ctx: { ...ctx },
    calls: [] as [string, Record<string, unknown>][],
    stored: new Map<string, Uint8Array>([[`${ctx.bucket}/${ctx.storage_path}`, original]]),
    removed: [] as string[],
  };
  const db = {
    rpc: async (fn: string, args: Record<string, unknown>) => {
      state.calls.push([fn, args]);
      if (fn === 'drive_copy_context') return { data: state.ctx, error: null };
      if (fn === 'record_drive_folder') return { data: args.p_folder, error: null };
      if (fn === 'record_drive_copy') {
        // Like the database: a copy counts only when size and checksum match.
        const ok =
          args.p_status === 'copied' &&
          args.p_size === ctx.byte_size &&
          args.p_sha256 === ctx.sha256;
        const status = args.p_status === 'copied' && !ok ? 'failed' : args.p_status;
        state.ctx = { ...state.ctx, drive_status: status as CopyContext['drive_status'] };
        return { data: status, error: null };
      }
      if (fn === 'record_restore_test')
        return { data: args.p_sha256 === ctx.sha256 ? 'passed' : 'failed', error: null };
      if (fn === 'begin_archive') {
        const restored = state.calls.find(([f]) => f === 'record_restore_test')?.[1];
        return { data: (opts.approve ?? true) && restored?.p_sha256 === ctx.sha256, error: null };
      }
      if (fn === 'record_archive') return { data: null, error: null };
      return { data: null, error: { message: `unexpected ${fn}` } };
    },
    storage: {
      from: (bucket: string) => ({
        download: async (path: string) => {
          const b = state.stored.get(`${bucket}/${path}`);
          return b
            ? { data: new Blob([b]), error: null }
            : { data: null, error: { message: 'not found' } };
        },
        remove: async (paths: string[]) => {
          for (const p of paths) {
            state.removed.push(`${bucket}/${p}`);
            state.stored.delete(`${bucket}/${p}`);
          }
          return { data: [], error: null };
        },
      }),
    },
  } as unknown as SupabaseClient;
  const job = (type: string) =>
    ({
      job: { type, payload: { file_copy_id: ctx.id } },
      signal: new AbortController().signal,
      once: async (_k: string, fn: () => Promise<void>) => {
        await fn();
        return 'done' as const;
      },
    }) as unknown as JobContext;
  const recorded = (fn: string) => state.calls.filter(([f]) => f === fn).map(([, a]) => a);
  return { state, db, job, recorded };
}

function fakeDrive(opts: { failUpload?: boolean; corrupt?: boolean; failDownload?: boolean } = {}) {
  const files = new Map<string, Uint8Array>();
  const folders: [string, string][] = [];
  const drive: DriveClient = {
    rootId: 'shared-drive',
    createFolder: async (name, parent) => {
      folders.push([name, parent]);
      return `folder-${folders.length}`;
    },
    upload: async (name, _parent, bytes) => {
      if (opts.failUpload) throw new Error('Drive request failed (503)');
      const stored = opts.corrupt ? bytes.slice(1) : bytes;
      files.set('drv-1', stored);
      return { id: 'drv-1', size: stored.byteLength, sha256: sha256Hex(stored) };
    },
    download: async (id) => {
      if (opts.failDownload) throw new Error('Drive request failed (404)');
      const b = files.get(id);
      if (!b) throw new Error('Drive request failed (404)');
      return opts.corrupt ? new TextEncoder().encode('tampered') : b;
    },
  };
  return { drive, files, folders };
}

describe('Drive copy (spec: Storage and retention)', () => {
  it('copies the original into company → program → run, creating only missing folders', async () => {
    const h = harness(base);
    const d = fakeDrive();
    await driveCopyHandler(h.db, d.drive)(h.job('drive.copy'));
    expect(d.folders).toEqual([
      ['Acme (MFR-001)', 'shared-drive'],
      ['FB-001-R001', 'known-program'],
    ]);
    expect(h.recorded('record_drive_copy')).toEqual([
      {
        p_copy: base.id,
        p_status: 'copied',
        p_drive_file_id: 'drv-1',
        p_size: base.byte_size,
        p_sha256: base.sha256,
        p_error: null,
      },
    ]);
    expect(h.state.removed).toEqual([]);
  });

  it('QA-021: a failed copy is recorded and the original is preserved', async () => {
    const h = harness(base);
    await driveCopyHandler(h.db, fakeDrive({ failUpload: true }).drive)(h.job('drive.copy'));
    expect(h.recorded('record_drive_copy')).toEqual([
      expect.objectContaining({ p_status: 'failed', p_error: 'Drive request failed (503)' }),
    ]);
    expect(h.state.removed).toEqual([]);
    expect(h.state.stored.get('evidence-originals/run/orig.jpg')).toEqual(original);
  });

  it('QA-021: a copy whose checksum does not match is not accepted, and nothing is deleted', async () => {
    const h = harness(base);
    await driveCopyHandler(h.db, fakeDrive({ corrupt: true }).drive)(h.job('drive.copy'));
    expect(h.state.ctx.drive_status).toBe('failed');
    expect(h.state.removed).toEqual([]);
  });

  it('refuses to copy an original that no longer matches its recorded checksum', async () => {
    const h = harness({ ...base, sha256: 'f'.repeat(64) });
    const d = fakeDrive();
    await driveCopyHandler(h.db, d.drive)(h.job('drive.copy'));
    expect(d.files.size).toBe(0);
    expect(h.recorded('record_drive_copy')[0]).toMatchObject({ p_status: 'failed' });
  });

  it('records "not configured" without Drive credentials, keeping the original', async () => {
    const h = harness(base);
    await driveCopyHandler(h.db, null)(h.job('drive.copy'));
    expect(h.recorded('record_drive_copy')[0]).toMatchObject({ p_status: 'not_configured' });
    expect(h.state.removed).toEqual([]);
  });

  it('does nothing for a file that is already copied', async () => {
    const h = harness({ ...base, drive_status: 'copied', drive_file_id: 'drv-1' });
    await driveCopyHandler(h.db, fakeDrive().drive)(h.job('drive.copy'));
    expect(h.recorded('record_drive_copy')).toEqual([]);
  });
});

describe('Archiving originals (QA-022)', () => {
  const copied = { ...base, drive_status: 'copied' as const, drive_file_id: 'drv-1' };

  it('restore test passes and the database approves: the original is deleted and logged', async () => {
    const h = harness(copied);
    const d = fakeDrive();
    d.files.set('drv-1', original);
    await storageArchiveHandler(h.db, d.drive)(h.job('storage.archive'));
    expect(h.recorded('record_restore_test')).toEqual([
      { p_copy: base.id, p_sha256: base.sha256, p_error: null },
    ]);
    expect(h.state.removed).toEqual(['evidence-originals/run/orig.jpg']);
    expect(h.recorded('record_archive')).toEqual([
      { p_copy: base.id, p_deleted: true, p_detail: 'deleted from evidence-originals' },
    ]);
  });

  it('QA-022: a restore that fails is recorded and nothing is deleted', async () => {
    const h = harness(copied);
    await storageArchiveHandler(
      h.db,
      fakeDrive({ failDownload: true }).drive,
    )(h.job('storage.archive'));
    expect(h.recorded('record_restore_test')).toEqual([
      { p_copy: base.id, p_sha256: null, p_error: 'Drive request failed (404)' },
    ]);
    expect(h.recorded('begin_archive')).toHaveLength(1);
    expect(h.state.removed).toEqual([]);
    expect(h.recorded('record_archive')).toEqual([]);
  });

  it('QA-022: a restored file with the wrong checksum prevents deletion', async () => {
    const h = harness(copied);
    const d = fakeDrive({ corrupt: true });
    d.files.set('drv-1', original);
    await storageArchiveHandler(h.db, d.drive)(h.job('storage.archive'));
    expect(h.recorded('record_restore_test')[0]?.p_sha256).toBe(
      sha256Hex(new TextEncoder().encode('tampered')),
    );
    expect(h.state.removed).toEqual([]);
  });

  it('when the database refuses (e.g. retention not passed), nothing is deleted', async () => {
    const h = harness(copied, { approve: false });
    const d = fakeDrive();
    d.files.set('drv-1', original);
    await storageArchiveHandler(h.db, d.drive)(h.job('storage.archive'));
    expect(h.state.removed).toEqual([]);
  });

  it('without Drive the database still logs the refusal, and nothing is deleted', async () => {
    const h = harness(copied);
    await storageArchiveHandler(h.db, null)(h.job('storage.archive'));
    expect(h.recorded('record_restore_test')).toEqual([]);
    expect(h.recorded('begin_archive')).toHaveLength(1);
    expect(h.state.removed).toEqual([]);
  });
});

describe('helpers', () => {
  it('names folders safely and guesses MIME types', () => {
    expect(folderName(' a/b\\c\n ')).toBe('a b c');
    expect(folderName('')).toBe('Unnamed');
    expect(folderName(null)).toBe('Unnamed');
    expect(mimeFor('x.JPG')).toBe('image/jpeg');
    expect(mimeFor('x.csv')).toBe('text/csv');
    expect(mimeFor('x')).toBe('application/octet-stream');
  });
});
