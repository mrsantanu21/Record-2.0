import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ReporterHeader } from '../components/ReporterHeader';
import { useNotifications } from '../context/NotificationContext';
import { useReportDraft } from '../context/ReportContext';
import { uploadFileApi } from '../lib/api';
import { validateUploadSelection } from '../lib/uploadValidation';
import { createVoiceCapture, detectBrowserLocation } from '../lib/voiceAndGeo';

const EXAMPLE_PROMPTS = [
  "There's been an accident near my location.",
  'I want to report a theft.',
  "There's a water leak in my area.",
  "I'm facing a technical issue.",
  'I want to report a problem at my institution.',
  'There is a dangerous road condition.',
];

export function WelcomeHome() {
  const navigate = useNavigate();
  const { notify } = useNotifications();
  const {
    draft,
    setDescription,
    setLocation,
    addAttachment,
    removeAttachment,
  } = useReportDraft();

  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const imageInputRef = useRef<HTMLInputElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const voiceRef = useRef<ReturnType<typeof createVoiceCapture> | null>(null);

  const [listening, setListening] = useState(false);
  const [voiceError, setVoiceError] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [locLoading, setLocLoading] = useState(false);
  const [locError, setLocError] = useState<string | null>(null);
  const [locationConfirmed, setLocationConfirmed] = useState(
    Boolean(draft.location.trim()),
  );
  const [validationNotice, setValidationNotice] = useState<string | null>(null);
  const [trackCode, setTrackCode] = useState('');

  useEffect(() => {
    voiceRef.current = createVoiceCapture();
    return () => {
      voiceRef.current?.stop();
    };
  }, []);

  const handleContinue = () => {
    const hasText = draft.description.trim().length >= 3;
    const hasFiles = draft.attachments.length > 0;
    if (!hasText && !hasFiles) {
      setValidationNotice(
        'Describe what happened or attach a photo or file before continuing.',
      );
      textareaRef.current?.focus();
      return;
    }
    setValidationNotice(null);
    navigate('/report/conversation');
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
        const current = draft.description.trim();
        setDescription(current ? `${current} ${transcript}` : transcript);
        setValidationNotice(null);
      },
      (msg) => setVoiceError(msg),
      () => setListening(false),
    );
  };

  const handleFilesSelected = async (
    files: FileList | null,
    imagesOnly: boolean,
  ) => {
    if (!files || files.length === 0) return;
    setUploadError(null);
    const { validFiles, warnings } = validateUploadSelection(
      files,
      draft.attachments,
      imagesOnly,
    );
    if (warnings.length > 0) {
      setUploadError(warnings[0]);
    }
    if (validFiles.length === 0) return;

    setUploading(true);
    try {
      for (const file of validFiles) {
        const uploaded = await uploadFileApi(file);
        addAttachment(uploaded);
      }
      setValidationNotice(null);
    } catch (err) {
      const msg = (err as Error).message || 'Could not attach the selected file. Please try again.';
      setUploadError(msg);
      notify({
        type: 'WARNING',
        title: 'Upload Failed',
        message: msg,
        dedupKey: `home_upload_err:${msg}`,
      });
    } finally {
      setUploading(false);
    }
  };

  const handleShareLocation = async () => {
    setLocLoading(true);
    setLocError(null);
    try {
      const detected = await detectBrowserLocation();
      setLocation(detected);
      setLocationConfirmed(false);
    } catch (err) {
      setLocError((err as Error).message);
    } finally {
      setLocLoading(false);
    }
  };

  const handleTryExample = (prompt: string) => {
    setDescription(prompt);
    setValidationNotice(null);
    textareaRef.current?.focus();
  };

  const handleTrackSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = trackCode.trim().toUpperCase();
    if (!cleaned) {
      navigate('/track');
      return;
    }
    navigate(`/track/${encodeURIComponent(cleaned)}`);
  };

  return (
    <div className="min-h-screen flex flex-col bg-background text-on-background">
      <ReporterHeader activeTab="home" />

      <main className="flex-1 w-full max-w-[820px] mx-auto px-4 sm:px-6 py-10 sm:py-14 flex flex-col gap-8">
        {/* Hero */}
        <section className="text-center flex flex-col items-center gap-3">
          <p className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-light-blue text-primary text-label-md">
            <span className="material-symbols-outlined text-[15px]" aria-hidden="true">
              bolt
            </span>
            <span>Start with the problem. Not the form.</span>
          </p>
          <h1 className="font-display text-display-lg-mobile sm:text-display-lg text-primary-text tracking-tight">
            What would you like to{' '}
            <span className="text-primary underline decoration-primary/30 decoration-4 underline-offset-4">
              report
            </span>{' '}
            today?
          </h1>
          <p className="text-body-lg text-secondary-text max-w-[600px]">
            Tell us what happened — an accident, emergency, hazard, or unexpected problem.
            You don&apos;t need to select a category or fill out a complicated form.
          </p>
        </section>

        {/* Primary Intake Card */}
        <section
          aria-label="Report intake"
          className="bg-surface border border-border rounded-xl p-5 sm:p-6 shadow-sm flex flex-col gap-4"
        >
          <label
            htmlFor="home-problem-input"
            className="text-label-lg text-primary-text flex items-center justify-between gap-2"
          >
            <span>Describe your problem in your own words</span>
            <span className="text-label-sm text-muted-text font-normal">
              Text, voice, or photo
            </span>
          </label>

          <textarea
            ref={textareaRef}
            id="home-problem-input"
            rows={4}
            value={draft.description}
            onChange={(e) => {
              setDescription(e.target.value);
              if (validationNotice) setValidationNotice(null);
            }}
            placeholder="Example: A tree branch fell across the sidewalk on 4th Street and is blocking pedestrian access..."
            className="w-full rounded-lg border border-border bg-background px-4 py-3 text-body-lg text-primary-text placeholder:text-muted-text focus:outline-none focus:ring-2 focus:ring-primary resize-y"
          />

          {/* Live Voice Status */}
          {listening && (
            <div
              role="status"
              aria-live="polite"
              className="flex items-center justify-between gap-3 px-3.5 py-2.5 rounded-lg bg-light-blue/70 border border-primary/20 text-primary"
            >
              <div className="flex items-center gap-2 text-label-md">
                <span className="material-symbols-outlined text-[18px] animate-pulse" aria-hidden="true">
                  graphic_eq
                </span>
                <span>Listening… speak clearly.</span>
              </div>
              <button
                type="button"
                onClick={handleToggleVoice}
                className="px-2.5 py-1 rounded-md bg-surface text-primary-text border border-border text-label-sm hover:bg-surface-subtle focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
              >
                Stop
              </button>
            </div>
          )}

          {voiceError && (
            <p role="alert" className="text-body-sm text-warning">
              {voiceError}
            </p>
          )}

          {/* Upload Progress / Error */}
          {uploading && (
            <div
              role="status"
              aria-live="polite"
              className="px-3.5 py-2 rounded-lg bg-surface-subtle border border-border text-body-sm text-secondary-text"
            >
              Attaching file…
            </div>
          )}

          {uploadError && (
            <div
              role="alert"
              className="flex items-center justify-between gap-3 px-3.5 py-2.5 rounded-lg bg-danger-bg text-on-danger-bg text-body-sm"
            >
              <span>{uploadError}</span>
              <button
                type="button"
                onClick={() => setUploadError(null)}
                className="text-label-sm underline shrink-0"
              >
                Dismiss
              </button>
            </div>
          )}

          {/* Attached Files */}
          {draft.attachments.length > 0 && (
            <ul aria-label="Attached evidence" className="flex flex-wrap gap-2">
              {draft.attachments.map((att) => (
                <li
                  key={att.id}
                  className="inline-flex items-center gap-2 px-3 py-1.5 rounded-full bg-surface-subtle border border-border text-body-sm text-primary-text"
                >
                  <span className="material-symbols-outlined text-[16px] text-primary" aria-hidden="true">
                    {att.isImage ? 'image' : 'description'}
                  </span>
                  <span className="truncate max-w-[180px]">{att.originalName}</span>
                  <button
                    type="button"
                    onClick={() => removeAttachment(att.id)}
                    aria-label={`Remove ${att.originalName}`}
                    className="text-muted-text hover:text-danger focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary rounded-full"
                  >
                    <span className="material-symbols-outlined text-[15px]" aria-hidden="true">
                      close
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}

          {/* Detected Location Pill */}
          {draft.location.trim() && (
            <div className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2.5 rounded-lg bg-surface-subtle border border-border">
              <div className="flex items-center gap-2 min-w-0">
                <span className="material-symbols-outlined text-[18px] text-primary shrink-0" aria-hidden="true">
                  location_on
                </span>
                <div className="min-w-0">
                  <p className="text-label-md text-primary-text truncate">
                    {draft.location}
                  </p>
                  <p className="text-label-sm text-secondary-text">
                    {locationConfirmed ? 'Location confirmed' : 'Location detected — awaiting confirmation'}
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-2">
                {!locationConfirmed && (
                  <button
                    type="button"
                    onClick={() => setLocationConfirmed(true)}
                    className="px-2.5 py-1 rounded-md bg-primary text-on-primary text-label-sm hover:bg-primary/90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                  >
                    Confirm
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => {
                    setLocation('');
                    setLocationConfirmed(false);
                  }}
                  aria-label="Clear location"
                  className="p-1 rounded-md text-muted-text hover:text-danger focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                >
                  <span className="material-symbols-outlined text-[16px]" aria-hidden="true">
                    close
                  </span>
                </button>
              </div>
            </div>
          )}

          {locError && (
            <p role="alert" className="text-body-sm text-warning">
              {locError}
            </p>
          )}

          {validationNotice && (
            <div
              role="alert"
              className="flex items-center gap-2 px-3.5 py-2.5 rounded-lg bg-warning-bg text-on-warning-bg text-body-sm"
            >
              <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
                info
              </span>
              <span>{validationNotice}</span>
            </div>
          )}

          {/* Hidden File Inputs */}
          <input
            ref={imageInputRef}
            type="file"
            accept="image/jpeg,image/png,image/webp,image/gif"
            multiple
            className="hidden"
            onChange={(e) => {
              void handleFilesSelected(e.target.files, true);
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
              void handleFilesSelected(e.target.files, false);
              e.target.value = '';
            }}
          />

          {/* Action Bar */}
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-2 border-t border-border">
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={handleToggleVoice}
                aria-pressed={listening}
                className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border text-label-md transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary ${
                  listening
                    ? 'bg-danger text-on-danger border-danger'
                    : 'bg-surface-subtle text-primary-text border-border hover:border-primary/40'
                }`}
              >
                <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
                  {listening ? 'stop' : 'mic'}
                </span>
                <span>{listening ? 'Stop' : 'Voice Input'}</span>
              </button>

              <button
                type="button"
                disabled={uploading}
                onClick={() => imageInputRef.current?.click()}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-border bg-surface-subtle text-label-md text-primary-text hover:border-primary/40 disabled:opacity-50 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
              >
                <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
                  image
                </span>
                <span>Add Photo</span>
              </button>

              <button
                type="button"
                disabled={uploading}
                onClick={() => fileInputRef.current?.click()}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-border bg-surface-subtle text-label-md text-primary-text hover:border-primary/40 disabled:opacity-50 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
              >
                <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
                  attach_file
                </span>
                <span>Attach File</span>
              </button>

              <button
                type="button"
                disabled={locLoading}
                onClick={() => void handleShareLocation()}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-border bg-surface-subtle text-label-md text-primary-text hover:border-primary/40 disabled:opacity-50 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
              >
                <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
                  location_on
                </span>
                <span>{locLoading ? 'Locating…' : 'Share Location'}</span>
              </button>
            </div>

            <button
              type="button"
              onClick={handleContinue}
              className="inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-lg bg-primary text-on-primary text-label-lg hover:bg-primary/90 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary shrink-0"
            >
              <span>Continue</span>
              <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
                arrow_forward
              </span>
            </button>
          </div>
        </section>

        {/* Example Prompts */}
        <section aria-label="Example problem prompts" className="flex flex-col gap-3">
          <h2 className="text-label-lg text-secondary-text flex items-center gap-2">
            <span className="material-symbols-outlined text-[18px] text-warning" aria-hidden="true">
              lightbulb
            </span>
            <span>Not sure where to start? Try an example.</span>
          </h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            {EXAMPLE_PROMPTS.map((prompt) => (
              <button
                key={prompt}
                type="button"
                onClick={() => handleTryExample(prompt)}
                className="group text-left px-4 py-3 rounded-lg bg-surface border border-border hover:border-primary/50 hover:bg-surface-subtle/60 transition-colors flex items-center justify-between gap-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
              >
                <span className="text-body-md text-primary-text">&ldquo;{prompt}&rdquo;</span>
                <span
                  className="material-symbols-outlined text-[18px] text-muted-text group-hover:text-primary shrink-0"
                  aria-hidden="true"
                >
                  chevron_right
                </span>
              </button>
            ))}
          </div>
        </section>

        {/* Trust Reassurance & Rapid Evidence-First CTA */}
        <section className="flex flex-col sm:flex-row items-center justify-between gap-4 px-5 py-4 rounded-xl bg-surface border border-border">
          <p className="inline-flex items-center gap-2 text-body-sm text-secondary-text">
            <span className="material-symbols-outlined text-[18px] text-success shrink-0" aria-hidden="true">
              verified_user
            </span>
            <span>
              Location and evidence are optional. You&apos;ll review everything before submitting.
            </span>
          </p>
          <Link
            to="/report/rapid"
            className="inline-flex items-center gap-1.5 text-label-lg text-primary hover:underline shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary rounded"
          >
            <span>Prefer to start with a photo? Try Evidence-First Reporting</span>
            <span className="material-symbols-outlined text-[16px]" aria-hidden="true">
              arrow_forward
            </span>
          </Link>
        </section>

        {/* Track Report & Quick Access Bar */}
        <section
          aria-label="Track existing report"
          className="bg-surface border border-border rounded-xl p-5 flex flex-col md:flex-row md:items-center justify-between gap-4"
        >
          <div className="flex flex-col gap-0.5">
            <h2 className="text-title-md text-primary-text">Already submitted a report?</h2>
            <p className="text-body-sm text-secondary-text">
              Enter your tracking reference (e.g., REC-2026-4821) or view your local history.
            </p>
          </div>
          <form onSubmit={handleTrackSubmit} className="flex items-center gap-2 w-full md:w-auto">
            <label htmlFor="home-track-code" className="sr-only">
              Tracking code
            </label>
            <input
              id="home-track-code"
              type="text"
              value={trackCode}
              onChange={(e) => setTrackCode(e.target.value)}
              placeholder="REC-2026-XXXX"
              className="flex-1 md:w-44 rounded-lg border border-border bg-background px-3 py-2 font-mono text-body-md text-primary-text placeholder:text-muted-text focus:outline-none focus:ring-2 focus:ring-primary"
            />
            <button
              type="submit"
              className="px-4 py-2 rounded-lg bg-surface-subtle border border-border text-label-md text-primary-text hover:border-primary/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary shrink-0"
            >
              Track
            </button>
          </form>
        </section>
      </main>
    </div>
  );
}
