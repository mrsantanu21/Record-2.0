import { useCallback, useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import type { IncidentRecord } from '../../../shared/schemas';
import { EmptyState } from '../components/EmptyState';
import { LoadingState } from '../components/LoadingState';
import { ReporterHeader } from '../components/ReporterHeader';
import { StatusBadge, UrgencyBadge } from '../components/StatusBadge';
import { useNotifications } from '../context/NotificationContext';
import { useReportDraft } from '../context/ReportContext';
import { ApiError, getIncidentApi } from '../lib/api';
import { formatShortDateTime } from '../lib/voiceAndGeo';

export function SubmissionSuccess() {
  const { code } = useParams<{ code?: string }>();
  const { notify } = useNotifications();
  const { draft, resetDraft, rememberSubmittedCode } = useReportDraft();

  const [incident, setIncident] = useState<IncidentRecord | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<{ message: string; notFound: boolean } | null>(null);
  const [copied, setCopied] = useState(false);
  const [sharedFeedback, setSharedFeedback] = useState<string | null>(null);

  const normalizedCode = (code || '').trim().toUpperCase();

  const verifySubmission = useCallback(async () => {
    if (!normalizedCode) {
      setIncident(null);
      setError({
        message: 'No tracking code was provided in the confirmation URL.',
        notFound: true,
      });
      setLoading(false);
      return;
    }

    setLoading(true);
    setError(null);
    try {
      const verified = await getIncidentApi(normalizedCode);
      setIncident(verified);
      rememberSubmittedCode(verified.trackingCode);

      if (
        draft.submittedIncident?.trackingCode.toUpperCase() ===
        verified.trackingCode.toUpperCase()
      ) {
        resetDraft();
      }
    } catch (err) {
      const apiErr = err as ApiError;
      setIncident(null);
      setError({
        message: apiErr.message || 'Unable to verify this report with the server.',
        notFound: apiErr.status === 404,
      });
    } finally {
      setLoading(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [normalizedCode]);

  useEffect(() => {
    void verifySubmission();
  }, [verifySubmission]);

  const handleCopyCode = async () => {
    if (!incident) return;
    try {
      await navigator.clipboard.writeText(incident.trackingCode);
      setCopied(true);
      notify({
        type: 'SUCCESS',
        title: 'Tracking Code Copied',
        message: `${incident.trackingCode} copied to clipboard.`,
        dedupKey: `copy:${incident.trackingCode}`,
      });
      window.setTimeout(() => setCopied(false), 2500);
    } catch {
      notify({
        type: 'WARNING',
        title: 'Copy Failed',
        message: 'Could not access clipboard. Please copy the tracking code manually.',
        dedupKey: 'copy_fail',
      });
    }
  };

  const handleShare = async () => {
    if (!incident) return;
    const trackUrl = `${window.location.origin}/track/${encodeURIComponent(incident.trackingCode)}`;
    if (typeof navigator !== 'undefined' && navigator.share) {
      try {
        await navigator.share({
          title: `Record Report ${incident.trackingCode}`,
          text: `Track incident report ${incident.trackingCode}`,
          url: trackUrl,
        });
        return;
      } catch {
        // User cancelled or share failed; fall back to copying link
      }
    }
    try {
      await navigator.clipboard.writeText(trackUrl);
      setSharedFeedback('Tracking link copied');
      window.setTimeout(() => setSharedFeedback(null), 2500);
    } catch {
      setSharedFeedback('Copy failed');
      window.setTimeout(() => setSharedFeedback(null), 2500);
    }
  };

  return (
    <div className="min-h-screen flex flex-col bg-background text-on-background">
      <ReporterHeader />

      <main className="flex-1 w-full max-w-[780px] mx-auto px-4 sm:px-6 py-10 sm:py-14 flex flex-col gap-6">
        {loading && (
          <div className="bg-surface border border-border rounded-xl p-8">
            <LoadingState label="Verifying your submitted report..." />
          </div>
        )}

        {!loading && error && (
          <EmptyState
            icon={error.notFound ? 'search_off' : 'cloud_off'}
            title={error.notFound ? 'Report Not Found' : 'Unable to Verify Submission'}
            description={error.message}
            action={
              <div className="flex flex-wrap items-center justify-center gap-3">
                {!error.notFound && (
                  <button
                    type="button"
                    onClick={() => void verifySubmission()}
                    className="px-4 py-2 rounded-lg bg-primary text-on-primary text-label-lg hover:bg-primary/90"
                  >
                    Retry Verification
                  </button>
                )}
                <Link
                  to="/my-reports"
                  className="px-4 py-2 rounded-lg border border-border bg-surface text-label-lg text-primary-text hover:bg-surface-subtle"
                >
                  My Reports
                </Link>
                <Link
                  to="/"
                  className="px-4 py-2 rounded-lg border border-border bg-surface text-label-lg text-primary-text hover:bg-surface-subtle"
                >
                  Back to Homepage
                </Link>
              </div>
            }
          />
        )}

        {!loading && !error && incident && (
          <>
            {/* Success Header */}
            <section className="text-center flex flex-col items-center gap-3">
              <div className="w-14 h-14 rounded-full bg-success-bg text-on-success-bg flex items-center justify-center">
                <span className="material-symbols-outlined text-[32px]" aria-hidden="true">
                  check_circle
                </span>
              </div>
              <p className="text-label-md uppercase tracking-wider text-success">
                Report Received
              </p>
              <h1 className="font-display text-display-lg-mobile sm:text-headline-lg text-primary-text">
                Your report is submitted
              </h1>
              <p className="text-body-md text-secondary-text max-w-[540px]">
                Your report has been saved. Keep your tracking code below to check status updates
                anytime.
              </p>
            </section>

            {/* Tracking Code Card */}
            <section className="bg-surface border border-border rounded-xl p-6 text-center flex flex-col items-center gap-4 shadow-sm">
              <span className="text-label-sm uppercase tracking-wider text-secondary-text">
                Unique Tracking Code
              </span>
              <p
                data-testid="confirmed-tracking-code"
                className="font-mono text-headline-md sm:text-headline-lg font-bold text-primary tracking-wide bg-light-blue/50 px-5 py-2.5 rounded-lg border border-primary/20"
              >
                {incident.trackingCode}
              </p>
              <div className="flex flex-wrap items-center justify-center gap-2.5">
                <button
                  type="button"
                  onClick={() => void handleCopyCode()}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-primary text-on-primary text-label-md hover:bg-primary/90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                >
                  <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
                    {copied ? 'check' : 'content_copy'}
                  </span>
                  <span>{copied ? 'Copied!' : 'Copy code'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => void handleShare()}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg border border-border bg-surface-subtle text-label-md text-primary-text hover:border-primary/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                >
                  <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
                    share
                  </span>
                  <span>{sharedFeedback || 'Share'}</span>
                </button>
              </div>
              <p className="text-body-sm text-secondary-text">
                You can also find this code later under{' '}
                <Link to="/my-reports" className="text-primary hover:underline font-medium">
                  My Reports
                </Link>
                .
              </p>
            </section>

            {/* Submission Summary */}
            <section className="bg-surface border border-border rounded-xl p-5 sm:p-6 flex flex-col gap-4">
              <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-border">
                <h2 className="font-headline text-title-lg text-primary-text">
                  Submission Summary
                </h2>
                <StatusBadge status={incident.status} />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <p className="text-label-sm text-secondary-text">Incident</p>
                  <p className="text-title-md text-primary-text mt-0.5">{incident.title}</p>
                </div>
                <div>
                  <p className="text-label-sm text-secondary-text">Submitted</p>
                  <p className="text-body-md text-primary-text mt-0.5">
                    {formatShortDateTime(incident.createdAt)}
                  </p>
                </div>
                <div>
                  <p className="text-label-sm text-secondary-text">Category</p>
                  <p className="text-body-md text-primary-text mt-0.5">{incident.category}</p>
                </div>
                <div>
                  <p className="text-label-sm text-secondary-text">Urgency</p>
                  <div className="mt-1">
                    <UrgencyBadge urgency={incident.urgency} />
                  </div>
                </div>
                {incident.location.trim() && (
                  <div className="sm:col-span-2">
                    <p className="text-label-sm text-secondary-text">Confirmed Location</p>
                    <p className="text-body-md text-primary-text mt-0.5">{incident.location}</p>
                  </div>
                )}
              </div>

              <div className="pt-2 border-t border-border">
                <p className="text-label-sm text-secondary-text mb-1">Summary</p>
                <p className="text-body-md text-primary-text">{incident.aiSummary}</p>
              </div>

              {incident.attachments.length > 0 && (
                <p className="text-body-sm text-secondary-text inline-flex items-center gap-1.5">
                  <span className="material-symbols-outlined text-[16px]" aria-hidden="true">
                    attach_file
                  </span>
                  <span>
                    {incident.attachments.length} evidence file
                    {incident.attachments.length === 1 ? '' : 's'} attached
                  </span>
                </p>
              )}
            </section>

            {/* What Happens Next */}
            <section className="bg-surface border border-border rounded-xl p-5 sm:p-6 flex flex-col gap-3">
              <h2 className="font-headline text-title-md text-primary-text">
                What happens next
              </h2>
              <ol className="list-decimal pl-5 flex flex-col gap-2 text-body-md text-secondary-text">
                <li>
                  Your submission has been received and assigned the tracking code{' '}
                  <span className="font-mono text-primary-text">{incident.trackingCode}</span>.
                </li>
                <li>A coordinator may review the report and any attached evidence.</li>
                <li>You can check for status changes anytime using your tracking code.</li>
              </ol>
            </section>

            {/* Primary Navigation Actions */}
            <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3 pt-2">
              <Link
                to="/"
                className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg border border-border bg-surface text-label-lg text-primary-text hover:bg-surface-subtle focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
              >
                <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
                  home
                </span>
                <span>Back to Homepage</span>
              </Link>

              <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3">
                <Link
                  to="/my-reports"
                  className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg border border-border bg-surface text-label-lg text-primary-text hover:bg-surface-subtle focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                >
                  <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
                    folder_open
                  </span>
                  <span>My Reports</span>
                </Link>
                <Link
                  to={`/track/${encodeURIComponent(incident.trackingCode)}`}
                  className="inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-lg bg-primary text-on-primary text-label-lg hover:bg-primary/90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                >
                  <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
                    track_changes
                  </span>
                  <span>Track Report</span>
                </Link>
              </div>
            </div>
          </>
        )}
      </main>
    </div>
  );
}
