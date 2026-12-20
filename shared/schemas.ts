import { z } from 'zod';

export const IncidentStatusSchema = z.enum([
  'Submitted',
  'Under Review',
  'In Progress',
  'Resolved',
  'Closed',
]);
export type IncidentStatus = z.infer<typeof IncidentStatusSchema>;

export const UrgencyLevelSchema = z.enum(['Low', 'Medium', 'High', 'Critical']);
export type UrgencyLevel = z.infer<typeof UrgencyLevelSchema>;

export const AdaptiveComponentTypeSchema = z.enum([
  'location_confirmation',
  'single_choice_chips',
  'multiple_choice_chips',
  'safety_risk_cards',
  'short_text',
  'multiline_text',
  'datetime',
  'image_upload',
  'attachment_upload',
  'voice_input',
]);
export type AdaptiveComponentType = z.infer<typeof AdaptiveComponentTypeSchema>;

export const AdaptiveCardOptionSchema = z.object({
  id: z.string().min(1),
  label: z.string().min(1),
  description: z.string().optional(),
  value: z.string().optional(),
});
export type AdaptiveCardOption = z.infer<typeof AdaptiveCardOptionSchema>;

export const AdaptiveComponentSchema = z.object({
  id: z.string().min(1),
  type: AdaptiveComponentTypeSchema,
  registryName: z.string().min(1),
  question: z.string().min(1),
  optional: z.boolean().default(false),
  placeholder: z.string().optional(),
  defaultValue: z.union([z.string(), z.array(z.string())]).optional(),
  options: z.array(AdaptiveCardOptionSchema).optional(),
});
export type AdaptiveComponent = z.infer<typeof AdaptiveComponentSchema>;

export const SafetyNoticeSchema = z.object({
  severity: z.enum(['danger', 'info', 'warning']).default('danger'),
  title: z.string().min(1),
  body: z.string().min(1),
});
export type SafetyNotice = z.infer<typeof SafetyNoticeSchema>;

export const AiAnalysisResponseSchema = z.object({
  source: z.literal('gemini'),
  category: z.string().min(1),
  subcategory: z.string().optional(),
  urgency: UrgencyLevelSchema,
  urgencyReason: z.string().optional(),
  assistantReply: z.string().min(1),
  observedFromImage: z.array(z.string()).default([]),
  visibleHazards: z.array(z.string()).default([]),
  evidenceSummary: z.string().default(''),
  uncertainties: z.array(z.string()).default([]),
  safetyNotice: SafetyNoticeSchema.nullable().default(null),
  components: z.array(AdaptiveComponentSchema).min(1).max(6),
  suggestedTitle: z.string().min(1),
  suggestedSummary: z.string().min(1),
  detectedLocation: z.string().optional(),
});
export type AiAnalysisResponse = z.infer<typeof AiAnalysisResponseSchema>;

export const UploadedAttachmentSchema = z.object({
  id: z.string().min(1),
  originalName: z.string().min(1),
  mimeType: z.string().min(1),
  sizeBytes: z.number().nonnegative(),
  url: z.string().min(1),
  isImage: z.boolean(),
});
export type UploadedAttachment = z.infer<typeof UploadedAttachmentSchema>;

export const AiAnalyzeRequestSchema = z.object({
  description: z.string().trim().min(3, 'Please describe the problem in at least a few words.').max(4000),
  location: z.string().trim().max(300).optional(),
  locationConfirmed: z.boolean().optional(),
  knownAnswers: z.record(z.string(), z.union([z.string(), z.array(z.string())])).optional(),
  attachmentIds: z.array(z.string().min(1)).max(10).optional().default([]),
  categoryOverride: z.string().trim().min(1).max(120).optional(),
});

export const AiStructureRequestSchema = z.object({
  description: z.string().trim().min(3).max(4000),
  category: z.string().trim().min(1).max(120),
  urgency: UrgencyLevelSchema.default('Medium'),
  location: z.string().trim().max(300).optional(),
  answers: z.record(z.string(), z.union([z.string(), z.array(z.string())])).default({}),
  attachmentIds: z.array(z.string().min(1)).max(10).optional().default([]),
});

