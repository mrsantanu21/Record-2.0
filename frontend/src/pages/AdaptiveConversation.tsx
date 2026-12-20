import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { AdaptiveComponentSchema, type AdaptiveComponent } from '../../../shared/schemas';
import { AdaptiveRegistry } from '../components/AdaptiveRegistry';
import { LoadingState } from '../components/LoadingState';
import { ReporterHeader } from '../components/ReporterHeader';
import { useNotifications } from '../context/NotificationContext';
import { useReportDraft } from '../context/ReportContext';
import {
  analyzeProblemApi,
  ApiError,
  structureReportApi,
  uploadFileApi,
} from '../lib/api';
import { validateUploadSelection } from '../lib/uploadValidation';
import { createVoiceCapture } from '../lib/voiceAndGeo';

const MANUAL_COMPONENTS: AdaptiveComponent[] = [
  {
    id: 'manual_category',
    type: 'single_choice_chips',
    registryName: 'SingleChoiceChips',
    question: 'Which category best fits this problem?',
    optional: false,
    options: [
      { id: 'road', label: 'Road & Infrastructure' },
      { id: 'safety', label: 'Safety & Security' },
      { id: 'utilities', label: 'Utilities & Water' },
      { id: 'environment', label: 'Environmental Issue' },
      { id: 'campus', label: 'Campus / Facility' },
      { id: 'other', label: 'Other Problem' },
    ],
  },
  {
    id: 'manual_urgency',
    type: 'safety_risk_cards',
    registryName: 'SafetyRiskCards',
    question: 'Is there an immediate safety risk?',
    optional: false,
    options: [
      {
        id: 'immediate',
        label: 'High — Immediate Safety Risk',
        description: 'Active hazard, blocked road, or urgent attention needed.',
      },
      {
        id: 'standard',
        label: 'Medium — Standard Review',
        description: 'Needs attention, but no immediate physical danger.',
      },
    ],
  },
  {
    id: 'location_confirmation',
    type: 'location_confirmation',
    registryName: 'LocationConfirmationCard',
    question: 'Confirm exact location',
    optional: true,
    placeholder: 'Street, intersection, building, or landmark',
  },
  {
    id: 'manual_occurred_at',
    type: 'datetime',
    registryName: 'DateTimeControl',
    question: 'When did you notice this?',
    optional: true,
  },
  {
    id: 'manual_extra',
    type: 'multiline_text',
    registryName: 'MultilineTextInput',
    question: 'Any nearby landmark or access note? (Optional)',
    optional: true,
    placeholder: 'Add any helpful context for responders...',
  },
];

