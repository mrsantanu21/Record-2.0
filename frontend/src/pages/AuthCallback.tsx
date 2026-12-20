import React, { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ReporterHeader } from '../components/ReporterHeader';
import { useAuth } from '../context/AuthContext';

export function AuthCallback({ resetPassword = false }: { resetPassword?: boolean }) {
  const navigate = useNavigate();
  const { loading, user, passwordRecoveryMode, updatePassword } = useAuth();
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);

  const showResetForm = resetPassword || passwordRecoveryMode;

  useEffect(() => {
    if (!showResetForm && !loading && user) {
      const timer = window.setTimeout(() => navigate('/my-reports', { replace: true }), 1200);
      return () => window.clearTimeout(timer);
    }
    return undefined;
  }, [showResetForm, loading, user, navigate]);

  const handleReset = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (newPassword.length < 6) {
      setError('Password must be at least 6 characters.');
      return;
    }
    if (newPassword !== confirmPassword) {
      setError('Passwords do not match.');
      return;
    }
    setSubmitting(true);
    try {
      await updatePassword(newPassword);
      setDone(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to update password.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen bg-background text-primary-text flex flex-col">
      <ReporterHeader activeTab="none" />
      <main className="flex-1 flex items-center justify-center p-4">
        <div className="w-full max-w-md rounded-xl bg-surface border border-border p-6 space-y-4">
          {showResetForm ? (
            <>
              <h1 className="font-headline text-title-lg font-semibold">Reset Your Password</h1>
              {error && (
                <div role="alert" className="rounded-lg border border-red-300 bg-red-50 dark:bg-red-950/30 px-3.5 py-2.5 text-body-sm text-red-800 dark:text-red-200">
                  {error}
                </div>
              )}
              {done ? (
                <div className="space-y-3">
                  <p className="text-body-md text-primary-text">
                    Your password has been updated.
                  </p>
                  <Link
                    to="/my-reports"
                    className="inline-flex items-center justify-center rounded-lg bg-primary text-white px-4 py-2 text-label-lg"
                  >
                    Continue to My Reports
                  </Link>
                </div>
              ) : (
                <form onSubmit={(e) => void handleReset(e)} className="space-y-4">
                  <div>
                    <label htmlFor="reset-password" className="block text-label-md mb-1.5">
                      New password
                    </label>
                    <input
                      id="reset-password"
                      type="password"
                      required
                      minLength={6}
                      value={newPassword}
                      onChange={(e) => setNewPassword(e.target.value)}
                      className="w-full rounded-lg border border-border bg-surface px-3.5 py-2 text-body-md focus:outline-none focus:ring-2 focus:ring-primary"
                    />
                  </div>
                  <div>
                    <label htmlFor="reset-password-confirm" className="block text-label-md mb-1.5">
                      Confirm new password
                    </label>
                    <input
                      id="reset-password-confirm"
                      type="password"
                      required
                      minLength={6}
                      value={confirmPassword}
                      onChange={(e) => setConfirmPassword(e.target.value)}
                      className="w-full rounded-lg border border-border bg-surface px-3.5 py-2 text-body-md focus:outline-none focus:ring-2 focus:ring-primary"
                    />
                  </div>
                  <button
                    type="submit"
                    disabled={submitting}
                    className="w-full rounded-lg bg-primary text-white py-2.5 px-4 text-label-lg font-medium disabled:opacity-60"
                  >
                    {submitting ? 'Updating…' : 'Update Password'}
                  </button>
                </form>
              )}
            </>
          ) : (
            <>
              <h1 className="font-headline text-title-lg font-semibold">
                {loading ? 'Verifying your session…' : user ? 'Email verified & signed in' : 'Authentication link'}
              </h1>
              <p className="text-body-md text-secondary-text">
                {loading
                  ? 'Completing secure sign-in with Supabase.'
                  : user
                    ? 'Redirecting you to My Reports…'
                    : 'This verification link may have expired or already been used.'}
              </p>
              <Link
                to="/"
                className="inline-flex items-center justify-center rounded-lg border border-border px-4 py-2 text-label-lg hover:bg-surface-subtle"
              >
                Return Home
              </Link>
            </>
          )}
        </div>
      </main>
    </div>
  );
}
