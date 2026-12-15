import { generateKeyPairSync } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { driveConfigFromEnv, googleDrive, sha256Hex } from './client.js';

const { privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
const pem = privateKey.export({ type: 'pkcs8', format: 'pem' }).toString();
function configured() {
  const c = driveConfigFromEnv({
    GOOGLE_SERVICE_ACCOUNT_KEY: keyJson,
    DRIVE_SHARED_DRIVE_ID: 'shared',
  });
  if (!c) throw new Error('expected a configuration');
  return c;
}
const keyJson = JSON.stringify({
  client_email: 'fieldbook@example.iam.gserviceaccount.com',
  private_key: pem,
});

describe('Drive configuration', () => {
  it('is off unless both the key and the Shared Drive ID are set', () => {
    expect(driveConfigFromEnv({})).toBeNull();
    expect(driveConfigFromEnv({ GOOGLE_SERVICE_ACCOUNT_KEY: keyJson })).toBeNull();
    expect(driveConfigFromEnv({ DRIVE_SHARED_DRIVE_ID: 'abc' })).toBeNull();
  });

  it('accepts the JSON key raw or base64-encoded', () => {
    const raw = driveConfigFromEnv({
      GOOGLE_SERVICE_ACCOUNT_KEY: keyJson,
      DRIVE_SHARED_DRIVE_ID: 'abc',
    });
    const b64 = driveConfigFromEnv({
      GOOGLE_SERVICE_ACCOUNT_KEY: Buffer.from(keyJson).toString('base64'),
      DRIVE_SHARED_DRIVE_ID: 'abc',
    });
    expect(raw).toEqual(b64);
    expect(raw?.sharedDriveId).toBe('abc');
  });

  it('rejects a key that is not a service account key, without echoing it', () => {
    expect(() =>
      driveConfigFromEnv({ GOOGLE_SERVICE_ACCOUNT_KEY: '{"x":1}', DRIVE_SHARED_DRIVE_ID: 'a' }),
    ).toThrow('missing client_email or private_key');
  });
});

describe('Drive REST client', () => {
  it("signs in once, uploads to the Shared Drive and reports Drive's size and checksum", async () => {
    const bytes = new TextEncoder().encode('hello');
    const calls: { url: string; init: RequestInit }[] = [];
    const fetchImpl = async (url: string, init: RequestInit) => {
      calls.push({ url, init });
      if (url.startsWith('https://oauth2.googleapis.com/token'))
        return Response.json({ access_token: 'tok', expires_in: 3600 });
      if (url.includes('uploadType=resumable'))
        return new Response(null, {
          status: 200,
          headers: { location: 'https://upload.example.test/session' },
        });
      if (url === 'https://upload.example.test/session') return Response.json({ id: 'drv-1' });
      if (url.includes('fields=id,size,sha256Checksum'))
        return Response.json({
          id: 'drv-1',
          size: '5',
          sha256Checksum: sha256Hex(bytes).toUpperCase(),
        });
      return new Response('nope', { status: 500 });
    };
    const config = configured();
    const drive = googleDrive(config, fetchImpl);
    const file = await drive.upload('a.jpg', 'folder-1', bytes, 'image/jpeg');
    expect(file).toEqual({ id: 'drv-1', size: 5, sha256: sha256Hex(bytes) });
    expect(calls.filter((c) => c.url.includes('oauth2')).length).toBe(1);
    const start = calls.find((c) => c.url.includes('uploadType=resumable'));
    if (!start) throw new Error('no upload started');
    expect(start.url).toContain('supportsAllDrives=true');
    expect(JSON.parse(String(start.init.body))).toEqual({ name: 'a.jpg', parents: ['folder-1'] });
    expect((start.init.headers as Record<string, string>).authorization).toBe('Bearer tok');
  });

  it('reports a Drive error by status only', async () => {
    const fetchImpl = async (url: string) =>
      url.includes('oauth2')
        ? Response.json({ access_token: 'tok', expires_in: 3600 })
        : new Response('secret detail', { status: 403 });
    const config = configured();
    await expect(googleDrive(config, fetchImpl).download('x')).rejects.toThrow(
      'Drive request failed (403)',
    );
  });
});
