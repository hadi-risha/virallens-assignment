import type { Types } from 'mongoose';
import { env } from '../config/env.js';
import { Conversation } from '../models/conversation.js';
import { Message } from '../models/message.js';
import { retrieve, type Passage } from './retrieval.js';
import { INSUFFICIENT, SYSTEM_PROMPT, buildUserTurn } from './prompts.js';
import { stripCitations, verifyCitations } from './citations.js';
import { streamCompletion, type ChatTurn } from './llm.js';

export const NO_ANSWER_TEXT =
  "I couldn't find anything about that in your documents, so I'd rather not guess. Try rephrasing, or check that the right document is selected and finished processing.";
const REFUSAL_TEXT = 'The AI service declined to answer this request. Try rephrasing your question.';
const HISTORY_TURNS = 6;
const SNIPPET_CHARS = 700;

export type ChatEvent =
  | { type: 'status'; value: 'searching' | 'answering' }
  | { type: 'delta'; text: string }
  | { type: 'done'; message: unknown }
  | { type: 'error'; code: string; message: string };

interface AskParams {
  userId: Types.ObjectId;
  conversationId: Types.ObjectId;
  documentIds: Types.ObjectId[];
  question: string;
  emit: (e: ChatEvent) => void;
  signal: AbortSignal;
}

async function loadHistory(conversationId: Types.ObjectId, userId: Types.ObjectId): Promise<ChatTurn[]> {
  const rows = await Message.find({ conversationId, userId, state: { $ne: 'removed' } })
    .sort({ createdAt: -1 })
    .limit(HISTORY_TURNS)
    .lean();
  const turns = rows
    .reverse()
    .map((m) => ({ role: m.role, content: m.role === 'assistant' ? stripCitations(m.content) : m.content }) as ChatTurn);
  while (turns[0]?.role === 'assistant') turns.shift();
  return turns;
}

export async function askQuestion({ userId, conversationId, documentIds, question, emit, signal }: AskParams): Promise<void> {
  const history = await loadHistory(conversationId, userId);
  await Message.create({ conversationId, userId, role: 'user', content: question });

  emit({ type: 'status', value: 'searching' });
  // Short follow-ups like "and in 2023?" only make sense with the previous question.
  const lastUser = [...history].reverse().find((t) => t.role === 'user')?.content;
  const searchQuery = question.length < 40 && lastUser ? `${lastUser} ${question}` : question;
  const { passages } = await retrieve({ userId, query: searchQuery, documentIds });
  if (signal.aborted) return;

  const finish = async (content: string, state: 'answered' | 'no_answer' | 'unverified', used: Passage[], numbers: number[]) => {
    const citations = numbers.map((n) => {
      const p = used[n - 1]!;
      return {
        n,
        documentId: p.documentId,
        documentName: p.documentName,
        version: p.version,
        page: p.page,
        snippet: p.text.slice(0, SNIPPET_CHARS),
      };
    });
    const saved = await Message.create({ conversationId, userId, role: 'assistant', content, citations, state });
    const convo = await Conversation.findOneAndUpdate({ _id: conversationId, userId }, { $set: { updatedAt: new Date() } });
    if (convo && convo.title === 'New conversation') {
      await Conversation.updateOne({ _id: conversationId, userId }, { $set: { title: question.slice(0, 60) } });
    }
    emit({ type: 'done', message: saved.toJSON() });
  };

  if (passages.length === 0) {
    emit({ type: 'delta', text: NO_ANSWER_TEXT });
    await finish(NO_ANSWER_TEXT, 'no_answer', [], []);
    return;
  }

  emit({ type: 'status', value: 'answering' });
  const turns: ChatTurn[] = [...history, { role: 'user', content: buildUserTurn(question, passages) }];

  // Hold back the first few characters so the "I can't answer" sentinel never flashes on screen.
  let buffered = '';
  let decided = false;
  let insufficient = false;
  const onText = (delta: string) => {
    if (decided) return emit({ type: 'delta', text: delta });
    buffered += delta;
    const probe = buffered.trimStart();
    if (probe.startsWith(INSUFFICIENT)) {
      insufficient = true;
      decided = true;
    } else if (!INSUFFICIENT.startsWith(probe)) {
      decided = true;
      emit({ type: 'delta', text: buffered });
    }
  };

  const { text, refused } = await streamCompletion({ system: SYSTEM_PROMPT, messages: turns, onText, signal });
  if (signal.aborted) return;

  if (refused) {
    emit({ type: 'delta', text: REFUSAL_TEXT });
    await finish(REFUSAL_TEXT, 'no_answer', [], []);
    return;
  }
  if (insufficient || text.trim().length === 0) {
    emit({ type: 'delta', text: NO_ANSWER_TEXT });
    await finish(NO_ANSWER_TEXT, 'no_answer', [], []);
    return;
  }
  if (!decided) emit({ type: 'delta', text: buffered });

  const { text: verified, cited } = verifyCitations(text.trim(), passages.length);
  // An answer with no valid citation can't be checked by the user, so we label it as such.
  await finish(verified, cited.length > 0 ? 'answered' : 'unverified', passages, cited);
}

export const _internals = { env };
