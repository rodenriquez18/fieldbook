import { describe, expect, it } from 'vitest';
import { resumableUpload, tusTarget } from './tus';

/**
 * The resumable upload client against an in-memory TUS server (spec: Media upload queue). The
 * server keeps the bytes it has received; the client resumes from its offset after a failure.
 */
const SIGNED =
  'https://example.supabase.co/storage/v1/object/upload/sign/evidence-originals/run-1/v%201.webm?token=tok123';

function server(opts: { failPatchAt?: number; exists?: boolean } = {}) {
  const uploads = new Map<string, { length: number; bytes: number[]; meta: string }>();
  const calls: { method: string; headers: Record<string, string> }[] = [];
  let patches = 0;
  const fetcher = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    const method = init?.method ?? 'GET';
    const headers = Object.fromEntries(
      Object.entries((init?.headers ?? {}) as Record<string, string>).map(([k, v]) => [
        k.toLowerCase(),
        v,
      ]),
    );
    calls.push({ method, headers });
    if (headers['x-signature'] !== 'tok123') return new Response('bad signature', { status: 403 });
    if (method === 'POST') {
      if (opts.exists) return new Response('The resource already exists', { status: 409 });
      const id = `u${uploads.size + 1}`;
      uploads.set(id, {
        length: Number(headers['upload-length']),
        bytes: [],
        meta: headers['upload-metadata'] ?? '',
      });
      return new Response(null, {
        status: 201,
        headers: { location: `/storage/v1/upload/resumable/sign/${id}` },
      });
    }
    const id = url.split('/').pop() ?? '';
    const u = uploads.get(id);
    if (!u) return new Response('gone', { status: 404 });
    if (method === 'HEAD')
      return new Response(null, {
        status: 200,
        headers: { 'upload-offset': String(u.bytes.length) },
      });
    if (method === 'PATCH') {
      patches++;
      if (opts.failPatchAt === patches) throw new TypeError('network');
      if (Number(headers['upload-offset']) !== u.bytes.length)
        return new Response('offset mismatch', { status: 409 });
      const chunk = new Uint8Array(await (init?.body as Blob).arrayBuffer());
      u.bytes.push(...chunk);
      return new Response(null, {
        status: 204,
        headers: { 'upload-offset': String(u.bytes.length) },
      });
    }
    return new Response(null, { status: 405 });
  }) as typeof fetch;
  return { fetcher, uploads, calls };
}

const blob = (n: number) =>
  new Blob([Uint8Array.from({ length: n }, (_, i) => i % 251)], { type: 'video/webm' });

describe('tusTarget', () => {
  it('reads the endpoint, bucket, object and token from a signed upload URL', () => {
    expect(tusTarget(SIGNED)).toEqual({
      endpoint: 'https://example.supabase.co/storage/v1/upload/resumable/sign',
      bucket: 'evidence-originals',
      objectName: 'run-1/v 1.webm',
      token: 'tok123',
    });
    expect(() => tusTarget('https://example.supabase.co/other')).toThrow();
  });
});

describe('resumableUpload', () => {
  it('uploads in chunks with the signed token and reports progress', async () => {
    const s = server();
    const progress: number[] = [];
    let saved = '';
    await resumableUpload({
      signedUrl: SIGNED,
      blob: blob(25),
      mimeType: 'video/webm',
      onUploadUrl: (u) => {
        saved = u;
      },
      onProgress: (p) => progress.push(p),
      chunkSize: 10,
      fetcher: s.fetcher,
    });
    const u = s.uploads.get('u1');
    expect(u?.bytes).toEqual([...new Uint8Array(await blob(25).arrayBuffer())]);
    expect(u?.meta).toContain(`objectName ${btoa('run-1/v 1.webm')}`);
    expect(saved).toBe('https://example.supabase.co/storage/v1/upload/resumable/sign/u1');
    expect(progress).toEqual([40, 80, 100, 100]);
    expect(s.calls.every((c) => c.headers['tus-resumable'] === '1.0.0')).toBe(true);
  });

  it('after a dropped connection, resumes from the bytes the server already has', async () => {
    const s = server({ failPatchAt: 2 });
    let saved: string | undefined;
    const run = () =>
      resumableUpload({
        signedUrl: SIGNED,
        blob: blob(25),
        mimeType: 'video/webm',
        uploadUrl: saved,
        onUploadUrl: (u) => {
          saved = u;
        },
        onProgress: () => undefined,
        chunkSize: 10,
        fetcher: s.fetcher,
      });
    await expect(run()).rejects.toThrow('network');
    expect(s.uploads.get('u1')?.bytes).toHaveLength(10);
    await run();
    expect(s.uploads.size).toBe(1);
    expect(s.uploads.get('u1')?.bytes).toHaveLength(25);
    // The retry asked where to continue, then sent only what was missing.
    const retry = s.calls.slice(s.calls.findIndex((c) => c.method === 'HEAD'));
    expect(retry.map((c) => [c.method, c.headers['upload-offset']])).toEqual([
      ['HEAD', undefined],
      ['PATCH', '10'],
      ['PATCH', '20'],
    ]);
  });

  it('starts again when the earlier upload expired, and treats "already exists" as done', async () => {
    const s = server();
    await resumableUpload({
      signedUrl: SIGNED,
      blob: blob(5),
      mimeType: 'video/webm',
      uploadUrl: 'https://example.supabase.co/storage/v1/upload/resumable/expired',
      onUploadUrl: () => undefined,
      onProgress: () => undefined,
      fetcher: s.fetcher,
    });
    expect(s.uploads.get('u1')?.bytes).toHaveLength(5);

    const done: number[] = [];
    await resumableUpload({
      signedUrl: SIGNED,
      blob: blob(5),
      mimeType: 'video/webm',
      onUploadUrl: () => undefined,
      onProgress: (p) => done.push(p),
      fetcher: server({ exists: true }).fetcher,
    });
    expect(done).toEqual([100]);
  });
});
