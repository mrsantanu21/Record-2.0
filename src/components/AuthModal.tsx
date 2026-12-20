import React, { useEffect, useState } from 'react';
import { useAuth } from '../context/AuthContext';

type AuthMode = 'signin' | 'signup' | 'forgot' | 'reset';

export function AuthModal({
  open,
  onClose,
  initialMode = 'signin',
}: {
  open: boolean;
  onClose: () => void;
  initialMode?: AuthMode;
}) {
  const { signIn, signUp, requestPasswordReset, updatePassword, passwordRecoveryMode } = useAuth();
  const [mode, setMode] = useState<AuthMode>(passwordRecoveryMode ? 'reset' : initialMode);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);

  useEffect(() => {
    if (open) {
      setMode(passwordRecoveryMode ? 'reset' : initialMode);
      setError(null);
      setInfo(null);
    }
  }, [open, initialMode, passwordRecoveryMode]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setInfo(null);
    setSubmitting(true);

    try {
      if (mode === 'signin') {
        await signIn(email, password);
        onClose();
      } else if (mode === 'signup') {
        if (password.length < 6) {
          throw new Error('Password must be at least 6 characters.');
        }
        const res = await signUp(email, password);
        if (res.needsEmailVerification) {
          setInfo(res.message);
        } else {
          onClose();
        }
      } else if (mode === 'forgot') {
        await requestPasswordReset(email);
        setInfo('If an account exists for that email, a password reset link has been sent.');
      } else if (mode === 'reset') {
        if (password.length < 6) {
          throw new Error('Password must be at least 6 characters.');
        }
        if (password !== confirmPassword) {
          throw new Error('Passwords do not match.');
        }
        await updatePassword(password);
        setInfo('Your password has been updated.');
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Authentication failed. Please try again.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="auth-modal-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="w-full max-w-md rounded-xl bg-surface border border-border shadow-xl p-6 space-y-5">
        <div className="flex items-start justify-between gap-3">
          <div>
            <h2 id="auth-modal-title" className="font-headline text-title-lg text-primary-text font-semibold">
              {mode === 'signin' && 'Reporter Sign In'}
              {mode === 'signup' && 'Create Reporter Account'}
              {mode === 'forgot' && 'Reset Password'}
              {mode === 'reset' && 'Set New Password'}
            </h2>
            <p className="text-body-sm text-secondary-text mt-1">
              Optional account to keep your submitted reports synced across devices.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close authentication dialog"
            className="inline-flex items-center justify-center w-8 h-8 rounded-md text-secondary-text hover:text-primary-text hover:bg-surface-subtle focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
          >
            <span className="material-symbols-outlined text-[20px]" aria-hidden="true">
              close
            </span>
          </button>
        </div>

        {error && (
          <div role="alert" className="rounded-lg border border-red-300 bg-red-50 dark:bg-red-950/30 dark:border-red-800 px-3.5 py-2.5 text-body-sm text-red-800 dark:text-red-200">
            {error}
          </div>
        )}

        {info && (
          <div role="status" className="rounded-lg border border-blue-200 bg-light-blue/50 dark:bg-blue-950/30 dark:border-blue-800 px-3.5 py-2.5 text-body-sm text-primary-text">
            {info}
          </div>
        )}

        <form onSubmit={(e) => void handleSubmit(e)} className="space-y-4">
          {(mode === 'signin' || mode === 'signup' || mode === 'forgot') && (
            <div>
              <label htmlFor="auth-email" className="block text-label-md text-primary-text mb-1.5">
                Email address
              </label>
              <input
                id="auth-email"
                type="email"
                required
                autoComplete="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="you@example.com"
                className="w-full rounded-lg border border-border bg-surface px-3.5 py-2 text-body-md text-primary-text placeholder:text-secondary-text focus:outline-none focus:ring-2 focus:ring-primary"
              />
            </div>
          )}

          {(mode === 'signin' || mode === 'signup' || mode === 'reset') && (
            <div>
              <label htmlFor="auth-password" className="block text-label-md text-primary-text mb-1.5">
                {mode === 'reset' ? 'New password' : 'Password'}
              </label>
              <input
                id="auth-password"
                type="password"
                required
                minLength={6}
                autoComplete={mode === 'signin' ? 'current-password' : 'new-password'}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="At least 6 characters"
                className="w-full rounded-lg border border-border bg-surface px-3.5 py-2 text-body-md text-primary-text placeholder:text-secondary-text focus:outline-none focus:ring-2 focus:ring-primary"
              />
            </div>
          )}

          {mode === 'reset' && (
            <div>
              <label htmlFor="auth-confirm-password" className="block text-label-md text-primary-text mb-1.5">
                Confirm new password
              </label>
              <input
                id="auth-confirm-password"
                type="password"
                required
                minLength={6}
                autoComplete="new-password"
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                placeholder="Re-enter password"
                className="w-full rounded-lg border border-border bg-surface px-3.5 py-2 text-body-md text-primary-text placeholder:text-secondary-text focus:outline-none focus:ring-2 focus:ring-primary"
              />
            </div>
          )}

          <button
            type="submit"
            disabled={submitting}
            className="w-full rounded-lg bg-primary text-white py-2.5 px-4 text-label-lg font-medium hover:opacity-95 disabled:opacity-60 transition-opacity focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2"
          >
            {submitting
              ? 'Please wait…'
              : mode === 'signin'
                ? 'Sign In'
                : mode === 'signup'
                  ? 'Create Account'
                  : mode === 'forgot'
                    ? 'Send Reset Link'
                    : 'Update Password'}
          </button>
        </form>

        <div className="pt-2 border-t border-border flex flex-wrap items-center justify-between gap-2 text-body-sm">
          {mode === 'signin' && (
            <>
              <button
                type="button"
                onClick={() => {
                  setMode('signup');
                  setError(null);
                  setInfo(null);
                }}
                className="text-primary hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary rounded"
              >
                Create an account
              </button>
              <button
                type="button"
                onClick={() => {
                  setMode('forgot');
                  setError(null);
                  setInfo(null);
                }}
                className="text-secondary-text hover:text-primary-text hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary rounded"
              >
                Forgot password?
              </button>
            </>
          )}
          {(mode === 'signup' || mode === 'forgot' || mode === 'reset') && (
            <button
              type="button"
              onClick={() => {
                setMode('signin');
                setError(null);
                setInfo(null);
              }}
              className="text-primary hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary rounded"
            >
              Back to Sign In
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
