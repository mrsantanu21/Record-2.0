import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import type { IncidentRecord, IncidentStatus } from '../../../shared/schemas';
import { EmptyState } from '../components/EmptyState';
import { LoadingState } from '../components/LoadingState';
import { ReporterHeader } from '../components/ReporterHeader';
import { StatusBadge, UrgencyBadge } from '../components/StatusBadge';
import { useNotifications } from '../context/NotificationContext';
import { useAuth } from '../context/AuthContext';
import { useReportDraft } from '../context/ReportContext';
import { deleteIncidentApi, listIncidentsApi } from '../lib/api';
import { formatShortDate } from '../lib/voiceAndGeo';

const STATUS_FILTERS: Array<'all' | IncidentStatus> = [
  'all',
  'Submitted',
  'Under Review',
  'In Progress',
  'Resolved',
  'Closed',
];

export function MyReports() {
  const { notify } = useNotifications();
  const { user, loading: authLoading, getAccessToken } = useAuth();
  const { myReportCodes, forgetSubmittedCode } = useReportDraft();

  const normalizedCodes = useMemo(() => {
    const seen = new Set<string>();
    const out: string[] = [];
    for (const raw of myReportCodes) {
      const cleaned = raw.trim().toUpperCase();
      if (cleaned && !seen.has(cleaned)) {
        seen.add(cleaned);
        out.push(cleaned);
      }
    }
    return out;
  }, [myReportCodes]);

  const [reports, setReports] = useState<IncidentRecord[]>([]);
  const [staleCodesRemoved, setStaleCodesRemoved] = useState<string[]>([]);
  const [loading, setLoading] = useState(normalizedCodes.length > 0);
  const [error, setError] = useState<string | null>(null);

  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | IncidentStatus>('all');

  const [deleteTarget, setDeleteTarget] = useState<IncidentRecord | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  const loadReports = useCallback(async () => {
    if (authLoading) return;
    if (normalizedCodes.length === 0 && !user) {
      setReports([]);
      setError(null);
      setLoading(false);
      return;
    }

    setLoading(true);
    setError(null);
    try {
      const token = user ? await getAccessToken() : null;
      const [localList, accountList] = await Promise.all([
        normalizedCodes.length > 0 ? listIncidentsApi({ codes: normalizedCodes }) : Promise.resolve([]),
        token ? listIncidentsApi({ accessToken: token }) : Promise.resolve([]),
      ]);

      if (normalizedCodes.length > 0) {
        const returnedLocalSet = new Set(localList.map((r) => r.trackingCode.toUpperCase()));
        const stale = normalizedCodes.filter((c) => !returnedLocalSet.has(c));
        if (stale.length > 0) {
          setStaleCodesRemoved(stale);
          for (const s of stale) {
            forgetSubmittedCode(s);
          }
        }
      }

      const merged = new Map<string, IncidentRecord>();
      for (const item of accountList) merged.set(item.id, item);
      for (const item of localList) {
        if (!merged.has(item.id)) merged.set(item.id, item);
      }
      setReports(Array.from(merged.values()));
    } catch (err) {
      setError((err as Error).message || 'Unable to load reports from the server.');
    } finally {
      setLoading(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [normalizedCodes.join(','), user?.id, authLoading]);

  useEffect(() => {
    void loadReports();
  }, [loadReports]);

  useEffect(() => {
    if (!deleteTarget) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !deleting) {
        setDeleteTarget(null);
        setDeleteError(null);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [deleteTarget, deleting]);

  const handleConfirmDelete = async () => {
    if (!deleteTarget || !deleteTarget.canDelete || deleting) return;
    setDeleting(true);
    setDeleteError(null);
    try {
      const token = user ? await getAccessToken() : null;
      await deleteIncidentApi(deleteTarget.id, deleteTarget.trackingCode, token ?? undefined);
      const removedCode = deleteTarget.trackingCode;
      forgetSubmittedCode(removedCode);
      setReports((prev) => prev.filter((r) => r.id !== deleteTarget.id));
      setDeleteTarget(null);
      notify({
        type: 'SUCCESS',
        title: 'Report Deleted',
        message: `${removedCode} was permanently deleted.`,
        dedupKey: `my_del:${removedCode}`,
      });
    } catch (err) {
      const msg = (err as Error).message || 'Could not delete this report.';
      setDeleteError(msg);
      notify({
        type: 'WARNING',
        title: 'Deletion Failed',
        message: msg,
        dedupKey: `my_del_err:${msg}`,
      });
    } finally {
      setDeleting(false);
    }
  };

  const filteredReports = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return reports.filter((r) => {
      const matchesStatus = statusFilter === 'all' || r.status === statusFilter;
      const matchesText =
        !q ||
        r.title.toLowerCase().includes(q) ||
        r.trackingCode.toLowerCase().includes(q) ||
        r.category.toLowerCase().includes(q) ||
        r.location.toLowerCase().includes(q);
      return matchesStatus && matchesText;
    });
  }, [reports, searchQuery, statusFilter]);

  return (
    <div className="min-h-screen flex flex-col bg-background text-on-background">
      <ReporterHeader activeTab="my-reports" />

      <main className="flex-1 w-full max-w-[1060px] mx-auto px-4 sm:px-6 py-8 sm:py-10 flex flex-col gap-6">
        {/* Page Header */}
        <section className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <h1 className="font-display text-headline-md sm:text-headline-lg text-primary-text">
              My Reports
            </h1>
            <p className="text-body-md text-secondary-text mt-1">
              Reports submitted from this browser session. You can delete a report only before it
              enters coordinator review.
            </p>
          </div>
          <Link
            to="/"
            className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg bg-primary text-on-primary text-label-lg hover:bg-primary/90 transition-colors self-start focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary shrink-0"
          >
            <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
              add
            </span>
            <span>Report a Problem</span>
          </Link>
        </section>

        {/* Stale code notice */}
        {staleCodesRemoved.length > 0 && (
          <div
            role="status"
            className="rounded-lg bg-surface-subtle border border-border px-4 py-3 text-body-sm text-secondary-text flex items-center justify-between gap-3"
          >
            <span>
              Removed {staleCodesRemoved.length} unavailable tracking reference
              {staleCodesRemoved.length === 1 ? '' : 's'} ({staleCodesRemoved.join(', ')}) no longer
              present on the server.
            </span>
            <button
              type="button"
              onClick={() => setStaleCodesRemoved([])}
              className="text-label-sm text-primary hover:underline shrink-0"
            >
              Dismiss
            </button>
          </div>
        )}

        {/* Search & Filter Bar (shown when reports exist) */}
        {reports.length > 0 && (
          <section className="bg-surface border border-border rounded-xl p-4 flex flex-col gap-3">
            <div className="relative">
              <span
                className="material-symbols-outlined text-[18px] text-muted-text absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
                aria-hidden="true"
              >
                search
              </span>
              <input
                type="search"
                aria-label="Search my reports"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search by title, tracking code, category, or location..."
                className="w-full rounded-lg border border-border bg-background pl-9 pr-3 py-2 text-body-md text-primary-text placeholder:text-muted-text focus:outline-none focus-visible:ring-2 focus-visible:ring-primary"
              />
            </div>

            <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Filter by status">
              {STATUS_FILTERS.map((st) => {
                const active = statusFilter === st;
                return (
                  <button
                    key={st}
                    type="button"
                    aria-pressed={active}
                    onClick={() => setStatusFilter(st)}
                    className={`px-3 py-1.5 rounded-full text-label-md border transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary ${
                      active
                        ? 'bg-primary text-on-primary border-primary'
                        : 'bg-surface-subtle text-secondary-text border-border hover:text-primary-text'
                    }`}
                  >
                    {st === 'all' ? 'All' : st}
                  </button>
                );
              })}
            </div>
          </section>
        )}

        {/* Loading State */}
        {loading && (
          <div className="bg-surface border border-border rounded-xl p-8">
            <LoadingState label="Loading saved reports..." />
          </div>
        )}

        {/* Error State */}
        {!loading && error && (
          <EmptyState
            icon="error_outline"
            title="Unable to load reports"
            description={error}
            action={
              <button
                type="button"
                onClick={() => void loadReports()}
                className="px-4 py-2 rounded-lg bg-primary text-on-primary text-label-lg hover:bg-primary/90"
              >
                Retry
              </button>
            }
          />
        )}

        {/* Empty State (No stored/verified reports) */}
        {!loading && !error && reports.length === 0 && (
          <EmptyState
            icon="inbox"
            title="No reports saved on this device yet."
            description="When you submit a report, it will appear here so you can check its progress."
            action={
              <div className="flex flex-wrap items-center justify-center gap-3">
                <Link
                  to="/"
                  className="px-4 py-2 rounded-lg bg-primary text-on-primary text-label-lg hover:bg-primary/90"
                >
                  Report a Problem
                </Link>
                <Link
                  to="/track"
                  className="px-4 py-2 rounded-lg border border-border bg-surface text-label-lg text-primary-text hover:bg-surface-subtle"
                >
                  Track with a Code
                </Link>
              </div>
            }
          />
        )}

        {/* No-match Filter State */}
        {!loading && !error && reports.length > 0 && filteredReports.length === 0 && (
          <EmptyState
            icon="filter_list_off"
            title="No matching reports"
            description="Try clearing your search query or selecting a different status filter."
            action={
              <button
                type="button"
                onClick={() => {
                  setSearchQuery('');
                  setStatusFilter('all');
                }}
                className="px-4 py-2 rounded-lg border border-border bg-surface text-label-md text-primary-text hover:bg-surface-subtle"
              >
                Clear Filters
              </button>
            }
          />
        )}

        {/* Verified Report Cards */}
        {!loading && !error && filteredReports.length > 0 && (
          <ul className="grid grid-cols-1 gap-4">
            {filteredReports.map((report) => (
              <li
                key={report.id}
                className="bg-surface border border-border rounded-xl p-5 flex flex-col gap-3 shadow-sm"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-mono text-label-lg font-bold text-primary bg-light-blue/50 px-2.5 py-0.5 rounded border border-primary/20">
                      {report.trackingCode}
                    </span>
                    <StatusBadge status={report.status} />
                    <UrgencyBadge urgency={report.urgency} />
                  </div>
                  <span className="text-body-sm text-secondary-text">
                    {formatShortDate(report.createdAt)}
                  </span>
                </div>

                <div>
                  <h2 className="font-headline text-title-lg text-primary-text">{report.title}</h2>
                  <p className="text-body-md text-secondary-text mt-1 line-clamp-2">
                    {report.aiSummary}
                  </p>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-border">
                  <div className="flex flex-wrap items-center gap-3 text-body-sm text-secondary-text">
                    <span>{report.category}</span>
                    {report.location.trim() && (
                      <span className="inline-flex items-center gap-1">
                        <span className="material-symbols-outlined text-[15px]" aria-hidden="true">
                          location_on
                        </span>
                        <span>{report.location}</span>
                      </span>
                    )}
                    {report.attachments.length > 0 && (
                      <span>
                        {report.attachments.length} attachment
                        {report.attachments.length === 1 ? '' : 's'}
                      </span>
                    )}
                  </div>

                  <div className="flex items-center gap-2">
                    {report.canDelete && (
                      <button
                        type="button"
                        onClick={() => {
                          setDeleteTarget(report);
                          setDeleteError(null);
                        }}
                        className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-danger/40 text-danger text-label-md hover:bg-danger-bg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-danger"
                      >
                        <span className="material-symbols-outlined text-[16px]" aria-hidden="true">
                          delete
                        </span>
                        <span>Delete</span>
                      </button>
                    )}
                    <Link
                      to={`/track/${encodeURIComponent(report.trackingCode)}`}
                      className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded-lg bg-primary text-on-primary text-label-md hover:bg-primary/90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                    >
                      <span>Track Report</span>
                      <span className="material-symbols-outlined text-[16px]" aria-hidden="true">
                        arrow_forward
                      </span>
                    </Link>
                  </div>
                </div>
              </li>
            ))}
          </ul>
        )}

        {/* Deletion Policy Info */}
        <p className="inline-flex items-start gap-2 text-body-sm text-secondary-text px-1">
          <span className="material-symbols-outlined text-[18px] text-primary shrink-0 mt-0.5" aria-hidden="true">
            info
          </span>
          <span>
            <strong>Deletion policy:</strong> You may delete a report while its status is{' '}
            <strong>Submitted</strong>. Once a coordinator begins review (<strong>Under Review</strong>{' '}
            or later), records are locked for audit integrity.
          </span>
        </p>
      </main>

      {/* Delete Confirmation Dialog */}
      {deleteTarget && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="delete-report-title"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
          onClick={() => {
            if (!deleting) {
              setDeleteTarget(null);
              setDeleteError(null);
            }
          }}
        >
          <div
            className="bg-surface border border-border rounded-xl max-w-md w-full p-6 shadow-xl flex flex-col gap-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start gap-3">
              <div className="w-10 h-10 rounded-full bg-danger-bg text-on-danger-bg flex items-center justify-center shrink-0">
                <span className="material-symbols-outlined text-[20px]" aria-hidden="true">
                  delete_forever
                </span>
              </div>
              <div>
                <h2 id="delete-report-title" className="font-headline text-title-lg text-primary-text">
                  Delete submitted report?
                </h2>
                <p className="text-body-sm text-secondary-text mt-1">
                  This will permanently remove{' '}
                  <span className="font-mono font-semibold text-primary-text">
                    {deleteTarget.trackingCode}
                  </span>{' '}
                  before coordinator review begins. This action cannot be undone.
                </p>
              </div>
            </div>

            {deleteError && (
              <div role="alert" className="rounded-lg bg-danger-bg text-on-danger-bg p-3 text-body-sm">
                {deleteError}
              </div>
            )}

            <div className="flex items-center justify-end gap-2.5 pt-2 border-t border-border">
              <button
                type="button"
                disabled={deleting}
                onClick={() => {
                  setDeleteTarget(null);
                  setDeleteError(null);
                }}
                className="px-4 py-2 rounded-lg border border-border bg-surface-subtle text-label-md text-primary-text hover:bg-border/40 disabled:opacity-50"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={deleting}
                onClick={() => void handleConfirmDelete()}
                className="px-4 py-2 rounded-lg bg-danger text-on-danger text-label-md hover:bg-danger/90 disabled:opacity-50"
              >
                {deleting ? 'Deleting…' : 'Confirm Delete'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
