import type { Types } from 'mongoose';
import { env } from '../config/env.js';
import { Chunk } from '../models/chunk.js';
import { DocumentModel } from '../models/document.js';
import { dot, embed, fromBuffer } from './embeddings.js';

export interface Passage {
  chunkId: string;
  documentId: string;
  documentName: string;
  version: number;
  page?: number;
  text: string;
  /** Cosine similarity to the question, 0..1. */
  score: number;
}

export interface RetrievalResult {
  passages: Passage[];
  /** How many documents were eligible (have a ready version). */
  searchedDocuments: number;
}

const CANDIDATES = 30;
const RRF_K = 60;

const keywordQuery = (q: string) => q.replace(/"/g, ' ').replace(/(^|\s)-+/g, '$1').trim();

/**
 * Hybrid search: meaning (embeddings) plus exact words (Mongo text index), merged with
 * reciprocal rank fusion. Meaning finds paraphrases; the keyword side catches part
 * numbers, clause ids and figures that embeddings blur together.
 *
 * Privacy and freshness are enforced here in one place: every query is filtered by
 * userId, and only the current ready version of each document is searchable.
 */
export async function retrieve(params: {
  userId: Types.ObjectId;
  query: string;
  documentIds?: Types.ObjectId[];
  topK?: number;
}): Promise<RetrievalResult> {
  const { userId, query, documentIds = [], topK = env.TOP_K } = params;

  const docs = await DocumentModel.find({
    userId,
    currentVersion: { $ne: null },
    ...(documentIds.length ? { _id: { $in: documentIds } } : {}),
  })
    .select('name currentVersion')
    .lean();
  if (docs.length === 0) return { passages: [], searchedDocuments: 0 };

  const scope = {
    userId,
    $or: docs.map((d) => ({ documentId: d._id, version: d.currentVersion as number })),
  };

  const [queryVec] = await embed([query], 'query');

  const vectorScores = new Map<string, number>();
  for await (const c of Chunk.find(scope).select('embedding').lean().cursor()) {
    vectorScores.set(String(c._id), dot(queryVec!, fromBuffer(c.embedding as unknown as Buffer)));
  }
  const vectorRanked = [...vectorScores.entries()].sort((a, b) => b[1] - a[1]).slice(0, CANDIDATES);

  const kw = keywordQuery(query);
  const keywordRanked = kw
    ? await Chunk.find({ ...scope, $text: { $search: kw } }, { score: { $meta: 'textScore' } })
        .sort({ score: { $meta: 'textScore' } })
        .limit(CANDIDATES)
        .select('_id')
        .lean()
    : [];

  const fused = new Map<string, number>();
  vectorRanked.forEach(([id], rank) => fused.set(id, (fused.get(id) ?? 0) + 1 / (RRF_K + rank)));
  keywordRanked.forEach((c, rank) => fused.set(String(c._id), (fused.get(String(c._id)) ?? 0) + 1 / (RRF_K + rank)));
  const keywordIds = new Set(keywordRanked.map((c) => String(c._id)));

  const bestScore = vectorRanked[0]?.[1] ?? 0;
  const winners = [...fused.entries()]
    .sort((a, b) => b[1] - a[1])
    .map(([id]) => id)
    // Drop clearly unrelated passages instead of handing the model noise to cite.
    .filter((id) => (vectorScores.get(id) ?? 0) >= env.MIN_RELEVANCE * 0.75 || keywordIds.has(id))
    .slice(0, topK);

  // Nothing close in meaning and no exact-word match: say so rather than guess.
  if (bestScore < env.MIN_RELEVANCE && keywordRanked.length === 0) return { passages: [], searchedDocuments: docs.length };

  const rows = await Chunk.find({ _id: { $in: winners }, userId }).select('-embedding').lean();
  const byId = new Map(rows.map((r) => [String(r._id), r]));
  const nameById = new Map(docs.map((d) => [String(d._id), d.name]));

  const passages: Passage[] = [];
  for (const id of winners) {
    const row = byId.get(id);
    if (!row) continue;
    passages.push({
      chunkId: id,
      documentId: String(row.documentId),
      documentName: nameById.get(String(row.documentId)) ?? 'Document',
      version: row.version,
      page: row.page ?? undefined,
      text: row.text,
      score: vectorScores.get(id) ?? 0,
    });
  }
  return { passages, searchedDocuments: docs.length };
}
