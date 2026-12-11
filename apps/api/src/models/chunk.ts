import { Schema, model } from 'mongoose';

const chunkSchema = new Schema({
  userId: { type: Schema.Types.ObjectId, required: true },
  documentId: { type: Schema.Types.ObjectId, required: true },
  version: { type: Number, required: true },
  ordinal: { type: Number, required: true },
  page: { type: Number },
  text: { type: String, required: true },
  // Float32 vector, normalised, stored as raw bytes (half the size of a number array).
  embedding: { type: Buffer, required: true },
});

chunkSchema.index({ userId: 1, documentId: 1, version: 1 });
// Keyword half of hybrid search. userId is an equality prefix, so every $text
// query is scoped to one user inside the index itself.
chunkSchema.index({ userId: 1, text: 'text' });

export const Chunk = model('Chunk', chunkSchema);
