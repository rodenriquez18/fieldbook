import { describe, expect, it } from 'vitest';
import type { OutboxItem } from './outbox';
import { fromStored, toStored } from './outbox-codec';

/**
 * Regression (CI on WebKit, Dec 14): Safari refused to store the photo's Blob in IndexedDB
 * ("Error preparing Blob/File data to be stored in object store"), so an observation with a photo
 * could never be saved on an iPhone. The outbox now stores plain bytes and rebuilds the Blob.
 */
describe('outbox storage format', () => {
  it('stores a photo as plain bytes (no Blob) and rebuilds the same file when read', async () => {
    const bytes = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3]);
    const item: OutboxItem = {
      id: 'r1',
      observationId: 'o1',
      runId: 'run1',
      sampleId: 's1',
      scanMethod: 'typed',
      values: { rating: { value: 3 } },
      note: '',
      photo: {
        requestId: 'p1',
        blob: new Blob([bytes], { type: 'image/jpeg' }),
        mimeType: 'image/jpeg',
        sha256: 'a'.repeat(64),
        width: 1800,
        height: 1200,
        captureMethod: 'file_picker',
        quality: {},
        overrideReason: 'test',
        capturedAt: '2026-12-14T00:00:00Z',
        captureSessionId: 'c1',
        device: 'test',
      },
    };
    const stored = await toStored(item);
    expect(stored.photo).not.toHaveProperty('blob');
    expect(stored.photo?.bytes).toBeInstanceOf(ArrayBuffer);
    const back = fromStored(structuredClone(stored));
    expect(back.photo?.blob.type).toBe('image/jpeg');
    expect(new Uint8Array(await (back.photo?.blob as Blob).arrayBuffer())).toEqual(bytes);
    expect(back.photo?.sha256).toBe(item.photo?.sha256);
  });

  it('keeps items without a photo as they are', async () => {
    const item = { id: 'r2', photo: null } as unknown as OutboxItem;
    expect(fromStored(await toStored(item))).toEqual(item);
  });
});
