'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useState, type FormEvent } from 'react';
import { FileText } from 'lucide-react';
import { api, fetcher } from '@/lib/api';
import { Button, ErrorNote } from './ui';

export function AuthForm({ mode }: { mode: 'login' | 'signup' }) {
  const router = useRouter();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const isSignup = mode === 'signup';

  // Already signed in? Skip straight to the app.
  useEffect(() => {
    fetcher('/api/auth/me').then(() => router.replace('/app')).catch(() => undefined);
  }, [router]);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setBusy(true);
    try {
      await api.post(`/api/auth/${mode}`, { email, password });
      router.replace('/app');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Something went wrong.');
      setBusy(false);
    }
  }

  return (
    <main className="flex min-h-full items-center justify-center p-4">
      <div className="w-full max-w-sm">
        <div className="mb-6 flex items-center justify-center gap-2 text-lg font-semibold">
          <span className="flex h-9 w-9 items-center justify-center rounded-lg bg-accent text-on-accent">
            <FileText className="h-5 w-5" aria-hidden />
          </span>
          Ask My Docs
        </div>
        <form onSubmit={submit} className="space-y-4 rounded-2xl border border-line bg-panel p-6 shadow-sm">
          <div>
            <h1 className="text-xl font-semibold">{isSignup ? 'Create your account' : 'Welcome back'}</h1>
            <p className="mt-1 text-sm text-muted">
              {isSignup ? 'Your documents stay private to your account.' : 'Sign in to pick up where you left off.'}
            </p>
          </div>
          {error && <ErrorNote>{error}</ErrorNote>}
          <label className="block text-sm font-medium">
            Email
            <input
              type="email"
              required
              autoComplete="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              className="mt-1 w-full rounded-lg border border-line bg-surface px-3 py-2 text-sm"
            />
          </label>
          <label className="block text-sm font-medium">
            Password
            <input
              type="password"
              required
              minLength={isSignup ? 8 : 1}
              maxLength={72}
              autoComplete={isSignup ? 'new-password' : 'current-password'}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              aria-describedby={isSignup ? 'pw-hint' : undefined}
              className="mt-1 w-full rounded-lg border border-line bg-surface px-3 py-2 text-sm"
            />
            {isSignup && (
              <span id="pw-hint" className="mt-1 block text-xs font-normal text-muted">
                At least 8 characters.
              </span>
            )}
          </label>
          <Button type="submit" variant="primary" loading={busy} className="w-full">
            {isSignup ? 'Create account' : 'Sign in'}
          </Button>
        </form>
        <p className="mt-4 text-center text-sm text-muted">
          {isSignup ? 'Already have an account?' : 'New here?'}{' '}
          <Link href={isSignup ? '/login' : '/signup'} className="font-medium text-accent hover:underline">
            {isSignup ? 'Sign in' : 'Create an account'}
          </Link>
        </p>
      </div>
    </main>
  );
}
