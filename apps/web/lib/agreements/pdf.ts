import 'server-only';
import { PDFDocument, StandardFonts, rgb, type PDFFont } from 'pdf-lib';

/**
 * The signed agreement as a PDF (spec: Signing, step 3): the frozen text, its SHA-256
 * fingerprint and the acceptance record. Rendered on demand from the database, so both sides
 * always download the same content.
 */
export interface SignedAgreement {
  readonly title: string;
  readonly termsText: string;
  readonly termsSha256: string;
  readonly synthetic: boolean;
  readonly acceptance: {
    readonly fullName: string;
    readonly jobTitle: string;
    readonly acceptedAt: string;
    readonly ipAddress: string;
    readonly userAgent: string;
    readonly version: number;
  } | null;
}

const A4 = { width: 595.28, height: 841.89 };
const MARGIN = 56;
const SIZE = 10;
const LEADING = 14;

/** Helvetica covers WinAnsi only; replace anything else so the PDF never fails to render. */
function printable(text: string): string {
  return text
    .replace(/µ/g, 'u')
    .replace(/[‘’]/g, "'")
    .replace(/[“”]/g, '"')
    .replace(/[–—]/g, '-')
    .replace(/[^\x20-\x7E\u00A0-\u00FF]/g, '?');
}

function wrap(text: string, font: PDFFont, size: number, width: number): string[] {
  const out: string[] = [];
  for (const paragraph of printable(text).split('\n')) {
    let line = '';
    for (const word of paragraph.split(' ')) {
      const next = line ? `${line} ${word}` : word;
      if (font.widthOfTextAtSize(next, size) <= width) line = next;
      else {
        if (line) out.push(line);
        line = word;
      }
    }
    out.push(line);
  }
  return out;
}

export async function signedAgreementPdf(a: SignedAgreement): Promise<Uint8Array> {
  const pdf = await PDFDocument.create();
  pdf.setTitle(printable(a.title));
  pdf.setProducer('Fieldbook');
  pdf.setCreator('Fieldbook');
  const font = await pdf.embedFont(StandardFonts.Helvetica);
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold);
  const mono = await pdf.embedFont(StandardFonts.Courier);
  const width = A4.width - MARGIN * 2;
  let page = pdf.addPage([A4.width, A4.height]);
  let y = A4.height - MARGIN;
  const ink = rgb(0.1, 0.1, 0.1);

  const line = (text: string, f: PDFFont = font, size = SIZE) => {
    if (y < MARGIN + LEADING) {
      page = pdf.addPage([A4.width, A4.height]);
      y = A4.height - MARGIN;
    }
    page.drawText(text, { x: MARGIN, y, size, font: f, color: ink });
    y -= LEADING;
  };

  for (const l of wrap(a.title, bold, 14, width)) line(l, bold, 14);
  y -= 6;
  if (a.synthetic) line('SYNTHETIC DEMO - not a contract, no money is ever paid.', bold);
  for (const l of wrap(a.termsText, font, SIZE, width)) line(l);
  y -= LEADING;
  line('Fingerprint (SHA-256) of this version', bold);
  line(a.termsSha256, mono, 8.5);
  y -= LEADING / 2;
  line('Acceptance', bold);
  if (a.acceptance) {
    const r = a.acceptance;
    for (const text of [
      `Accepted by ${r.fullName}, ${r.jobTitle}`,
      `At ${r.acceptedAt} (version ${r.version})`,
      `IP address ${r.ipAddress || 'not recorded'}`,
      `Device ${r.userAgent || 'not recorded'}`,
    ]) {
      for (const l of wrap(text, font, SIZE, width)) line(l);
    }
  } else {
    line('Not accepted yet.');
  }
  return pdf.save();
}
