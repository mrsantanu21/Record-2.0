import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import type {
  IncidentRecord,
  IncidentStatus,
  UploadedAttachment,
} from '../../../shared/schemas';
import { AttachmentPreviewModal } from '../components/AttachmentPreviewModal';
import { EmptyState } from '../components/EmptyState';
import { LoadingState } from '../components/LoadingState';
import { NotificationSettingsModal } from '../components/NotificationSettingsModal';
import { StatusBadge, UrgencyBadge } from '../components/StatusBadge';
import { ThemeToggle } from '../components/ThemeToggle';
import { useNotifications } from '../context/NotificationContext';
import {
  addInternalNoteApi,
  ApiError,
  deleteIncidentAsCoordinatorApi,
  listIncidentsApi,
  updateIncidentStatusApi,
  verifyCoordinatorCodeApi,
} from '../lib/api';
import {
  formatRelativeTime,
  formatShortDateTime,
  formatTimeOnly,
} from '../lib/voiceAndGeo';

const COORD_STORAGE_KEY = 'record_coordinator_code_v1';

const QUEUE_TABS: Array<{ key: 'all' | IncidentStatus; label: string }> = [
  { key: 'all', label: 'Overview' },
  { key: 'Submitted', label: 'New Submissions' },
  { key: 'Under Review', label: 'Under Review' },
  { key: 'In Progress', label: 'In Progress' },
  { key: 'Resolved', label: 'Resolved' },
  { key: 'Closed', label: 'Closed' },
];

const QUICK_STATUS_TRIGGERS: Array<{ status: IncidentStatus; icon: string }> = [
  { status: 'Under Review', icon: 'visibility' },
  { status: 'In Progress', icon: 'engineering' },
  { status: 'Resolved', icon: 'check_circle' },
  { status: 'Closed', icon: 'inventory_2' },
];

const URGENCY_RANK: Record<IncidentRecord['urgency'], number> = {
  Critical: 0,
  High: 1,
  Medium: 2,
  Low: 3,
};

