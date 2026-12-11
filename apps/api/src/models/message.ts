import { Schema, model } from 'mongoose';

const citationSchema = new Schema(
  {
    n: { type: Number, required: true },
    documentId: { type: Schema.Types.ObjectId, required: true },
    documentName: { type: String, required: true },
    version: { type: Number, required: true },
    page: { type: Number },
    snippet: { type: String, default: '' },
    removed: { type: Boolean, default: false },
  },
  { _id: false },
);

export const ANSWER_STATES = ['answered', 'no_answer', 'unverified', 'removed', 'error'] as const;

const messageSchema = new Schema(
  {
    conversationId: { type: Schema.Types.ObjectId, ref: 'Conversation', required: true, index: true },
    userId: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    role: { type: String, enum: ['user', 'assistant'], required: true },
    content: { type: String, required: true },
    citations: { type: [citationSchema], default: [] },
    state: { type: String, enum: ANSWER_STATES },
  },
  { timestamps: { createdAt: true, updatedAt: false } },
);

messageSchema.index({ 'citations.documentId': 1 });

export const Message = model('Message', messageSchema);
