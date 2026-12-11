import { Router } from 'express';
import { z } from 'zod';
import { requireAuth } from '../middleware/auth.js';
import { upload } from '../middleware/upload.js';
import { uploadLimiter } from '../middleware/rateLimit.js';
import { badRequest } from '../lib/errors.js';
import { parseObjectId } from '../lib/objectId.js';
import { deleteDocument, getDocument, listDocuments, toDocumentDto, uploadDocument } from '../services/documents.js';

export const documentsRouter = Router();
documentsRouter.use(requireAuth);

documentsRouter.get('/', async (req, res) => {
  const docs = await listDocuments(req.userId);
  res.json({ documents: docs.map(toDocumentDto) });
});

documentsRouter.post('/', uploadLimiter, upload.single('file'), async (req, res) => {
  if (!req.file) throw badRequest('Choose a file to upload.', 'NO_FILE');
  const doc = await uploadDocument({ userId: req.userId, filename: req.file.originalname, buffer: req.file.buffer });
  res.status(202).json({ document: toDocumentDto(doc.toObject()) });
});

documentsRouter.get('/:id', async (req, res) => {
  const doc = await getDocument(req.userId, parseObjectId(req.params.id, 'Document'));
  res.json({ document: toDocumentDto(doc) });
});

// Uploading a newer file for an existing document. Older text stops being used the
// moment the new version is ready, and is deleted then.
documentsRouter.post('/:id/versions', uploadLimiter, upload.single('file'), async (req, res) => {
  if (!req.file) throw badRequest('Choose a file to upload.', 'NO_FILE');
  const documentId = parseObjectId(z.string().parse(req.params.id), 'Document');
  const doc = await uploadDocument({ userId: req.userId, filename: req.file.originalname, buffer: req.file.buffer, documentId });
  res.status(202).json({ document: toDocumentDto(doc.toObject()) });
});

documentsRouter.delete('/:id', async (req, res) => {
  await deleteDocument(req.userId, parseObjectId(req.params.id, 'Document'));
  res.status(204).end();
});
