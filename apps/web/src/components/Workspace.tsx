'use client';

import clsx from 'clsx';
import { FileText, LogOut, Menu, MessageSquarePlus, Trash2, UserX, X } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useState } from 'react';
import useSWR from 'swr';
import { ApiError, api, fetcher } from '@/lib/api';
import type { Conversation, DocumentItem, User } from '@/lib/types';
import { ChatPanel } from './ChatPanel';
import { DocumentsPanel } from './DocumentsPanel';
import { Button, Dialog, ErrorNote, Spinner } from './ui';

type Tab = 'chats' | 'docs';

export function Workspace() {
  const router = useRouter();
  const [activeId, setActiveId] = useState<string | null>(null);
  const [tab, setTab] = useState<Tab>('chats');
  const [drawer, setDrawer] = useState(false);
  const [deletingChat, setDeletingChat] = useState<Conversation | null>(null);
  const [accountDialog, setAccountDialog] = useState(false);
  const [password, setPassword] = useState('');
  const [accountError, setAccountError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const me = useSWR<{ user: User }>('/api/auth/me', fetcher, { shouldRetryOnError: false, revalidateOnFocus: false });
  const docs = useSWR<{ documents: DocumentItem[] }>(me.data ? '/api/documents' : null, fetcher, {
    // Keep polling while anything is still being processed.
    refreshInterval: (d) => (d?.documents.some((x) => x.status === 'processing') ? 1500 : 0),
  });
  const convos = useSWR<{ conversations: Conversation[] }>(me.data ? '/api/conversations' : null, fetcher);

  useEffect(() => {
    if (me.error instanceof ApiError && me.error.status === 401) router.replace('/login');
  }, [me.error, router]);

  // Restore the open chat after a refresh.
  useEffect(() => {
    const c = new URLSearchParams(window.location.search).get('c');
    if (c) setActiveId(c);
  }, []);

  const select = useCallback((id: string | null) => {
    setActiveId(id);
    setDrawer(false);
    window.history.replaceState(null, '', id ? `/app?c=${id}` : '/app');
  }, []);

  const { mutate: refreshConvos } = convos;
  const { mutate: refreshDocs } = docs;
  // Show an uploaded file straight away from the server's reply, then let the refresh confirm it.
  const onDocsChanged = useCallback(
    (doc?: DocumentItem) => {
      if (!doc) return void refreshDocs();
      void refreshDocs(
        (current) => {
          const rest = (current?.documents ?? []).filter((d) => d.id !== doc.id);
          return { documents: [doc, ...rest] };
        },
        { revalidate: true },
      );
    },
    [refreshDocs],
  );
  // Deleting a document rewrites past answers on the server, so reload the open chat to show that.
  const [chatReload, setChatReload] = useState(0);
  const onDocDeleted = useCallback(() => {
    setChatReload((n) => n + 1);
    void refreshConvos();
  }, [refreshConvos]);
  const onChatChanged = useCallback(() => void refreshConvos(), [refreshConvos]);
  const onCreated = useCallback(
    (c: Conversation) => {
      setActiveId(c.id);
      window.history.replaceState(null, '', `/app?c=${c.id}`);
      void refreshConvos();
    },
    [refreshConvos],
  );

  async function signOut() {
    await api.post('/api/auth/logout');
    router.replace('/login');
  }

  async function deleteChat() {
    if (!deletingChat) return;
    await api.delete(`/api/conversations/${deletingChat.id}`).catch(() => undefined);
    if (activeId === deletingChat.id) select(null);
    setDeletingChat(null);
    void refreshConvos();
  }

  async function deleteAccount() {
    setBusy(true);
    setAccountError(null);
    try {
      await api.delete('/api/auth/me', { password });
      router.replace('/signup');
    } catch (err) {
      setAccountError(err instanceof Error ? err.message : 'Could not delete the account.');
      setBusy(false);
    }
  }

  const closeAccountDialog = () => {
    setAccountDialog(false);
    setPassword('');
    setAccountError(null);
  };

  if (!me.data) {
    return (
      <div className="flex h-full items-center justify-center text-muted" role="status">
        <Spinner className="mr-2" /> Loading…
      </div>
    );
  }

  const documents = docs.data?.documents ?? [];
  const conversations = convos.data?.conversations ?? [];
  const active = conversations.find((c) => c.id === activeId);

  const sidebar = (
    <aside className="flex h-full w-80 shrink-0 flex-col border-r border-line bg-panel">
      <div className="flex items-center gap-2 px-4 py-3">
        <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-accent text-on-accent">
          <FileText className="h-4 w-4" aria-hidden />
        </span>
        <span className="flex-1 font-semibold">Ask My Docs</span>
        <details className="relative">
          <summary
            className="flex h-8 w-8 cursor-pointer list-none items-center justify-center rounded-lg bg-subtle text-xs font-semibold uppercase text-muted hover:text-fg"
            aria-label="Account menu"
          >
            {me.data.user.email[0]}
          </summary>
          <div className="absolute right-0 z-30 mt-2 w-64 rounded-xl border border-line bg-panel p-1.5 shadow-xl">
            <p className="truncate px-2.5 py-2 text-xs text-muted">{me.data.user.email}</p>
            <button type="button" onClick={signOut} className="flex w-full items-center gap-2 rounded-md px-2.5 py-2 text-sm hover:bg-subtle">
              <LogOut className="h-4 w-4" aria-hidden /> Sign out
            </button>
            <button
              type="button"
              onClick={() => setAccountDialog(true)}
              className="flex w-full items-center gap-2 rounded-md px-2.5 py-2 text-sm text-danger hover:bg-danger-soft"
            >
              <UserX className="h-4 w-4" aria-hidden /> Delete account and data
            </button>
          </div>
        </details>
        <button type="button" onClick={() => setDrawer(false)} className="rounded-lg p-1.5 text-muted hover:bg-subtle md:hidden" aria-label="Close menu">
          <X className="h-5 w-5" aria-hidden />
        </button>
      </div>

      <div className="px-3">
        <Button
          variant="primary"
          className="w-full"
          onClick={() => {
            select(null);
            setTab('chats');
          }}
        >
          <MessageSquarePlus className="h-4 w-4" aria-hidden /> New chat
        </Button>
      </div>

      <div role="tablist" aria-label="Sidebar" className="mx-3 mt-3 grid grid-cols-2 rounded-lg bg-subtle p-1 text-sm">
        {(['chats', 'docs'] as const).map((t) => (
          <button
            key={t}
            role="tab"
            type="button"
            aria-selected={tab === t}
            onClick={() => setTab(t)}
            className={clsx('rounded-md py-1.5 font-medium', tab === t ? 'bg-panel shadow-sm' : 'text-muted hover:text-fg')}
          >
            {t === 'chats' ? 'Chats' : `Documents (${documents.length})`}
          </button>
        ))}
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto p-3" role="tabpanel">
        {tab === 'docs' ? (
          <DocumentsPanel documents={documents} onChanged={onDocsChanged} onDeleted={onDocDeleted} />
        ) : conversations.length === 0 ? (
          <p className="px-1 text-sm text-muted">Your conversations will show up here.</p>
        ) : (
          <ul className="space-y-0.5">
            {conversations.map((c) => (
              <li key={c.id} className={clsx('group flex items-center rounded-lg', c.id === activeId ? 'bg-accent-soft' : 'hover:bg-subtle')}>
                <button type="button" onClick={() => select(c.id)} className="min-w-0 flex-1 truncate px-3 py-2 text-left text-sm" aria-current={c.id === activeId}>
                  {c.title}
                </button>
                <button
                  type="button"
                  onClick={() => setDeletingChat(c)}
                  aria-label={`Delete chat ${c.title}`}
                  className="mr-1 rounded-md p-1.5 text-muted opacity-0 hover:text-danger focus:opacity-100 group-hover:opacity-100"
                >
                  <Trash2 className="h-4 w-4" aria-hidden />
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
    </aside>
  );

  return (
    <div className="flex h-full">
      <div className="hidden md:block">{sidebar}</div>
      {drawer && (
        <div className="fixed inset-0 z-40 flex md:hidden">
          {sidebar}
          <button type="button" aria-label="Close menu" className="flex-1 bg-black/50" onClick={() => setDrawer(false)} />
        </div>
      )}
      <button
        type="button"
        onClick={() => setDrawer(true)}
        aria-label="Open menu"
        className="fixed left-3 top-2.5 z-30 rounded-lg p-1.5 text-muted hover:bg-subtle md:hidden"
      >
        <Menu className="h-5 w-5" aria-hidden />
      </button>

      <ChatPanel
        conversationId={activeId}
        reloadKey={chatReload}
        conversation={active}
        documents={documents}
        onCreated={onCreated}
        onChanged={onChatChanged}
        onGoToDocuments={() => {
          setTab('docs');
          setDrawer(true);
        }}
      />

      <Dialog open={!!deletingChat} onClose={() => setDeletingChat(null)} title="Delete this chat?">
        <p>&ldquo;{deletingChat?.title}&rdquo; and its messages will be permanently deleted. Your documents are not affected.</p>
        <div className="mt-4 flex justify-end gap-2">
          <Button onClick={() => setDeletingChat(null)}>Cancel</Button>
          <Button variant="danger" onClick={deleteChat}>
            Delete chat
          </Button>
        </div>
      </Dialog>

      <Dialog open={accountDialog} onClose={closeAccountDialog} title="Delete your account?">
        <p>This permanently deletes your account, every document, and every chat. It can&apos;t be undone. Enter your password to confirm.</p>
        <form
          className="mt-3 space-y-3"
          onSubmit={(e) => {
            e.preventDefault();
            void deleteAccount();
          }}
        >
          {accountError && <ErrorNote>{accountError}</ErrorNote>}
          <label className="block text-sm font-medium text-fg">
            Password
            <input
              type="password"
              required
              autoComplete="current-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className="mt-1 w-full rounded-lg border border-line bg-surface px-3 py-2 text-sm"
            />
          </label>
          <div className="flex justify-end gap-2">
            <Button type="button" onClick={closeAccountDialog}>
              Cancel
            </Button>
            <Button type="submit" variant="danger" loading={busy}>
              Delete everything
            </Button>
          </div>
        </form>
      </Dialog>
    </div>
  );
}
