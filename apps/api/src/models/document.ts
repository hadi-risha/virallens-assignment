import { Schema, model, type InferSchemaType } from 'mongoose';

export const VERSION_STATUSES = ['processing', 'ready', 'failed'] as const;
export type VersionStatus = (typeof VERSION_STATUSES)[number];

const versionSchema = new Schema(
  {
    number: { type: Number, required: true },
    filename: { type: String, required: true },
    mimeType: { type: String, required: true },
    sizeBytes: { type: Number, required: true },
    contentHash: { type: String, required: true },
    status: { type: String, enum: VERSION_STATUSES, required: true },
    error: { type: String },
    warnings: { type: [String], default: [] },
    pageCount: { type: Number },
    chunkCount: { type: Number },
    uploadedAt: { type: Date, default: Date.now },
    readyAt: { type: Date },
  },
  { _id: false },
);

const documentSchema = new Schema(
  {
    userId: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    name: { type: String, required: true },
    // The newest version that finished processing. Retrieval only ever reads this one.
    currentVersion: { type: Number, default: null },
    versions: { type: [versionSchema], default: [] },
  },
  { timestamps: true },
);

export type DocumentDoc = InferSchemaType<typeof documentSchema>;
export const DocumentModel = model('Document', documentSchema);
