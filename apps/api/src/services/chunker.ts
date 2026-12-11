import type { ParsedPage } from './parsing/types.js';

export interface ChunkDraft {
  page?: number;
  text: string;
}

export interface ChunkOptions {
  target: number;
  max: number;
  overlap: number;
}

export const DEFAULT_CHUNK_OPTIONS: ChunkOptions = { target: 1000, max: 1500, overlap: 150 };

/** Splits long text into sentence-sized units, falling back to words for run-on text. */
function toUnits(text: string, max: number): string[] {
  if (text.length <= max) return [text];
  const sentences = text.split(/(?<=[.!?])\s+/);
  const units: string[] = [];
  for (const s of sentences) {
    if (s.length <= max) {
      units.push(s);
      continue;
    }
    let buf = '';
    for (const word of s.split(' ')) {
      if (word.length > max) {
        if (buf) units.push(buf);
        for (let i = 0; i < word.length; i += max) units.push(word.slice(i, i + max));
        buf = '';
      } else if ((buf + ' ' + word).length > max) {
        units.push(buf);
        buf = word;
      } else {
        buf = buf ? buf + ' ' + word : word;
      }
    }
    if (buf) units.push(buf);
  }
  return units;
}

function chunkText(paragraphs: string[], opts: ChunkOptions): string[] {
  const units = paragraphs.flatMap((p) => toUnits(p, opts.max));
  const out: string[] = [];
  let current: string[] = [];
  let length = 0;

  const flush = () => {
    if (current.length) out.push(current.join(' '));
  };

  for (const unit of units) {
    if (length + unit.length > opts.target && current.length) {
      flush();
      // Carry the last unit forward so a fact split across the boundary is found by either chunk.
      const tail = current[current.length - 1]!;
      current = tail.length <= opts.overlap ? [tail] : [];
      length = current.reduce((n, u) => n + u.length, 0);
    }
    current.push(unit);
    length += unit.length + 1;
  }
  // Don't emit a chunk that only contains the carried-over overlap.
  if (current.length && !(out.length && current.length === 1 && out[out.length - 1]!.endsWith(current[0]!))) flush();
  return out;
}

/**
 * Tables are packed by rows, and the header row is repeated at the top of every
 * chunk. Without it, a chunk of numbers from page 40 has no idea what its columns mean.
 */
function chunkTable(text: string, opts: ChunkOptions): string[] {
  const rows = text.split('\n');
  if (rows.length === 0) return [];
  const header = rows[0]!;
  const out: string[] = [];
  let current: string[] = [];
  let length = 0;
  for (const row of rows.slice(1)) {
    if (length + row.length > opts.max && current.length) {
      out.push([header, ...current].join('\n'));
      current = [];
      length = 0;
    }
    current.push(row.length > opts.max ? row.slice(0, opts.max) : row);
    length += row.length + 1;
  }
  if (current.length || rows.length === 1) out.push([header, ...current].join('\n'));
  return out;
}

export function chunkDocument(pages: ParsedPage[], options: Partial<ChunkOptions> = {}): ChunkDraft[] {
  const opts = { ...DEFAULT_CHUNK_OPTIONS, ...options };
  const chunks: ChunkDraft[] = [];

  for (const page of pages) {
    let paragraphs: string[] = [];
    const flushText = () => {
      for (const text of chunkText(paragraphs, opts)) {
        if (text.trim().length >= 15) chunks.push({ page: page.page, text });
      }
      paragraphs = [];
    };
    for (const block of page.blocks) {
      if (block.kind === 'text') {
        paragraphs.push(block.text);
      } else {
        flushText();
        for (const text of chunkTable(block.text, opts)) chunks.push({ page: page.page, text });
      }
    }
    flushText();
  }
  return chunks;
}
