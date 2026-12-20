import { useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  CreateIncidentRequestSchema,
  UrgencyLevelSchema,
  type UploadedAttachment,
  type UrgencyLevel,
} from '../../../shared/schemas';
import { AttachmentPreviewModal } from '../components/AttachmentPreviewModal';
import { ReporterHeader } from '../components/ReporterHeader';
import { UrgencyBadge } from '../components/StatusBadge';
import { useNotifications } from '../context/NotificationContext';
import { useAuth } from '../context/AuthContext';
import { useReportDraft } from '../context/ReportContext';
import { createIncidentApi, uploadFileApi } from '../lib/api';
import { validateUploadSelection } from '../lib/uploadValidation';

const SEVERITY_LABELS: Record<UrgencyLevel, string> = {
  Low: 'Low — Informational / Routine',
  Medium: 'Medium — Standard Review',
  High: 'High — Immediate Safety Risk',
  Critical: 'Critical — Urgent Response Needed',
};

function inferInitialUrgency(
  structuredUrgency?: UrgencyLevel,
  analysisUrgency?: UrgencyLevel,
  manualUrgencyAnswer?: string | string[],
): UrgencyLevel {
  if (structuredUrgency) return structuredUrgency;
  if (analysisUrgency) return analysisUrgency;
  if (typeof manualUrgencyAnswer === 'string') {
    if (manualUrgencyAnswer.toLowerCase().includes('critical')) return 'Critical';
    if (manualUrgencyAnswer.toLowerCase().includes('high')) return 'High';
    if (manualUrgencyAnswer.toLowerCase().includes('low')) return 'Low';
  }
  return 'Medium';
}

function deriveTitleFromDescription(description: string): string {
  const cleaned = description.trim().replace(/\s+/g, ' ');
  if (cleaned.length < 3) return '';
  return cleaned.length <= 72 ? cleaned : `${cleaned.slice(0, 69).trim()}...`;
}

