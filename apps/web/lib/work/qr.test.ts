import jsQR from 'jsqr';
import QRCode from 'qrcode';
import { describe, expect, it } from 'vitest';

/** The label's QR code (qrcode) must be readable by the scanner (jsQR): round trip. */
function render(text: string, scale = 6, margin = 4) {
  const { modules } = QRCode.create(text, { errorCorrectionLevel: 'M' });
  const size = (modules.size + margin * 2) * scale;
  const data = new Uint8ClampedArray(size * size * 4).fill(255);
  for (let y = 0; y < modules.size; y++)
    for (let x = 0; x < modules.size; x++) {
      if (!modules.get(x, y)) continue;
      for (let dy = 0; dy < scale; dy++)
        for (let dx = 0; dx < scale; dx++) {
          const o = (((y + margin) * scale + dy) * size + (x + margin) * scale + dx) * 4;
          data[o] = data[o + 1] = data[o + 2] = 0;
        }
    }
  return { data, size };
}

describe('sample label QR codes', () => {
  it.each(['FB-000-R001-S01', 'FB-123-R045-S12'])('%s survives encode and scan', (code) => {
    const { data, size } = render(code);
    expect(jsQR(data, size, size)?.data).toBe(code);
  });
});
