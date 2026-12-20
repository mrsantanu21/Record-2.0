import type {
  AiAnalysisResponse,
  AiStructuredReport,
  UrgencyLevel,
} from '../../shared/schemas.js';
import type { StoredAttachmentRow } from './db.js';
import { GeminiServiceError } from './services/geminiErrors.js';
import { defaultGeminiService } from './services/geminiService.js';

export { GeminiServiceError as AiServiceError, GeminiServiceError };

export async function analyzeProblem(input: {
  description: string;
  location?: string;
  locationConfirmed?: boolean;
  knownAnswers?: Record<string, string | string[]>;
  attachments?: StoredAttachmentRow[];
  uploadsDir: string;
  categoryOverride?: string;
}): Promise<AiAnalysisResponse> {
  return defaultGeminiService.analyzeIncident(input);
}

export async function structureReport(input: {
  description: string;
  category: string;
  urgency: UrgencyLevel;
  location?: string;
  answers: Record<string, string | string[]>;
  attachments?: StoredAttachmentRow[];
  uploadsDir: string;
}): Promise<AiStructuredReport> {
  return defaultGeminiService.structureIncidentReport(input);
}
