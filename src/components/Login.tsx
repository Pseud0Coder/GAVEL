import { useState, type FormEvent } from 'react';
import type { SessionInfo } from '../types';
import { changePassword, login, openDemo, signUp, type AuthState } from '../lib/api';
import { buttonClass, Field, Notice, Panel } from './ui';

/** Everything shown before the desk: sign in, open a firm, or replace a temporary password. */
export function Login({ auth, onSession }: { auth: AuthState; onSession: (session: SessionInfo) => void }) {
  const mustChange = Boolean(auth.session?.user.mustChange);
  const [mode, setMode] = useState<'login' | 'signup'>('login');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const attempt = async (work: () => Promise<{ session: SessionInfo }>) => {
    setBusy(true);
    setError(null);
    try {
      onSession((await work()).session);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Something went wrong. Please try again.');
    } finally {
      setBusy(false);
    }
  };

  const submit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const form = Object.fromEntries(new FormData(e.currentTarget).entries()) as Record<string, string>;
    if (mustChange) void attempt(() => changePassword(form.current, form.next));
    else if (mode === 'signup') void attempt(() => signUp(form));
    else void attempt(() => login(form.email, form.password));
  };

  const title = mustChange ? 'Choose a new password' : mode === 'signup' ? 'Set up your firm' : 'Sign in to the desk';

  return (
    <main className="app-atmosphere flex min-h-screen items-center justify-center p-5 font-sans text-ink">
      <Panel className="w-full max-w-sm p-7">
        <a href="/" className="font-display text-[13px] uppercase tracking-[0.34em] text-ink">
          Gav<span className="text-brass">e</span>l
        </a>
        <h1 className="mb-6 mt-5 font-display text-2xl">{title}</h1>

        <form key={title} onSubmit={submit} className="space-y-4">
          {mustChange ? (
            <>
              <Field label="Temporary password" name="current" type="password" autoComplete="current-password" required />
              <Field label="New password (10 characters or more)" name="next" type="password" autoComplete="new-password" minLength={10} required />
            </>
          ) : (
            <>
              {mode === 'signup' && (
                <>
                  <Field label="Access code" name="code" autoComplete="off" required />
                  <Field label="Firm name" name="firmName" autoComplete="organization" required />
                  <Field label="Your name" name="name" autoComplete="name" required />
                </>
              )}
              <Field label="Email" name="email" type="email" autoComplete="username" required />
              <Field
                label={mode === 'signup' ? 'Password (10 characters or more)' : 'Password'}
                name="password"
                type="password"
                autoComplete={mode === 'signup' ? 'new-password' : 'current-password'}
                minLength={mode === 'signup' ? 10 : undefined}
                required
              />
            </>
          )}
          {error && <Notice tone="danger">{error}</Notice>}
          <button type="submit" disabled={busy} className={`${buttonClass} w-full`}>
            {busy ? 'Please wait…' : mustChange ? 'Save password' : mode === 'signup' ? 'Create the firm' : 'Sign in'}
          </button>
        </form>

        {!mustChange && (auth.signupOpen || auth.demo) && (
          <div className="mt-6 space-y-3 border-t border-line pt-5 text-[13px] text-muted">
            {auth.signupOpen && (
              <button onClick={() => { setMode(mode === 'login' ? 'signup' : 'login'); setError(null); }} className="block text-brass hover:text-brass-bright">
                {mode === 'login' ? 'New firm? Use your access code' : 'Back to sign in'}
              </button>
            )}
            {auth.demo && (
              <button disabled={busy} onClick={() => void attempt(openDemo)} className="block text-brass hover:text-brass-bright">
                Look around the demo desk
              </button>
            )}
          </div>
        )}
      </Panel>
    </main>
  );
}
