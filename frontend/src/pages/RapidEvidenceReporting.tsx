import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import type { AdaptiveComponent, UploadedAttachment } from '../../../shared/schemas';
import { AdaptiveRegistry } from '../components/AdaptiveRegistry';
import { AttachmentPreviewModal } from '../components/AttachmentPreviewModal';
import { ReporterHeader } from '../components/ReporterHeader';
import { useNotifications } from '../context/NotificationContext';
import { useReportDraft } from '../context/ReportContext';
import { analyzeProblemApi, ApiError, apiUrl, structureReportApi, uploadFileApi } from '../lib/api';
import { validateUploadSelection } from '../lib/uploadValidation';
import { createVoiceCapture, detectBrowserLocation } from '../lib/voiceAndGeo';

function mapCameraError(err: unknown): string {
  const name = (err as { name?: string })?.name || '';
  switch (name) {
    case 'NotAllowedError':
    case 'PermissionDeniedError':
      return 'Camera permission was denied. Allow camera access in browser settings or upload a photo from your device.';
    case 'NotFoundError':
    case 'DevicesNotFoundError':
      return 'No camera device was found on this device. You can upload a photo from your device instead.';
    case 'NotReadableError':
    case 'TrackStartError':
      return 'Camera is currently in use by another application.';
    case 'SecurityError':
      return 'Camera access requires a secure connection (HTTPS or localhost).';
    default:
      return 'Could not access the camera. You can upload a photo from your device instead.';
  }
}

const MANUAL_FALLBACK_COMPONENTS: AdaptiveComponent[] = [
  {
    id: 'location',
    type: 'location_confirmation',
    registryName: 'LocationConfirmationCard',
    question: 'Where did this happen?',
    optional: true,
    placeholder: 'Street address, landmark, or GPS coordinates',
  },
  {
    id: 'manual_urgency',
    type: 'single_choice_chips',
    registryName: 'SingleChoiceChips',
    question: 'How urgent does this situation seem right now?',
    optional: false,
    options: [
      { id: 'low', label: 'Low', value: 'Low' },
      { id: 'medium', label: 'Medium', value: 'Medium' },
      { id: 'high', label: 'High', value: 'High' },
      { id: 'critical', label: 'Critical', value: 'Critical' },
    ],
  },
  {
    id: 'manual_category',
    type: 'single_choice_chips',
    registryName: 'SingleChoiceChips',
    question: 'Which area best matches this issue?',
    optional: false,
    options: [
      { id: 'road', label: 'Road & Infrastructure', value: 'Road & Infrastructure' },
      { id: 'utility', label: 'Utility / Water / Power', value: 'Utility / Water / Power' },
      { id: 'safety', label: 'Public Safety / Hazard', value: 'Public Safety / Hazard' },
      { id: 'env', label: 'Environment / Sanitation', value: 'Environment / Sanitation' },
      { id: 'other', label: 'Other', value: 'Other' },
    ],
  },
  {
    id: 'manual_occurred_at',
    type: 'short_text',
    registryName: 'ShortTextInput',
    question: 'When did you notice this? (Optional)',
    optional: true,
    placeholder: 'e.g. Just now, 15 minutes ago, Today around 3 PM',
  },
];

function formatAnswerSummary(val: string | string[] | undefined): string {
  if (Array.isArray(val)) return val.join(', ');
  return typeof val === 'string' ? val.trim() : '';
}