export function ReportPreview() {
  const navigate = useNavigate();
  const { notify } = useNotifications();
  const { user, getAccessToken } = useAuth();
  const {
    draft,
    setDescription,
    setLocation,
    addAttachment,
    removeAttachment,
    setAnswer,
    setAdditionalDetails,
    setSubmittedIncident,
    rememberSubmittedCode,
  } = useReportDraft();

  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const initialTitle =
    draft.structuredReport?.title ||
    draft.analysis?.suggestedTitle ||
    deriveTitleFromDescription(draft.description);
  const initialCategory =
    draft.structuredReport?.category ||
    draft.analysis?.category ||
    (typeof draft.answers.manual_category === 'string'
      ? draft.answers.manual_category
      : '');
  const initialUrgency = inferInitialUrgency(
    draft.structuredReport?.urgency,
    draft.analysis?.urgency,
    draft.answers.manual_urgency,
  );
  const initialOccurredAt =
    draft.structuredReport?.occurredAt ||
    (typeof draft.answers.manual_occurred_at === 'string'
      ? draft.answers.manual_occurred_at
      : '');
  const initialSummary =
    draft.structuredReport?.summary ||
    draft.analysis?.suggestedSummary ||
    draft.description.trim();

  const [title, setTitle] = useState(initialTitle);
  const [editingTitle, setEditingTitle] = useState(false);

  const [category, setCategory] = useState(initialCategory);
  const [editingCategory, setEditingCategory] = useState(false);

  const [urgency, setUrgency] = useState<UrgencyLevel>(initialUrgency);
  const [editingUrgency, setEditingUrgency] = useState(false);

  const [editingLocation, setEditingLocation] = useState(false);
  const [occurredAt, setOccurredAt] = useState(initialOccurredAt);
  const [editingTime, setEditingTime] = useState(false);

  const [editingDescription, setEditingDescription] = useState(false);
  const [summary, setSummary] = useState(initialSummary);
  const [editingSummary, setEditingSummary] = useState(false);

  const [editingAnswerKey, setEditingAnswerKey] = useState<string | null>(null);
  const [answerDraftVal, setAnswerDraftVal] = useState('');
  const [dismissedObservations, setDismissedObservations] = useState<Record<number, boolean>>({});

  const [uploading, setUploading] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [failedFiles, setFailedFiles] = useState<File[]>([]);
  const [previewAttachment, setPreviewAttachment] = useState<UploadedAttachment | null>(null);

  const [validationErrors, setValidationErrors] = useState<string[]>([]);
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);

  const handleUploadFiles = async (files: FileList | null) => {
    if (!files || files.length === 0 || uploading) return;
    setUploadError(null);
    setFailedFiles([]);
    const { validFiles, warnings } = validateUploadSelection(files, draft.attachments, false);
    if (warnings.length > 0) setUploadError(warnings[0]);
    if (validFiles.length === 0) return;

    setUploading(true);
    const failures: File[] = [];
    let lastMsg = '';
    for (const file of validFiles) {
      try {
        const att = await uploadFileApi(file);
        addAttachment(att);
      } catch (err) {
        failures.push(file);
        lastMsg = (err as Error).message || 'Upload interrupted. Your existing report details are still saved.';
      }
    }
    setUploading(false);
    if (failures.length > 0) {
      setFailedFiles(failures);
      setUploadError(lastMsg);
    }
  };

  const handleRetryUpload = async () => {
    if (failedFiles.length === 0 || uploading) return;
    setUploading(true);
    setUploadError(null);
    const remaining: File[] = [];
    let lastMsg = '';
    for (const file of failedFiles) {
      try {
        const att = await uploadFileApi(file);
        addAttachment(att);
      } catch (err) {
        remaining.push(file);
        lastMsg = (err as Error).message || 'Upload retry failed.';
      }
    }
    setUploading(false);
    setFailedFiles(remaining);
    if (remaining.length > 0) setUploadError(lastMsg);
  };

  const handleSubmit = async () => {
    if (submitting) return;
    setValidationErrors([]);
    setSubmitError(null);

    const resolvedSummary = summary.trim() || draft.description.trim();
    const payload = {
      title: title.trim(),
      category: category.trim(),
      originalDescription: draft.description.trim(),
      aiSummary: resolvedSummary,
      location: draft.location.trim(),
      occurredAt: occurredAt.trim(),
      urgency,
      severityLabel: draft.structuredReport?.severityLabel || SEVERITY_LABELS[urgency],
      additionalDetails: draft.additionalDetails.trim(),
      answers: draft.answers,
      attachmentIds: draft.attachments.map((a) => a.id),
      aiSource: (draft.structuredReport || draft.analysis ? 'gemini' : 'manual') as
        | 'gemini'
        | 'manual',
    };

    const parsed = CreateIncidentRequestSchema.safeParse(payload);
    if (!parsed.success) {
      const errs = parsed.error.issues.map((issue) => issue.message);
      setValidationErrors(Array.from(new Set(errs)));
      return;
    }

    setSubmitting(true);
    try {
      const token = user ? await getAccessToken() : null;
      const created = await createIncidentApi(parsed.data, token ?? undefined);
      setSubmittedIncident(created);
      rememberSubmittedCode(created.trackingCode);
      notify({
        type: 'SUCCESS',
        title: 'Report Submitted',
        message: `Assigned tracking reference ${created.trackingCode}`,
        dedupKey: `submit:${created.trackingCode}`,
      });
      navigate(`/report/success/${encodeURIComponent(created.trackingCode)}`);
    } catch (err) {
      const msg =
        (err as Error).message ||
        'Submission failed due to a connection issue. Your report has not been sent.';
      setSubmitError(msg);
      notify({
        type: 'WARNING',
        title: 'Submission Failed',
        message: msg,
        dedupKey: `submit_err:${msg}`,
      });
    } finally {
      setSubmitting(false);
    }
  };

  const answerEntries = Object.entries(draft.answers).filter(([, val]) =>
    Array.isArray(val) ? val.length > 0 : typeof val === 'string' && val.trim().length > 0,
  );
  const aiObservations = draft.analysis?.observedFromImage ?? [];
  const aiUncertainties = draft.analysis?.uncertainties ?? [];

  return (
    <div className="min-h-screen flex flex-col bg-background text-on-background">
      <ReporterHeader />

      {/* Step Progress Header */}
      <div className="bg-surface border-b border-border">
        <div className="max-w-[960px] mx-auto px-4 sm:px-6 py-3 flex items-center justify-center gap-2 sm:gap-5 text-label-md flex-wrap">
          <Link to="/" className="inline-flex items-center gap-1 text-success hover:underline">
            <span className="material-symbols-outlined text-[16px]" aria-hidden="true">check_circle</span>
            <span>Start</span>
          </Link>
          <span className="text-border-strong">/</span>
          <Link to="/report/rapid" className="inline-flex items-center gap-1 text-success hover:underline">
            <span className="material-symbols-outlined text-[16px]" aria-hidden="true">check_circle</span>
            <span>Evidence</span>
          </Link>
          <span className="text-border-strong">/</span>
          <Link to="/report/conversation" className="inline-flex items-center gap-1 text-success hover:underline">
            <span className="material-symbols-outlined text-[16px]" aria-hidden="true">check_circle</span>
            <span>Questions</span>
          </Link>
          <span className="text-border-strong">/</span>
          <span className="inline-flex items-center gap-1.5 text-primary font-semibold">
            <span className="inline-flex items-center justify-center w-5 h-5 rounded-full bg-primary text-on-primary text-label-sm font-mono">
              4
            </span>
            <span>Review</span>
          </span>
          <span className="text-border-strong">/</span>
          <span className="inline-flex items-center gap-1.5 text-muted-text">
            <span className="inline-flex items-center justify-center w-5 h-5 rounded-full bg-surface-subtle border border-border text-label-sm font-mono">
              5
            </span>
            <span>Submitted</span>
          </span>
        </div>
      </div>

      <main className="flex-1 w-full max-w-[920px] mx-auto px-4 sm:px-6 py-8 sm:py-10 flex flex-col gap-6">
        <div className="flex flex-col gap-1.5">
          <h1 className="font-display text-headline-md sm:text-headline-lg text-primary-text">
            Check your report before submitting
          </h1>
          <p className="text-body-md text-secondary-text">
            Review and edit any detail below. Information you confirmed is clearly separated from
            AI-generated suggestions.
          </p>
        </div>

        {/* Automatically Collected Metadata */}
        <section
          aria-label="Automatically collected information"
          className="bg-surface-subtle border border-border rounded-xl p-4 sm:p-5 flex flex-col gap-3"
        >
          <div className="flex items-center justify-between gap-2">
            <p className="text-label-md text-primary-text font-semibold">
              Automatically Collected (No Manual Entry Needed)
            </p>
            <span className="text-label-sm text-secondary-text">Server-verified on submit</span>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-body-sm">
            <div className="rounded-lg bg-surface border border-border p-3">
              <p className="text-label-sm text-secondary-text">Submission Time</p>
              <p className="text-primary-text font-medium mt-0.5">
                Auto-generated ({Intl.DateTimeFormat().resolvedOptions().timeZone || 'Local'})
              </p>
            </div>
            <div className="rounded-lg bg-surface border border-border p-3">
              <p className="text-label-sm text-secondary-text">Tracking ID</p>
              <p className="text-primary-text font-mono mt-0.5">Auto-assigned (REC-YYYY-NNNN)</p>
            </div>
            <div className="rounded-lg bg-surface border border-border p-3">
              <p className="text-label-sm text-secondary-text">Reporter Account</p>
              <p className="text-primary-text font-medium mt-0.5 truncate" title={user?.email ?? 'Anonymous Reporter'}>
                {user?.email ? `${user.email} (Verified)` : 'Anonymous Reporter'}
              </p>
            </div>
            <div className="rounded-lg bg-surface border border-border p-3">
              <p className="text-label-sm text-secondary-text">Evidence Metadata</p>
              <p className="text-primary-text font-medium mt-0.5">
                {draft.attachments.length === 0
                  ? 'None attached'
                  : `${draft.attachments.length} file${draft.attachments.length === 1 ? '' : 's'} (${(
                      draft.attachments.reduce((acc, a) => acc + a.sizeBytes, 0) / 1024
                    ).toFixed(1)} KB)`}
              </p>
            </div>
          </div>
        </section>

        {/* Summary Grid */}
        <section className="bg-surface border border-border rounded-xl p-5 sm:p-6 flex flex-col gap-5">
          {/* Incident Title */}
          <div className="flex flex-col gap-1.5 pb-4 border-b border-border">
            <div className="flex items-center justify-between gap-2">
              <span className="text-label-sm uppercase tracking-wider text-secondary-text">
                Incident Title
              </span>
              <button
                type="button"
                onClick={() => setEditingTitle((v) => !v)}
                className="inline-flex items-center gap-1 text-label-sm text-primary hover:underline"
              >
                <span className="material-symbols-outlined text-[14px]" aria-hidden="true">edit</span>
                <span>{editingTitle ? 'Done' : 'Edit'}</span>
              </button>
            </div>
            {!editingTitle ? (
              <p className="font-headline text-title-lg text-primary-text">
                {title.trim() || <span className="text-danger">Title required — click Edit</span>}
              </p>
            ) : (
              <input
                type="text"
                aria-label="Edit incident title"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="Concise incident title (min 3 characters)"
                className="w-full rounded-lg border border-border bg-background px-3 py-2 text-body-md text-primary-text focus:outline-none focus:ring-2 focus:ring-primary"
              />
            )}
          </div>

          {/* 2x2 Metadata Grid */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            {/* Category */}
            <div className="rounded-lg bg-surface-subtle border border-border p-4 flex flex-col gap-1.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-label-sm uppercase tracking-wider text-secondary-text">
                  Category
                </span>
                <button
                  type="button"
                  onClick={() => setEditingCategory((v) => !v)}
                  className="text-label-sm text-primary hover:underline"
                >
                  {editingCategory ? 'Done' : 'Edit category'}
                </button>
              </div>
              {!editingCategory ? (
                <p className="text-title-md text-primary-text">
                  {category.trim() || <span className="text-danger">Category required</span>}
                </p>
              ) : (
                <input
                  type="text"
                  aria-label="Edit category"
                  value={category}
                  onChange={(e) => setCategory(e.target.value)}
                  placeholder="e.g. Road & Infrastructure"
                  className="rounded-md border border-border bg-background px-2.5 py-1.5 text-body-sm text-primary-text"
                />
              )}
            </div>

            {/* Urgency */}
            <div className="rounded-lg bg-surface-subtle border border-border p-4 flex flex-col gap-1.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-label-sm uppercase tracking-wider text-secondary-text">
                  Urgency
                </span>
                <button
                  type="button"
                  onClick={() => setEditingUrgency((v) => !v)}
                  className="text-label-sm text-primary hover:underline"
                >
                  {editingUrgency ? 'Done' : 'Change'}
                </button>
              </div>
              {!editingUrgency ? (
                <div className="flex items-center gap-2">
                  <UrgencyBadge urgency={urgency} />
                  <span className="text-body-sm text-secondary-text">{SEVERITY_LABELS[urgency]}</span>
                </div>
              ) : (
                <div className="flex flex-wrap gap-1.5">
                  {UrgencyLevelSchema.options.map((lvl) => (
                    <button
                      key={lvl}
                      type="button"
                      onClick={() => {
                        setUrgency(lvl);
                        setEditingUrgency(false);
                      }}
                      className={`px-2.5 py-1 rounded-full text-label-sm border ${
                        urgency === lvl
                          ? 'bg-primary text-on-primary border-primary'
                          : 'bg-surface text-primary-text border-border'
                      }`}
                    >
                      {lvl}
                    </button>
                  ))}
                </div>
              )}
            </div>

            {/* Location */}
            <div className="rounded-lg bg-surface-subtle border border-border p-4 flex flex-col gap-1.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-label-sm uppercase tracking-wider text-secondary-text">
                  Location
                </span>
                <button
                  type="button"
                  onClick={() => setEditingLocation((v) => !v)}
                  className="text-label-sm text-primary hover:underline"
                >
                  {editingLocation ? 'Done' : 'Edit location'}
                </button>
              </div>
              {!editingLocation ? (
                <p className="text-body-md text-primary-text inline-flex items-center gap-1.5">
                  {draft.location.trim() ? (
                    <>
                      <span className="material-symbols-outlined text-[16px] text-success" aria-hidden="true">
                        check_circle
                      </span>
                      <span>{draft.location}</span>
                    </>
                  ) : (
                    <span className="text-secondary-text">Not specified (optional)</span>
                  )}
                </p>
              ) : (
                <input
                  type="text"
                  aria-label="Edit location"
                  value={draft.location}
                  onChange={(e) => setLocation(e.target.value)}
                  placeholder="Street, landmark, or coordinates"
                  className="rounded-md border border-border bg-background px-2.5 py-1.5 text-body-sm text-primary-text"
                />
              )}
            </div>

            {/* Date & Time */}
            <div className="rounded-lg bg-surface-subtle border border-border p-4 flex flex-col gap-1.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-label-sm uppercase tracking-wider text-secondary-text">
                  Date &amp; Time
                </span>
                <button
                  type="button"
                  onClick={() => setEditingTime((v) => !v)}
                  className="text-label-sm text-primary hover:underline"
                >
                  {editingTime ? 'Done' : 'Edit date and time'}
                </button>
              </div>
              {!editingTime ? (
                <p className="text-body-md text-primary-text">
                  {occurredAt.trim() || 'Recorded at submission'}
                </p>
              ) : (
                <input
                  type="text"
                  aria-label="Edit date and time"
                  value={occurredAt}
                  onChange={(e) => setOccurredAt(e.target.value)}
                  placeholder="e.g. Today 7:30 PM or ISO timestamp"
                  className="rounded-md border border-border bg-background px-2.5 py-1.5 text-body-sm text-primary-text"
                />
              )}
            </div>
          </div>

          {/* User-Confirmed Description */}
          <div className="flex flex-col gap-2 pt-2 border-t border-border">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-title-md text-primary-text">
                Your Description (User-Confirmed)
              </h2>
              <button
                type="button"
                onClick={() => setEditingDescription((v) => !v)}
                className="text-label-sm text-primary hover:underline"
              >
                {editingDescription ? 'Save Description' : 'Edit Description'}
              </button>
            </div>
            {!editingDescription ? (
              <p className="text-body-md text-primary-text bg-surface-subtle rounded-lg p-3.5 border border-border">
                {draft.description.trim() || (
                  <span className="text-danger">Description required — click Edit Description</span>
                )}
              </p>
            ) : (
              <textarea
                rows={3}
                aria-label="Edit your description"
                value={draft.description}
                onChange={(e) => setDescription(e.target.value)}
                className="w-full rounded-lg border border-border bg-background px-3.5 py-2.5 text-body-md text-primary-text focus:outline-none focus:ring-2 focus:ring-primary"
              />
            )}
          </div>

          {/* Report Summary */}
          <div className="flex flex-col gap-2">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-title-md text-primary-text">
                {draft.structuredReport || draft.analysis
                  ? 'Structured Summary (AI-Assisted · Editable)'
                  : 'Report Summary'}
              </h2>
              <button
                type="button"
                onClick={() => setEditingSummary((v) => !v)}
                className="text-label-sm text-primary hover:underline"
              >
                {editingSummary ? 'Done' : 'Edit Summary'}
              </button>
            </div>
            {!editingSummary ? (
              <p className="text-body-md text-secondary-text bg-surface-subtle rounded-lg p-3.5 border border-border">
                {summary.trim() || draft.description.trim() || 'No summary provided.'}
              </p>
            ) : (
              <textarea
                rows={3}
                aria-label="Edit summary"
                value={summary}
                onChange={(e) => setSummary(e.target.value)}
                className="w-full rounded-lg border border-border bg-background px-3.5 py-2.5 text-body-md text-primary-text"
              />
            )}
          </div>

          {/* Conversation Answers */}
          {answerEntries.length > 0 && (
            <div className="flex flex-col gap-2 pt-2 border-t border-border">
              <h2 className="text-title-md text-primary-text">Follow-Up Answers</h2>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                {answerEntries.map(([key, val]) => {
                  const display = Array.isArray(val) ? val.join(', ') : val;
                  const isEditing = editingAnswerKey === key;
                  return (
                    <div
                      key={key}
                      className="rounded-lg bg-surface-subtle border border-border p-3 flex flex-col gap-1"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-label-sm text-secondary-text font-mono">
                          {key.replace(/_/g, ' ')}
                        </span>
                        <button
                          type="button"
                          onClick={() => {
                            if (isEditing) {
                              setAnswer(key, answerDraftVal);
                              setEditingAnswerKey(null);
                            } else {
                              setAnswerDraftVal(display);
                              setEditingAnswerKey(key);
                            }
                          }}
                          className="text-label-sm text-primary hover:underline"
                        >
                          {isEditing ? 'Save' : 'Edit'}
                        </button>
                      </div>
                      {!isEditing ? (
                        <p className="text-body-sm text-primary-text">{display}</p>
                      ) : (
                        <input
                          type="text"
                          value={answerDraftVal}
                          onChange={(e) => setAnswerDraftVal(e.target.value)}
                          className="rounded border border-border bg-background px-2 py-1 text-body-sm text-primary-text"
                        />
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* Additional Details */}
          <div className="flex flex-col gap-1.5">
            <label htmlFor="preview-additional" className="text-label-md text-secondary-text">
              Additional Notes (Optional)
            </label>
            <textarea
              id="preview-additional"
              rows={2}
              value={draft.additionalDetails}
              onChange={(e) => setAdditionalDetails(e.target.value)}
              placeholder="Optional access instructions or extra details..."
              className="w-full rounded-lg border border-border bg-background px-3 py-2 text-body-sm text-primary-text"
            />
          </div>
        </section>

        {/* AI Visual Observations (Clearly Separated from User-Confirmed Facts) */}
        {(aiObservations.length > 0 || aiUncertainties.length > 0) && (
          <section className="bg-surface border border-border rounded-xl p-5 sm:p-6 flex flex-col gap-3">
            <div className="flex items-center gap-2 text-primary">
              <span className="material-symbols-outlined text-[20px]" aria-hidden="true">
                psychology
              </span>
              <div>
                <h2 className="text-title-md text-primary-text">
                  AI-Generated Visual Observations
                </h2>
                <p className="text-body-sm text-secondary-text">
                  Separate from user-confirmed facts. Dismiss anything inaccurate.
                </p>
              </div>
            </div>

            {aiObservations.map((obs, idx) =>
              dismissedObservations[idx] ? null : (
                <div
                  key={idx}
                  className="rounded-lg bg-surface-subtle border border-border p-3 flex items-center justify-between gap-3"
                >
                  <div className="flex items-start gap-2 text-body-sm text-primary-text">
                    <span className="material-symbols-outlined text-[16px] text-success mt-0.5" aria-hidden="true">
                      visibility
                    </span>
                    <span>{obs}</span>
                  </div>
                  <button
                    type="button"
                    onClick={() =>
                      setDismissedObservations((prev) => ({ ...prev, [idx]: true }))
                    }
                    className="text-label-sm text-secondary-text hover:text-danger shrink-0"
                  >
                    Dismiss
                  </button>
                </div>
              ),
            )}

            {aiUncertainties.length > 0 && (
              <div className="rounded-lg bg-warning-bg/60 border border-warning/30 p-3 flex flex-col gap-1">
                <p className="text-label-sm text-on-warning-bg inline-flex items-center gap-1">
                  <span className="material-symbols-outlined text-[15px]" aria-hidden="true">
                    help
                  </span>
                  <span>Unconfirmed · Uncertain</span>
                </p>
                <ul className="list-disc pl-5 text-body-sm text-on-warning-bg">
                  {aiUncertainties.map((u, i) => (
                    <li key={i}>{u}</li>
                  ))}
                </ul>
              </div>
            )}
          </section>
        )}

        {/* Evidence & Attachments */}
        <section className="bg-surface border border-border rounded-xl p-5 sm:p-6 flex flex-col gap-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-title-md text-primary-text">
              Evidence &amp; Attachments ({draft.attachments.length})
            </h2>
            <button
              type="button"
              disabled={uploading}
              onClick={() => fileInputRef.current?.click()}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-border bg-surface-subtle text-label-md text-primary-text hover:border-primary/40"
            >
              <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
                add_a_photo
              </span>
              <span>Add more evidence</span>
            </button>
          </div>

          <input
            ref={fileInputRef}
            type="file"
            multiple
            accept="image/jpeg,image/png,image/webp,image/gif,application/pdf,text/plain,text/csv,application/msword,application/vnd.openxmlformats-officedocument.wordprocessingml.document"
            className="hidden"
            onChange={(e) => {
              void handleUploadFiles(e.target.files);
              e.target.value = '';
            }}
          />

          {uploading && <p className="text-body-sm text-secondary-text">Uploading additional evidence…</p>}
          {uploadError && (
            <div role="alert" className="flex items-center justify-between gap-2 px-3.5 py-2.5 rounded-lg bg-danger-bg text-on-danger-bg text-body-sm">
              <span>{uploadError}</span>
              {failedFiles.length > 0 && (
                <button
                  type="button"
                  onClick={() => void handleRetryUpload()}
                  className="underline font-semibold"
                >
                  Retry
                </button>
              )}
            </div>
          )}

          {draft.attachments.length === 0 ? (
            <p className="text-body-sm text-secondary-text">
              No files attached. You can add photos or documents above, or submit with text only.
            </p>
          ) : (
            <ul className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {draft.attachments.map((att) => (
                <li
                  key={att.id}
                  className="rounded-lg border border-border bg-surface-subtle p-3 flex items-center justify-between gap-3"
                >
                  <div className="min-w-0">
                    <p className="text-label-md text-primary-text truncate">{att.originalName}</p>
                    <p className="text-body-sm text-secondary-text">
                      {(att.sizeBytes / 1024).toFixed(1)} KB · Ready for review
                    </p>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => setPreviewAttachment(att)}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md border border-border bg-surface text-label-sm text-primary-text hover:bg-surface-subtle"
                    >
                      <span className="material-symbols-outlined text-[15px]" aria-hidden="true">
                        zoom_in
                      </span>
                      <span>Preview</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => removeAttachment(att.id)}
                      aria-label={`Remove ${att.originalName}`}
                      className="p-1.5 rounded-md text-muted-text hover:text-danger"
                    >
                      <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
                        delete
                      </span>
                    </button>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </section>

        {/* Validation & Submission Errors */}
        {validationErrors.length > 0 && (
          <div role="alert" className="rounded-xl border border-danger/40 bg-danger-bg p-4 text-on-danger-bg">
            <p className="text-label-lg mb-1">Please complete required fields before submitting:</p>
            <ul className="list-disc pl-5 text-body-sm">
              {validationErrors.map((err, i) => (
                <li key={i}>{err}</li>
              ))}
            </ul>
          </div>
        )}

        {submitError && (
          <div
            role="alert"
            className="rounded-xl border border-danger/40 bg-danger-bg p-4 text-on-danger-bg flex flex-wrap items-center justify-between gap-3"
          >
            <span className="text-body-sm">{submitError}</span>
            <button
              type="button"
              onClick={() => void handleSubmit()}
              className="px-3 py-1.5 rounded-md bg-surface text-primary-text border border-border text-label-sm"
            >
              Try again
            </button>
          </div>
        )}

        {/* Reassurance & Final Submit */}
        <div className="flex flex-col gap-4 pt-2">
          <p className="inline-flex items-center gap-2 text-body-sm text-secondary-text">
            <span className="material-symbols-outlined text-[18px] text-success" aria-hidden="true">
              verified_user
            </span>
            <span>
              Nothing is submitted until you select <strong>Confirm &amp; Submit Report</strong>.
            </span>
          </p>

          <div className="flex flex-col-reverse sm:flex-row sm:items-center justify-between gap-3">
            <Link
              to="/report/conversation"
              className="inline-flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-lg border border-border bg-surface text-label-lg text-primary-text hover:bg-surface-subtle focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
            >
              <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
                arrow_back
              </span>
              <span>Return to Questions</span>
            </Link>

            <button
              type="button"
              disabled={submitting}
              onClick={() => void handleSubmit()}
              className="inline-flex items-center justify-center gap-2 px-6 py-3 rounded-lg bg-primary text-on-primary text-label-lg hover:bg-primary/90 disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
            >
              <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
                send
              </span>
              <span>{submitting ? 'Submitting Report…' : 'Confirm & Submit Report'}</span>
            </button>
          </div>
        </div>
      </main>

      <AttachmentPreviewModal
        attachment={previewAttachment}
        onClose={() => setPreviewAttachment(null)}
      />
    </div>
  );
}
