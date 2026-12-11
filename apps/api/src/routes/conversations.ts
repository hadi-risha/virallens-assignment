import { Router, type Response } from 'express';
import { z } from 'zod';
import { Types } from 'mongoose';
import { requireAuth } from '../middleware/auth.js';
import { chatLimiter } from '../middleware/rateLimit.js';
import { AppError, notFound } from '../lib/errors.js';
import { parseObjectId } from '../lib/objectId.js';
import { Conversation } from '../models/conversation.js';
import { Message } from '../models/message.js';
import { DocumentModel } from '../models/document.js';
import { askQuestion, type ChatEvent } from '../services/chat.js';
import { logger } from '../lib/logger.js';

export const conversationsRouter = Router();
conversationsRouter.use(requireAuth);

const scopeSchema = z.array(z.string()).max(100);

async function resolveScope(userId: Types.ObjectId, ids: string[]): Promise<Types.ObjectId[]> {
  const objectIds = ids.map((id) => parseObjectId(id, 'Document'));
  const unique = [...new Map(objectIds.map((o) => [String(o), o])).values()];
  if (unique.length && (await DocumentModel.countDocuments({ userId, _id: { $in: unique } })) !== unique.length) {
    throw notFound('Document');
  }
  return unique;
}

const toDto = (c: { _id: unknown; title: string; documentIds?: unknown[]; updatedAt?: Date; createdAt?: Date }) => ({
  id: String(c._id),
  title: c.title,
  documentIds: (c.documentIds ?? []).map(String),
  updatedAt: c.updatedAt,
});

conversationsRouter.get('/', async (req, res) => {
  const rows = await Conversation.find({ userId: req.userId }).sort({ updatedAt: -1 }).limit(100).lean();
  res.json({ conversations: rows.map(toDto) });
});

conversationsRouter.post('/', async (req, res) => {
  const { documentIds } = z.object({ documentIds: scopeSchema.default([]) }).parse(req.body ?? {});
  const convo = await Conversation.create({
    userId: req.userId,
    title: 'New conversation',
    documentIds: await resolveScope(req.userId, documentIds),
  });
  res.status(201).json({ conversation: toDto(convo) });
});

conversationsRouter.get('/:id', async (req, res) => {
  const id = parseObjectId(req.params.id, 'Conversation');
  const convo = await Conversation.findOne({ _id: id, userId: req.userId }).lean();
  if (!convo) throw notFound('Conversation');
  const messages = await Message.find({ conversationId: id, userId: req.userId }).sort({ createdAt: 1 }).lean();
  res.json({
    conversation: toDto(convo),
    messages: messages.map((m) => ({
      id: String(m._id),
      role: m.role,
      content: m.content,
      state: m.state ?? null,
      citations: m.citations.map((c) => ({ ...c, documentId: String(c.documentId) })),
      createdAt: m.createdAt,
    })),
  });
});

conversationsRouter.patch('/:id', async (req, res) => {
  const id = parseObjectId(req.params.id, 'Conversation');
  const body = z.object({ documentIds: scopeSchema.optional(), title: z.string().trim().min(1).max(120).optional() }).parse(req.body);
  const update: Record<string, unknown> = {};
  if (body.title) update.title = body.title;
  if (body.documentIds) update.documentIds = await resolveScope(req.userId, body.documentIds);
  const convo = await Conversation.findOneAndUpdate({ _id: id, userId: req.userId }, { $set: update }, { returnDocument: 'after' }).lean();
  if (!convo) throw notFound('Conversation');
  res.json({ conversation: toDto(convo) });
});

conversationsRouter.delete('/:id', async (req, res) => {
  const id = parseObjectId(req.params.id, 'Conversation');
  const convo = await Conversation.findOneAndDelete({ _id: id, userId: req.userId });
  if (!convo) throw notFound('Conversation');
  await Message.deleteMany({ conversationId: id, userId: req.userId });
  res.status(204).end();
});

// Server-sent events: status -> delta* -> done, or error.
conversationsRouter.post('/:id/messages', chatLimiter, async (req, res: Response) => {
  const id = parseObjectId(req.params.id, 'Conversation');
  const { content } = z.object({ content: z.string().trim().min(1, 'ask a question').max(4000, 'keep it under 4000 characters') }).parse(req.body);
  const convo = await Conversation.findOne({ _id: id, userId: req.userId }).lean();
  if (!convo) throw notFound('Conversation');

  res.writeHead(200, {
    'Content-Type': 'text/event-stream; charset=utf-8',
    'Cache-Control': 'no-cache, no-transform',
    Connection: 'keep-alive',
    'X-Accel-Buffering': 'no',
  });
  const abort = new AbortController();
  res.on('close', () => abort.abort());
  const emit = (e: ChatEvent) => {
    if (!res.writableEnded) res.write(`event: ${e.type}\ndata: ${JSON.stringify(e)}\n\n`);
  };

  try {
    await askQuestion({
      userId: req.userId,
      conversationId: id,
      documentIds: (convo.documentIds ?? []) as Types.ObjectId[],
      question: content,
      emit,
      signal: abort.signal,
    });
  } catch (err) {
    if (!abort.signal.aborted) {
      const known = err instanceof AppError;
      if (!known) logger.error({ err }, 'chat failed');
      emit({
        type: 'error',
        code: known ? err.code : 'INTERNAL',
        message: known ? err.message : 'Something went wrong while answering. Please try again.',
      });
    }
  } finally {
    res.end();
  }
});
