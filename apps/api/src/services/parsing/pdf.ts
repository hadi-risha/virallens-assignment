import { env } from '../../config/env.js';
import { cleanText } from '../../lib/sanitize.js';
import { ParseError, type Block, type ParsedDocument } from './types.js';

interface RawItem {
  str: string;
  transform: number[];
  width: number;
  height: number;
}

interface Line {
  y: number;
  height: number;
  cells: string[];
}

const median = (values: number[]) => {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.floor(sorted.length / 2)] ?? 10;
};

/**
 * PDFs have no notion of rows or columns, only positioned strings. We rebuild
 * lines from the y coordinate, and split a line into cells wherever there is a
 * gap wider than a word space. Rows with several cells that sit on top of each
 * other become a table block, written as "a | b | c" so the relationship between
 * a value and its column survives chunking and embedding.
 */
export function buildLines(items: RawItem[]): Line[] {
  const usable = items.filter((i) => i.str.trim().length > 0);
  if (usable.length === 0) return [];
  const tol = Math.max(2, median(usable.map((i) => i.height || 10)) * 0.5);

  const sorted = [...usable].sort((a, b) => b.transform[5]! - a.transform[5]! || a.transform[4]! - b.transform[4]!);
  const rows: RawItem[][] = [];
  let rowY = Number.NaN;
  for (const item of sorted) {
    const y = item.transform[5]!;
    if (rows.length === 0 || Math.abs(y - rowY) > tol) {
      rows.push([item]);
      rowY = y;
    } else {
      rows[rows.length - 1]!.push(item);
    }
  }

  return rows.map((row) => {
    row.sort((a, b) => a.transform[4]! - b.transform[4]!);
    const height = Math.max(...row.map((i) => i.height || 10));
    const cells: string[] = [];
    let current = '';
    let prevEnd = Number.NaN;
    for (const item of row) {
      const x = item.transform[4]!;
      const gap = x - prevEnd;
      if (current === '') {
        current = item.str;
      } else if (gap > height * 0.9) {
        cells.push(current.trim());
        current = item.str;
      } else if (gap > height * 0.12 && !current.endsWith(' ') && !item.str.startsWith(' ')) {
        current += ' ' + item.str;
      } else {
        current += item.str;
      }
      prevEnd = x + item.width;
    }
    if (current.trim()) cells.push(current.trim());
    return { y: row[0]!.transform[5]!, height, cells };
  });
}

export function linesToBlocks(lines: Line[]): Block[] {
  const blocks: Block[] = [];
  let para: string[] = [];
  let table: string[] = [];
  let prev: Line | undefined;

  const flushPara = () => {
    if (para.length === 0) return;
    // Re-join words that were hyphenated across a line break.
    const text = para.join('\n').replace(/(\w)-\n(\w)/g, '$1$2').replace(/\n/g, ' ');
    blocks.push({ kind: 'text', text });
    para = [];
  };
  const flushTable = () => {
    if (table.length >= 2) blocks.push({ kind: 'table', text: table.join('\n') });
    else if (table.length === 1) para.push(table[0]!.replace(/ \| /g, '  '));
    table = [];
  };

  for (const line of lines) {
    const isRow = line.cells.length >= 2;
    const bigGap = prev ? prev.y - line.y > Math.max(prev.height, line.height) * 1.7 : false;
    if (isRow) {
      flushPara();
      table.push(line.cells.join(' | '));
    } else {
      if (table.length) {
        flushTable();
        if (para.length) flushPara();
      }
      if (bigGap) flushPara();
      para.push(line.cells[0] ?? '');
    }
    prev = line;
  }
  flushTable();
  flushPara();
  return blocks.map((b) => ({ ...b, text: b.kind === 'table' ? b.text : cleanText(b.text) })).filter((b) => b.text.length > 0);
}

export async function parsePdf(buffer: Buffer): Promise<ParsedDocument> {
  // The legacy build runs on plain Node without needing a canvas.
  const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');
  const task = pdfjs.getDocument({
    data: new Uint8Array(buffer),
    disableFontFace: true,
    useSystemFonts: true,
    verbosity: 0,
  });
  let doc;
  try {
    doc = await task.promise;
  } catch (err) {
    await task.destroy().catch(() => undefined);
    const name = (err as { name?: string }).name;
    if (name === 'PasswordException') throw new ParseError('This PDF is password protected. Remove the password and upload it again.');
    throw new ParseError('This PDF could not be read. It may be damaged.');
  }

  if (doc.numPages > env.MAX_PAGES) {
    await task.destroy();
    throw new ParseError(`This PDF has ${doc.numPages} pages. The limit is ${env.MAX_PAGES}.`);
  }

  const pages: ParsedDocument['pages'] = [];
  let chars = 0;
  try {
    for (let n = 1; n <= doc.numPages; n++) {
      const page = await doc.getPage(n);
      const content = await page.getTextContent();
      const items = content.items.filter((i): i is typeof i & RawItem => 'str' in i) as unknown as RawItem[];
      const blocks = linesToBlocks(buildLines(items));
      chars += blocks.reduce((sum, b) => sum + b.text.length, 0);
      pages.push({ page: n, blocks });
      page.cleanup();
    }
  } finally {
    await task.destroy();
  }

  if (chars < 40) {
    throw new ParseError(
      'No selectable text was found in this PDF. It looks like a scan or a set of images, and text recognition (OCR) is not supported yet.',
    );
  }
  return { pages, pageCount: pages.length };
}
