import type { UploadedAttachment } from '../../../shared/schemas';

export const MAX_ATTACHMENTS_PER_REPORT = 10;
export const MAX_ATTACHMENT_SIZE_BYTES = 5 * 1024 * 1024;

const IMAGE_MIME_TYPES = new Set([
  'image/jpeg',
  'image/png',
  'image/webp',
  'image/gif',
]);

const DOC_MIME_TYPES = new Set([
  'application/pdf',
  'text/plain',
  'text/csv',
  'application/msword',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
]);

export interface UploadValidationResult {
  validFiles: File[];
  warnings: string[];
}

export function validateUploadSelection(
  files: FileList | File[],
  existing: UploadedAttachment[],
  imagesOnly = false,
): UploadValidationResult {
  const list = Array.from(files);
  const validFiles: File[] = [];
  const warnings: string[] = [];

  let remainingSlots = Math.max(0, MAX_ATTACHMENTS_PER_REPORT - existing.length);

  for (const file of list) {
    if (remainingSlots <= 0) {
      warnings.push(`Maximum of ${MAX_ATTACHMENTS_PER_REPORT} attachments per report reached.`);
      break;
    }

    if (file.size <= 0) {
      warnings.push(`"${file.name}" is empty and cannot be uploaded.`);
      continue;
    }

    if (file.size > MAX_ATTACHMENT_SIZE_BYTES) {
      warnings.push(`"${file.name}" exceeds the 5 MB maximum size.`);
      continue;
    }

    const isAllowedImage = IMAGE_MIME_TYPES.has(file.type);
    const isAllowedDoc = !imagesOnly && DOC_MIME_TYPES.has(file.type);
    if (!isAllowedImage && !isAllowedDoc) {
      warnings.push(
        imagesOnly
          ? `"${file.name}" is not a supported image (JPG, PNG, WEBP, GIF).`
          : `"${file.name}" is not a supported file format.`,
      );
      continue;
    }

    const isDuplicate =
      existing.some((att) => att.originalName === file.name && att.sizeBytes === file.size) ||
      validFiles.some((f) => f.name === file.name && f.size === file.size);

    if (isDuplicate) {
      warnings.push(`"${file.name}" is already attached.`);
      continue;
    }

    validFiles.push(file);
    remainingSlots -= 1;
  }

  return { validFiles, warnings };
}
