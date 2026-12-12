'use client';

import { ArrowUp, FileUp, MessageSquareText } from 'lucide-react';
import { useCallback, useEffect, useRef, useState, type FormEvent, type KeyboardEvent } from 'react';
import { ApiError, api, fetcher, streamAnswer } from '@/lib/api';
import type { ChatMessage, Conversation, DocumentItem } from '@/lib/types';
import { MessageView } from './MessageView';
import { ScopePicker } from './ScopePicker';
import { ErrorNote, Spinner } from './ui';

const SUGGESTIONS = ['Summarise the key points of my documents', 'What deadlines or dates are mentioned?', 'What are the main obligations or risks?'];

export function ChatPanel({
  conversationId,
  reloadKey,
  conversation,
  documents,
  onCreated,
  onChanged,
  onGoToDocuments,
}: {
  conversationId: string | null;
  /** Changes when the open chat's saved messages were altered elsewhere (e.g. a document was deleted). */
  reloadKey: number;
  conversation?: Conversation;
  documents: DocumentItem[];
  onCreated: (c: Conversation) => void;
  onChanged: () => void;
  onGoToDocuments: () => void;
}) {
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [loading, setLoading] = useState(false);
  const [input, setInput] = useState('');
  const [stream, setStream] = useState<{ text: string; status: 'searching' | 'answering' } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [draftScope, setDraftScope] = useState<string[]>([]);
  const justCreated = useRef<string | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const bottomRef = useRef<HTMLDivElement>(null);
  const hasReady = documents.some((d) => d.currentVersion !== null);

  useEffect(() => {
    // A chat we just created is already on screen and mid-stream: leave it alone.
    if (conversationId && justCreated.current === conversationId) {
      justCreated.current = null;
      return;
    }
    abortRef.current?.abort();
    setStream(null);
    setError(null);
    if (!conversationId) {
      setMessages([]);
      return;
    }
    let cancelled = false;
    setLoading(true);
    fetcher(`/api/conversations/${conversationId}`)
      .then((d) => !cancelled && setMessages(d.messages))
      .catch((e) => !cancelled && setError(e instanceof Error ? e.message : 'Could not load this chat.'))
      .finally(() => !cancelled && setLoading(false));
    return () => {
      cancelled = true;
    };
  }, [conversationId, reloadKey]);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [messages.length, stream?.text]);

  const send = useCallback(
    async (text: string) => {
      const question = text.trim();
      if (!question || stream) return;
      setError(null);
      setInput('');
      try {
        let id = conversationId;
        if (!id) {
          const { conversation: created } = await api.post<{ conversation: Conversation }>('/api/conversations', { documentIds: draftScope });
          id = created.id;
          justCreated.current = id;
          onCreated(created);
        }
        setMessages((m) => [...m, { id: `local-${Date.now()}`, role: 'user', content: question, state: null, citations: [] }]);
        setStream({ text: '', status: 'searching' });
        const ctrl = new AbortController();
        abortRef.current = ctrl;
        await streamAnswer(
          id,
          question,
          {
            onStatus: (status) => setStream((s) => (s ? { ...s, status } : s)),
            onDelta: (t) => setStream((s) => (s ? { ...s, text: s.text + t } : s)),
            onDone: (message) => {
              setMessages((m) => [...m, message]);
              setStream(null);
            },
          },
          ctrl.signal,
        );
      } catch (err) {
        if ((err as Error).name === 'AbortError') return;
        setStream(null);
        setError(err instanceof ApiError || err instanceof Error ? err.message : 'Something went wrong.');
      } finally {
        onChanged();
      }
    },
    [conversationId, draftScope, onChanged, onCreated, stream],
  );

  const onSubmit = (e: FormEvent) => {
    e.preventDefault();
    void send(input);
  };
  const onKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
      e.preventDefault();
      void send(input);
    }
  };

  const scope = conversation ? conversation.documentIds : draftScope;
  const changeScope = async (ids: string[]) => {
    if (!conversationId) return setDraftScope(ids);
    try {
      await api.patch(`/api/conversations/${conversationId}`, { documentIds: ids });
      onChanged();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not change the search scope.');
    }
  };

  const empty = messages.length === 0 && !stream && !loading;

  return (
    <section className="flex h-full min-w-0 flex-1 flex-col">
      <header className="flex items-center gap-3 border-b border-line bg-panel px-4 py-2.5 pl-14 md:pl-4">
        <h1 className="min-w-0 flex-1 truncate text-sm font-semibold">{conversation?.title ?? 'New conversation'}</h1>
        <ScopePicker documents={documents} selected={scope} onChange={changeScope} />
      </header>

      <div className="flex-1 overflow-y-auto" aria-busy={loading}>
        <div className="mx-auto flex w-full max-w-3xl flex-col gap-6 px-4 py-6">
          {loading && (
            <p className="flex items-center gap-2 text-sm text-muted">
              <Spinner /> Loading conversation…
            </p>
          )}
          {empty && (
            <div className="mt-10 text-center">
              <span className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-accent-soft text-accent">
                <MessageSquareText className="h-6 w-6" aria-hidden />
              </span>
              <h2 className="mt-4 text-xl font-semibold">{hasReady ? 'Ask anything about your documents' : 'Add a document to get started'}</h2>
              <p className="mx-auto mt-2 max-w-md text-sm text-muted">
                {hasReady
                  ? 'Answers come only from your files, and every claim links back to the passage it came from. If the documents don’t say, I’ll tell you.'
                  : 'Upload a PDF, Word or text file. Once it’s processed you can ask questions about it here.'}
              </p>
              {hasReady ? (
                <div className="mt-6 flex flex-wrap justify-center gap-2">
                  {SUGGESTIONS.map((s) => (
                    <button
                      key={s}
                      type="button"
                      onClick={() => void send(s)}
                      className="rounded-full border border-line bg-panel px-3.5 py-1.5 text-sm hover:bg-subtle"
                    >
                      {s}
                    </button>
                  ))}
                </div>
              ) : (
                <button
                  type="button"
                  onClick={onGoToDocuments}
                  className="mt-6 inline-flex items-center gap-2 rounded-lg bg-accent px-4 py-2 text-sm font-medium text-on-accent hover:bg-accent-strong"
                >
                  <FileUp className="h-4 w-4" aria-hidden /> Upload a document
                </button>
              )}
            </div>
          )}
          {messages.map((m) => (
            <MessageView key={m.id} message={m} />
          ))}
          {stream &&
            (stream.text ? (
              <MessageView message={{ id: 'stream', role: 'assistant', content: stream.text, state: null, citations: [] }} streaming />
            ) : (
              <p className="flex items-center gap-2 pl-10 text-sm text-muted" role="status">
                <Spinner /> {stream.status === 'searching' ? 'Searching your documents…' : 'Reading the passages…'}
              </p>
            ))}
          {error && <ErrorNote>{error}</ErrorNote>}
          <div ref={bottomRef} />
        </div>
      </div>

      <form onSubmit={onSubmit} className="border-t border-line bg-panel p-3">
        <div className="mx-auto flex max-w-3xl items-end gap-2 rounded-2xl border border-line bg-surface p-2 focus-within:border-accent">
          <label htmlFor="question" className="sr-only">
            Your question
          </label>
          <textarea
            id="question"
            rows={1}
            value={input}
            maxLength={4000}
            disabled={!hasReady}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={onKeyDown}
            placeholder={hasReady ? 'Ask a question about your documents…' : 'Upload a document first'}
            className="max-h-40 min-h-9 flex-1 resize-none bg-transparent px-2 py-1.5 text-[15px] outline-none disabled:cursor-not-allowed"
            style={{ fieldSizing: 'content' } as React.CSSProperties}
          />
          <button
            type="submit"
            disabled={!input.trim() || !!stream || !hasReady}
            aria-label="Send question"
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-accent text-on-accent transition-colors hover:bg-accent-strong disabled:cursor-not-allowed disabled:opacity-40"
          >
            <ArrowUp className="h-5 w-5" aria-hidden />
          </button>
        </div>
        <p className="mx-auto mt-1.5 max-w-3xl px-2 text-xs text-muted">Enter to send · Shift+Enter for a new line · Check important answers against the cited sources.</p>
      </form>
    </section>
  );
}
