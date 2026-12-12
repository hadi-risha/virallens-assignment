'use client';

import clsx from 'clsx';
import { AlertTriangle, CheckCircle2, ChevronDown, FileText, History, RefreshCw, Trash2, UploadCloud, X } from 'lucide-react';
import { useRef, useState, type DragEvent } from 'react';
import { ApiError, api, formatBytes } from '@/lib/api';
import type { DocumentItem } from '@/lib/types';
import { Badge, Button, Dialog, Spinner } from './ui';

const MAX_MB = 25;
const ACCEPT = '.pdf,.docx,.txt,.md,.markdown';

interface Notice {
  id: number;
  text: string;
}

export function DocumentsPanel({
  documents,
  onChanged,
  onDeleted,
}: {
  documents: DocumentItem[];
  onChanged: (doc?: DocumentItem) => void;
  onDeleted: () => void;
}) {
  const [notices, setNotices] = useState<Notice[]>([]);
  const [dragging, setDragging] = useState(false);
  const [uploading, setUploading] = useState<string[]>([]);
  const [replace, setReplace] = useState<{ file: File; documentId: string; name: string } | null>(null);
  const [toDelete, setToDelete] = useState<DocumentItem | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [expanded, setExpanded] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const noticeId = useRef(0);

  const notify = (text: string) => setNotices((n) => [...n, { id: ++noticeId.current, text }]);

  async function upload(file: File, documentId?: string) {
    if (file.size > MAX_MB * 1024 * 1024) return notify(`"${file.name}" is larger than ${MAX_MB} MB.`);
    if (!/\.(pdf|docx|txt|md|markdown)$/i.test(file.name)) return notify(`"${file.name}" isn't supported. Use PDF, Word (.docx), text or Markdown.`);
    setUploading((names) => [...names, file.name]);
    try {
      const res = await api.upload<{ document: DocumentItem }>(documentId ? `/api/documents/${documentId}/versions` : '/api/documents', file);
      onChanged(res?.document);
    } catch (err) {
      if (err instanceof ApiError && err.code === 'DUPLICATE_NAME') {
        setReplace({ file, documentId: String(err.details.documentId), name: file.name });
      } else {
        notify(err instanceof Error ? `${file.name}: ${err.message}` : `${file.name}: upload failed.`);
      }
    } finally {
      setUploading((names) => {
        const i = names.indexOf(file.name);
        return i < 0 ? names : [...names.slice(0, i), ...names.slice(i + 1)];
      });
    }
  }

  async function uploadMany(files: FileList | File[]) {
    for (const f of Array.from(files)) await upload(f);
  }

  const onDrop = (e: DragEvent) => {
    e.preventDefault();
    setDragging(false);
    if (e.dataTransfer.files.length) void uploadMany(e.dataTransfer.files);
  };

  async function confirmDelete() {
    if (!toDelete) return;
    setDeleting(true);
    try {
      await api.delete(`/api/documents/${toDelete.id}`);
      onChanged();
      onDeleted();
      setToDelete(null);
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Could not delete the document.');
      setToDelete(null);
    } finally {
      setDeleting(false);
    }
  }

  return (
    <div className="flex h-full flex-col gap-3">
      <div
        onDragOver={(e) => {
          e.preventDefault();
          setDragging(true);
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={onDrop}
        className={clsx('rounded-xl border-2 border-dashed p-4 text-center transition-colors', dragging ? 'border-accent bg-accent-soft' : 'border-line')}
      >
        <UploadCloud className="mx-auto h-6 w-6 text-muted" aria-hidden />
        <p className="mt-1 text-sm">
          Drop files here or{' '}
          <button type="button" onClick={() => inputRef.current?.click()} className="font-medium text-accent hover:underline">
            browse
          </button>
        </p>
        <p className="mt-0.5 text-xs text-muted">PDF, Word, text or Markdown · up to {MAX_MB} MB</p>
        <input
          ref={inputRef}
          type="file"
          multiple
          accept={ACCEPT}
          className="sr-only"
          aria-label="Upload documents"
          onChange={(e) => {
            if (e.target.files) void uploadMany(e.target.files);
            e.target.value = '';
          }}
        />
      </div>

      {uploading.length > 0 && (
        <ul className="space-y-2" role="status" aria-live="polite">
          {uploading.map((name, i) => (
            <li key={`${name}-${i}`} className="flex items-center gap-2.5 rounded-xl border border-line bg-panel p-3 text-sm">
              <Spinner className="h-4 w-4 shrink-0" />
              <span className="min-w-0 flex-1 truncate" title={name}>
                Uploading {name}…
              </span>
            </li>
          ))}
        </ul>
      )}

      {notices.map((n) => (
        <div key={n.id} role="alert" className="flex items-start gap-2 rounded-lg bg-danger-soft px-3 py-2 text-sm text-danger">
          <span className="flex-1">{n.text}</span>
          <button type="button" aria-label="Dismiss" onClick={() => setNotices((all) => all.filter((x) => x.id !== n.id))}>
            <X className="h-4 w-4" aria-hidden />
          </button>
        </div>
      ))}

      {documents.length === 0 && uploading.length === 0 ? (
        <p className="px-1 text-sm text-muted">No documents yet. Your files are private to your account and are never used to answer anyone else.</p>
      ) : (
        <ul className="-mx-1 flex-1 space-y-2 overflow-y-auto px-1 pb-2">
          {documents.map((d) => (
            <li key={d.id} className="rounded-xl border border-line bg-panel p-3">
              <div className="flex items-start gap-2.5">
                <FileText className="mt-0.5 h-5 w-5 shrink-0 text-muted" aria-hidden />
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-medium" title={d.name}>
                    {d.name}
                  </p>
                  <p className="mt-0.5 text-xs text-muted">
                    {d.currentVersion ? `Version ${d.currentVersion}` : 'No usable version'}
                    {d.pageCount ? ` · ${d.pageCount} pages` : ''} · {formatBytes(d.sizeBytes)}
                  </p>
                </div>
                {d.status === 'processing' && (
                  <Badge tone="accent">
                    <Spinner className="h-3 w-3" /> Processing
                  </Badge>
                )}
                {d.status === 'ready' && (
                  <Badge tone="ok">
                    <CheckCircle2 className="h-3 w-3" aria-hidden /> Ready
                  </Badge>
                )}
                {d.status === 'failed' && <Badge tone="danger">Failed</Badge>}
              </div>

              {d.error && <p className="mt-2 rounded-md bg-danger-soft px-2.5 py-1.5 text-xs text-danger">{d.error}</p>}
              {d.usingOlderVersion && (
                <p className="mt-2 rounded-md bg-warn-soft px-2.5 py-1.5 text-xs text-warn">
                  Your newest upload failed, so answers still come from version {d.currentVersion}.
                </p>
              )}
              {d.warnings.map((w) => (
                <p key={w} className="mt-2 flex gap-1.5 rounded-md bg-warn-soft px-2.5 py-1.5 text-xs text-warn">
                  <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden /> {w}
                </p>
              ))}

              <div className="mt-2.5 flex items-center gap-1">
                <label
                  className={clsx(
                    'inline-flex cursor-pointer items-center gap-1.5 rounded-md px-2 py-1 text-xs font-medium text-muted hover:bg-subtle hover:text-fg',
                    d.status === 'processing' && 'pointer-events-none opacity-50',
                  )}
                >
                  <RefreshCw className="h-3.5 w-3.5" aria-hidden /> New version
                  <input
                    type="file"
                    accept={ACCEPT}
                    className="sr-only"
                    disabled={d.status === 'processing'}
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      if (f) void upload(f, d.id);
                      e.target.value = '';
                    }}
                  />
                </label>
                {d.versions.length > 1 && (
                  <button
                    type="button"
                    onClick={() => setExpanded(expanded === d.id ? null : d.id)}
                    aria-expanded={expanded === d.id}
                    className="inline-flex items-center gap-1.5 rounded-md px-2 py-1 text-xs font-medium text-muted hover:bg-subtle hover:text-fg"
                  >
                    <History className="h-3.5 w-3.5" aria-hidden /> History
                    <ChevronDown className={clsx('h-3 w-3 transition-transform', expanded === d.id && 'rotate-180')} aria-hidden />
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setToDelete(d)}
                  className="ml-auto inline-flex items-center gap-1.5 rounded-md px-2 py-1 text-xs font-medium text-muted hover:bg-danger-soft hover:text-danger"
                >
                  <Trash2 className="h-3.5 w-3.5" aria-hidden /> Delete
                </button>
              </div>

              {expanded === d.id && (
                <ul className="mt-2 space-y-1 border-t border-line pt-2 text-xs">
                  {d.versions.map((v) => (
                    <li key={v.number} className="flex items-center gap-2">
                      <span className="font-medium">v{v.number}</span>
                      <span className="min-w-0 flex-1 truncate text-muted">{v.filename}</span>
                      {v.isCurrent && <Badge tone="ok">Used for answers</Badge>}
                      {!v.isCurrent && v.status === 'ready' && <Badge tone="neutral">Replaced</Badge>}
                      {v.status === 'failed' && <Badge tone="danger">Failed</Badge>}
                      {v.status === 'processing' && <Badge tone="accent">Processing</Badge>}
                    </li>
                  ))}
                </ul>
              )}
            </li>
          ))}
        </ul>
      )}

      <Dialog open={!!replace} onClose={() => setReplace(null)} title="Replace the existing document?">
        <p>
          You already have <strong className="text-fg">{replace?.name}</strong>. Uploading it again creates a new version. Once it&apos;s processed, answers use only the
          new version and the old text is deleted.
        </p>
        <div className="mt-4 flex justify-end gap-2">
          <Button onClick={() => setReplace(null)}>Cancel</Button>
          <Button
            variant="primary"
            onClick={() => {
              const r = replace;
              setReplace(null);
              if (r) void upload(r.file, r.documentId);
            }}
          >
            Upload as new version
          </Button>
        </div>
      </Dialog>

      <Dialog open={!!toDelete} onClose={() => setToDelete(null)} title="Delete this document?">
        <p>
          <strong className="text-fg">{toDelete?.name}</strong> and all of its versions will be permanently deleted. Answers in your chats that used it will be removed too.
          This can&apos;t be undone.
        </p>
        <div className="mt-4 flex justify-end gap-2">
          <Button onClick={() => setToDelete(null)}>Cancel</Button>
          <Button variant="danger" loading={deleting} onClick={confirmDelete}>
            Delete permanently
          </Button>
        </div>
      </Dialog>
    </div>
  );
}
