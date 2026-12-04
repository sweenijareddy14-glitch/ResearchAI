import test from 'node:test';
import assert from 'node:assert/strict';
import {
  MAX_EXTRACTED_TEXT_CHARS,
  PdfExtractionError,
  extractTextFromPdf,
  hasPdfMagicHeader,
  normalizeExtractedPdfText,
} from './pdfExtractor.js';

export function buildSamplePdfBuffer(textContent: string): Buffer {
  const escaped = textContent
    .replace(/\\/g, '\\\\')
    .replace(/\(/g, '\\(')
    .replace(/\)/g, '\\)');

  const streamBody = `BT\n/F1 12 Tf\n72 720 Td\n(${escaped}) Tj\nET`;
  const objects = [
    '1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n',
    '2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n',
    '3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>\nendobj\n',
    `4 0 obj\n<< /Length ${Buffer.byteLength(streamBody, 'ascii')} >>\nstream\n${streamBody}\nendstream\nendobj\n`,
    '5 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>\nendobj\n',
  ];

  let pdf = '%PDF-1.4\n';
  const offsets: number[] = [0];
  for (const obj of objects) {
    offsets.push(Buffer.byteLength(pdf, 'ascii'));
    pdf += obj;
  }

  const xrefOffset = Buffer.byteLength(pdf, 'ascii');
  pdf += `xref\n0 ${objects.length + 1}\n`;
  pdf += '0000000000 65535 f \n';
  for (let i = 1; i < offsets.length; i++) {
    pdf += `${String(offsets[i]).padStart(10, '0')} 00000 n \n`;
  }
  pdf += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`;
  return Buffer.from(pdf, 'ascii');
}

test('hasPdfMagicHeader validates %PDF- header', () => {
  assert.equal(hasPdfMagicHeader(Buffer.from('%PDF-1.7\n...')), true);
  assert.equal(hasPdfMagicHeader(Buffer.from('not a pdf')), false);
  assert.equal(hasPdfMagicHeader(Buffer.alloc(0)), false);
});

test('normalizeExtractedPdfText normalizes whitespace cleanly', () => {
  const cleaned = normalizeExtractedPdfText('  Line   one  \r\n\r\n\r\n  Line\t\ttwo  ');
  assert.equal(cleaned, 'Line one\n\nLine two');
});

test('extractTextFromPdf extracts genuine text from a real PDF buffer', async () => {
  const samplePdf = buildSamplePdfBuffer('Solar battery degradation benchmark 2026');
  const result = await extractTextFromPdf(samplePdf);
  assert.equal(result.totalPages, 1);
  assert.equal(result.truncated, false);
  assert.match(result.text, /Solar battery degradation benchmark 2026/);
});

test('extractTextFromPdf rejects spoofed non-PDF buffers with status 400', async () => {
  await assert.rejects(
    () => extractTextFromPdf(Buffer.from('Plain text pretending to be PDF')),
    (err: unknown) =>
      err instanceof PdfExtractionError &&
      err.statusCode === 400 &&
      err.message.includes('%PDF')
  );
});

test('extractTextFromPdf rejects image-only/empty text PDFs with clear error', async () => {
  const emptyTextPdf = buildSamplePdfBuffer('   ');
  await assert.rejects(
    () => extractTextFromPdf(emptyTextPdf),
    (err: unknown) =>
      err instanceof PdfExtractionError &&
      err.statusCode === 422 &&
      err.message.includes('No extractable text')
  );
});

test('MAX_EXTRACTED_TEXT_CHARS fits safely inside Firestore 50k limit', () => {
  assert.ok(MAX_EXTRACTED_TEXT_CHARS <= 50000);
});