export function RapidEvidenceReporting() {
  const navigate = useNavigate();
  const { notify } = useNotifications();
  const {
    draft,
    setDescription,
    setLocation,
    addAttachment,
    removeAttachment,
    setAnalysis,
    setAnswer,
    setStructuredReport,
  } = useReportDraft();

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const voiceRef = useRef<ReturnType<typeof createVoiceCapture> | null>(null);
  const mountedRef = useRef(true);

  const [uploading, setUploading] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [failedFiles, setFailedFiles] = useState<File[]>([]);
  const [previewAttachment, setPreviewAttachment] = useState<UploadedAttachment | null>(null);

  const [cameraOpen, setCameraOpen] = useState(false);
  const [cameraStarting, setCameraStarting] = useState(false);
  const [cameraError, setCameraError] = useState<string | null>(null);

  const [listening, setListening] = useState(false);
  const [voiceError, setVoiceError] = useState<string | null>(null);

  const [locationPanelOpen, setLocationPanelOpen] = useState(Boolean(draft.location));
  const [locLoading, setLocLoading] = useState(false);
  const [locError, setLocError] = useState<string | null>(null);
  const [pendingDetectedLocation, setPendingDetectedLocation] = useState<string | null>(null);
  const [editingLocation, setEditingLocation] = useState(false);

  const [analyzing, setAnalyzing] = useState(false);
  const [structuring, setStructuring] = useState(false);
  const [aiError, setAiError] = useState<{ message: string; manualFallback: boolean } | null>(null);
  const [validationNotice, setValidationNotice] = useState<string | null>(null);

  // Adaptive follow-up flow state: starts active if draft already has analysis
  const [followUpStarted, setFollowUpStarted] = useState(Boolean(draft.analysis));
  const [manualFallbackActive, setManualFallbackActive] = useState(false);
  const [activeQuestionIndex, setActiveQuestionIndex] = useState(0);
  const [skippedIds, setSkippedIds] = useState<Record<string, boolean>>({});

  const activeComponents: AdaptiveComponent[] = useMemo(() => {
    if (draft.analysis && draft.analysis.components.length > 0) {
      return draft.analysis.components;
    }
    if (manualFallbackActive) {
      return MANUAL_FALLBACK_COMPONENTS;
    }
    return [];
  }, [draft.analysis, manualFallbackActive]);

  const stopCameraTracks = useCallback(() => {
    if (streamRef.current) {
      for (const track of streamRef.current.getTracks()) {
        track.stop();
      }
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
  }, []);

  useEffect(() => {
    mountedRef.current = true;
    voiceRef.current = createVoiceCapture();
    return () => {
      mountedRef.current = false;
      stopCameraTracks();
      voiceRef.current?.stop();
    };
  }, [stopCameraTracks]);

  const uploadValidatedFiles = async (filesToUpload: File[]) => {
    if (filesToUpload.length === 0 || uploading) return;
    setUploading(true);
    setUploadError(null);
    setFailedFiles([]);
    setValidationNotice(null);

    const remainingFailures: File[] = [];
    let lastErrMsg = '';

    for (const file of filesToUpload) {
      try {
        const uploaded = await uploadFileApi(file);
        if (!mountedRef.current) return;
        addAttachment(uploaded);
      } catch (err) {
        remainingFailures.push(file);
        lastErrMsg =
          (err as Error).message || 'Could not read the selected file. Please try again.';
      }
    }

    if (!mountedRef.current) return;
    setUploading(false);

    if (remainingFailures.length > 0) {
      setFailedFiles(remainingFailures);
      setUploadError(lastErrMsg);
      notify({
        type: 'WARNING',
        title: 'Upload Failed',
        message: lastErrMsg,
        dedupKey: `rapid_upload_err:${lastErrMsg}`,
      });
    }
  };

  const handleFilesSelected = async (files: FileList | null) => {
    if (!files || files.length === 0 || uploading) return;
    const { validFiles, warnings } = validateUploadSelection(files, draft.attachments, false);
    if (warnings.length > 0) {
      setUploadError(warnings[0]);
    }
    if (validFiles.length > 0) {
      await uploadValidatedFiles(validFiles);
    }
  };

  const handleRetryUpload = async () => {
    if (failedFiles.length === 0 || uploading) return;
    await uploadValidatedFiles(failedFiles);
  };

  const handleOpenCamera = async () => {
    setCameraError(null);
    if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
      setCameraError(
        'Live camera capture is not supported in this browser. Please upload a photo from your device.',
      );
      return;
    }

    setCameraStarting(true);
    setCameraOpen(true);

    try {
      let stream: MediaStream;
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: 'environment' },
          audio: false,
        });
      } catch {
        stream = await navigator.mediaDevices.getUserMedia({
          video: true,
          audio: false,
        });
      }

      if (!mountedRef.current) {
        for (const track of stream.getTracks()) track.stop();
        return;
      }

      streamRef.current = stream;
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        await videoRef.current.play().catch(() => {});
      }
    } catch (err) {
      if (!mountedRef.current) return;
      setCameraOpen(false);
      stopCameraTracks();
      setCameraError(mapCameraError(err));
    } finally {
      if (mountedRef.current) {
        setCameraStarting(false);
      }
    }
  };

  const handleCloseCamera = () => {
    stopCameraTracks();
    setCameraOpen(false);
  };

  const handleCapturePhoto = async () => {
    const video = videoRef.current;
    if (!video || uploading) return;

    const width = video.videoWidth || 1280;
    const height = video.videoHeight || 720;
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;

    const ctx = canvas.getContext('2d');
    if (!ctx) {
      setCameraError('Unable to capture frame from camera.');
      return;
    }
    ctx.drawImage(video, 0, 0, width, height);

    const blob = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob((b) => resolve(b), 'image/jpeg', 0.9),
    );
    if (!blob) {
      setCameraError('Could not encode captured photograph.');
      return;
    }

    const capturedFile = new File([blob], `camera-capture-${Date.now()}.jpg`, {
      type: 'image/jpeg',
    });

    handleCloseCamera();

    const { validFiles, warnings } = validateUploadSelection(
      [capturedFile],
      draft.attachments,
      true,
    );
    if (warnings.length > 0) {
      setUploadError(warnings[0]);
      return;
    }
    if (validFiles.length > 0) {
      await uploadValidatedFiles(validFiles);
    }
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
      },
      (msg) => setVoiceError(msg),
      () => {
        if (mountedRef.current) setListening(false);
      },
    );
  };

  const handleDetectLocation = async () => {
    setLocationPanelOpen(true);
    setLocLoading(true);
    setLocError(null);
    try {
      const detected = await detectBrowserLocation();
      if (!mountedRef.current) return;
      setPendingDetectedLocation(detected);
    } catch (err) {
      if (!mountedRef.current) return;
      setLocError((err as Error).message);
    } finally {
      if (mountedRef.current) setLocLoading(false);
    }
  };

  const handleStartAdaptiveFlow = async () => {
    if (analyzing) return;
    const trimmedDesc = draft.description.trim();
    if (trimmedDesc.length < 3) {
      setValidationNotice(
        draft.attachments.length > 0
          ? 'Add a brief description in your own words (at least 3 characters) so we can ask the right follow-up questions.'
          : 'Describe what happened in a few words (at least 3 characters) to continue.',
      );
      return;
    }

    setValidationNotice(null);
    setAnalyzing(true);
    setAiError(null);
    setActiveQuestionIndex(0);
    setSkippedIds({});

    try {
      const result = await analyzeProblemApi({
        description: trimmedDesc,
        location: draft.location.trim() || undefined,
        locationConfirmed: Boolean(draft.location.trim()),
        knownAnswers: draft.answers,
        attachmentIds: draft.attachments.map((a) => a.id),
      });
      if (!mountedRef.current) return;
      setAnalysis(result);
      setManualFallbackActive(false);
      setFollowUpStarted(true);
    } catch (err) {
      if (!mountedRef.current) return;
      const apiErr = err as ApiError;
      setAnalysis(null);
      setAiError({
        message: apiErr.message || 'AI follow-up is currently unavailable.',
        manualFallback: apiErr.manualFallbackAvailable ?? true,
      });
      setManualFallbackActive(true);
      setFollowUpStarted(true);
    } finally {
      if (mountedRef.current) setAnalyzing(false);
    }
  };

  const handleFinishToReview = async () => {
    if (draft.description.trim().length < 3) {
      setValidationNotice('Describe what happened before reviewing your report.');
      return;
    }
    if (structuring) return;

    if (draft.analysis) {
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
      } catch {
        // Proceed smoothly to ReportPreview using analysis + user answers if structuring fails
        setStructuredReport(null);
      } finally {
        if (mountedRef.current) setStructuring(false);
      }
    }
    navigate('/report/preview');
  };

  const currentQuestion = activeComponents[activeQuestionIndex] ?? null;
  const totalQuestions = activeComponents.length;
  const answeredBeforeCurrent = activeComponents
    .slice(0, activeQuestionIndex)
    .map((comp, idx) => ({
      comp,
      idx,
      summary: formatAnswerSummary(draft.answers[comp.id]),
      skipped: Boolean(skippedIds[comp.id]),
    }));

  const handleNextQuestion = () => {
    if (!currentQuestion) return;
    const currentAnswer = formatAnswerSummary(draft.answers[currentQuestion.id]);
    if (!currentQuestion.optional && !currentAnswer && !skippedIds[currentQuestion.id]) {
      setValidationNotice('Please answer this question or click Skip to continue.');
      return;
    }
    setValidationNotice(null);
    if (activeQuestionIndex < totalQuestions - 1) {
      setActiveQuestionIndex((i) => i + 1);
    } else {
      void handleFinishToReview();
    }
  };

  const handleSkipQuestion = () => {
    if (!currentQuestion) return;
    setValidationNotice(null);
    setSkippedIds((prev) => ({ ...prev, [currentQuestion.id]: true }));
    if (activeQuestionIndex < totalQuestions - 1) {
      setActiveQuestionIndex((i) => i + 1);
    } else {
      void handleFinishToReview();
    }
  };

  return (
    <div className="min-h-screen flex flex-col bg-background text-on-background">
      <ReporterHeader activeTab="rapid" />

      <main className="flex-1 w-full max-w-[820px] mx-auto px-4 sm:px-6 py-8 sm:py-12 flex flex-col gap-6">
        {/* Hero */}
        <section className="flex flex-col gap-2">
          <p className="inline-flex items-center gap-1.5 self-start px-3 py-1 rounded-full bg-light-blue text-primary text-label-md">
            <span className="material-symbols-outlined text-[15px]" aria-hidden="true">
              bolt
            </span>
            <span>RAPID EVIDENCE-FIRST MODE</span>
          </p>
          <h1 className="font-display text-display-lg-mobile sm:text-headline-lg text-primary-text">
            Start with what happened.
          </h1>
          <p className="text-body-lg text-secondary-text">
            Describe the problem in your own words and optionally attach photos or location. We
            will ask only the follow-up questions needed—no long forms.
          </p>
        </section>

        {/* Conversational Problem Prompt + Evidence Controls */}
        <section className="bg-surface border border-border rounded-xl p-5 sm:p-6 flex flex-col gap-4">
          <div className="flex items-center justify-between gap-2">
            <label
              htmlFor="rapid-description"
              className="font-headline text-title-lg text-primary-text"
            >
              What happened?
            </label>
            <span className="px-2.5 py-1 rounded-full bg-surface-subtle border border-border text-label-sm text-secondary-text">
              {draft.attachments.length === 0
                ? 'Evidence optional'
                : `${draft.attachments.length} file${draft.attachments.length === 1 ? '' : 's'} attached`}
            </span>
          </div>

          <textarea
            id="rapid-description"
            rows={3}
            value={draft.description}
            onChange={(e) => {
              setDescription(e.target.value);
              if (validationNotice) setValidationNotice(null);
            }}
            placeholder="e.g., I saw a road accident near the railway station..."
            className="w-full rounded-lg border border-border bg-background px-4 py-3 text-body-md text-primary-text placeholder:text-muted-text focus:outline-none focus:ring-2 focus:ring-primary"
          />

          {/* Compact Action Bar: Voice, Camera, Upload, Location */}
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handleToggleVoice}
              aria-pressed={listening}
              className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border text-label-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary ${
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
              disabled={uploading || cameraStarting}
              onClick={() => void handleOpenCamera()}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-border bg-surface-subtle text-label-md text-primary-text hover:border-primary/40 disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
            >
              <span className="material-symbols-outlined text-[18px] text-primary" aria-hidden="true">
                photo_camera
              </span>
              <span>Take Photo</span>
            </button>

            <button
              type="button"
              disabled={uploading}
              onClick={() => fileInputRef.current?.click()}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-border bg-surface-subtle text-label-md text-primary-text hover:border-primary/40 disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
            >
              <span className="material-symbols-outlined text-[18px] text-primary" aria-hidden="true">
                add_photo_alternate
              </span>
              <span>Upload Photo or File</span>
            </button>

            <button
              type="button"
              onClick={() => setLocationPanelOpen((v) => !v)}
              aria-expanded={locationPanelOpen}
              className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border text-label-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary ${
                draft.location
                  ? 'border-primary/40 bg-light-blue/40 text-primary'
                  : 'border-border bg-surface-subtle text-primary-text hover:border-primary/40'
              }`}
            >
              <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
                location_on
              </span>
              <span>{draft.location ? 'Location Added' : 'Add Location'}</span>
            </button>
          </div>

          <input
            ref={fileInputRef}
            type="file"
            multiple
            accept="image/jpeg,image/png,image/webp,image/gif,application/pdf,text/plain,text/csv,application/msword,application/vnd.openxmlformats-officedocument.wordprocessingml.document"
            className="hidden"
            onChange={(e) => {
              void handleFilesSelected(e.target.files);
              e.target.value = '';
            }}
          />

          {listening && (
            <div
              role="status"
              aria-live="polite"
              className="flex items-center justify-between gap-3 px-3.5 py-2 rounded-lg bg-light-blue/70 border border-primary/20 text-primary text-label-md"
            >
              <span className="inline-flex items-center gap-2">
                <span className="material-symbols-outlined text-[18px] animate-pulse" aria-hidden="true">
                  graphic_eq
                </span>
                <span>Listening… speak clearly.</span>
              </span>
              <button type="button" onClick={handleToggleVoice} className="underline text-label-sm">
                Stop
              </button>
            </div>
          )}

          {voiceError && <p className="text-body-sm text-warning">{voiceError}</p>}

          {/* Live Camera View */}
          {cameraOpen && (
            <div className="rounded-xl border border-primary/40 bg-black overflow-hidden flex flex-col">
              <div className="relative aspect-video bg-black flex items-center justify-center">
                <video
                  ref={videoRef}
                  autoPlay
                  playsInline
                  muted
                  className="w-full h-full object-contain"
                />
                {cameraStarting && (
                  <p className="absolute text-white text-body-md">Starting camera…</p>
                )}
              </div>
              <div className="bg-surface px-4 py-3 border-t border-border flex items-center justify-between gap-3">
                <button
                  type="button"
                  onClick={handleCloseCamera}
                  className="px-3.5 py-2 rounded-lg border border-border text-label-md text-primary-text hover:bg-surface-subtle focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={cameraStarting || uploading}
                  onClick={() => void handleCapturePhoto()}
                  className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-primary text-on-primary text-label-lg hover:bg-primary/90 disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                >
                  <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
                    camera
                  </span>
                  <span>Capture Photo</span>
                </button>
              </div>
            </div>
          )}

          {cameraError && (
            <div role="alert" className="px-3.5 py-2.5 rounded-lg bg-warning-bg text-on-warning-bg text-body-sm">
              {cameraError}
            </div>
          )}

          {uploading && (
            <div
              role="status"
              aria-live="polite"
              className="px-3.5 py-2.5 rounded-lg bg-light-blue/50 border border-primary/20 text-primary text-body-sm"
            >
              Processing and uploading evidence…
            </div>
          )}

          {uploadError && (
            <div
              role="alert"
              className="flex flex-wrap items-center justify-between gap-3 px-3.5 py-2.5 rounded-lg bg-danger-bg text-on-danger-bg text-body-sm"
            >
              <span>{uploadError}</span>
              {failedFiles.length > 0 && (
                <button
                  type="button"
                  onClick={() => void handleRetryUpload()}
                  className="px-3 py-1 rounded-md bg-surface text-primary-text border border-border text-label-sm hover:bg-surface-subtle"
                >
                  Retry
                </button>
              )}
            </div>
          )}

          {/* Attached Evidence Thumbnails */}
          {draft.attachments.length > 0 && (
            <ul className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
              {draft.attachments.map((att) => (
                <li
                  key={att.id}
                  className="rounded-lg border border-border bg-surface-subtle p-3 flex items-center justify-between gap-3"
                >
                  <button
                    type="button"
                    onClick={() => setPreviewAttachment(att)}
                    className="flex items-center gap-3 min-w-0 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary rounded"
                  >
                    {att.isImage ? (
                      <img
                        src={apiUrl(att.url)}
                        alt={att.originalName}
                        className="w-12 h-12 rounded-md object-cover border border-border shrink-0"
                      />
                    ) : (
                      <span
                        className="w-12 h-12 rounded-md bg-surface border border-border flex items-center justify-center text-primary shrink-0"
                        aria-hidden="true"
                      >
                        <span className="material-symbols-outlined text-[22px]">description</span>
                      </span>
                    )}
                    <div className="min-w-0">
                      <p className="text-label-md text-primary-text truncate">{att.originalName}</p>
                      <p className="text-body-sm text-secondary-text">
                        {(att.sizeBytes / 1024).toFixed(1)} KB · Preview
                      </p>
                    </div>
                  </button>
                  <button
                    type="button"
                    onClick={() => removeAttachment(att.id)}
                    aria-label={`Remove ${att.originalName}`}
                    className="p-1.5 rounded-md text-muted-text hover:text-danger hover:bg-surface focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                  >
                    <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
                      delete
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}

          {/* Optional Inline Location Drawer */}
          {locationPanelOpen && (
            <div className="rounded-lg border border-border bg-surface-subtle p-4 flex flex-col gap-3">
              <div className="flex items-center justify-between gap-2">
                <label htmlFor="rapid-location" className="text-label-md text-primary-text">
                  Incident Location (Optional)
                </label>
                <button
                  type="button"
                  disabled={locLoading}
                  onClick={() => void handleDetectLocation()}
                  className="inline-flex items-center gap-1.5 text-label-sm text-primary hover:underline disabled:opacity-50"
                >
                  <span className="material-symbols-outlined text-[16px]" aria-hidden="true">
                    my_location
                  </span>
                  <span>{locLoading ? 'Detecting…' : 'Use My Current Location'}</span>
                </button>
              </div>
              <input
                id="rapid-location"
                type="text"
                value={draft.location}
                readOnly={Boolean(draft.location) && !editingLocation}
                onChange={(e) => setLocation(e.target.value)}
                placeholder="Enter street address, landmark, or detect GPS"
                className="w-full rounded-lg border border-border bg-background px-3.5 py-2 text-body-md text-primary-text focus:outline-none focus:ring-2 focus:ring-primary"
              />
              {pendingDetectedLocation && (
                <div className="rounded-lg border border-primary/30 bg-light-blue/40 p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                  <p className="text-body-sm text-primary-text">
                    Detected: <strong>{pendingDetectedLocation}</strong>
                  </p>
                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => {
                        setLocation(pendingDetectedLocation);
                        setPendingDetectedLocation(null);
                        setEditingLocation(false);
                      }}
                      className="px-3 py-1 rounded-md bg-primary text-on-primary text-label-sm"
                    >
                      Confirm location
                    </button>
                    <button
                      type="button"
                      onClick={() => setPendingDetectedLocation(null)}
                      className="px-3 py-1 rounded-md border border-border bg-surface text-label-sm text-primary-text"
                    >
                      Reject
                    </button>
                  </div>
                </div>
              )}
              {draft.location && (
                <div className="flex items-center gap-3 text-label-sm">
                  <button
                    type="button"
                    onClick={() => setEditingLocation((v) => !v)}
                    className="text-primary hover:underline"
                  >
                    {editingLocation ? 'Done editing' : 'Edit location'}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setLocation('');
                      setEditingLocation(false);
                    }}
                    className="text-danger hover:underline"
                  >
                    Remove location
                  </button>
                </div>
              )}
              {locError && <p className="text-body-sm text-warning">{locError}</p>}
            </div>
          )}

          <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
            <span className="text-body-sm text-secondary-text">
              {draft.analysis
                ? `Detected: ${draft.analysis.category} (${draft.analysis.urgency})`
                : 'AI will ask only relevant follow-up questions.'}
            </span>
            <button
              type="button"
              disabled={analyzing}
              onClick={() => void handleStartAdaptiveFlow()}
              className="inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-lg bg-primary text-on-primary text-label-lg hover:bg-primary/90 disabled:opacity-60 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
            >
              <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
                auto_awesome
              </span>
              <span>
                {analyzing
                  ? 'Preparing questions…'
                  : followUpStarted
                    ? 'Refresh Follow-Up Questions'
                    : 'Continue'}
              </span>
            </button>
          </div>
        </section>

        {/* Validation / AI Fallback Notices */}
        {validationNotice && (
          <div
            role="alert"
            className="flex items-center gap-2 px-4 py-3 rounded-lg bg-warning-bg text-on-warning-bg text-body-sm"
          >
            <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
              info
            </span>
            <span>{validationNotice}</span>
          </div>
        )}

        {aiError && (
          <div
            role="alert"
            className="rounded-lg border border-warning/40 bg-warning-bg p-3.5 text-on-warning-bg flex flex-col gap-1.5"
          >
            <p className="text-body-sm font-medium">{aiError.message}</p>
            <p className="text-label-sm">
              Continuing with quick adaptive manual questions—your description and evidence are saved.
            </p>
          </div>
        )}

        {/* Grounded AI Observations vs Uncertainties */}
        {draft.analysis && (
          <section className="rounded-xl border border-border bg-surface p-5 flex flex-col gap-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <span className="px-2.5 py-0.5 rounded-full bg-light-blue text-primary text-label-sm">
                  Gemini Active
                </span>
                <span className="text-label-lg text-primary-text">
                  {draft.analysis.category} · {draft.analysis.urgency}
                </span>
              </div>
              <span className="text-label-sm text-secondary-text">
                AI observations (not confirmed facts)
              </span>
            </div>
            <p className="text-body-sm text-primary-text">{draft.analysis.assistantReply}</p>

            {draft.analysis.observedFromImage.length > 0 && (
              <div>
                <p className="text-label-sm text-success">Directly Observed in Evidence</p>
                <ul className="list-disc pl-5 text-body-sm text-primary-text">
                  {draft.analysis.observedFromImage.map((item, i) => (
                    <li key={i}>{item}</li>
                  ))}
                </ul>
              </div>
            )}

            {draft.analysis.visibleHazards.length > 0 && (
              <div>
                <p className="text-label-sm text-warning">Potential Visible Hazards</p>
                <ul className="list-disc pl-5 text-body-sm text-primary-text">
                  {draft.analysis.visibleHazards.map((item, i) => (
                    <li key={i}>{item}</li>
                  ))}
                </ul>
              </div>
            )}

            {draft.analysis.uncertainties.length > 0 && (
              <div>
                <p className="text-label-sm text-secondary-text">
                  Uncertainties (Not Confirmed Facts)
                </p>
                <ul className="list-disc pl-5 text-body-sm text-secondary-text">
                  {draft.analysis.uncertainties.map((item, i) => (
                    <li key={i}>{item}</li>
                  ))}
                </ul>
              </div>
            )}

            {draft.analysis.safetyNotice && (
              <div className="rounded-md bg-warning-bg text-on-warning-bg p-3 text-body-sm">
                <p className="font-semibold">{draft.analysis.safetyNotice.title}</p>
                <p>{draft.analysis.safetyNotice.body}</p>
              </div>
            )}
          </section>
        )}

        {/* Stage 2: One-at-a-Time Adaptive Questions */}
        {followUpStarted && activeComponents.length > 0 && (
          <section className="flex flex-col gap-4" aria-label="Adaptive follow-up questions">
            {/* Previously answered questions (editable) */}
            {answeredBeforeCurrent.length > 0 && (
              <div className="flex flex-col gap-2">
                {answeredBeforeCurrent.map(({ comp, idx, summary, skipped }) => (
                  <div
                    key={comp.id}
                    className="rounded-xl border border-border bg-surface-subtle px-4 py-3 flex items-center justify-between gap-3"
                  >
                    <div className="min-w-0">
                      <p className="text-label-sm text-secondary-text truncate">{comp.question}</p>
                      <p className="text-body-sm text-primary-text font-medium truncate">
                        {summary || (skipped ? 'Skipped' : 'No answer')}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        setValidationNotice(null);
                        setActiveQuestionIndex(idx);
                      }}
                      className="shrink-0 text-label-sm text-primary hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary rounded px-2 py-1"
                    >
                      Edit
                    </button>
                  </div>
                ))}
              </div>
            )}

            {/* Current Active Question */}
            {currentQuestion && (
              <div className="rounded-xl border border-primary/30 bg-surface p-5 sm:p-6 flex flex-col gap-4 shadow-sm">
                <div className="flex items-center justify-between gap-3">
                  <span className="text-label-md text-primary font-mono">
                    Question {activeQuestionIndex + 1} of {totalQuestions}
                  </span>
                  <div className="flex-1 max-w-[180px] h-1.5 rounded-full bg-surface-subtle overflow-hidden">
                    <div
                      className="h-full bg-primary transition-all"
                      style={{
                        width: `${Math.round(((activeQuestionIndex + 1) / totalQuestions) * 100)}%`,
                      }}
                    />
                  </div>
                </div>

                <h2 className="font-headline text-title-lg text-primary-text">
                  {currentQuestion.question}
                </h2>

                <AdaptiveRegistry
                  component={currentQuestion}
                  value={draft.answers[currentQuestion.id]}
                  onChange={(val) => {
                    setValidationNotice(null);
                    setSkippedIds((prev) => ({ ...prev, [currentQuestion.id]: false }));
                    setAnswer(currentQuestion.id, val, currentQuestion.type);
                  }}
                  attachments={draft.attachments}
                  onAttachmentAdded={addAttachment}
                  onAttachmentRemoved={removeAttachment}
                />

                <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-border">
                  <div className="flex items-center gap-2">
                    {activeQuestionIndex > 0 && (
                      <button
                        type="button"
                        onClick={() => {
                          setValidationNotice(null);
                          setActiveQuestionIndex((i) => Math.max(0, i - 1));
                        }}
                        className="px-3.5 py-2 rounded-lg border border-border text-label-md text-primary-text hover:bg-surface-subtle"
                      >
                        Previous
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={handleSkipQuestion}
                      className="px-3.5 py-2 rounded-lg text-label-md text-secondary-text hover:text-primary-text hover:bg-surface-subtle"
                    >
                      Skip
                    </button>
                  </div>

                  <button
                    type="button"
                    disabled={structuring}
                    onClick={handleNextQuestion}
                    className="inline-flex items-center gap-2 px-5 py-2.5 rounded-lg bg-primary text-on-primary text-label-lg hover:bg-primary/90 disabled:opacity-60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                  >
                    <span>
                      {activeQuestionIndex < totalQuestions - 1
                        ? 'Next Question'
                        : structuring
                          ? 'Preparing Review…'
                          : 'Review & Submit Report'}
                    </span>
                    <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
                      arrow_forward
                    </span>
                  </button>
                </div>
              </div>
            )}
          </section>
        )}

        {/* Bottom Navigation */}
        <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-border">
          <Link
            to="/report/conversation"
            className="inline-flex items-center gap-1.5 text-label-md text-secondary-text hover:text-primary-text focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary rounded"
          >
            <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
              forum
            </span>
            <span>Open full conversation view</span>
          </Link>

          {draft.description.trim().length >= 3 && (
            <button
              type="button"
              disabled={structuring}
              onClick={() => void handleFinishToReview()}
              className="inline-flex items-center gap-1.5 text-label-md text-primary hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary rounded"
            >
              <span>Skip remaining questions &amp; review</span>
              <span className="material-symbols-outlined text-[16px]" aria-hidden="true">
                arrow_forward
              </span>
            </button>
          )}
        </div>
      </main>

      <AttachmentPreviewModal
        attachment={previewAttachment}
        onClose={() => setPreviewAttachment(null)}
      />
    </div>
  );
}
