import { useEffect, useState } from 'react';
import type { UploadedAttachment } from '../../../shared/schemas';
import { fetchProtectedAttachmentBlobUrl } from '../lib/api';
import { LoadingState } from './LoadingState';

export function AttachmentPreviewModal({
  attachment,
  coordinatorCode,
  onClose,
}: {
  attachment: UploadedAttachment | null;
  coordinatorCode?: string;
  onClose: () => void;
}) {
  const [blobUrl, setBlobUrl] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!attachment) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [attachment, onClose]);

  useEffect(() => {
    if (!attachment) {
      setBlobUrl(null);
      setError(null);
      return;
    }

    let cancelled = false;
    let createdUrl: string | null = null;
    setLoading(true);
    setError(null);
    setBlobUrl(null);

    fetchProtectedAttachmentBlobUrl(attachment.url, coordinatorCode)
      .then((res) => {
        if (cancelled) {
          URL.revokeObjectURL(res.blobUrl);
          return;
        }
        createdUrl = res.blobUrl;
        setBlobUrl(res.blobUrl);
      })
      .catch((err) => {
        if (!cancelled) {
          setError((err as Error).message || 'Unable to load attachment.');
        }
      })
      .finally(() => {
        if (!cancelled) {
          setLoading(false);
        }
      });

    return () => {
      cancelled = true;
      if (createdUrl) {
        URL.revokeObjectURL(createdUrl);
      }
    };
  }, [attachment, coordinatorCode]);

  if (!attachment) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="attachment-preview-title"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4"
      onClick={onClose}
    >
      <div
        className="bg-surface border border-border rounded-lg max-w-3xl w-full max-h-[90vh] flex flex-col overflow-hidden shadow-xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-4 py-3 border-b border-border flex items-center justify-between gap-3">
          <div className="min-w-0">
            <h2
              id="attachment-preview-title"
              className="text-title-md text-primary-text truncate"
            >
              {attachment.originalName}
            </h2>
            <p className="text-body-sm text-secondary-text">
              {attachment.mimeType} · {(attachment.sizeBytes / 1024).toFixed(1)} KB
            </p>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            {blobUrl && (
              <a
                href={blobUrl}
                download={attachment.originalName}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md border border-border text-label-md text-primary-text hover:bg-surface-subtle focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
              >
                <span className="material-symbols-outlined text-[16px]" aria-hidden="true">
                  download
                </span>
                <span>Download</span>
              </a>
            )}
            <button
              type="button"
              onClick={onClose}
              aria-label="Close attachment preview"
              className="p-1.5 rounded-md text-secondary-text hover:text-primary-text hover:bg-surface-subtle focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
            >
              <span className="material-symbols-outlined text-[20px]" aria-hidden="true">
                close
              </span>
            </button>
          </div>
        </div>

        <div className="flex-1 overflow-auto p-4 bg-surface-subtle flex items-center justify-center min-h-[260px]">
          {loading && <LoadingState label="Loading attachment..." />}
          {!loading && error && (
            <p className="text-body-md text-danger text-center">{error}</p>
          )}
          {!loading && !error && blobUrl && attachment.isImage && (
            <img
              src={blobUrl}
              alt={attachment.originalName}
              className="max-w-full max-h-[70vh] object-contain rounded-md"
            />
          )}
          {!loading && !error && blobUrl && !attachment.isImage && (
            <div className="text-center flex flex-col items-center gap-3 py-6">
              <span className="material-symbols-outlined text-[40px] text-secondary-text" aria-hidden="true">
                description
              </span>
              <p className="text-body-md text-primary-text">
                Document ready for download: {attachment.originalName}
              </p>
              <a
                href={blobUrl}
                download={attachment.originalName}
                className="inline-flex items-center gap-2 px-4 py-2 rounded-md bg-primary text-on-primary text-label-lg hover:bg-primary/90"
              >
                <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
                  download
                </span>
                <span>Download File</span>
              </a>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
