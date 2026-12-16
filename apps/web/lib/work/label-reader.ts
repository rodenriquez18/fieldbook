import jsQR from 'jsqr';

/**
 * Read a sample label's QR code from an image (spec: Quality check, "Label visible: QR code detected
 * in the frame"). The image is drawn at most `maxEdge` pixels on its long side: large enough for a
 * label at arm's length, small enough to run live on a phone. Returns the code read, or null.
 */
export function readLabel(
  source: CanvasImageSource,
  width: number,
  height: number,
  maxEdge = 1280,
): string | null {
  if (width === 0 || height === 0) return null;
  const scale = Math.min(1, maxEdge / Math.max(width, height));
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(width * scale));
  c.height = Math.max(1, Math.round(height * scale));
  const ctx = c.getContext('2d', { willReadFrequently: true });
  if (!ctx) return null;
  ctx.drawImage(source, 0, 0, c.width, c.height);
  const img = ctx.getImageData(0, 0, c.width, c.height);
  const found = jsQR(img.data, img.width, img.height, { inversionAttempts: 'attemptBoth' });
  const text = found?.data.trim();
  return text ? text : null;
}