export function CoordinatorWorkspace() {
  const { notify, setSettingsOpen } = useNotifications();
  const knownIdsRef = useRef<Set<string> | null>(null);

  const [coordinatorCode, setCoordinatorCode] = useState<string>(() => {
    try {
      return sessionStorage.getItem(COORD_STORAGE_KEY) || '';
    } catch {
      return '';
    }
  });
  const [codeInput, setCodeInput] = useState('');
  const [verifying, setVerifying] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);

  const [reports, setReports] = useState<IncidentRecord[]>([]);
  const [loading, setLoading] = useState(Boolean(coordinatorCode));
  const [loadError, setLoadError] = useState<string | null>(null);

  const [queueFilter, setQueueFilter] = useState<'all' | IncidentStatus>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [sortByUrgency, setSortByUrgency] = useState(false);
  const [activeId, setActiveId] = useState<string | null>(null);

  const [pendingStatus, setPendingStatus] = useState<IncidentStatus | null>(null);
  const [savingStatus, setSavingStatus] = useState(false);
  const [statusError, setStatusError] = useState<string | null>(null);

  const [publicNoteInput, setPublicNoteInput] = useState('');
  const [savingPublicNote, setSavingPublicNote] = useState(false);

  const [internalNoteInput, setInternalNoteInput] = useState('');
  const [savingInternalNote, setSavingInternalNote] = useState(false);
  const [noteError, setNoteError] = useState<string | null>(null);

  const [previewAttachment, setPreviewAttachment] = useState<UploadedAttachment | null>(null);
  const [showDeleteDialog, setShowDeleteDialog] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  const clearSession = useCallback((errorMsg?: string) => {
    setCoordinatorCode('');
    setReports([]);
    setActiveId(null);
    knownIdsRef.current = null;
    try {
      sessionStorage.removeItem(COORD_STORAGE_KEY);
    } catch {
      // ignore storage errors
    }
    if (errorMsg) {
      setAuthError(errorMsg);
    }
  }, []);

  const fetchQueue = useCallback(
    async (code: string) => {
      if (!code) return;
      setLoading(true);
      setLoadError(null);
      try {
        const list = await listIncidentsApi({ coordinatorCode: code });
        const prevKnown = knownIdsRef.current;
        if (prevKnown !== null) {
          const newlyArrived = list.filter((r) => !prevKnown.has(r.id));
          if (newlyArrived.length > 0) {
            const newest = newlyArrived[0];
            notify({
              type: 'NEW_REPORT',
              title:
                newlyArrived.length === 1
                  ? 'New Report Received'
                  : `${newlyArrived.length} New Reports Received`,
              message: `${newest.trackingCode} — ${newest.title}`,
              dedupKey: `coord_new:${newest.id}`,
            });
          }
        }
        knownIdsRef.current = new Set(list.map((r) => r.id));
        setReports(list);
        setActiveId((prev) => {
          if (list.length === 0) return null;
          if (prev && list.some((r) => r.id === prev)) return prev;
          return list[0].id;
        });
      } catch (err) {
        const apiErr = err as ApiError;
        if (apiErr.status === 401 || apiErr.status === 503) {
          clearSession(apiErr.message);
          return;
        }
        setLoadError(apiErr.message || 'Unable to load coordinator queue.');
      } finally {
        setLoading(false);
      }
    },
    [clearSession, notify],
  );

  useEffect(() => {
    if (coordinatorCode) {
      void fetchQueue(coordinatorCode);
    }
  }, [coordinatorCode, fetchQueue]);

  const handleSignIn = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = codeInput.trim();
    if (!trimmed || verifying) return;
    setVerifying(true);
    setAuthError(null);
    try {
      await verifyCoordinatorCodeApi(trimmed);
      try {
        sessionStorage.setItem(COORD_STORAGE_KEY, trimmed);
      } catch {
        // ignore storage errors
      }
      setCoordinatorCode(trimmed);
      setCodeInput('');
    } catch (err) {
      const apiErr = err as ApiError;
      setAuthError(
        apiErr.message || 'Invalid coordinator access code. Please check your credentials.',
      );
    } finally {
      setVerifying(false);
    }
  };

  const replaceIncident = (updated: IncidentRecord) => {
    setReports((prev) => prev.map((r) => (r.id === updated.id ? updated : r)));
  };

  const handleConfirmStatusTransition = async () => {
    if (!activeIncident || !pendingStatus || savingStatus) return;
    setSavingStatus(true);
    setStatusError(null);
    try {
      const updated = await updateIncidentStatusApi(
        activeIncident.id,
        { status: pendingStatus },
        coordinatorCode,
      );
      replaceIncident(updated);
      setPendingStatus(null);
      notify({
        type: 'STATUS_UPDATE',
        title: 'Status Updated',
        message: `${updated.trackingCode} moved to ${updated.status}.`,
        dedupKey: `status:${updated.id}:${updated.status}`,
      });
    } catch (err) {
      const apiErr = err as ApiError;
      if (apiErr.status === 401 || apiErr.status === 503) {
        clearSession(apiErr.message);
        return;
      }
      setStatusError(apiErr.message || 'Could not update status.');
    } finally {
      setSavingStatus(false);
    }
  };

  const handleSendReporterNote = async (e: React.FormEvent) => {
    e.preventDefault();
    const note = publicNoteInput.trim();
    if (!activeIncident || !note || savingPublicNote) return;
    setSavingPublicNote(true);
    setStatusError(null);
    try {
      const updated = await updateIncidentStatusApi(
        activeIncident.id,
        { status: activeIncident.status, publicNote: note },
        coordinatorCode,
      );
      replaceIncident(updated);
      setPublicNoteInput('');
      notify({
        type: 'SUCCESS',
        title: 'Reporter Note Sent',
        message: `Public update posted to ${updated.trackingCode}.`,
        dedupKey: `pub_note:${updated.id}:${Date.now()}`,
      });
    } catch (err) {
      const apiErr = err as ApiError;
      if (apiErr.status === 401 || apiErr.status === 503) {
        clearSession(apiErr.message);
        return;
      }
      setStatusError(apiErr.message || 'Could not post reporter note.');
    } finally {
      setSavingPublicNote(false);
    }
  };

  const handleSaveInternalNote = async (e: React.FormEvent) => {
    e.preventDefault();
    const note = internalNoteInput.trim();
    if (!activeIncident || !note || savingInternalNote) return;
    setSavingInternalNote(true);
    setNoteError(null);
    try {
      const updated = await addInternalNoteApi(
        activeIncident.id,
        { note },
        coordinatorCode,
      );
      replaceIncident(updated);
      setInternalNoteInput('');
      notify({
        type: 'SUCCESS',
        title: 'Confidential Note Saved',
        message: `Internal note added to ${updated.trackingCode}.`,
        dedupKey: `int_note:${updated.id}:${Date.now()}`,
      });
    } catch (err) {
      const apiErr = err as ApiError;
      if (apiErr.status === 401 || apiErr.status === 503) {
        clearSession(apiErr.message);
        return;
      }
      setNoteError(apiErr.message || 'Could not save confidential note.');
    } finally {
      setSavingInternalNote(false);
    }
  };

  const handleDeleteIncident = async () => {
    if (!activeIncident || deleting) return;
    setDeleting(true);
    setDeleteError(null);
    try {
      const targetCode = activeIncident.trackingCode;
      const targetId = activeIncident.id;
      await deleteIncidentAsCoordinatorApi(targetId, coordinatorCode);
      setReports((prev) => {
        const next = prev.filter((r) => r.id !== targetId);
        setActiveId(next[0]?.id ?? null);
        return next;
      });
      setShowDeleteDialog(false);
      notify({
        type: 'SUCCESS',
        title: 'Incident Deleted',
        message: `${targetCode} has been removed from the queue.`,
        dedupKey: `coord_del:${targetId}`,
      });
    } catch (err) {
      const apiErr = err as ApiError;
      if (apiErr.status === 401 || apiErr.status === 503) {
        clearSession(apiErr.message);
        return;
      }
      setDeleteError(apiErr.message || 'Could not delete incident.');
    } finally {
      setDeleting(false);
    }
  };

  const countsByStatus = useMemo(() => {
    const counts: Record<'all' | IncidentStatus, number> = {
      all: reports.length,
      Submitted: 0,
      'Under Review': 0,
      'In Progress': 0,
      Resolved: 0,
      Closed: 0,
    };
    for (const r of reports) {
      counts[r.status] = (counts[r.status] ?? 0) + 1;
    }
    return counts;
  }, [reports]);

  const filteredReports = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const list = reports.filter((r) => {
      const matchesTab = queueFilter === 'all' || r.status === queueFilter;
      const matchesText =
        !q ||
        r.trackingCode.toLowerCase().includes(q) ||
        r.title.toLowerCase().includes(q) ||
        r.category.toLowerCase().includes(q) ||
        r.location.toLowerCase().includes(q) ||
        r.aiSummary.toLowerCase().includes(q);
      return matchesTab && matchesText;
    });
    if (sortByUrgency) {
      return [...list].sort(
        (a, b) => URGENCY_RANK[a.urgency] - URGENCY_RANK[b.urgency],
      );
    }
    return list;
  }, [reports, queueFilter, searchQuery, sortByUrgency]);

  const activeIncident = useMemo(
    () => reports.find((r) => r.id === activeId) ?? null,
    [reports, activeId],
  );

  return (
    <div className="min-h-screen flex flex-col bg-background text-on-background">
      {/* Coordinator Header */}
      <header className="bg-surface border-b border-border sticky top-0 z-30">
        <div className="max-w-[1280px] mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-2 sm:gap-3">
          <div className="flex items-center gap-3 min-w-0 flex-1">
            <span className="inline-flex items-center gap-2 font-headline text-title-md text-primary-text min-w-0">
              <span className="material-symbols-outlined text-[22px] text-primary shrink-0" aria-hidden="true">
                shield_person
              </span>
              <span className="font-bold truncate">RECORD · Coordinator Triage</span>
            </span>
            {coordinatorCode && (
              <span className="hidden md:inline-flex items-center px-2.5 py-0.5 rounded-full bg-success-bg text-on-success-bg text-label-sm shrink-0">
                Authenticated Session
              </span>
            )}
          </div>

          <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
            {coordinatorCode && (
              <button
                type="button"
                aria-label="Notification Preferences"
                onClick={() => setSettingsOpen(true)}
                className="inline-flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 rounded-lg border border-border bg-surface-subtle text-label-md text-primary-text hover:border-primary/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
              >
                <span className="material-symbols-outlined text-[16px]" aria-hidden="true">
                  notifications
                </span>
                <span className="hidden sm:inline">Notification Preferences</span>
              </button>
            )}
            <ThemeToggle compact />
            {coordinatorCode && (
              <button
                type="button"
                aria-label="Lock workspace"
                onClick={() => clearSession()}
                className="inline-flex items-center gap-1 px-2.5 sm:px-3 py-1.5 rounded-lg border border-border text-label-md text-secondary-text hover:text-primary-text hover:bg-surface-subtle focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
              >
                <span className="material-symbols-outlined text-[16px]" aria-hidden="true">
                  lock
                </span>
                <span className="hidden sm:inline">Lock</span>
              </button>
            )}
            <Link
              to="/"
              aria-label="Public Site"
              className="inline-flex items-center gap-1 px-2.5 sm:px-3 py-1.5 rounded-lg border border-border text-label-md text-secondary-text hover:text-primary-text hover:bg-surface-subtle focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
            >
              <span className="material-symbols-outlined text-[16px]" aria-hidden="true">
                exit_to_app
              </span>
              <span className="hidden sm:inline">Public Site</span>
            </Link>
          </div>
        </div>
      </header>

      {/* Sign-In Gate */}
      {!coordinatorCode ? (
        <main className="flex-1 flex items-center justify-center p-4 sm:p-6">
          <section className="max-w-md w-full bg-surface border border-border rounded-xl p-6 sm:p-8 shadow-sm flex flex-col gap-5">
            <div className="flex flex-col gap-2">
              <p className="text-label-sm uppercase tracking-wider text-primary">
                RECORD · Authorized Access
              </p>
              <h1 className="font-display text-headline-md text-primary-text">
                Coordinator Sign-In
              </h1>
              <p className="text-body-md text-secondary-text">
                Enter your server-configured coordinator access code to review incident evidence,
                manage report statuses, and record confidential notes.
              </p>
            </div>

            {authError && (
              <div
                role="alert"
                className="rounded-lg bg-danger-bg text-on-danger-bg p-3.5 text-body-sm flex items-start gap-2"
              >
                <span className="material-symbols-outlined text-[18px] shrink-0 mt-0.5" aria-hidden="true">
                  error
                </span>
                <span>{authError}</span>
              </div>
            )}

            <form onSubmit={(e) => void handleSignIn(e)} className="flex flex-col gap-4">
              <div className="flex flex-col gap-1.5">
                <label htmlFor="coordinator-code-input" className="text-label-md text-primary-text">
                  Coordinator Access Code
                </label>
                <input
                  id="coordinator-code-input"
                  type="password"
                  autoComplete="current-password"
                  value={codeInput}
                  onChange={(e) => setCodeInput(e.target.value)}
                  placeholder="Enter access code..."
                  className="w-full rounded-lg border border-border bg-background px-3.5 py-2.5 text-body-md text-primary-text focus:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                />
              </div>

              <button
                type="submit"
                disabled={verifying || !codeInput.trim()}
                className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg bg-primary text-on-primary text-label-lg hover:bg-primary/90 disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
              >
                <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
                  lock_open
                </span>
                <span>{verifying ? 'Verifying…' : 'Sign In to Workspace'}</span>
              </button>
            </form>
          </section>
        </main>
      ) : (
        <main className="flex-1 w-full max-w-[1280px] mx-auto px-4 sm:px-6 py-6 flex flex-col gap-5">
          {/* Queue Tabs + Search + Refresh */}
          <section className="bg-surface border border-border rounded-xl p-4 flex flex-col gap-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-1.5" role="tablist" aria-label="Incident queue status tabs">
                {QUEUE_TABS.map((tab) => {
                  const active = queueFilter === tab.key;
                  return (
                    <button
                      key={tab.key}
                      type="button"
                      role="tab"
                      aria-selected={active}
                      onClick={() => setQueueFilter(tab.key)}
                      className={`px-3 py-1.5 rounded-full text-label-md border transition-colors ${
                        active
                          ? 'bg-primary text-on-primary border-primary'
                          : 'bg-surface-subtle text-secondary-text border-border hover:text-primary-text'
                      }`}
                    >
                      {tab.label} ({countsByStatus[tab.key]})
                    </button>
                  );
                })}
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  aria-pressed={sortByUrgency}
                  onClick={() => setSortByUrgency((v) => !v)}
                  className={`inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border text-label-sm ${
                    sortByUrgency
                      ? 'bg-light-blue text-primary border-primary/40'
                      : 'bg-surface-subtle text-secondary-text border-border'
                  }`}
                >
                  <span className="material-symbols-outlined text-[15px]" aria-hidden="true">
                    priority_high
                  </span>
                  <span>Prioritize Urgency</span>
                </button>
                <button
                  type="button"
                  disabled={loading}
                  onClick={() => void fetchQueue(coordinatorCode)}
                  className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-border bg-surface-subtle text-label-sm text-primary-text hover:border-primary/40 disabled:opacity-50"
                >
                  <span className="material-symbols-outlined text-[15px]" aria-hidden="true">
                    refresh
                  </span>
                  <span>Refresh</span>
                </button>
              </div>
            </div>

            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="relative flex-1">
                <span
                  className="material-symbols-outlined text-[18px] text-muted-text absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
                  aria-hidden="true"
                >
                  search
                </span>
                <input
                  type="search"
                  aria-label="Search incident queue"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Search tracking code, title, category, or location..."
                  className="w-full rounded-lg border border-border bg-background pl-9 pr-3 py-2 text-body-md text-primary-text focus:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                />
              </div>
              <p className="text-body-sm text-secondary-text shrink-0">
                Internal review workspace — not connected to external emergency dispatch
              </p>
            </div>
          </section>

          {loading && reports.length === 0 ? (
            <div className="bg-surface border border-border rounded-xl p-10">
              <LoadingState label="Loading coordinator queue..." />
            </div>
          ) : loadError ? (
            <EmptyState
              icon="cloud_off"
              title="Unable to load coordinator queue"
              description={loadError}
              action={
                <button
                  type="button"
                  onClick={() => void fetchQueue(coordinatorCode)}
                  className="px-4 py-2 rounded-lg bg-primary text-on-primary text-label-lg"
                >
                  Retry
                </button>
              }
            />
          ) : (
            <div className="grid grid-cols-1 lg:grid-cols-[360px_1fr] gap-6 items-start">
              {/* Left Column: Queue List */}
              <aside className="bg-surface border border-border rounded-xl p-3 flex flex-col gap-2">
                {filteredReports.length === 0 ? (
                  <div className="p-6 text-center flex flex-col items-center gap-2">
                    <span className="material-symbols-outlined text-[28px] text-muted-text" aria-hidden="true">
                      filter_list_off
                    </span>
                    <p className="text-body-sm text-secondary-text">
                      {reports.length === 0
                        ? 'No incident reports have been submitted yet.'
                        : 'No reports match the current filter or search.'}
                    </p>
                    {reports.length > 0 && (
                      <button
                        type="button"
                        onClick={() => {
                          setQueueFilter('all');
                          setSearchQuery('');
                        }}
                        className="text-label-sm text-primary hover:underline"
                      >
                        Reset Filters
                      </button>
                    )}
                  </div>
                ) : (
                  <ul className="flex flex-col gap-2">
                    {filteredReports.map((item) => {
                      const selected = item.id === activeId;
                      return (
                        <li key={item.id}>
                          <button
                            type="button"
                            onClick={() => {
                              setActiveId(item.id);
                              setPendingStatus(null);
                              setStatusError(null);
                              setNoteError(null);
                            }}
                            className={`w-full text-left p-3.5 rounded-lg border transition-colors flex flex-col gap-1.5 ${
                              selected
                                ? 'border-primary bg-light-blue/30'
                                : 'border-border bg-surface-subtle/50 hover:border-primary/40'
                            }`}
                          >
                            <div className="flex items-center justify-between gap-2">
                              <span className="font-mono text-label-sm font-bold text-primary">
                                {item.trackingCode}
                              </span>
                              <StatusBadge status={item.status} />
                            </div>
                            <p className="text-label-lg text-primary-text line-clamp-1">
                              {item.title}
                            </p>
                            <div className="flex items-center justify-between gap-2 text-body-sm text-secondary-text">
                              <span className="truncate">{item.category}</span>
                              <UrgencyBadge urgency={item.urgency} />
                            </div>
                            <span className="text-label-sm text-muted-text">
                              {formatTimeOnly(item.createdAt)} · {formatRelativeTime(item.updatedAt)}
                            </span>
                          </button>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </aside>

              {/* Right Column: Detail & Triage Workspace */}
              <section className="flex flex-col gap-5">
                {!activeIncident ? (
                  <EmptyState
                    icon="assignment"
                    title="No report selected"
                    description="Select a report from the queue on the left to inspect reporter-provided evidence, update workflow status, or add confidential coordinator notes."
                  />
                ) : (
                  <>
                    {/* Header Card */}
                    <div className="bg-surface border border-border rounded-xl p-5 sm:p-6 flex flex-col gap-3">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-mono text-label-lg font-bold text-primary">
                            {activeIncident.trackingCode}
                          </span>
                          <StatusBadge status={activeIncident.status} />
                          <UrgencyBadge urgency={activeIncident.urgency} />
                          <span className="text-body-sm text-secondary-text">
                            {activeIncident.category}
                          </span>
                        </div>
                        <button
                          type="button"
                          onClick={() => setActiveId(null)}
                          className="text-label-sm text-secondary-text hover:text-primary-text underline"
                        >
                          Clear selection
                        </button>
                      </div>

                      <h1 className="font-display text-headline-md text-primary-text">
                        {activeIncident.title}
                      </h1>

                      <div className="flex flex-wrap items-center gap-4 text-body-sm text-secondary-text">
                        <span>Submitted {formatShortDateTime(activeIncident.createdAt)}</span>
                        {activeIncident.location.trim() && (
                          <span className="inline-flex items-center gap-1 text-primary-text">
                            <span className="material-symbols-outlined text-[16px] text-primary" aria-hidden="true">
                              location_on
                            </span>
                            <span>Confirmed Location: {activeIncident.location}</span>
                          </span>
                        )}
                      </div>
                    </div>

                    {/* Reporter-Provided Information (Visible to Reporter) */}
                    <div className="bg-surface border border-border rounded-xl p-5 sm:p-6 flex flex-col gap-4">
                      <div className="flex items-center justify-between gap-2 pb-2 border-b border-border">
                        <div className="flex items-center gap-2">
                          <span className="material-symbols-outlined text-[20px] text-primary" aria-hidden="true">
                            person
                          </span>
                          <h2 className="font-headline text-title-md text-primary-text">
                            Reporter-Provided Information
                          </h2>
                        </div>
                        <span className="text-label-sm text-secondary-text">
                          Visible to Reporter
                        </span>
                      </div>

                      <div className="rounded-lg bg-surface-subtle border border-border p-4 flex flex-col gap-1.5">
                        <p className="text-label-sm text-success inline-flex items-center gap-1">
                          <span className="material-symbols-outlined text-[15px]" aria-hidden="true">
                            verified_user
                          </span>
                          <span>User-Confirmed Description</span>
                        </p>
                        <p className="text-body-md text-primary-text">
                          {activeIncident.originalDescription}
                        </p>
                      </div>

                      <div className="rounded-lg bg-surface-subtle border border-border p-4 flex flex-col gap-1.5">
                        <p className="text-label-sm text-primary inline-flex items-center gap-1">
                          <span className="material-symbols-outlined text-[15px]" aria-hidden="true">
                            auto_awesome
                          </span>
                          <span>
                            {activeIncident.aiSource === 'gemini'
                              ? 'AI-Generated Summary (Advisory Only)'
                              : 'Structured Summary'}
                          </span>
                        </p>
                        <p className="text-body-md text-secondary-text">
                          {activeIncident.aiSummary}
                        </p>
                      </div>

                      {activeIncident.attachments.length > 0 && (
                        <div className="flex flex-col gap-2">
                          <h3 className="text-label-md text-primary-text">
                            Attached Evidence ({activeIncident.attachments.length})
                          </h3>
                          <ul className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                            {activeIncident.attachments.map((att) => (
                              <li
                                key={att.id}
                                className="rounded-lg border border-border bg-surface-subtle p-3 flex items-center justify-between gap-2"
                              >
                                <div className="min-w-0">
                                  <p className="text-label-md text-primary-text truncate">
                                    {att.originalName}
                                  </p>
                                  <p className="text-body-sm text-secondary-text">
                                    {(att.sizeBytes / 1024).toFixed(1)} KB
                                  </p>
                                </div>
                                <button
                                  type="button"
                                  onClick={() => setPreviewAttachment(att)}
                                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md border border-border bg-surface text-label-sm text-primary-text hover:border-primary/40 shrink-0"
                                >
                                  <span className="material-symbols-outlined text-[15px]" aria-hidden="true">
                                    zoom_in
                                  </span>
                                  <span>View</span>
                                </button>
                              </li>
                            ))}
                          </ul>
                        </div>
                      )}
                    </div>

                    {/* Internal Coordinator Tools */}
                    <div className="bg-surface border border-border rounded-xl p-5 sm:p-6 flex flex-col gap-5">
                      <div className="flex items-center justify-between gap-2 pb-2 border-b border-border">
                        <div className="flex items-center gap-2">
                          <span className="material-symbols-outlined text-[20px] text-warning" aria-hidden="true">
                            shield
                          </span>
                          <h2 className="font-headline text-title-md text-primary-text">
                            Internal Coordinator Tools
                          </h2>
                        </div>
                        <span className="text-label-sm text-on-warning-bg bg-warning-bg px-2.5 py-0.5 rounded-full">
                          Confidential — Hidden from Reporter
                        </span>
                      </div>

                      {/* Quick Status Update */}
                      <div className="flex flex-col gap-2.5">
                        <div>
                          <h3 className="text-label-lg text-primary-text">Quick Status Update</h3>
                          <p className="text-body-sm text-secondary-text">
                            Reflects immediately on public Track Report
                          </p>
                        </div>
                        <div className="flex flex-wrap gap-2">
                          {QUICK_STATUS_TRIGGERS.map((trg) => {
                            const isCurrent = activeIncident.status === trg.status;
                            return (
                              <button
                                key={trg.status}
                                type="button"
                                disabled={isCurrent || savingStatus}
                                onClick={() => setPendingStatus(trg.status)}
                                className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border text-label-md transition-colors ${
                                  isCurrent
                                    ? 'bg-primary text-on-primary border-primary'
                                    : 'bg-surface-subtle text-primary-text border-border hover:border-primary/50 disabled:opacity-50'
                                }`}
                              >
                                <span className="material-symbols-outlined text-[16px]" aria-hidden="true">
                                  {trg.icon}
                                </span>
                                <span>{trg.status}</span>
                              </button>
                            );
                          })}
                        </div>

                        {pendingStatus && (
                          <div className="rounded-lg bg-light-blue/40 border border-primary/30 p-3 flex flex-wrap items-center justify-between gap-3">
                            <p className="text-body-sm text-primary-text">
                              Confirm status transition to <strong>{pendingStatus}</strong>?
                            </p>
                            <div className="flex items-center gap-2">
                              <button
                                type="button"
                                disabled={savingStatus}
                                onClick={() => setPendingStatus(null)}
                                className="px-3 py-1 rounded-md border border-border bg-surface text-label-sm text-primary-text"
                              >
                                Cancel
                              </button>
                              <button
                                type="button"
                                disabled={savingStatus}
                                onClick={() => void handleConfirmStatusTransition()}
                                className="px-3 py-1 rounded-md bg-primary text-on-primary text-label-sm disabled:opacity-50"
                              >
                                {savingStatus ? 'Updating…' : 'Confirm Update'}
                              </button>
                            </div>
                          </div>
                        )}

                        {statusError && (
                          <p role="alert" className="text-body-sm text-danger">
                            {statusError}
                          </p>
                        )}
                      </div>

                      {/* Public Reporter Note */}
                      <form
                        onSubmit={(e) => void handleSendReporterNote(e)}
                        className="rounded-lg border border-primary/25 bg-light-blue/20 p-4 flex flex-col gap-2.5"
                      >
                        <div className="flex items-center gap-1.5 text-label-lg text-primary">
                          <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
                            campaign
                          </span>
                          <span>Reporter Note (Public Update)</span>
                        </div>
                        <p className="text-body-sm text-secondary-text">
                          This message will be visible to the reporter on their Track Report page.
                        </p>
                        <textarea
                          rows={2}
                          value={publicNoteInput}
                          onChange={(e) => setPublicNoteInput(e.target.value)}
                          placeholder="Write a public status update for the reporter..."
                          className="w-full rounded-lg border border-border bg-surface px-3 py-2 text-body-sm text-primary-text"
                        />
                        <button
                          type="submit"
                          disabled={savingPublicNote || !publicNoteInput.trim()}
                          className="self-start inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-primary text-on-primary text-label-md hover:bg-primary/90 disabled:opacity-50"
                        >
                          <span className="material-symbols-outlined text-[16px]" aria-hidden="true">
                            send
                          </span>
                          <span>{savingPublicNote ? 'Sending…' : 'Send Reporter Note'}</span>
                        </button>
                      </form>

                      {/* Confidential Internal Notes */}
                      <div className="rounded-lg border border-warning/40 bg-warning-bg/30 p-4 flex flex-col gap-3">
                        <div className="flex items-center justify-between gap-2">
                          <h3 className="text-label-lg text-primary-text">Confidential Notes</h3>
                          <span className="text-label-sm font-semibold text-on-warning-bg">
                            Staff eyes only
                          </span>
                        </div>

                        {(activeIncident.internalNotes ?? []).length === 0 ? (
                          <p className="text-body-sm text-secondary-text">
                            No internal notes have been added.
                          </p>
                        ) : (
                          <ul className="flex flex-col gap-2">
                            {(activeIncident.internalNotes ?? []).map((n) => (
                              <li
                                key={n.id}
                                className="rounded-md bg-surface border border-border p-3 text-body-sm"
                              >
                                <div className="flex items-center justify-between gap-2 text-label-sm text-secondary-text mb-1">
                                  <span>{n.actor}</span>
                                  <span>{formatShortDateTime(n.createdAt)}</span>
                                </div>
                                <p className="text-primary-text">{n.note}</p>
                              </li>
                            ))}
                          </ul>
                        )}

                        <form
                          onSubmit={(e) => void handleSaveInternalNote(e)}
                          className="flex flex-col gap-2"
                        >
                          <textarea
                            rows={2}
                            value={internalNoteInput}
                            onChange={(e) => setInternalNoteInput(e.target.value)}
                            placeholder="Add a confidential internal note (never visible to reporter)..."
                            className="w-full rounded-lg border border-border bg-surface px-3 py-2 text-body-sm text-primary-text"
                          />
                          {noteError && (
                            <p role="alert" className="text-body-sm text-danger">
                              {noteError}
                            </p>
                          )}
                          <button
                            type="submit"
                            disabled={savingInternalNote || !internalNoteInput.trim()}
                            className="self-start inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-warning text-on-warning text-label-md hover:opacity-90 disabled:opacity-50"
                          >
                            <span className="material-symbols-outlined text-[16px]" aria-hidden="true">
                              save
                            </span>
                            <span>
                              {savingInternalNote ? 'Saving…' : 'Save Confidential Note'}
                            </span>
                          </button>
                        </form>
                      </div>

                      {/* Activity History */}
                      <div className="flex flex-col gap-2 pt-2 border-t border-border">
                        <h3 className="text-label-lg text-primary-text">Activity History</h3>
                        <ul className="flex flex-col gap-2">
                          {(activeIncident.statusHistory ?? []).map((h) => (
                            <li
                              key={h.id}
                              className="text-body-sm text-secondary-text flex flex-wrap items-center justify-between gap-2 bg-surface-subtle rounded-md px-3 py-2 border border-border"
                            >
                              <span>
                                <strong className="text-primary-text">{h.status}</strong> — {h.message}
                              </span>
                              <span className="text-label-sm">{formatShortDateTime(h.createdAt)}</span>
                            </li>
                          ))}
                        </ul>
                      </div>

                      {/* Delete Incident */}
                      <div className="pt-3 border-t border-border flex flex-wrap items-center justify-between gap-3">
                        <p className="text-body-sm text-secondary-text">
                          Permanently remove this report and any uploaded evidence files.
                        </p>
                        <button
                          type="button"
                          onClick={() => {
                            setShowDeleteDialog(true);
                            setDeleteError(null);
                          }}
                          className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-danger/40 text-danger text-label-md hover:bg-danger-bg"
                        >
                          <span className="material-symbols-outlined text-[16px]" aria-hidden="true">
                            delete
                          </span>
                          <span>Delete Report</span>
                        </button>
                      </div>
                    </div>
                  </>
                )}
              </section>
            </div>
          )}
        </main>
      )}

      <NotificationSettingsModal coordinatorCode={coordinatorCode} />
      <AttachmentPreviewModal
        attachment={previewAttachment}
        coordinatorCode={coordinatorCode}
        onClose={() => setPreviewAttachment(null)}
      />

      {showDeleteDialog && activeIncident && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="coord-delete-title"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
          onClick={() => {
            if (!deleting) setShowDeleteDialog(false);
          }}
        >
          <div
            className="bg-surface border border-border rounded-xl max-w-md w-full p-6 shadow-xl flex flex-col gap-4"
            onClick={(e) => e.stopPropagation()}
          >
            <h2 id="coord-delete-title" className="font-headline text-title-lg text-primary-text">
              Delete incident record?
            </h2>
            <p className="text-body-sm text-secondary-text">
              Permanently remove{' '}
              <span className="font-mono font-semibold text-primary-text">
                {activeIncident.trackingCode}
              </span>{' '}
              from the coordinator queue? This action cannot be undone.
            </p>
            {deleteError && (
              <p role="alert" className="text-body-sm text-danger">
                {deleteError}
              </p>
            )}
            <div className="flex items-center justify-end gap-2.5 pt-2 border-t border-border">
              <button
                type="button"
                disabled={deleting}
                onClick={() => setShowDeleteDialog(false)}
                className="px-4 py-2 rounded-lg border border-border bg-surface-subtle text-label-md text-primary-text"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={deleting}
                onClick={() => void handleDeleteIncident()}
                className="px-4 py-2 rounded-lg bg-danger text-on-danger text-label-md disabled:opacity-50"
              >
                {deleting ? 'Deleting…' : 'Delete Record'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
