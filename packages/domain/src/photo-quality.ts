/**
 * Photo quality check (spec: Evidence capture > Quality check). Measured on the device after
 * capture and again by the worker; the database refuses a failing photo without a reason.
 * Starting rules, to be calibrated before the pilot (M7).
 */
export const PHOTO_RULES = {
  brightnessMin: 70,
  brightnessMax: 190,
  /** Share of near-black (< 16) or near-white (> 239) pixels. */
  clippedShareMax: 0.05,
  longEdgeMin: 1600,
  /** Variance of the Laplacian on the downscaled grey image. Placeholder until calibrated. */
  sharpnessMin: 15,
} as const;

export interface PhotoQuality {
  readonly brightness: number;
  readonly dark_share: number;
  readonly bright_share: number;
  readonly sharpness: number;
  readonly sharpness_threshold: number;
  readonly long_edge: number;
}

export type PhotoProblem =
  | 'exposure'
  | 'crushed_shadows'
  | 'blown_highlights'
  | 'too_small'
  | 'blurry'
  | 'no_label'
  | 'wrong_label';

/**
 * Measure an RGBA image. `rgba` is a (possibly downscaled) copy of the photo; `longEdge` is the
 * original's long edge in pixels.
 */
export function measurePhoto(
  rgba: Uint8ClampedArray | Uint8Array,
  width: number,
  height: number,
  longEdge: number,
): PhotoQuality {
  const n = width * height;
  if (n === 0 || rgba.length < n * 4) throw new RangeError('image data does not match its size');
  const grey = new Float64Array(n);
  let sum = 0;
  let dark = 0;
  let bright = 0;
  for (let i = 0; i < n; i++) {
    const o = i * 4;
    // Rec. 601 luma
    const y = 0.299 * (rgba[o] ?? 0) + 0.587 * (rgba[o + 1] ?? 0) + 0.114 * (rgba[o + 2] ?? 0);
    grey[i] = y;
    sum += y;
    if (y < 16) dark++;
    else if (y > 239) bright++;
  }
  // Variance of the 4-neighbour Laplacian over interior pixels.
  let lapSum = 0;
  let lapSq = 0;
  let count = 0;
  for (let yy = 1; yy < height - 1; yy++) {
    for (let xx = 1; xx < width - 1; xx++) {
      const i = yy * width + xx;
      const lap =
        (grey[i - 1] ?? 0) +
        (grey[i + 1] ?? 0) +
        (grey[i - width] ?? 0) +
        (grey[i + width] ?? 0) -
        4 * (grey[i] ?? 0);
      lapSum += lap;
      lapSq += lap * lap;
      count++;
    }
  }
  const mean = count ? lapSum / count : 0;
  const sharpness = count ? lapSq / count - mean * mean : 0;
  const round = (v: number, d: number) => Math.round(v * 10 ** d) / 10 ** d;
  return {
    brightness: round(sum / n, 1),
    dark_share: round(dark / n, 4),
    bright_share: round(bright / n, 4),
    sharpness: round(sharpness, 1),
    sharpness_threshold: PHOTO_RULES.sharpnessMin,
    long_edge: longEdge,
  };
}

export function photoProblems(q: PhotoQuality): PhotoProblem[] {
  const problems: PhotoProblem[] = [];
  if (q.brightness < PHOTO_RULES.brightnessMin || q.brightness > PHOTO_RULES.brightnessMax)
    problems.push('exposure');
  if (q.dark_share >= PHOTO_RULES.clippedShareMax) problems.push('crushed_shadows');
  if (q.bright_share >= PHOTO_RULES.clippedShareMax) problems.push('blown_highlights');
  if (q.long_edge < PHOTO_RULES.longEdgeMin) problems.push('too_small');
  if (q.sharpness < q.sharpness_threshold) problems.push('blurry');
  return problems;
}

/**
 * The sample label check (spec: Quality check, "Label visible: QR code detected in the frame;
 * required when the protocol asks for it"). `read` is the QR text found in the photo, if any.
 * Another sample's label is always a problem; no label is one only where the check-in requires it.
 * The database applies the same rule when the photo is registered.
 */
export function labelProblem(
  read: string | null,
  expected: string | null,
  required: boolean,
): 'no_label' | 'wrong_label' | null {
  const code = read?.trim() || null;
  if (code !== null && expected !== null && code !== expected) return 'wrong_label';
  if (code === null && required) return 'no_label';
  return null;
}