export const AiStructuredReportSchema = z.object({
  source: z.literal('gemini'),
  title: z.string().min(1),
  category: z.string().min(1),
  summary: z.string().min(1),
  observedFacts: z.array(z.string()).default([]),
  userClaims: z.array(z.string()).default([]),
  urgency: UrgencyLevelSchema,
  severityLabel: z.string().min(1),
  location: z.string().optional(),
  occurredAt: z.string().optional(),
});
export type AiStructuredReport = z.infer<typeof AiStructuredReportSchema>;

export const CreateIncidentRequestSchema = z.object({
  title: z.string().trim().min(3, 'Report title is required').max(200),
  category: z.string().trim().min(2, 'Category is required').max(120),
  originalDescription: z.string().trim().min(3, 'Original description is required').max(4000),
  aiSummary: z.string().trim().min(3, 'Summary is required').max(4000),
  location: z.string().trim().max(300).optional().default(''),
  occurredAt: z.string().trim().max(120).optional().default(''),
  urgency: UrgencyLevelSchema.default('Medium'),
  severityLabel: z.string().trim().max(120).optional().default('Medium — Standard Review'),
  additionalDetails: z.string().trim().max(2000).optional().default(''),
  answers: z.record(z.string(), z.union([z.string(), z.array(z.string())])).optional().default({}),
  attachmentIds: z.array(z.string().min(1)).max(10).optional().default([]),
  aiSource: z.enum(['gemini', 'manual']).optional().default('manual'),
});
export type CreateIncidentRequest = z.infer<typeof CreateIncidentRequestSchema>;

export const UpdateIncidentStatusRequestSchema = z.object({
  status: IncidentStatusSchema,
  publicNote: z.string().trim().max(500).optional(),
  actor: z.string().trim().max(80).optional().default('Coordinator'),
});

export const AddInternalNoteRequestSchema = z.object({
  note: z.string().trim().min(1, 'Note cannot be empty').max(2000),
  actor: z.string().trim().max(80).optional().default('Coordinator'),
});

export const SoundEventTypeSchema = z.enum([
  'SUCCESS',
  'NEW_REPORT',
  'STATUS_UPDATE',
  'WARNING',
]);
export type SoundEventType = z.infer<typeof SoundEventTypeSchema>;

export const SoundPreferencesSchema = z.object({
  enabled: z.boolean(),
  volume: z.number().int().min(0).max(100),
  events: z.object({
    SUCCESS: z.boolean(),
    NEW_REPORT: z.boolean(),
    STATUS_UPDATE: z.boolean(),
    WARNING: z.boolean(),
  }),
});
export type SoundPreferences = z.infer<typeof SoundPreferencesSchema>;

export const DEFAULT_SOUND_PREFERENCES: SoundPreferences = {
  enabled: true,
  volume: 40,
  events: {
    SUCCESS: true,
    NEW_REPORT: true,
    STATUS_UPDATE: true,
    WARNING: true,
  },
};

export interface StatusHistoryEntry {
  id: number;
  incidentId: string;
  status: IncidentStatus;
  message: string;
  actor: string;
  createdAt: string;
}

export interface InternalNoteEntry {
  id: number;
  incidentId: string;
  note: string;
  actor: string;
  createdAt: string;
}

export interface IncidentRecord {
  id: string;
  trackingCode: string;
  title: string;
  category: string;
  originalDescription: string;
  aiSummary: string;
  location: string;
  occurredAt: string;
  urgency: UrgencyLevel;
  severityLabel: string;
  additionalDetails: string;
  answers: Record<string, string | string[]>;
  attachments: UploadedAttachment[];
  status: IncidentStatus;
  aiSource: string;
  reporterUserId?: string | null;
  reviewLocked: boolean;
  canDelete: boolean;
  isTestData: boolean;
  createdAt: string;
  updatedAt: string;
  statusHistory?: StatusHistoryEntry[];
  internalNotes?: InternalNoteEntry[];
}
