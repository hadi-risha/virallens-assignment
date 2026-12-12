import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { z } from 'zod';

// Load the repo-root .env when running locally. In Docker/hosting the
// variables are already in the environment, so a missing file is fine.
const candidates = process.env.NODE_ENV === 'test' ? [] : [resolve(process.cwd(), '.env'), resolve(process.cwd(), '../../.env')];
for (const candidate of candidates) {
  if (existsSync(candidate)) {
    process.loadEnvFile(candidate);
    break;
  }
}

const schema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().default(4000),
  MONGODB_URI: z.string().min(1, 'MONGODB_URI is required'),
  JWT_SECRET: z.string().min(32, 'JWT_SECRET must be at least 32 characters'),
  WEB_ORIGIN: z.string().default('http://localhost:3000'),
  TRUST_PROXY: z.coerce.number().int().default(0),
  ANTHROPIC_API_KEY: z.string().optional(),
  ANTHROPIC_MODEL: z.string().default('claude-opus-5-5'),
  // Optional: use any OpenAI-compatible chat API instead of Anthropic (Gemini, Groq, OpenRouter, Ollama...).
  LLM_PROVIDER: z.enum(['anthropic', 'openai-compatible']).default('anthropic'),
  LLM_BASE_URL: z.string().optional(),
  LLM_API_KEY: z.string().optional(),
  LLM_MODEL: z.string().optional(),
  EMBEDDING_MODEL: z.string().default('Xenova/bge-small-en-v1.5'),
  MAX_UPLOAD_MB: z.coerce.number().positive().default(25),
  MAX_DOCS_PER_USER: z.coerce.number().int().positive().default(50),
  MAX_PAGES: z.coerce.number().int().positive().default(600),
  MIN_RELEVANCE: z.coerce.number().min(0).max(1).default(0.5),
  TOP_K: z.coerce.number().int().min(1).max(20).default(8),
});

const parsed = schema.safeParse(process.env);
if (!parsed.success) {
  const issues = parsed.error.issues.map((i) => `  - ${i.path.join('.')}: ${i.message}`).join('\n');
  throw new Error(`Invalid environment configuration:\n${issues}`);
}

export const env = {
  ...parsed.data,
  isProd: parsed.data.NODE_ENV === 'production',
  // Secure cookies need https. Following WEB_ORIGIN keeps plain-http local Docker runs working.
  cookieSecure: parsed.data.WEB_ORIGIN.startsWith('https://'),
  // Empty strings from .env files should count as "not set".
  ANTHROPIC_API_KEY: parsed.data.ANTHROPIC_API_KEY || undefined,
  LLM_BASE_URL: parsed.data.LLM_BASE_URL || undefined,
  LLM_API_KEY: parsed.data.LLM_API_KEY || undefined,
  LLM_MODEL: parsed.data.LLM_MODEL || undefined,
};
