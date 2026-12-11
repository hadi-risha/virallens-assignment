export interface User {
  id: string;
  email: string;
}

export interface DocVersion {
  number: number;
  filename: string;
  status: 'processing' | 'ready' | 'failed';
  error: string | null;
  sizeBytes: number;
  uploadedAt: string;
  isCurrent: boolean;
}

export interface DocumentItem {
  id: string;
  name: string;
  currentVersion: number | null;
  status: 'processing' | 'ready' | 'failed';
  error: string | null;
  usingOlderVersion: boolean;
  warnings: string[];
  pageCount: number | null;
  sizeBytes: number;
  versions: DocVersion[];
  updatedAt: string;
}

export interface Conversation {
  id: string;
  title: string;
  documentIds: string[];
  updatedAt: string;
}

export interface Citation {
  n: number;
  documentId: string;
  documentName: string;
  version: number;
  page?: number;
  snippet: string;
}

export type AnswerState = 'answered' | 'no_answer' | 'unverified' | 'removed' | 'error' | null;

export interface ChatMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  state: AnswerState;
  citations: Citation[];
  createdAt?: string;
}
