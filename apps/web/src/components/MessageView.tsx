'use client';

import clsx from 'clsx';
import { AlertTriangle, BookOpen, FileText, Trash2 } from 'lucide-react';
import { useMemo, useRef, useState } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import type { ChatMessage } from '@/lib/types';

/**
 * Model output is untrusted. Raw HTML is never rendered, images are dropped (they can
 * leak data through the request they make), and links are shown as plain text. The
 * only interactive element is our own citation chip.
 */
function Answer({ text, cited, onCite }: { text: string; cited: Set<number>; onCite: (n: number) => void }) {
  const source = useMemo(() => text.replace(/\[(\d{1,3})\]/g, (m, n) => (cited.has(Number(n)) ? `[${n}](cite:${n})` : m)), [text, cited]);
  return (
    <div className="prose-answer text-[15px] leading-relaxed">
      <ReactMarkdown
        remarkPlugins={[remarkGfm]}
        urlTransform={(url) => url}
        components={{
          a: ({ href, children }) => {
            if (href?.startsWith('cite:')) {
              const n = Number(href.slice(5));
              return (
                <button
                  type="button"
                  onClick={() => onCite(n)}
                  aria-label={`Show source ${n}`}
                  className="mx-0.5 inline-flex h-5 min-w-5 items-center justify-center rounded-md bg-accent-soft px-1 align-text-top text-xs font-semibold text-accent hover:bg-accent hover:text-on-accent"
                >
                  {n}
                </button>
              );
            }
            return <span>{children}</span>;
          },
          img: () => null,
        }}
      >
        {source}
      </ReactMarkdown>
    </div>
  );
}

export function MessageView({ message, streaming = false }: { message: ChatMessage; streaming?: boolean }) {
  const [open, setOpen] = useState(false);
  const [highlight, setHighlight] = useState<number | null>(null);
  const refs = useRef<Record<number, HTMLLIElement | null>>({});
  const cited = useMemo(() => new Set(message.citations.map((c) => c.n)), [message.citations]);

  if (message.role === 'user') {
    return (
      <div className="flex justify-end">
        <p className="max-w-[85%] whitespace-pre-wrap rounded-2xl rounded-br-md bg-accent px-4 py-2.5 text-[15px] text-on-accent">
          {message.content}
        </p>
      </div>
    );
  }

  const showSource = (n: number) => {
    setOpen(true);
    setHighlight(n);
    requestAnimationFrame(() => refs.current[n]?.scrollIntoView({ block: 'nearest', behavior: 'smooth' }));
  };

  return (
    <div className="flex gap-3">
      <span className="mt-1 flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-accent-soft text-accent">
        <BookOpen className="h-4 w-4" aria-hidden />
      </span>
      <div className="min-w-0 max-w-[85%] flex-1">
        {message.state === 'removed' ? (
          <p className="flex items-center gap-2 text-sm italic text-muted">
            <Trash2 className="h-4 w-4 shrink-0" aria-hidden />
            {message.content}
          </p>
        ) : (
          <>
            <div className={clsx(message.state === 'no_answer' && 'text-muted')}>
              <Answer text={message.content} cited={cited} onCite={showSource} />
              {streaming && <span className="ml-0.5 inline-block h-4 w-1.5 animate-pulse bg-accent align-middle" aria-hidden />}
            </div>
            {message.state === 'unverified' && (
              <p className="mt-2 flex items-start gap-2 rounded-lg bg-warn-soft px-3 py-2 text-sm text-warn">
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
                No source was cited for this answer, so it can&apos;t be checked against your documents. Please verify it yourself.
              </p>
            )}
            {message.citations.length > 0 && (
              <details open={open} onToggle={(e) => setOpen(e.currentTarget.open)} className="mt-3 rounded-lg border border-line bg-panel">
                <summary className="cursor-pointer select-none px-3 py-2 text-sm font-medium text-muted hover:text-fg">
                  Sources ({message.citations.length})
                </summary>
                <ul className="divide-y divide-line border-t border-line">
                  {message.citations.map((c) => (
                    <li
                      key={c.n}
                      ref={(el) => {
                        refs.current[c.n] = el;
                      }}
                      className={clsx('px-3 py-2.5 text-sm', highlight === c.n && 'bg-accent-soft')}
                    >
                      <div className="flex items-center gap-2 font-medium">
                        <span className="flex h-5 min-w-5 items-center justify-center rounded-md bg-accent-soft px-1 text-xs font-semibold text-accent">
                          {c.n}
                        </span>
                        <FileText className="h-4 w-4 shrink-0 text-muted" aria-hidden />
                        <span className="truncate">{c.documentName}</span>
                        <span className="shrink-0 text-xs font-normal text-muted">
                          v{c.version}
                          {c.page ? ` · page ${c.page}` : ''}
                        </span>
                      </div>
                      <blockquote className="mt-1.5 max-h-40 overflow-auto whitespace-pre-wrap border-l-2 border-line pl-3 text-[13px] leading-relaxed text-muted">
                        {c.snippet}
                      </blockquote>
                    </li>
                  ))}
                </ul>
              </details>
            )}
          </>
        )}
      </div>
    </div>
  );
}
