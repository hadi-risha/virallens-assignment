export interface Block {
  kind: 'text' | 'table';
  text: string;
}

export interface ParsedPage {
  /** 1-based page number; undefined for formats without pages. */
  page?: number;
  blocks: Block[];
}

export interface ParsedDocument {
  pages: ParsedPage[];
  pageCount?: number;
}

export class ParseError extends Error {
  /** Message is safe to show to the user. */
  constructor(message: string) {
    super(message);
  }
}
