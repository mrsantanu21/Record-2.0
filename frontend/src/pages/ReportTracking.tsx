import { useCallback, useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import type {
  IncidentRecord,
  IncidentStatus,
  StatusHistoryEntry,
  UploadedAttachment,
} from '../../../shared/schemas';
import { AttachmentPreviewModal } from '../components/AttachmentPreviewModal';
import { EmptyState } from '../components/EmptyState';
import { LoadingState } from '../components/LoadingState';
import { ReporterHeader } from '../components/ReporterHeader';
import { StatusBadge, UrgencyBadge } from '../components/StatusBadge';
import { useNotifications } from '../context/NotificationContext';
import { useReportDraft } from '../context/ReportContext';
import { ApiError, getIncidentApi } from '../lib/api';
import { formatShortDateTime, formatTimeOnly } from '../lib/voiceAndGeo';

const LIFECYCLE_STAGES: Array<{ status: IncidentStatus; icon: string }> = [
  { status: 'Submitted', icon: 'check' },
  { status: 'Under Review', icon: 'schedule' },
  { status: 'In Progress', icon: 'engineering' },
  { status: 'Resolved', icon: 'task_alt' },
  { status: 'Closed', icon: 'inventory_2' },
];

export function ReportTracking() {
  const { code } = useParams<{ code?: string }>();
  const navigate = useNavigate();
  const { notify } = useNotifications();
  const { myReportCodes } = useReportDraft();

  const routeCode = (code || '').trim().toUpperCase();
  const [queryInput, setQueryInput] = useState(routeCode);
  const [incident, setIncident] = useState<IncidentRecord | null>(null);
  const [loading, setLoading] = useState(Boolean(routeCode));
  const [error, setError] = useState<{ message: string; notFound: boolean } | null>(null);
  const [copied, setCopied] = useState(false);
  const [previewAttachment, setPreviewAttachment] = useState<UploadedAttachment | null>(null);

  const fetchReport = useCallback(async (targetCode: string) => {
    const cleaned = targetCode.trim().toUpperCase();
    if (!cleaned) {
      setIncident(null);
      setError(null);
      setLoading(false);
      return;
    }

    setLoading(true);
    setError(null);
    try {
      const data = await getIncidentApi(cleaned);
      setIncident(data);
    } catch (err) {
      const apiErr = err as ApiError;
      setIncident(null);
      setError({
        message: apiErr.message || 'Something went wrong while checking this tracking code.',
        notFound: apiErr.status === 404,
      });
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    setQueryInput(routeCode);
    if (routeCode) {
      void fetchReport(routeCode);
    } else {
      setIncident(null);
      setError(null);
      setLoading(false);
    }
  }, [routeCode, fetchReport]);

  const handleLookupSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = queryInput.trim().toUpperCase();
    if (!cleaned) return;
    if (cleaned === routeCode) {
      void fetchReport(cleaned);
    } else {
      navigate(`/track/${encodeURIComponent(cleaned)}`);
    }
  };

  const handleCopyCode = async () => {
    if (!incident) return;
    try {
      await navigator.clipboard.writeText(incident.trackingCode);
      setCopied(true);
      notify({
        type: 'SUCCESS',
        title: 'Tracking Code Copied',
        message: `${incident.trackingCode} copied to clipboard.`,
        dedupKey: `track_copy:${incident.trackingCode}`,
      });
      window.setTimeout(() => setCopied(false), 2500);
    } catch {
      notify({
        type: 'WARNING',
        title: 'Copy Failed',
        message: 'Could not copy to clipboard. Please copy the code manually.',
        dedupKey: 'track_copy_fail',
      });
    }
  };

  const chronologicalHistory: StatusHistoryEntry[] = [...(incident?.statusHistory ?? [])].sort(
    (a, b) => Date.parse(a.createdAt) - Date.parse(b.createdAt),
  );

  const currentStageIndex = incident
    ? LIFECYCLE_STAGES.findIndex((s) => s.status === incident.status)
    : -1;

  return (
    <div className="min-h-screen flex flex-col bg-background text-on-background">
      <ReporterHeader activeTab="track" />

      <main className="flex-1 w-full max-w-[1060px] mx-auto px-4 sm:px-6 py-8 sm:py-10 flex flex-col gap-6">
        {/* Lookup Bar */}
        <section className="bg-surface border border-border rounded-xl p-5 sm:p-6 flex flex-col gap-3 shadow-sm">
          <label htmlFor="track-code-input" className="font-headline text-title-lg text-primary-text">
            Look up a report by tracking code
          </label>
          <form onSubmit={handleLookupSubmit} className="flex flex-col sm:flex-row gap-2.5">
            <div className="relative flex-1">
              <span
                className="material-symbols-outlined text-[18px] text-muted-text absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
                aria-hidden="true"
              >
                search
              </span>
              <input
                id="track-code-input"
                type="text"
                value={queryInput}
                onChange={(e) => setQueryInput(e.target.value)}
                placeholder="Enter tracking code (e.g., REC-2026-4776)"
                className="w-full rounded-lg border border-border bg-background pl-9 pr-3 py-2.5 font-mono text-body-md text-primary-text placeholder:text-muted-text focus:outline-none focus:ring-2 focus:ring-primary"
              />
            </div>
            <button
              type="submit"
              disabled={!queryInput.trim() || loading}
              className="inline-flex items-center justify-center gap-1.5 px-5 py-2.5 rounded-lg bg-primary text-on-primary text-label-lg hover:bg-primary/90 disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary shrink-0"
            >
              <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
                search
              </span>
              <span>Find Report</span>
            </button>
          </form>

          {myReportCodes.length > 0 && (
            <div className="flex flex-wrap items-center gap-2 text-body-sm text-secondary-text">
              <span>Your recent codes:</span>
              {myReportCodes.slice(0, 5).map((c) => (
                <Link
                  key={c}
                  to={`/track/${encodeURIComponent(c)}`}
                  className="font-mono text-label-sm px-2.5 py-0.5 rounded-full bg-surface-subtle border border-border text-primary hover:border-primary/50"
                >
                  {c}
                </Link>
              ))}
            </div>
          )}
        </section>

        {/* Empty / Missing Code State */}
        {!routeCode && !loading && (
          <EmptyState
            icon="track_changes"
            title="Enter a tracking code to view status"
            description="Provide the REC-YYYY-XXXX reference from your submission confirmation, or open My Reports to select a recent submission."
            action={
              <div className="flex flex-wrap items-center justify-center gap-3">
                <Link
                  to="/my-reports"
                  className="px-4 py-2 rounded-lg bg-primary text-on-primary text-label-lg hover:bg-primary/90"
                >
                  View My Reports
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

        {/* Loading State */}
        {loading && (
          <div className="bg-surface border border-border rounded-xl p-8">
            <LoadingState label="Looking up report and checking status timeline..." />
          </div>
        )}

        {/* Error / Not Found States */}
        {!loading && error && (
          <EmptyState
            icon={error.notFound ? 'search_off' : 'cloud_off'}
            title={error.notFound ? 'Report not found' : 'Unable to load report'}
            description={
              error.notFound
                ? `No report matched tracking code ${routeCode}. Check for typos or confirm the code from your submission confirmation.`
                : error.message
            }
            action={
              <div className="flex flex-wrap items-center justify-center gap-3">
                {!error.notFound && (
                  <button
                    type="button"
                    onClick={() => void fetchReport(routeCode)}
                    className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-primary text-on-primary text-label-lg hover:bg-primary/90"
                  >
                    <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
                      refresh
                    </span>
                    <span>Try Again</span>
                  </button>
                )}
                <Link
                  to="/my-reports"
                  className="px-4 py-2 rounded-lg border border-border bg-surface text-label-lg text-primary-text hover:bg-surface-subtle"
                >
                  View My Reports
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

        {/* Verified Report Details */}
        {!loading && !error && incident && (
          <div className="grid grid-cols-1 lg:grid-cols-[320px_1fr] gap-6 items-start">
            {/* Left Column: Status Timeline */}
            <aside className="bg-surface border border-border rounded-xl p-5 flex flex-col gap-4">
              <div className="flex items-center justify-between gap-2 pb-3 border-b border-border">
                <h2 className="font-headline text-title-md text-primary-text">Status Timeline</h2>
                <StatusBadge status={incident.status} />
              </div>

              <ol className="flex flex-col gap-4">
                {LIFECYCLE_STAGES.map((stage, idx) => {
                  const isCurrent = incident.status === stage.status;
                  const isCompleted = currentStageIndex > idx;
                  const stageEntries = chronologicalHistory.filter(
                    (h) => h.status === stage.status,
                  );
                  const latestStageEntry = stageEntries[stageEntries.length - 1];

                  return (
                    <li key={stage.status} className="flex items-start gap-3">
                      <span
                        className={`w-7 h-7 rounded-full shrink-0 flex items-center justify-center border text-[15px] ${
                          isCurrent
                            ? 'bg-primary text-on-primary border-primary'
                            : isCompleted
                              ? 'bg-success-bg text-on-success-bg border-success/30'
                              : 'bg-surface-subtle text-muted-text border-border'
                        }`}
                      >
                        <span className="material-symbols-outlined text-[16px]" aria-hidden="true">
                          {isCompleted ? 'check' : stage.icon}
                        </span>
                      </span>
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center justify-between gap-2">
                          <p
                            className={`text-label-lg ${
                              isCurrent || isCompleted ? 'text-primary-text' : 'text-muted-text'
                            }`}
                          >
                            {stage.status}
                          </p>
                          <span className="text-label-sm text-secondary-text">
                            {isCurrent ? 'Current' : isCompleted ? 'Completed' : 'Upcoming'}
                          </span>
                        </div>
                        {latestStageEntry && (
                          <p className="text-body-sm text-secondary-text mt-0.5">
                            {formatTimeOnly(latestStageEntry.createdAt)}
                          </p>
                        )}
                      </div>
                    </li>
                  );
                })}
              </ol>
            </aside>

            {/* Right Column: Report Info, Public Updates, Evidence */}
            <div className="flex flex-col gap-5">
              {/* Main Report Card */}
              <section className="bg-surface border border-border rounded-xl p-5 sm:p-6 flex flex-col gap-4">
                <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-border">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-mono text-title-md font-bold text-primary bg-light-blue/50 px-3 py-1 rounded-md border border-primary/20">
                      {incident.trackingCode}
                    </span>
                    <button
                      type="button"
                      onClick={() => void handleCopyCode()}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md border border-border bg-surface-subtle text-label-sm text-primary-text hover:border-primary/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                    >
                      <span className="material-symbols-outlined text-[15px]" aria-hidden="true">
                        {copied ? 'check' : 'content_copy'}
                      </span>
                      <span>{copied ? 'Copied!' : 'Copy'}</span>
                    </button>
                  </div>
                  <div className="flex items-center gap-2">
                    <UrgencyBadge urgency={incident.urgency} />
                    <span className="text-body-sm text-secondary-text">{incident.category}</span>
                  </div>
                </div>

                <div className="flex flex-col gap-2">
                  <h1 className="font-display text-headline-md text-primary-text">
                    {incident.title}
                  </h1>
                  <div className="flex flex-wrap items-center gap-4 text-body-sm text-secondary-text">
                    <span>Submitted {formatShortDateTime(incident.createdAt)}</span>
                    {incident.location.trim() && (
                      <span className="inline-flex items-center gap-1 text-primary-text">
                        <span className="material-symbols-outlined text-[16px] text-primary" aria-hidden="true">
                          location_on
                        </span>
                        <span>{incident.location}</span>
                      </span>
                    )}
                    {incident.attachments.length > 0 && (
                      <span>
                        {incident.attachments.length} attachment
                        {incident.attachments.length === 1 ? '' : 's'}
                      </span>
                    )}
                  </div>
                </div>

                <div className="rounded-lg bg-surface-subtle border border-border p-4 flex flex-col gap-2">
                  <p className="text-label-sm text-secondary-text">Report Summary</p>
                  <p className="text-body-md text-primary-text">{incident.aiSummary}</p>
                  {incident.originalDescription.trim() &&
                    incident.originalDescription.trim() !== incident.aiSummary.trim() && (
                      <div className="pt-2 border-t border-border mt-1">
                        <p className="text-label-sm text-secondary-text">Original Description</p>
                        <p className="text-body-sm text-primary-text mt-0.5">
                          {incident.originalDescription}
                        </p>
                      </div>
                    )}
                </div>
              </section>

              {/* Public Updates */}
              <section className="bg-surface border border-border rounded-xl p-5 sm:p-6 flex flex-col gap-3">
                <h2 className="font-headline text-title-md text-primary-text">Public Updates</h2>
                {chronologicalHistory.length === 0 ? (
                  <div className="flex items-center gap-2 text-body-sm text-secondary-text py-2">
                    <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
                      chat_bubble_outline
                    </span>
                    <span>No public updates yet.</span>
                  </div>
                ) : (
                  <ul className="flex flex-col gap-3">
                    {chronologicalHistory.map((entry) => (
                      <li
                        key={entry.id}
                        className="rounded-lg bg-surface-subtle border border-border p-3.5 flex flex-col gap-1"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2 text-label-sm">
                          <span className="text-primary-text font-semibold">
                            {entry.status} · {entry.actor}
                          </span>
                          <span className="text-secondary-text">
                            {formatShortDateTime(entry.createdAt)}
                          </span>
                        </div>
                        <p className="text-body-sm text-primary-text">{entry.message}</p>
                      </li>
                    ))}
                  </ul>
                )}
              </section>

              {/* Attached Evidence */}
              {incident.attachments.length > 0 && (
                <section className="bg-surface border border-border rounded-xl p-5 sm:p-6 flex flex-col gap-3">
                  <h2 className="font-headline text-title-md text-primary-text">
                    Attached Evidence ({incident.attachments.length})
                  </h2>
                  <ul className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    {incident.attachments.map((att) => (
                      <li
                        key={att.id}
                        className="rounded-lg border border-border bg-surface-subtle p-3 flex items-center justify-between gap-3"
                      >
                        <div className="min-w-0">
                          <p className="text-label-md text-primary-text truncate">
                            {att.originalName}
                          </p>
                          <p className="text-body-sm text-secondary-text">
                            {(att.sizeBytes / 1024).toFixed(1)} KB · Submitted with report
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={() => setPreviewAttachment(att)}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md border border-border bg-surface text-label-sm text-primary-text hover:border-primary/40 shrink-0"
                        >
                          <span className="material-symbols-outlined text-[15px]" aria-hidden="true">
                            zoom_in
                          </span>
                          <span>{att.isImage ? 'View Photo' : 'View File'}</span>
                        </button>
                      </li>
                    ))}
                  </ul>
                </section>
              )}

              {/* Navigation Footer */}
              <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                <Link
                  to="/"
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg border border-border bg-surface text-label-md text-primary-text hover:bg-surface-subtle"
                >
                  <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
                    home
                  </span>
                  <span>Homepage</span>
                </Link>
                <div className="flex flex-wrap items-center gap-2.5">
                  <Link
                    to={`/report/success/${encodeURIComponent(incident.trackingCode)}`}
                    className="px-4 py-2 rounded-lg border border-border bg-surface text-label-md text-primary-text hover:bg-surface-subtle"
                  >
                    Confirmation Page
                  </Link>
                  <Link
                    to="/my-reports"
                    className="px-4 py-2 rounded-lg bg-primary text-on-primary text-label-md hover:bg-primary/90"
                  >
                    My Reports
                  </Link>
                </div>
              </div>
            </div>
          </div>
        )}
      </main>

      <AttachmentPreviewModal
        attachment={previewAttachment}
        onClose={() => setPreviewAttachment(null)}
      />
    </div>
  );
}
