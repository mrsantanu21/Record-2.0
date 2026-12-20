import { useEffect, useRef, useState } from 'react';
import type { AdaptiveComponent, UploadedAttachment } from '../../../shared/schemas';
import { uploadFileApi } from '../lib/api';
import { validateUploadSelection } from '../lib/uploadValidation';
import { createVoiceCapture, detectBrowserLocation } from '../lib/voiceAndGeo';

export function AdaptiveRegistry({
  component,
  value,
  onChange,
  attachments,
  onAttachmentAdded,
  onAttachmentRemoved,
}: {
  component: AdaptiveComponent;
  value: string | string[] | undefined;
  onChange: (val: string | string[]) => void;
  attachments: UploadedAttachment[];
  onAttachmentAdded: (att: UploadedAttachment) => void;
  onAttachmentRemoved: (id: string) => void;
}) {
  const [locLoading, setLocLoading] = useState(false);
  const [locError, setLocError] = useState<string | null>(null);
  const [uploadBusy, setUploadBusy] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [listening, setListening] = useState(false);
  const [voiceError, setVoiceError] = useState<string | null>(null);
  const voiceRef = useRef<ReturnType<typeof createVoiceCapture> | null>(null);

  useEffect(() => {
    voiceRef.current = createVoiceCapture();
    return () => {
      voiceRef.current?.stop();
    };
  }, []);

  const strValue = typeof value === 'string' ? value : '';
  const arrValue = Array.isArray(value) ? value : [];

  const handleDetectLocation = async () => {
    setLocLoading(true);
    setLocError(null);
    try {
      const detected = await detectBrowserLocation();
      onChange(detected);
    } catch (err) {
      setLocError((err as Error).message);
    } finally {
      setLocLoading(false);
    }
  };

  const handleFilesSelected = async (files: FileList | null, imagesOnly: boolean) => {
    if (!files || files.length === 0) return;
    setUploadError(null);
    const { validFiles, warnings } = validateUploadSelection(files, attachments, imagesOnly);
    if (warnings.length > 0) {
      setUploadError(warnings[0]);
    }
    if (validFiles.length === 0) return;

    setUploadBusy(true);
    try {
      for (const file of validFiles) {
        const uploaded = await uploadFileApi(file);
        onAttachmentAdded(uploaded);
      }
    } catch (err) {
      setUploadError((err as Error).message || 'Upload failed.');
    } finally {
      setUploadBusy(false);
    }
  };

  const toggleVoice = () => {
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
        const next = strValue ? `${strValue} ${transcript}` : transcript;
        onChange(next);
      },
      (msg) => setVoiceError(msg),
      () => setListening(false),
    );
  };

  return (
    <div className="bg-surface border border-border rounded-lg p-5 flex flex-col gap-3">
      <div className="flex items-start justify-between gap-2">
        <label
          htmlFor={`adaptive-${component.id}`}
          className="text-title-md text-primary-text"
        >
          {component.question}
        </label>
        {component.optional && (
          <span className="text-label-sm text-muted-text shrink-0 pt-0.5">Optional</span>
        )}
      </div>

      {component.type === 'location_confirmation' && (
        <div className="flex flex-col gap-2">
          <div className="flex flex-col sm:flex-row gap-2">
            <input
              id={`adaptive-${component.id}`}
              type="text"
              value={strValue}
              onChange={(e) => onChange(e.target.value)}
              placeholder={component.placeholder || 'Street, landmark, building, or coordinates'}
              className="flex-1 rounded-md border border-border bg-background px-3 py-2 text-body-md text-primary-text focus:outline-none focus:ring-2 focus:ring-primary"
            />
            <button
              type="button"
              onClick={handleDetectLocation}
              disabled={locLoading}
              className="inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-md border border-border bg-surface-subtle text-label-md text-primary-text hover:bg-border/40 disabled:opacity-60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
            >
              <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
                my_location
              </span>
              <span>{locLoading ? 'Detecting...' : 'Use GPS'}</span>
            </button>
          </div>
          {locError && <p className="text-body-sm text-warning">{locError}</p>}
        </div>
      )}

      {component.type === 'single_choice_chips' && (
        <div role="radiogroup" aria-label={component.question} className="flex flex-wrap gap-2">
          {(component.options ?? []).map((opt) => {
            const selected = strValue === opt.label || strValue === opt.id;
            return (
              <button
                key={opt.id}
                type="button"
                role="radio"
                aria-checked={selected}
                onClick={() => onChange(opt.label)}
                className={`px-3.5 py-2 rounded-full border text-label-md transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary ${
                  selected
                    ? 'bg-primary text-on-primary border-primary'
                    : 'bg-surface-subtle text-primary-text border-border hover:border-primary/50'
                }`}
              >
                {opt.label}
              </button>
            );
          })}
        </div>
      )}

      {component.type === 'multiple_choice_chips' && (
        <div role="group" aria-label={component.question} className="flex flex-wrap gap-2">
          {(component.options ?? []).map((opt) => {
            const selected = arrValue.includes(opt.label);
            const toggle = () => {
              const next = selected
                ? arrValue.filter((v) => v !== opt.label)
                : [...arrValue, opt.label];
              onChange(next);
            };
            return (
              <button
                key={opt.id}
                type="button"
                aria-pressed={selected}
                onClick={toggle}
                className={`px-3.5 py-2 rounded-full border text-label-md transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary ${
                  selected
                    ? 'bg-primary text-on-primary border-primary'
                    : 'bg-surface-subtle text-primary-text border-border hover:border-primary/50'
                }`}
              >
                {opt.label}
              </button>
            );
          })}
        </div>
      )}

      {component.type === 'safety_risk_cards' && (
        <div
          role="radiogroup"
          aria-label={component.question}
          className="grid grid-cols-1 sm:grid-cols-2 gap-3"
        >
          {(component.options ?? []).map((opt) => {
            const selected = strValue === opt.label;
            return (
              <button
                key={opt.id}
                type="button"
                role="radio"
                aria-checked={selected}
                onClick={() => onChange(opt.label)}
                className={`text-left p-4 rounded-lg border transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary ${
                  selected
                    ? 'border-primary bg-light-blue/50'
                    : 'border-border bg-surface-subtle hover:border-primary/40'
                }`}
              >
                <p className="text-label-lg text-primary-text">{opt.label}</p>
                {opt.description && (
                  <p className="text-body-sm text-secondary-text mt-1">{opt.description}</p>
                )}
              </button>
            );
          })}
        </div>
      )}

      {component.type === 'short_text' && (
        <input
          id={`adaptive-${component.id}`}
          type="text"
          value={strValue}
          onChange={(e) => onChange(e.target.value)}
          placeholder={component.placeholder || 'Enter a short response...'}
          className="w-full rounded-md border border-border bg-background px-3 py-2 text-body-md text-primary-text focus:outline-none focus:ring-2 focus:ring-primary"
        />
      )}

      {component.type === 'multiline_text' && (
        <textarea
          id={`adaptive-${component.id}`}
          rows={3}
          value={strValue}
          onChange={(e) => onChange(e.target.value)}
          placeholder={component.placeholder || 'Provide any additional details...'}
          className="w-full rounded-md border border-border bg-background px-3 py-2 text-body-md text-primary-text focus:outline-none focus:ring-2 focus:ring-primary"
        />
      )}

      {component.type === 'datetime' && (
        <input
          id={`adaptive-${component.id}`}
          type="datetime-local"
          value={strValue}
          onChange={(e) => onChange(e.target.value)}
          className="w-full sm:w-auto rounded-md border border-border bg-background px-3 py-2 text-body-md text-primary-text focus:outline-none focus:ring-2 focus:ring-primary"
        />
      )}

      {component.type === 'voice_input' && (
        <div className="flex flex-col gap-2">
          <div className="flex flex-col sm:flex-row gap-2">
            <input
              id={`adaptive-${component.id}`}
              type="text"
              value={strValue}
              onChange={(e) => onChange(e.target.value)}
              placeholder={component.placeholder || 'Speak or type your response...'}
              className="flex-1 rounded-md border border-border bg-background px-3 py-2 text-body-md text-primary-text focus:outline-none focus:ring-2 focus:ring-primary"
            />
            <button
              type="button"
              onClick={toggleVoice}
              className={`inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-md border text-label-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary ${
                listening
                  ? 'bg-danger text-on-danger border-danger'
                  : 'bg-surface-subtle text-primary-text border-border hover:bg-border/40'
              }`}
            >
              <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
                {listening ? 'stop' : 'mic'}
              </span>
              <span>{listening ? 'Stop' : 'Speak'}</span>
            </button>
          </div>
          {voiceError && <p className="text-body-sm text-warning">{voiceError}</p>}
        </div>
      )}

      {(component.type === 'image_upload' || component.type === 'attachment_upload') && (
        <div className="flex flex-col gap-2">
          <input
            id={`adaptive-${component.id}`}
            type="file"
            multiple
            accept={
              component.type === 'image_upload'
                ? 'image/jpeg,image/png,image/webp,image/gif'
                : 'image/jpeg,image/png,image/webp,image/gif,application/pdf,text/plain,text/csv,application/msword,application/vnd.openxmlformats-officedocument.wordprocessingml.document'
            }
            disabled={uploadBusy}
            onChange={(e) => {
              void handleFilesSelected(e.target.files, component.type === 'image_upload');
              e.target.value = '';
            }}
            className="text-body-sm text-secondary-text file:mr-3 file:py-1.5 file:px-3 file:rounded-md file:border file:border-border file:bg-surface-subtle file:text-label-md file:text-primary-text"
          />
          {uploadBusy && <p className="text-body-sm text-secondary-text">Uploading...</p>}
          {uploadError && <p className="text-body-sm text-danger">{uploadError}</p>}
          {attachments.length > 0 && (
            <ul className="flex flex-wrap gap-2 mt-1">
              {attachments.map((att) => (
                <li
                  key={att.id}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-surface-subtle border border-border text-body-sm text-primary-text"
                >
                  <span className="truncate max-w-[180px]">{att.originalName}</span>
                  <button
                    type="button"
                    onClick={() => onAttachmentRemoved(att.id)}
                    aria-label={`Remove ${att.originalName}`}
                    className="text-muted-text hover:text-danger"
                  >
                    <span className="material-symbols-outlined text-[15px]" aria-hidden="true">
                      close
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}
