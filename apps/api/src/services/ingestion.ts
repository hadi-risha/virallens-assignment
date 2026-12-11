import { logger } from '../lib/logger.js';
import { DocumentModel } from '../models/document.js';
import { Chunk } from '../models/chunk.js';
import { parseDocument, ParseError, type FileKind } from './parsing/index.js';
import { chunkDocument } from './chunker.js';
import { embed, toBuffer } from './embeddings.js';
import { scanForInjection } from './injection.js';
import type { Types } from 'mongoose';

export interface IngestionJob {
  userId: Types.ObjectId;
  documentId: Types.ObjectId;
  version: number;
  kind: FileKind;
  buffer: Buffer;
  title: string;
}

// One job at a time: embedding is CPU-bound, and a single worker keeps memory predictable.
// A production system would use a durable queue (BullMQ, SQS); see README.
let tail: Promise<void> = Promise.resolve();

export function enqueueIngestion(job: IngestionJob): void {
  tail = tail.then(() => runIngestion(job)).catch((err) => logger.error({ err }, 'ingestion queue error'));
}

async function fail(job: IngestionJob, message: string): Promise<void> {
  await Chunk.deleteMany({ documentId: job.documentId, version: job.version });
  await DocumentModel.updateOne(
    { _id: job.documentId, userId: job.userId, 'versions.number': job.version },
    { $set: { 'versions.$.status': 'failed', 'versions.$.error': message } },
  );
}

export async function runIngestion(job: IngestionJob): Promise<void> {
  const { userId, documentId, version } = job;
  try {
    const parsed = await parseDocument(job.buffer, job.kind);
    const drafts = chunkDocument(parsed.pages);
    if (drafts.length === 0) throw new ParseError('No readable text was found in this file.');

    const vectors = await embed(
      drafts.map((d) => `${job.title}\n${d.text}`),
      'passage',
    );

    await Chunk.insertMany(
      drafts.map((d, i) => ({
        userId,
        documentId,
        version,
        ordinal: i,
        page: d.page,
        text: d.text,
        embedding: toBuffer(vectors[i]!),
      })),
      { ordered: false },
    );

    // Switch to the new version in one atomic update, then remove everything older.
    // Only the version that was current when we started may be replaced by a lower
    // number, so a slow older upload can never overwrite a newer one.
    const swapped = await DocumentModel.findOneAndUpdate(
      { _id: documentId, userId, 'versions.number': version },
      {
        $set: {
          'versions.$.status': 'ready',
          'versions.$.readyAt': new Date(),
          'versions.$.pageCount': parsed.pageCount,
          'versions.$.chunkCount': drafts.length,
          'versions.$.warnings': scanForInjection(drafts.map((d) => d.text)),
        },
        $max: { currentVersion: version },
      },
      { returnDocument: 'after' },
    );

    if (!swapped) {
      // The document was deleted while we were working. Leave nothing behind.
      await Chunk.deleteMany({ documentId, version });
      return;
    }
    await Chunk.deleteMany({ documentId, version: { $ne: swapped.currentVersion } });
  } catch (err) {
    const message =
      err instanceof ParseError ? err.message : 'We could not process this file. Please try again, or upload a different copy.';
    if (!(err instanceof ParseError)) logger.error({ err, documentId: String(documentId) }, 'ingestion failed');
    await fail(job, message);
  }
}

/** On boot, anything still "processing" lost its upload buffer when the last process died. */
export async function failInterruptedJobs(): Promise<void> {
  const res = await DocumentModel.updateMany(
    { 'versions.status': 'processing' },
    {
      $set: {
        'versions.$[v].status': 'failed',
        'versions.$[v].error': 'Processing was interrupted by a server restart. Please upload the file again.',
      },
    },
    { arrayFilters: [{ 'v.status': 'processing' }] },
  );
  if (res.modifiedCount) logger.warn({ count: res.modifiedCount }, 'Marked interrupted uploads as failed');
}
