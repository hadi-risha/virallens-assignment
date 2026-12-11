export interface CitationCheck {
  /** Answer text with any marker that points at a non-existent excerpt removed. */
  text: string;
  /** Distinct excerpt numbers (1-based) that were validly cited, in order of first use. */
  cited: number[];
}

const MARKER = /\[(\d{1,3}(?:\s*,\s*\d{1,3})*)\]/g;

/**
 * The model is told to cite excerpt numbers, but it is the code that decides what
 * counts: a citation that does not match a real retrieved excerpt is dropped, so the
 * UI can never show a source the answer wasn't actually built from.
 */
export function verifyCitations(answer: string, excerptCount: number): CitationCheck {
  const cited: number[] = [];
  const text = answer.replace(MARKER, (_m, group: string) => {
    const valid = group
      .split(',')
      .map((s) => Number(s.trim()))
      .filter((n) => n >= 1 && n <= excerptCount);
    for (const n of valid) if (!cited.includes(n)) cited.push(n);
    return valid.map((n) => `[${n}]`).join('');
  });
  return { text, cited };
}

export const stripCitations = (text: string) => text.replace(MARKER, '').replace(/\s{2,}/g, ' ').trim();