export function AdaptiveConversation() {
  const navigate = useNavigate();
  const { notify } = useNotifications();
  const {
    draft,
    setDescription,
    addAttachment,
    removeAttachment,
    setAnalysis,
    setAnswer,
    setStructuredReport,
    setAdditionalDetails,
  } = useReportDraft();

  const mountedRef = useRef(true);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const photoInputRef = useRef<HTMLInputElement | null>(null);
  const voiceRef = useRef<ReturnType<typeof createVoiceCapture> | null>(null);

  const [analyzing, setAnalyzing] = useState(false);
  const [aiError, setAiError] = useState<string | null>(null);
  const [manualMode, setManualMode] = useState(false);
  const [editingCategory, setEditingCategory] = useState(false);
  const [categoryInput, setCategoryInput] = useState(draft.analysis?.category || '');
  const [structuring, setStructuring] = useState(false);
  const [structureError, setStructureError] = useState<string | null>(null);
  const [skippedIds, setSkippedIds] = useState<Record<string, boolean>>({});
  const [validationError, setValidationError] = useState<string | null>(null);

  const [uploading, setUploading] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [failedFiles, setFailedFiles] = useState<File[]>([]);
  const [listening, setListening] = useState(false);
  const [voiceError, setVoiceError] = useState<string | null>(null);

  useEffect(() => {
    mountedRef.current = true;
    voiceRef.current = createVoiceCapture();
    return () => {
      mountedRef.current = false;
      voiceRef.current?.stop();
    };
  }, []);

  const runAnalysis = useCallback(
    async (categoryOverride?: string, includeAnswerContext = false) => {
      const desc = draft.description.trim();
      if (desc.length < 3) {
        setAiError(
          'Add at least a brief description (3+ characters) so Gemini AI can tailor follow-up questions.',
        );
        return;
      }

      setAnalyzing(true);
      setAiError(null);
      setManualMode(false);

      const answeredSummary =
        includeAnswerContext && Object.keys(draft.answers).length > 0
          ? `\nAlready answered details: ${JSON.stringify(draft.answers)}`
          : '';

      try {
        const result = await analyzeProblemApi({
          description: `${desc}${answeredSummary}`.slice(0, 4000),
          location: draft.location.trim() || undefined,
          locationConfirmed: Boolean(draft.location.trim()),
          knownAnswers: draft.answers,
          attachmentIds: draft.attachments.map((a) => a.id),
          categoryOverride,
        });
        if (!mountedRef.current) return;
        setAnalysis(result);
        setCategoryInput(result.category);
      } catch (err) {
        if (!mountedRef.current) return;
        const apiErr = err as ApiError;
        setAiError(
          apiErr.message || 'Gemini AI is currently unavailable. You can continue manually.',
        );
      } finally {
        if (mountedRef.current) setAnalyzing(false);
      }
    },
    [draft.answers, draft.attachments, draft.description, draft.location, setAnalysis],
  );

  useEffect(() => {
    if (!draft.analysis && !manualMode && draft.description.trim().length >= 3) {
      void runAnalysis();
    }
    // Run initial analysis once on mount when draft has description and no prior analysis
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleSaveCategory = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = categoryInput.trim();
    if (!trimmed) return;
    setEditingCategory(false);
    await runAnalysis(trimmed, true);
  };

  const handleUploadFiles = async (files: FileList | null, imagesOnly: boolean) => {
    if (!files || files.length === 0 || uploading) return;
    setUploadError(null);
    setFailedFiles([]);
    const { validFiles, warnings } = validateUploadSelection(
      files,
      draft.attachments,
      imagesOnly,
    );
    if (warnings.length > 0) setUploadError(warnings[0]);
    if (validFiles.length === 0) return;

    setUploading(true);
    const failures: File[] = [];
    let lastMsg = '';
    for (const file of validFiles) {
      try {
        const att = await uploadFileApi(file);
        if (!mountedRef.current) return;
        addAttachment(att);
      } catch (err) {
        failures.push(file);
        lastMsg = (err as Error).message || 'Could not upload attachment.';
      }
    }
    if (!mountedRef.current) return;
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
        if (!mountedRef.current) return;
        addAttachment(att);
      } catch (err) {
        remaining.push(file);
        lastMsg = (err as Error).message || 'Upload retry failed.';
      }
    }
    if (!mountedRef.current) return;
    setUploading(false);
    setFailedFiles(remaining);
    if (remaining.length > 0) setUploadError(lastMsg);
  };

  const handleToggleVoice = () => {
    const controller = voiceRef.current;
    if (!controller) return;
    setVoiceError(null);
    if (listening) {
      controller.stop();
      setListening(false);
      return;
    }
    setListening(true);
    controller.start(
      (transcript) => {
        const prevExtra = draft.additionalDetails.trim();
        setAdditionalDetails(prevExtra ? `${prevExtra} ${transcript}` : transcript);
      },
      (msg) => setVoiceError(msg),
      () => {
        if (mountedRef.current) setListening(false);
      },
    );
  };

  const validatedAiComponents: AdaptiveComponent[] = (draft.analysis?.components ?? []).filter(
    (c) => AdaptiveComponentSchema.safeParse(c).success,
  );
  const activeComponents =
    !manualMode && validatedAiComponents.length > 0
      ? validatedAiComponents
      : MANUAL_COMPONENTS;

  const handleReviewReport = async () => {
    setValidationError(null);
    setStructureError(null);

    if (draft.description.trim().length < 3 && draft.attachments.length === 0) {
      setValidationError(
        'Please provide a brief description or attach evidence before reviewing your report.',
      );
      return;
    }

    if (!manualMode && draft.analysis && draft.description.trim().length >= 3) {
      setStructuring(true);
      try {
        const structured = await structureReportApi({
          description: draft.description.trim(),
          category: draft.analysis.category,
          urgency: draft.analysis.urgency,
          location: draft.location.trim() || undefined,
          answers: draft.answers,
          attachmentIds: draft.attachments.map((a) => a.id),
        });
        if (!mountedRef.current) return;
        setStructuredReport(structured);
        navigate('/report/preview');
        return;
      } catch (err) {
        if (!mountedRef.current) return;
        const apiErr = err as ApiError;
        setStructureError(
          apiErr.message || 'Could not structure report with AI. Proceeding to manual review.',
        );
        notify({
          type: 'WARNING',
          title: 'Manual Review Fallback',
          message: 'AI structuring was unavailable; you can edit and confirm your report manually.',
          dedupKey: 'structure_fallback',
        });
      } finally {
        if (mountedRef.current) setStructuring(false);
      }
    }

    setStructuredReport(null);
    navigate('/report/preview');
  };

  return (
    <div className="min-h-screen flex flex-col bg-background text-on-background">
      <ReporterHeader />

      {/* Step Progress Header */}
      <div className="bg-surface border-b border-border">
        <div className="max-w-[1120px] mx-auto px-4 sm:px-6 py-3 flex items-center justify-center gap-3 sm:gap-6 text-label-md">
          <Link
            to="/report/rapid"
            className="inline-flex items-center gap-1.5 text-success hover:underline"
          >
            <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
              check_circle
            </span>
            <span>Photo &amp; Evidence</span>
          </Link>
          <span className="text-border-strong">/</span>
          <span className="inline-flex items-center gap-1.5 text-primary font-semibold">
            <span className="inline-flex items-center justify-center w-5 h-5 rounded-full bg-primary text-on-primary text-label-sm font-mono">
              2
            </span>
            <span>Quick Questions</span>
          </span>
          <span className="text-border-strong">/</span>
          <span className="inline-flex items-center gap-1.5 text-muted-text">
            <span className="inline-flex items-center justify-center w-5 h-5 rounded-full bg-surface-subtle border border-border text-label-sm font-mono">
              3
            </span>
            <span>Review &amp; Submit</span>
          </span>
        </div>
      </div>

      <main className="flex-1 w-full max-w-[1120px] mx-auto px-4 sm:px-6 py-8 grid grid-cols-1 lg:grid-cols-[320px_1fr] gap-6 items-start">
        {/* Left Sidebar: Incident Context */}
        <aside className="bg-surface border border-border rounded-xl p-5 flex flex-col gap-4 lg:sticky lg:top-24">
          <div className="flex items-center justify-between gap-2">
            <span className="text-label-sm uppercase tracking-wider text-secondary-text">
              Incident Context
            </span>
            {draft.analysis && !manualMode ? (
              <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-light-blue text-primary text-label-sm">
                <span className="material-symbols-outlined text-[14px]" aria-hidden="true">
                  auto_awesome
                </span>
                <span>Gemini Active</span>
              </span>
            ) : (
              <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-surface-subtle border border-border text-secondary-text text-label-sm">
                Manual Mode
              </span>
            )}
          </div>

          <div>
            <h2 className="font-headline text-title-lg text-primary-text">
              {draft.analysis?.suggestedTitle || 'Incident Report'}
            </h2>
            <p className="text-body-sm text-secondary-text mt-1">
              Questions adapt to your photo and description. Your answers stay saved if details
              change.
            </p>
          </div>

          {/* Description Card */}
          <div className="rounded-lg bg-surface-subtle border border-border p-3.5 flex flex-col gap-1.5">
            <div className="flex items-center gap-1.5 text-label-sm text-secondary-text">
              <span className="material-symbols-outlined text-[15px]" aria-hidden="true">
                person
              </span>
              <span>Your description</span>
            </div>
            {draft.description.trim() ? (
              <p className="text-body-sm text-primary-text">&ldquo;{draft.description}&rdquo;</p>
            ) : (
              <div className="flex flex-col gap-2">
                <textarea
                  rows={2}
                  value={draft.description}
                  onChange={(e) => setDescription(e.target.value)}
                  placeholder="Describe what happened so AI can tailor questions..."
                  className="w-full rounded-md border border-border bg-background px-2.5 py-1.5 text-body-sm text-primary-text"
                />
                <button
                  type="button"
                  disabled={analyzing || draft.description.trim().length < 3}
                  onClick={() => void runAnalysis()}
                  className="self-start px-3 py-1 rounded-md bg-primary text-on-primary text-label-sm disabled:opacity-50"
                >
                  Analyze with AI
                </button>
              </div>
            )}
          </div>

          {/* Category Card */}
          <div className="rounded-lg bg-surface-subtle border border-border p-3.5 flex flex-col gap-1.5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-label-sm text-secondary-text">Category</span>
              <span className="text-label-sm text-primary">
                {draft.analysis ? 'AI-suggested' : 'Manual'}
              </span>
            </div>
            {!editingCategory ? (
              <div className="flex items-center justify-between gap-2">
                <span className="text-label-lg text-primary-text">
                  {draft.analysis?.category ||
                    (typeof draft.answers.manual_category === 'string'
                      ? draft.answers.manual_category
                      : 'Uncategorized')}
                </span>
                <button
                  type="button"
                  onClick={() => {
                    setCategoryInput(draft.analysis?.category || '');
                    setEditingCategory(true);
                  }}
                  className="inline-flex items-center gap-1 text-label-sm text-primary hover:underline"
                >
                  <span className="material-symbols-outlined text-[14px]" aria-hidden="true">
                    edit
                  </span>
                  <span>Change</span>
                </button>
              </div>
            ) : (
              <form onSubmit={(e) => void handleSaveCategory(e)} className="flex flex-col gap-2">
                <input
                  type="text"
                  value={categoryInput}
                  onChange={(e) => setCategoryInput(e.target.value)}
                  placeholder="Enter category"
                  className="rounded-md border border-border bg-background px-2.5 py-1.5 text-body-sm text-primary-text"
                />
                <div className="flex items-center gap-2">
                  <button
                    type="submit"
                    disabled={analyzing}
                    className="px-2.5 py-1 rounded-md bg-primary text-on-primary text-label-sm"
                  >
                    Save
                  </button>
                  <button
                    type="button"
                    onClick={() => setEditingCategory(false)}
                    className="px-2.5 py-1 rounded-md border border-border text-label-sm text-secondary-text"
                  >
                    Dismiss
                  </button>
                </div>
              </form>
            )}
          </div>

          {/* Location Summary */}
          <div className="rounded-lg bg-surface-subtle border border-border p-3.5 flex flex-col gap-1">
            <div className="flex items-center justify-between gap-2 text-label-sm text-secondary-text">
              <span>Location</span>
              <span>{draft.location.trim() ? 'Provided' : 'Unconfirmed'}</span>
            </div>
            <p className="text-body-sm text-primary-text">
              {draft.location.trim() || 'Not specified yet'}
            </p>
          </div>

          {/* Attached Evidence Summary */}
          {draft.attachments.length > 0 && (
            <div className="rounded-lg bg-surface-subtle border border-border p-3.5 flex flex-col gap-1.5">
              <span className="text-label-sm text-secondary-text">
                Attached Evidence ({draft.attachments.length})
              </span>
              <ul className="flex flex-col gap-1">
                {draft.attachments.map((att) => (
                  <li key={att.id} className="text-body-sm text-primary-text truncate">
                    • {att.originalName}
                  </li>
                ))}
              </ul>
            </div>
          )}

          <button
            type="button"
            onClick={() => setManualMode((v) => !v)}
            className="text-left text-label-sm text-secondary-text hover:text-primary underline"
          >
            {manualMode
              ? 'Switch back to AI-guided questions'
              : 'Switch to manual entry fallback'}
          </button>
        </aside>

        {/* Right Main Column: Adaptive Conversation */}
        <section className="flex flex-col gap-5">
          <div className="flex flex-col gap-1.5">
            <div className="flex items-center gap-2 text-primary text-label-md">
              <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
                tune
              </span>
              <span>Adaptive Follow-Up</span>
            </div>
            <h1 className="font-display text-headline-md sm:text-headline-lg text-primary-text">
              A few quick questions to help responders
            </h1>
            <p className="text-body-md text-secondary-text">
              Based on your photo and note, these details aren&apos;t clear yet. Answer only what
              you know—you can skip anything uncertain.
            </p>
          </div>

          {/* AI Loading */}
          {analyzing && (
            <div className="bg-surface border border-border rounded-xl p-6">
              <LoadingState label="Analyzing your description and evidence with Gemini..." />
            </div>
          )}

          {/* Honest AI Error / Fallback Banner */}
          {aiError && !analyzing && (
            <div
              role="alert"
              className="rounded-xl border border-warning/40 bg-warning-bg p-4 text-on-warning-bg flex flex-col gap-3"
            >
              <div className="flex items-start gap-2.5">
                <span className="material-symbols-outlined text-[20px] shrink-0 mt-0.5" aria-hidden="true">
                  warning
                </span>
                <div className="text-body-sm">
                  <p className="font-semibold">AI Follow-Up Unavailable</p>
                  <p>{aiError}</p>
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => void runAnalysis()}
                  className="px-3 py-1.5 rounded-md bg-surface text-primary-text border border-border text-label-sm hover:bg-surface-subtle"
                >
                  Retry AI Analysis
                </button>
                <button
                  type="button"
                  onClick={() => setManualMode(true)}
                  className="px-3 py-1.5 rounded-md bg-primary text-on-primary text-label-sm"
                >
                  Continue with Manual Questions
                </button>
              </div>
            </div>
          )}

          {/* Safety Notice from AI */}
          {!manualMode && draft.analysis?.safetyNotice && (
            <div
              role="note"
              className="rounded-xl border border-warning/40 bg-warning-bg p-4 text-on-warning-bg flex items-start gap-3"
            >
              <span className="material-symbols-outlined text-[22px] shrink-0 mt-0.5" aria-hidden="true">
                emergency
              </span>
              <div className="text-body-sm">
                <p className="font-semibold">{draft.analysis.safetyNotice.title}</p>
                <p className="mt-0.5">{draft.analysis.safetyNotice.body}</p>
              </div>
            </div>
          )}

          {/* Adaptive Question Cards */}
          {!analyzing && (
            <div className="flex flex-col gap-4">
              {activeComponents.map((comp) => {
                const val = draft.answers[comp.id];
                const isAnswered = Array.isArray(val)
                  ? val.length > 0
                  : typeof val === 'string' && val.trim().length > 0;
                const isSkipped = Boolean(skippedIds[comp.id]);

                return (
                  <div key={comp.id} className="flex flex-col gap-1.5">
                    <div className="flex items-center justify-between px-1 text-label-sm">
                      <span className={isAnswered ? 'text-success' : 'text-muted-text'}>
                        {isAnswered ? 'Answered' : isSkipped ? 'Skipped' : 'Unanswered'}
                      </span>
                      {comp.optional && !isAnswered && (
                        <button
                          type="button"
                          onClick={() =>
                            setSkippedIds((prev) => ({ ...prev, [comp.id]: !prev[comp.id] }))
                          }
                          className="text-secondary-text hover:text-primary underline"
                        >
                          {isSkipped ? 'Show question' : 'Skip'}
                        </button>
                      )}
                    </div>
                    {!isSkipped && (
                      <AdaptiveRegistry
                        component={comp}
                        value={val}
                        onChange={(nextVal) => setAnswer(comp.id, nextVal, comp.type)}
                        attachments={draft.attachments}
                        onAttachmentAdded={addAttachment}
                        onAttachmentRemoved={removeAttachment}
                      />
                    )}
                  </div>
                );
              })}

              {!manualMode && draft.analysis && Object.keys(draft.answers).length > 0 && (
                <button
                  type="button"
                  disabled={analyzing}
                  onClick={() => void runAnalysis(draft.analysis?.category, true)}
                  className="self-start inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-primary/30 bg-light-blue/40 text-label-md text-primary hover:bg-light-blue/70"
                >
                  <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
                    refresh
                  </span>
                  <span>Generate Follow-Up Questions from My Answers</span>
                </button>
              )}
            </div>
          )}

          {/* Additional Context & Evidence Strip */}
          <div className="bg-surface border border-border rounded-xl p-5 flex flex-col gap-3">
            <label
              htmlFor="conv-additional-details"
              className="text-title-md text-primary-text"
            >
              Additional context (Optional)
            </label>
            <textarea
              id="conv-additional-details"
              rows={2}
              value={draft.additionalDetails}
              onChange={(e) => setAdditionalDetails(e.target.value)}
              placeholder="Any nearby landmark, access note, or extra detail..."
              className="w-full rounded-lg border border-border bg-background px-3.5 py-2.5 text-body-md text-primary-text focus:outline-none focus:ring-2 focus:ring-primary"
            />

            <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-border">
              <span className="text-label-md text-secondary-text">
                Need to add more evidence?
              </span>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={handleToggleVoice}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border text-label-md ${
                    listening
                      ? 'bg-danger text-on-danger border-danger'
                      : 'bg-surface-subtle text-primary-text border-border hover:border-primary/40'
                  }`}
                >
                  <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
                    {listening ? 'stop' : 'mic'}
                  </span>
                  <span>{listening ? 'Stop' : 'Voice'}</span>
                </button>
                <button
                  type="button"
                  disabled={uploading}
                  onClick={() => photoInputRef.current?.click()}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-border bg-surface-subtle text-label-md text-primary-text hover:border-primary/40"
                >
                  <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
                    add_a_photo
                  </span>
                  <span>Photo</span>
                </button>
                <button
                  type="button"
                  disabled={uploading}
                  onClick={() => fileInputRef.current?.click()}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-border bg-surface-subtle text-label-md text-primary-text hover:border-primary/40"
                >
                  <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
                    attach_file
                  </span>
                  <span>File</span>
                </button>
              </div>
            </div>

            <input
              ref={photoInputRef}
              type="file"
              accept="image/jpeg,image/png,image/webp,image/gif"
              multiple
              className="hidden"
              onChange={(e) => {
                void handleUploadFiles(e.target.files, true);
                e.target.value = '';
              }}
            />
            <input
              ref={fileInputRef}
              type="file"
              accept="image/jpeg,image/png,image/webp,image/gif,application/pdf,text/plain,text/csv,application/msword,application/vnd.openxmlformats-officedocument.wordprocessingml.document"
              multiple
              className="hidden"
              onChange={(e) => {
                void handleUploadFiles(e.target.files, false);
                e.target.value = '';
              }}
            />

            {voiceError && <p className="text-body-sm text-warning">{voiceError}</p>}
            {uploading && <p className="text-body-sm text-secondary-text">Uploading attachment…</p>}
            {uploadError && (
              <div className="flex items-center justify-between gap-2 text-body-sm text-danger">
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
          </div>

          {validationError && (
            <div role="alert" className="px-4 py-3 rounded-lg bg-warning-bg text-on-warning-bg text-body-sm">
              {validationError}
            </div>
          )}

          {structureError && (
            <div role="alert" className="px-4 py-3 rounded-lg bg-warning-bg text-on-warning-bg text-body-sm">
              {structureError}
            </div>
          )}

          {/* Footer Navigation */}
          <div className="flex items-center justify-between gap-3 pt-2">
            <Link
              to="/report/rapid"
              className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-lg border border-border bg-surface text-label-lg text-primary-text hover:bg-surface-subtle focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
            >
              <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
                arrow_back
              </span>
              <span>Back</span>
            </Link>

            <button
              type="button"
              disabled={structuring}
              onClick={() => void handleReviewReport()}
              className="inline-flex items-center gap-2 px-6 py-2.5 rounded-lg bg-primary text-on-primary text-label-lg hover:bg-primary/90 disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
            >
              <span>{structuring ? 'Preparing Review…' : 'Review Your Report'}</span>
              <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
                arrow_forward
              </span>
            </button>
          </div>
        </section>
      </main>
    </div>
  );
}
