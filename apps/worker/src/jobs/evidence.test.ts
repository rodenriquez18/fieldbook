import sharp from 'sharp';
import { describe, expect, it } from 'vitest';
import { differenceHash, processPhoto } from './evidence.js';

// A synthetic 2400 × 1800 photo with camera-style metadata (no real image or person).
async function photo(): Promise<Uint8Array> {
  const w = 2400;
  const h = 1800;
  const raw = Buffer.alloc(w * h * 3);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const v = ((x >> 5) + (y >> 5)) % 2 ? 190 : 70;
      raw.set([v, v, v], (y * w + x) * 3);
    }
  const jpeg = await sharp(raw, { raw: { width: w, height: h, channels: 3 } })
    .jpeg()
    .withExif({ IFD0: { Make: 'SyntheticCam', Model: 'Test-1' } })
    .toBuffer();
  return new Uint8Array(jpeg);
}

describe('processPhoto (evidence.process)', () => {
  it('makes a 400 px thumbnail, a 2,000 px display copy and a full-size scrubbed copy', async () => {
    const { files, quality } = await processPhoto('e1', await photo());
    const byKind = Object.fromEntries(files.map((f) => [f.derivative.kind, f.derivative]));
    expect(byKind.thumbnail).toMatchObject({
      width: 400,
      height: 300,
      storage_path: 'e1/thumbnail.jpg',
    });
    expect(byKind.display).toMatchObject({ width: 2000, height: 1500 });
    expect(byKind.scrubbed).toMatchObject({ width: 2400, height: 1800 });
    expect(quality.long_edge).toBe(2400);
    expect(quality.brightness).toBeGreaterThan(70);
  });

  it('strips device metadata from every derivative', async () => {
    const { files } = await processPhoto('e1', await photo());
    for (const f of files) {
      const meta = await sharp(f.bytes).metadata();
      expect(meta.exif).toBeUndefined();
    }
  });

  it('is deterministic: the same original gives byte-identical derivatives', async () => {
    const original = await photo();
    const a = await processPhoto('e1', original);
    const b = await processPhoto('e1', original);
    expect(b.files.map((f) => f.derivative.sha256)).toEqual(
      a.files.map((f) => f.derivative.sha256),
    );
  });
});

const distance = (a: string, b: string) =>
  [...(BigInt(`0x${a}`) ^ BigInt(`0x${b}`)).toString(2)].filter((c) => c === '1').length;

describe('differenceHash (QA-010 near duplicates)', () => {
  it('gives a re-saved copy almost the same hash and a different photo a distant one', async () => {
    const original = await photo();
    const resaved = new Uint8Array(
      await sharp(original).resize(1200).jpeg({ quality: 60 }).toBuffer(),
    );
    const other = new Uint8Array(
      await sharp({
        create: { width: 1600, height: 1200, channels: 3, background: { r: 30, g: 30, b: 30 } },
      })
        .composite([
          {
            input: Buffer.from(
              '<svg width="1600" height="1200"><rect x="0" y="0" width="800" height="1200" fill="white"/></svg>',
            ),
          },
        ])
        .jpeg()
        .toBuffer(),
    );
    const h = await differenceHash(original);
    expect(h).toMatch(/^[0-9a-f]{16}$/);
    expect(distance(h, await differenceHash(resaved))).toBeLessThanOrEqual(6);
    expect(distance(h, await differenceHash(other))).toBeGreaterThan(6);
  });
});
