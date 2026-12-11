export class ApiError extends Error {
  constructor(
    public status: number,
    public code: string,
    message: string,
    public details: Record<string, unknown> = {},
  ) {
    super(message);
  }
}

async function parse(res: Response) {
  if (res.status === 204) return null;
  const body = await res.json().catch(() => null);
  if (!res.ok) {
    const { code = 'ERROR', message = 'Something went wrong. Please try again.', ...details } = body?.error ?? {};
    throw new ApiError(res.status, code, message, details);
  }
  return body;
}

export const fetcher = (url: string) => fetch(url, { credentials: 'same-origin' }).then(parse);

export const api = {
  post: <T = unknown>(url: string, json?: unknown): Promise<T> =>
    fetch(url, {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(json ?? {}),
    }).then(parse),
  patch: <T = unknown>(url: string, json: unknown): Promise<T> =>
    fetch(url, {
      method: 'PATCH',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(json),
    }).then(parse),
  delete: <T = unknown>(url: string, json?: unknown): Promise<T> =>
    fetch(url, {
      method: 'DELETE',
      credentials: 'same-origin',
      headers: json ? { 'Content-Type': 'application/json' } : undefined,
      body: json ? JSON.stringify(json) : undefined,
    }).then(parse),
  upload: <T = unknown>(url: string, file: File): Promise<T> => {
    const form = new FormData();
    form.append('file', file);
    return fetch(url, { method: 'POST', credentials: 'same-origin', body: form }).then(parse);
  },
};

export interface StreamHandlers {
  onStatus: (s: 'searching' | 'answering') => void;
  onDelta: (text: string) => void;
  onDone: (message: import('./types').ChatMessage) => void;
}

/** Sends a question and reads the server-sent events that come back. */
export async function streamAnswer(conversationId: string, content: string, h: StreamHandlers, signal: AbortSignal) {
  const res = await fetch(`/api/conversations/${conversationId}/messages`, {
    method: 'POST',
    credentials: 'same-origin',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ content }),
    signal,
  });
  if (!res.ok || !res.body) await parse(res);

  const reader = res.body!.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    let idx: number;
    while ((idx = buffer.indexOf('\n\n')) !== -1) {
      const block = buffer.slice(0, idx);
      buffer = buffer.slice(idx + 2);
      const line = block.split('\n').find((l) => l.startsWith('data: '));
      if (!line) continue;
      const event = JSON.parse(line.slice(6));
      if (event.type === 'status') h.onStatus(event.value);
      else if (event.type === 'delta') h.onDelta(event.text);
      else if (event.type === 'done') {
        const m = event.message;
        h.onDone({
          id: String(m._id),
          role: 'assistant',
          content: m.content,
          state: m.state ?? null,
          citations: (m.citations ?? []).map((c: Record<string, unknown>) => ({ ...c, documentId: String(c.documentId) })),
        });
        return;
      } else if (event.type === 'error') {
        throw new ApiError(500, event.code, event.message);
      }
    }
  }
  throw new ApiError(500, 'STREAM_ENDED', 'The connection closed before the answer finished. Please try again.');
}

export function formatBytes(n: number): string {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(0)} KB`;
  return `${(n / 1024 / 1024).toFixed(1)} MB`;
}
