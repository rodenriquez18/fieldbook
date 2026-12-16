/**
 * Resumable uploads (spec: Working reliably > Media upload queue: "kept on the device until the
 * server confirms receipt, with visible progress and retry"). Supabase Storage speaks the TUS
 * protocol and accepts the token of a signed upload URL in the `x-signature` header, so the same
 * server-issued permission covers both upload styles (the signed form of the endpoint is
 * `/storage/v1/upload/resumable/sign`). A dropped connection resumes from the last
 * stored byte instead of starting again; the upload URL is kept with the outbox item so even a
 * reload or a restart of the phone resumes. Chunks are 6 MB, as Supabase requires.
 */
export const TUS_CHUNK = 6 * 1024 * 1024;
const TUS = { 'tus-resumable': '1.0.0' };

export interface TusTarget {
  readonly endpoint: string;
  readonly bucket: string;
  readonly objectName: string;
  readonly token: string;
}

/** The resumable endpoint, bucket, object and token behind a Supabase signed upload URL. */
export function tusTarget(signedUrl: string): TusTarget {
  const u = new URL(signedUrl);
  const m = /\/storage\/v1\/object\/upload\/sign\/([^/]+)\/(.+)$/.exec(u.pathname);
  const token = u.searchParams.get('token');
  if (!m || !token) throw new Error('not a signed upload URL');
  return {
    endpoint: `${u.origin}/storage/v1/upload/resumable/sign`,
    bucket: decodeURIComponent(m[1] ?? ''),
    objectName: decodeURIComponent(m[2] ?? ''),
    token,
  };
}

const b64 = (s: string) => btoa(String.fromCharCode(...new TextEncoder().encode(s)));

export async function resumableUpload(opts: {
  signedUrl: string;
  blob: Blob;
  mimeType: string;
  /** An upload started earlier (kept in the outbox), to resume. */
  uploadUrl?: string | undefined;
  /** Called once a new upload is created, so it can be resumed later. */
  onUploadUrl: (url: string) => Promise<void> | void;
  onProgress: (percent: number) => void;
  /** Public API key, where the gateway asks for one. */
  apiKey?: string | undefined;
  chunkSize?: number;
  fetcher?: typeof fetch;
}): Promise<void> {
  const f = opts.fetcher ?? fetch;
  const t = tusTarget(opts.signedUrl);
  const chunk = opts.chunkSize ?? TUS_CHUNK;
  const auth: Record<string, string> = {
    ...TUS,
    'x-signature': t.token,
    ...(opts.apiKey ? { apikey: opts.apiKey } : {}),
  };
  const total = opts.blob.size;

  // Resume: ask how much of an earlier upload the server already has.
  let url = opts.uploadUrl;
  let offset = 0;
  if (url) {
    const head = await f(url, { method: 'HEAD', headers: auth });
    if (head.ok) offset = Number(head.headers.get('upload-offset') ?? 0);
    else if ([403, 404, 410].includes(head.status)) url = undefined;
    else throw new Error(`resume failed (${head.status})`);
  }
  if (!url) {
    const created = await f(t.endpoint, {
      method: 'POST',
      headers: {
        ...auth,
        'upload-length': String(total),
        'x-upsert': 'false',
        'upload-metadata': [
          `bucketName ${b64(t.bucket)}`,
          `objectName ${b64(t.objectName)}`,
          `contentType ${b64(opts.mimeType)}`,
        ].join(','),
      },
    });
    // "Already exists": an earlier attempt finished; confirming checks what was stored.
    if (
      !created.ok &&
      (created.status === 409 || /exists|Duplicate/i.test(await created.clone().text()))
    ) {
      opts.onProgress(100);
      return;
    }
    const location = created.headers.get('location');
    if (!created.ok || !location) throw new Error(`upload failed (${created.status})`);
    url = new URL(location, t.endpoint).toString();
    await opts.onUploadUrl(url);
  }

  while (offset < total) {
    const res = await f(url, {
      method: 'PATCH',
      headers: {
        ...auth,
        'upload-offset': String(offset),
        'content-type': 'application/offset+octet-stream',
      },
      body: opts.blob.slice(offset, Math.min(total, offset + chunk)),
    });
    if (!res.ok) throw new Error(`upload failed (${res.status})`);
    const next = Number(res.headers.get('upload-offset'));
    if (!Number.isFinite(next) || next <= offset) throw new Error('upload made no progress');
    offset = next;
    opts.onProgress(Math.round((offset / total) * 100));
  }
  opts.onProgress(100);
}
