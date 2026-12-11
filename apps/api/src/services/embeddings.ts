import { env } from '../config/env.js';
import { logger } from '../lib/logger.js';

type Extractor = (inputs: string[], opts: { pooling: 'cls' | 'mean'; normalize: boolean }) => Promise<{ data: Float32Array; dims: number[] }>;

let extractorPromise: Promise<Extractor> | null = null;

// bge models are trained with this prefix on the query side only.
const QUERY_PREFIX = 'Represent this sentence for searching relevant passages: ';
const BATCH = 16;

async function getExtractor(): Promise<Extractor> {
  extractorPromise ??= (async () => {
    logger.info({ model: env.EMBEDDING_MODEL }, 'Loading embedding model (first run downloads it)');
    const { pipeline } = await import('@huggingface/transformers');
    const make = pipeline as unknown as (task: string, model: string, opts: object) => Promise<Extractor>;
    return make('feature-extraction', env.EMBEDDING_MODEL, { dtype: 'q8' });
  })().catch((err) => {
    extractorPromise = null; // let the next call retry instead of caching a failure
    throw err;
  });
  return extractorPromise;
}

/** Returns one normalised Float32 vector per input, so cosine similarity is a dot product. */
export async function embed(texts: string[], kind: 'passage' | 'query'): Promise<Float32Array[]> {
  const extract = await getExtractor();
  const out: Float32Array[] = [];
  for (let i = 0; i < texts.length; i += BATCH) {
    const batch = texts.slice(i, i + BATCH).map((t) => (kind === 'query' ? QUERY_PREFIX + t : t));
    const result = await extract(batch, { pooling: 'cls', normalize: true });
    const dim = result.dims[1]!;
    for (let j = 0; j < batch.length; j++) out.push(result.data.slice(j * dim, (j + 1) * dim));
  }
  return out;
}

export const toBuffer = (v: Float32Array): Buffer => Buffer.from(v.buffer, v.byteOffset, v.byteLength);
export const fromBuffer = (b: Buffer): Float32Array =>
  new Float32Array(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength));

export function dot(a: Float32Array, b: Float32Array): number {
  let sum = 0;
  const n = Math.min(a.length, b.length);
  for (let i = 0; i < n; i++) sum += a[i]! * b[i]!;
  return sum;
}
