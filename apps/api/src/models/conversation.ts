import { Schema, model } from 'mongoose';

const conversationSchema = new Schema(
  {
    userId: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    title: { type: String, required: true, maxlength: 120 },
    // Empty means "search all my documents".
    documentIds: { type: [Schema.Types.ObjectId], default: [] },
  },
  { timestamps: true },
);

export const Conversation = model('Conversation', conversationSchema);
