import { cleanText } from '../../lib/sanitize.js';
import { ParseError, type Block, type ParsedDocument } from './types.js';

export function textToBlocks(text: string): Block[] {
  const blocks: Block[] = [];
  for (const para of text.split(/\n{2,}/)) {
    const lines = para.split('\n').filter((l) => l.trim());
    if (lines.length === 0) continue;
    // Markdown tables: keep the rows together so header and values stay related.
    if (lines.length >= 2 && lines.every((l) => l.trim().startsWith('|'))) {
      blocks.push({ kind: 'table', text: lines.map((l) => l.trim().replace(/^\||\|$/g, '').trim()).filter((l) => !/^[-:| ]+$/.test(l)).join('\n') });
    } else {
      blocks.push({ kind: 'text', text: lines.join(' ') });
    }
  }
  return blocks;
}

export function parsePlainText(buffer: Buffer): ParsedDocument {
  let raw: string;
  try {
    raw = new TextDecoder('utf-8', { fatal: true }).decode(buffer);
  } catch {
    throw new ParseError('This file is not valid UTF-8 text.');
  }
  if (raw.includes('\u0000')) throw new ParseError('This file looks like binary data, not text.');
  const blocks = textToBlocks(cleanText(raw));
  if (blocks.length === 0) throw new ParseError('This file is empty.');
  return { pages: [{ blocks }] };
}
