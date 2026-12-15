import 'server-only';
import { PDFDocument, StandardFonts, rgb } from 'pdf-lib';
import QRCode from 'qrcode';

/**
 * Printable sample labels (spec: Samples and chain of custody, step 2): A4 sheet, 3 × 7 labels of
 * 63.5 × 38.1 mm (a standard label sheet). Each shows the sample ID, its QR code, program, run,
 * storage condition and next observation date. Never the manufacturer's name or research details.
 */
export interface Label {
  readonly code: string;
  readonly program: string;
  readonly run: string;
  readonly storage: string;
  readonly nextObservation: string | null;
  readonly synthetic: boolean;
}

const MM = 72 / 25.4;
const PAGE = { width: 210 * MM, height: 297 * MM };
const LABEL = { width: 63.5 * MM, height: 38.1 * MM };
const MARGIN = { left: 7.2 * MM, top: 15.1 * MM, gap: 2.5 * MM };

/** Helvetica covers WinAnsi only; replace anything else so a label never fails to print. */
function printable(text: string): string {
  return text.replace(/\u00B5/g, 'u').replace(/[^\x20-\x7E\u00A0-\u00FF]/g, '?');
}

export async function labelsPdf(labels: readonly Label[]): Promise<Uint8Array> {
  const pdf = await PDFDocument.create();
  pdf.setTitle('Fieldbook sample labels');
  pdf.setProducer('Fieldbook');
  pdf.setCreator('Fieldbook');
  const font = await pdf.embedFont(StandardFonts.Helvetica);
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold);
  let page = pdf.addPage([PAGE.width, PAGE.height]);
  for (const [i, l] of labels.entries()) {
    const slot = i % 21;
    if (i > 0 && slot === 0) page = pdf.addPage([PAGE.width, PAGE.height]);
    const col = slot % 3;
    const row = Math.floor(slot / 3);
    const x = MARGIN.left + col * (LABEL.width + MARGIN.gap);
    const y = PAGE.height - MARGIN.top - (row + 1) * LABEL.height;
    const png = await QRCode.toBuffer(l.code, {
      type: 'png',
      errorCorrectionLevel: 'M',
      margin: 1,
      width: 300,
    });
    const qr = await pdf.embedPng(png);
    const q = 30 * MM;
    page.drawImage(qr, { x: x + 2 * MM, y: y + (LABEL.height - q) / 2, width: q, height: q });
    const tx = x + 34 * MM;
    let ty = y + LABEL.height - 8 * MM;
    page.drawText(printable(l.code), { x: tx, y: ty, size: 9, font: bold, color: rgb(0, 0, 0) });
    const lines = [
      `Program ${l.program} / Run ${l.run}`,
      printable(l.storage).slice(0, 34),
      l.nextObservation ? `Next check: ${l.nextObservation}` : '',
      l.synthetic ? 'SYNTHETIC DEMO' : '',
    ].filter(Boolean);
    for (const line of lines) {
      ty -= 4.5 * MM;
      page.drawText(printable(line), { x: tx, y: ty, size: 7, font, color: rgb(0, 0, 0) });
    }
  }
  return pdf.save({ useObjectStreams: false });
}

/** One sample's QR code as a PNG (Ben: "download barcodes for testing"); the file is named by its ID. */
export async function labelPng(code: string): Promise<Uint8Array> {
  return new Uint8Array(
    await QRCode.toBuffer(code, { type: 'png', width: 600, margin: 4, errorCorrectionLevel: 'M' }),
  );
}
