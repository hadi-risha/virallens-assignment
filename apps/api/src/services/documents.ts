import { createHash } from 'node:crypto';
import type { Types } from 'mongoose';
import { env } from '../config/env.js';
import { AppError, conflict, notFound } from '../lib/errors.js';
import { DocumentModel } from '../models/document.js';
import { Chunk } from '../models/chunk.js';
import { Message } from '../models/message.js';
import { Conversation } from '../models/conversation.js';
import { MIME_BY_KIND, ParseError, sniffFileKind } from './parsing/index.js';
import { enqueueIngestion } from './ingestion.js';

export const REMOVED_ANSWER_TEXT = 'This answer was removed because it was based on a document you deleted.';

interface UploadInput {
  userId: Types.ObjectId;
  filename: string;
  buffer: Buffer;
  /** When set, the upload becomes a new version of this document. */
  documentId?: Types.ObjectId;
}

function cleanFilename(name: string): string {
  // Multer decodes names as latin1; browsers send UTF-8.
  const decoded = Buffer.from(name, 'latin1').toString('utf8');
  const base = (decoded.includes('�') ? name : decoded).split(/[\\/]/).pop() ?? 'document';
  return base.replace(/[\u0000-\u001F]/g, '').slice(0, 200) || 'document';
}

export async function uploadDocument({ userId, filename: rawName, buffer, documentId }: UploadInput) {
  const filename = cleanFilename(rawName);
  if (buffer.length === 0) throw new AppError(400, 'EMPTY_FILE', 'That file is empty.');

  let kind;
  try {
    kind = sniffFileKind(buffer, filename);
  } catch (err) {
    if (err instanceof ParseError) throw new AppError(415, 'UNSUPPORTED_TYPE', err.message);
    throw err;
  }
  const contentHash = createHash('sha256').update(buffer).digest('hex');

  let doc = documentId ? await DocumentModel.findOne({ _id: documentId, userId }) : null;
  if (documentId && !doc) throw notFound('Document');

  if (!doc) {
    const sameName = await DocumentModel.findOne({ userId, name: filename }).collation({ locale: 'en', strength: 2 });
    if (sameName) {
      throw conflict(
        `You already have a document called "${sameName.name}". Upload it as a new version to replace it.`,
        'DUPLICATE_NAME',
        { documentId: String(sameName._id) },
      );
    }
    if ((await DocumentModel.countDocuments({ userId })) >= env.MAX_DOCS_PER_USER) {
      throw new AppError(403, 'DOC_LIMIT', `You can keep up to ${env.MAX_DOCS_PER_USER} documents. Delete one to add another.`);
    }
  } else {
    const current = doc.versions.find((v) => v.number === doc!.currentVersion);
    if (current && current.contentHash === contentHash) {
      throw conflict('This file is identical to the current version, so nothing was changed.', 'UNCHANGED');
    }
    if (doc.versions.some((v) => v.status === 'processing')) {
      throw conflict('The previous upload is still being processed. Please wait a moment.', 'BUSY');
    }
  }

  const number = (doc?.versions.reduce((max, v) => Math.max(max, v.number), 0) ?? 0) + 1;
  const version = {
    number,
    filename,
    mimeType: MIME_BY_KIND[kind],
    sizeBytes: buffer.length,
    contentHash,
    status: 'processing' as const,
    warnings: [] as string[],
  };

  if (doc) {
    doc.versions.push(version);
    doc.name = filename;
    await doc.save();
  } else {
    doc = await DocumentModel.create({ userId, name: filename, versions: [version] });
  }

  enqueueIngestion({ userId, documentId: doc._id, version: number, kind, buffer, title: filename });
  return doc;
}

export async function listDocuments(userId: Types.ObjectId) {
  return DocumentModel.find({ userId }).sort({ updatedAt: -1 }).lean();
}

export async function getDocument(userId: Types.ObjectId, id: Types.ObjectId) {
  const doc = await DocumentModel.findOne({ _id: id, userId }).lean();
  if (!doc) throw notFound('Document');
  return doc;
}

/**
 * Hard delete. After this returns there is no chunk, no embedding and no stored
 * file for the document, and answers that cited it no longer carry its text.
 */
export async function deleteDocument(userId: Types.ObjectId, id: Types.ObjectId): Promise<void> {
  const doc = await DocumentModel.findOne({ _id: id, userId });
  if (!doc) throw notFound('Document');

  await Chunk.deleteMany({ userId, documentId: id });
  await scrubCitations(userId, { documentId: id });
  await Conversation.updateMany({ userId, documentIds: id }, { $pull: { documentIds: id } });
  await DocumentModel.deleteOne({ _id: id, userId });
  // An upload still in flight notices the missing document and cleans up after itself.
  await Chunk.deleteMany({ userId, documentId: id });
}

async function scrubCitations(userId: Types.ObjectId, { documentId }: { documentId: Types.ObjectId }) {
  // Answers built from the deleted file would otherwise keep its text in quotes and paraphrase.
  await Message.updateMany(
    { userId, role: 'assistant', 'citations.documentId': documentId },
    { $set: { content: REMOVED_ANSWER_TEXT, citations: [], state: 'removed' } },
  );
}

export async function deleteAllUserData(userId: Types.ObjectId): Promise<void> {
  await Promise.all([
    Chunk.deleteMany({ userId }),
    Message.deleteMany({ userId }),
    Conversation.deleteMany({ userId }),
    DocumentModel.deleteMany({ userId }),
  ]);
  // Second pass catches an upload that finished while we were deleting.
  await Chunk.deleteMany({ userId });
}

export function toDocumentDto(doc: {
  _id: unknown;
  name: string;
  currentVersion?: number | null;
  versions: Array<{
    number: number;
    filename: string;
    sizeBytes: number;
    status: string;
    error?: string | null;
    warnings?: string[];
    pageCount?: number | null;
    chunkCount?: number | null;
    uploadedAt?: Date | null;
    readyAt?: Date | null;
  }>;
  updatedAt?: Date;
}) {
  const latest = doc.versions.reduce<(typeof doc.versions)[number] | undefined>(
    (best, v) => (!best || v.number > best.number ? v : best),
    undefined,
  );
  const active = doc.versions.find((v) => v.number === doc.currentVersion);
  return {
    id: String(doc._id),
    name: doc.name,
    currentVersion: doc.currentVersion ?? null,
    // What the user sees as "the state of this document": the newest upload.
    status: latest?.status ?? 'failed',
    error: latest?.status === 'failed' ? (latest.error ?? null) : null,
    // True when a newer upload failed and answers still come from an older version.
    usingOlderVersion: Boolean(latest && active && latest.number > active.number && latest.status === 'failed'),
    warnings: active?.warnings ?? [],
    pageCount: active?.pageCount ?? null,
    sizeBytes: active?.sizeBytes ?? latest?.sizeBytes ?? 0,
    versions: [...doc.versions]
      .sort((a, b) => b.number - a.number)
      .map((v) => ({
        number: v.number,
        filename: v.filename,
        status: v.status,
        error: v.error ?? null,
        sizeBytes: v.sizeBytes,
        uploadedAt: v.uploadedAt,
        isCurrent: v.number === doc.currentVersion,
      })),
    updatedAt: doc.updatedAt,
  };
}
