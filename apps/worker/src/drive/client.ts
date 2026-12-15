import { createHash, createSign } from 'node:crypto';

/**
 * A small Google Drive client for the browsable copy (spec: Storage and retention). It talks to the
 * Drive v3 REST API with a service account, using node:crypto to sign the token request, so the
 * worker needs no Google SDK. Service accounts have no storage of their own, so every file goes
 * into the Shared Drive named by DRIVE_SHARED_DRIVE_ID.
 */
export interface DriveFile {
  readonly id: string;
  readonly size: number;
  readonly sha256: string;
}

export interface DriveClient {
  /** The Shared Drive's root folder ID. */
  readonly rootId: string;
  createFolder(name: string, parentId: string): Promise<string>;
  upload(name: string, parentId: string, bytes: Uint8Array, mimeType: string): Promise<DriveFile>;
  download(fileId: string): Promise<Uint8Array>;
}

export interface DriveConfig {
  readonly clientEmail: string;
  readonly privateKey: string;
  readonly sharedDriveId: string;
}

export type Fetch = (url: string, init: RequestInit) => Promise<Response>;

export const sha256Hex = (bytes: Uint8Array): string =>
  createHash('sha256').update(bytes).digest('hex');

/**
 * Drive is configured by two worker variables: GOOGLE_SERVICE_ACCOUNT_KEY (the service account's
 * JSON key, raw or base64) and DRIVE_SHARED_DRIVE_ID. Without both, there is no Drive copy and the
 * jobs record "not configured"; the originals stay in Supabase.
 */
export function driveConfigFromEnv(env: NodeJS.ProcessEnv): DriveConfig | null {
  const raw = env.GOOGLE_SERVICE_ACCOUNT_KEY?.trim();
  const sharedDriveId = env.DRIVE_SHARED_DRIVE_ID?.trim();
  if (!raw || !sharedDriveId) return null;
  const text = raw.startsWith('{') ? raw : Buffer.from(raw, 'base64').toString('utf8');
  let key: { client_email?: unknown; private_key?: unknown };
  try {
    key = JSON.parse(text) as typeof key;
  } catch {
    throw new Error('GOOGLE_SERVICE_ACCOUNT_KEY is not a service account JSON key');
  }
  if (typeof key.client_email !== 'string' || typeof key.private_key !== 'string')
    throw new Error('GOOGLE_SERVICE_ACCOUNT_KEY is missing client_email or private_key');
  return { clientEmail: key.client_email, privateKey: key.private_key, sharedDriveId };
}

const b64url = (b: Buffer | string) => Buffer.from(b).toString('base64url');
const TOKEN_URL = 'https://oauth2.googleapis.com/token';
const API = 'https://www.googleapis.com/drive/v3/files';
const UPLOAD = 'https://www.googleapis.com/upload/drive/v3/files';

export function googleDrive(config: DriveConfig, fetchImpl: Fetch = fetch): DriveClient {
  let token: { value: string; expires: number } | null = null;

  async function accessToken(): Promise<string> {
    const now = Math.floor(Date.now() / 1000);
    if (token && token.expires - 60 > now) return token.value;
    const header = b64url(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
    const claims = b64url(
      JSON.stringify({
        iss: config.clientEmail,
        scope: 'https://www.googleapis.com/auth/drive',
        aud: TOKEN_URL,
        iat: now,
        exp: now + 3600,
      }),
    );
    const signature = createSign('RSA-SHA256')
      .update(`${header}.${claims}`)
      .sign(config.privateKey)
      .toString('base64url');
    const res = await fetchImpl(TOKEN_URL, {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
        assertion: `${header}.${claims}.${signature}`,
      }).toString(),
    });
    // Never include the response body: it is not needed and errors stay free of credentials.
    if (!res.ok) throw new Error(`Google sign-in failed (${res.status})`);
    const body = (await res.json()) as { access_token: string; expires_in: number };
    token = { value: body.access_token, expires: now + Number(body.expires_in ?? 3600) };
    return token.value;
  }

  async function call(url: string, init: RequestInit = {}): Promise<Response> {
    const res = await fetchImpl(url, {
      ...init,
      headers: {
        ...(init.headers as Record<string, string>),
        authorization: `Bearer ${await accessToken()}`,
      },
    });
    if (!res.ok) throw new Error(`Drive request failed (${res.status})`);
    return res;
  }

  async function metadata(fileId: string): Promise<{ size: number; sha256: string | undefined }> {
    const res = await call(
      `${API}/${encodeURIComponent(fileId)}?supportsAllDrives=true&fields=id,size,sha256Checksum`,
    );
    const m = (await res.json()) as { size?: string; sha256Checksum?: string };
    return { size: Number(m.size ?? -1), sha256: m.sha256Checksum?.toLowerCase() };
  }

  const client: DriveClient = {
    rootId: config.sharedDriveId,
    async createFolder(name, parentId) {
      const res = await call(`${API}?supportsAllDrives=true&fields=id`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          name,
          mimeType: 'application/vnd.google-apps.folder',
          parents: [parentId],
        }),
      });
      return ((await res.json()) as { id: string }).id;
    },
    async upload(name, parentId, bytes, mimeType) {
      // Resumable upload: evidence can be up to 50 MB, past the 5 MB multipart limit.
      const start = await call(`${UPLOAD}?uploadType=resumable&supportsAllDrives=true`, {
        method: 'POST',
        headers: {
          'content-type': 'application/json; charset=UTF-8',
          'x-upload-content-type': mimeType,
          'x-upload-content-length': String(bytes.byteLength),
        },
        body: JSON.stringify({ name, parents: [parentId] }),
      });
      const session = start.headers.get('location');
      if (!session) throw new Error('Drive did not start the upload');
      const put = await call(session, {
        method: 'PUT',
        headers: { 'content-type': mimeType },
        body: new Uint8Array(bytes),
      });
      const { id } = (await put.json()) as { id: string };
      // Confirm what Drive actually stored: its size and checksum (spec check 3).
      const m = await metadata(id);
      const sha256 = m.sha256 ?? sha256Hex(await client.download(id));
      return { id, size: m.size, sha256 };
    },
    async download(fileId) {
      const res = await call(
        `${API}/${encodeURIComponent(fileId)}?alt=media&supportsAllDrives=true`,
      );
      return new Uint8Array(await res.arrayBuffer());
    },
  };
  return client;
}
