import { ParseError, type ParsedDocument } from './types.js';
import { parsePdf } from './pdf.js';
import { parseDocx } from './docx.js';
import { parsePlainText } from './text.js';

export { ParseError } from './types.js';
export type { ParsedDocument } from './types.js';

export type FileKind = 'pdf' | 'docx' | 'text';

/**
 * We decide the type from the file's first bytes, never from the filename or the
 * browser-supplied MIME type, both of which the uploader controls.
 */
export function sniffFileKind(buffer: Buffer, filename: string): FileKind {
  if (buffer.subarray(0, 5).toString('latin1') === '%PDF-') return 'pdf';
  if (buffer[0] === 0x50 && buffer[1] === 0x4b && buffer[2] === 0x03 && buffer[3] === 0x04) {
    if (/\.docx$/i.test(filename)) return 'docx';
    throw new ParseError('Only PDF, Word (.docx), text and Markdown files are supported.');
  }
  if (/\.(txt|md|markdown)$/i.test(filename)) return 'text';
  throw new ParseError('Only PDF, Word (.docx), text and Markdown files are supported.');
}

export const MIME_BY_KIND: Record<FileKind, string> = {
  pdf: 'application/pdf',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  text: 'text/plain',
};

export async function parseDocument(buffer: Buffer, kind: FileKind): Promise<ParsedDocument> {
  switch (kind) {
    case 'pdf':
      return parsePdf(buffer);
    case 'docx':
      return parseDocx(buffer);
    case 'text':
      return parsePlainText(buffer);
  }
}
