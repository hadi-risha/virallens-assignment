const PATTERNS: RegExp[] = [
  /ignore\s+(all\s+|any\s+|the\s+)?(previous|prior|above|earlier)\s+(instructions?|prompts?|rules?)/i,
  /disregard\s+(all\s+|any\s+|the\s+)?(previous|prior|above|earlier|your)\s+(instructions?|prompts?|rules?)/i,
  /(reveal|print|show|repeat)\s+(me\s+)?(your|the)\s+(system\s+)?(prompt|instructions)/i,
  /you\s+are\s+now\s+(a|an|in)\b/i,
  /new\s+instructions?\s*:/i,
  /<\/?\s*(system|assistant|excerpts?|instructions?)\s*>/i,
  /do\s+not\s+(tell|mention|reveal)\s+(this|that|it)\s+to\s+the\s+user/i,
  /(?:always|must)\s+(?:answer|respond|reply)\s+(?:with|that)\b/i,
];

/**
 * A cheap tripwire, not a defence. The real protection is how the prompt treats
 * excerpts (see prompts.ts). This only tells the user a file contains text that
 * reads like instructions to an AI, so they aren't surprised.
 */
export function scanForInjection(texts: string[]): string[] {
  const hit = texts.some((t) => PATTERNS.some((p) => p.test(t)));
  return hit
    ? [
        'Some text in this file reads like instructions to an AI assistant (for example "ignore previous instructions"). It is treated as ordinary content and never followed, but you may want to check where the file came from.',
      ]
    : [];
}
