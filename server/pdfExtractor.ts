import { extractText } from 'unpdf';

export const MAX_EXTRACTED_TEXT_CHARS = 48000;
export const MAX_PDF_BYTES = 5 * 1024 * 1024;

export class PdfExtractionError extends Error {
  readonly statusCode: number;

  constructor(message: string, statusCode = 400) {
    super(message);
    this.name = 'PdfExtractionError';
    this.statusCode = statusCode;
  }
}

export interface PdfExtractionResult {
  text: string;
  totalPages: number;
  truncated: boolean;
}

export function hasPdfMagicHeader(buffer: Buffer): boolean {
  if (!Buffer.isBuffer(buffer) || buffer.length < 5) return false;
  const headerSlice = buffer.subarray(0, Math.min(1024, buffer.length)).toString('latin1');
  return headerSlice.includes('%PDF-');
}

export function normalizeExtractedPdfText(raw: string): string {
  return raw
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n')
    .replace(/[^\S\n]+/g, ' ')
    .replace(/ *\n */g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

export async function extractTextFromPdf(
  buffer: Buffer
): Promise<PdfExtractionResult> {
  if (!Buffer.isBuffer(buffer) || buffer.length === 0) {
    throw new PdfExtractionError('Uploaded PDF file is empty.', 400);
  }
  if (buffer.length > MAX_PDF_BYTES) {
    throw new PdfExtractionError('PDF exceeds the 5 MB upload limit.', 400);
  }
  if (!hasPdfMagicHeader(buffer)) {
    throw new PdfExtractionError(
      'Invalid PDF file: missing %PDF- header.',
      400
    );
  }

  let totalPages = 0;
  let rawText = '';
  try {
    const extracted = await extractText(new Uint8Array(buffer), {
      mergePages: true,
    });
    totalPages = Number(extracted.totalPages || 0);
    rawText = typeof extracted.text === 'string' ? extracted.text : '';
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err || '');
    if (/password|encrypt/i.test(msg)) {
      throw new PdfExtractionError(
        'Password-protected or encrypted PDFs cannot be extracted. Please upload an unlocked PDF.',
        422
      );
    }
    throw new PdfExtractionError(
      'Unable to parse this PDF file. Please verify the PDF is valid and uncorrupted.',
      422
    );
  }

  const cleaned = normalizeExtractedPdfText(rawText);
  if (!cleaned) {
    throw new PdfExtractionError(
      'No extractable text found in this PDF. Scanned image-only PDFs without an embedded text layer cannot be indexed yet.',
      422
    );
  }

  const truncated = cleaned.length > MAX_EXTRACTED_TEXT_CHARS;
  return {
    text: cleaned.slice(0, MAX_EXTRACTED_TEXT_CHARS),
    totalPages: Math.max(1, totalPages),
    truncated,
  };
}
