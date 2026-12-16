import { describe, expect, it } from 'vitest';
import { labelProblem, measurePhoto, photoProblems } from './photo-quality.js';

function image(w: number, h: number, pixel: (x: number, y: number) => number): Uint8ClampedArray {
  const data = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const v = pixel(x, y);
      const o = (y * w + x) * 4;
      data[o] = v;
      data[o + 1] = v;
      data[o + 2] = v;
      data[o + 3] = 255;
    }
  return data;
}

describe('measurePhoto', () => {
  const checker = image(64, 64, (x, y) => (((x >> 2) + (y >> 2)) % 2 ? 180 : 60));

  it('passes a well exposed, sharp, large photo', () => {
    const q = measurePhoto(checker, 64, 64, 4000);
    expect(q.brightness).toBe(120);
    expect(photoProblems(q)).toEqual([]);
  });

  it('flags a dark photo as underexposed with crushed shadows', () => {
    const q = measurePhoto(
      image(32, 32, () => 5),
      32,
      32,
      4000,
    );
    expect(photoProblems(q)).toEqual(expect.arrayContaining(['exposure', 'crushed_shadows']));
  });

  it('flags a bright photo with blown highlights', () => {
    const q = measurePhoto(
      image(32, 32, () => 250),
      32,
      32,
      4000,
    );
    expect(photoProblems(q)).toEqual(expect.arrayContaining(['exposure', 'blown_highlights']));
  });

  it('flags a flat (blurry) photo and a small one', () => {
    const q = measurePhoto(
      image(32, 32, () => 120),
      32,
      32,
      1200,
    );
    expect(photoProblems(q)).toEqual(['too_small', 'blurry']);
  });

  it('refuses data that does not match its size', () => {
    expect(() => measurePhoto(new Uint8ClampedArray(4), 2, 2, 100)).toThrow(RangeError);
  });
});

describe('labelProblem', () => {
  it('flags another sample’s label always, and a missing label only where required', () => {
    expect(labelProblem('FB-000-R001-S02', 'FB-000-R001-S01', false)).toBe('wrong_label');
    expect(labelProblem('FB-000-R001-S02', 'FB-000-R001-S01', true)).toBe('wrong_label');
    expect(labelProblem(null, 'FB-000-R001-S01', true)).toBe('no_label');
    expect(labelProblem('  ', 'FB-000-R001-S01', true)).toBe('no_label');
    expect(labelProblem(null, 'FB-000-R001-S01', false)).toBeNull();
    expect(labelProblem('FB-000-R001-S01', 'FB-000-R001-S01', true)).toBeNull();
    // A photo with no sample to compare against (production, incidents) is never "wrong".
    expect(labelProblem('FB-000-R001-S01', null, false)).toBeNull();
  });
});
