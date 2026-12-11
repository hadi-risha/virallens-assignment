import mammoth from 'mammoth';
import { cleanText } from '../../lib/sanitize.js';
import { ParseError, type ParsedDocument } from './types.js';
import { textToBlocks } from './text.js';

export async function parseDocx(buffer: Buffer): Promise<ParsedDocument> {
  let value: string;
  try {
    ({ value } = await mammoth.extractRawText({ buffer }));
  } catch {
    throw new ParseError('This Word file could not be read. It may be damaged or password protected.');
  }
  const blocks = textToBlocks(cleanText(value));
  if (blocks.length === 0) throw new ParseError('No text was found in this Word file.');
  return { pages: [{ blocks }] };
}
