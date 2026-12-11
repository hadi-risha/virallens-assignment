'use client';

import { ChevronDown, Layers } from 'lucide-react';
import type { DocumentItem } from '@/lib/types';

/** Lets the user restrict a conversation to specific documents. Empty selection = everything. */
export function ScopePicker({
  documents,
  selected,
  onChange,
}: {
  documents: DocumentItem[];
  selected: string[];
  onChange: (ids: string[]) => void;
}) {
  const ready = documents.filter((d) => d.currentVersion !== null);
  const valid = selected.filter((id) => ready.some((d) => d.id === id));
  const label = valid.length === 0 ? `All documents (${ready.length})` : `${valid.length} of ${ready.length} documents`;

  const toggle = (id: string) => onChange(valid.includes(id) ? valid.filter((x) => x !== id) : [...valid, id]);

  return (
    <details className="relative">
      <summary className="flex cursor-pointer list-none items-center gap-2 rounded-lg border border-line bg-panel px-3 py-1.5 text-sm hover:bg-subtle">
        <Layers className="h-4 w-4 text-muted" aria-hidden />
        <span>Searching: {label}</span>
        <ChevronDown className="h-4 w-4 text-muted" aria-hidden />
      </summary>
      <div className="absolute right-0 z-20 mt-2 w-72 rounded-xl border border-line bg-panel p-2 shadow-xl">
        {ready.length === 0 ? (
          <p className="p-2 text-sm text-muted">No documents are ready yet.</p>
        ) : (
          <>
            <button
              type="button"
              onClick={() => onChange([])}
              className="w-full rounded-md px-2 py-1.5 text-left text-sm font-medium text-accent hover:bg-subtle"
            >
              Search all documents
            </button>
            <ul className="mt-1 max-h-64 overflow-auto">
              {ready.map((d) => (
                <li key={d.id}>
                  <label className="flex cursor-pointer items-center gap-2 rounded-md px-2 py-1.5 text-sm hover:bg-subtle">
                    <input type="checkbox" checked={valid.includes(d.id)} onChange={() => toggle(d.id)} className="h-4 w-4 accent-[var(--accent)]" />
                    <span className="truncate">{d.name}</span>
                  </label>
                </li>
              ))}
            </ul>
          </>
        )}
      </div>
    </details>
  );
}
