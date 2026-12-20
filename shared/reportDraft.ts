import type {
  AdaptiveComponentType,
  AiAnalysisResponse,
  AiStructuredReport,
  IncidentRecord,
  UploadedAttachment,
} from './schemas.js';

export interface ReportDraftState {
  description: string;
  location: string;
  attachments: UploadedAttachment[];
  analysis: AiAnalysisResponse | null;
  answers: Record<string, string | string[]>;
  structuredReport: AiStructuredReport | null;
  additionalDetails: string;
  submittedIncident: IncidentRecord | null;
}

export function applyAnalysisToDraft(
  prev: ReportDraftState,
  analysis: AiAnalysisResponse | null,
): ReportDraftState {
  if (!analysis) {
    return { ...prev, analysis: null };
  }

  const detected = analysis.detectedLocation?.trim() || '';
  const nextLocation = prev.location.trim() ? prev.location : detected;
  const nextAnswers = { ...prev.answers };

  if (nextLocation) {
    for (const comp of analysis.components) {
      if (comp.type === 'location_confirmation') {
        const existing = nextAnswers[comp.id];
        if (typeof existing !== 'string' || !existing.trim()) {
          nextAnswers[comp.id] = nextLocation;
        }
      }
    }
  }

  return {
    ...prev,
    analysis,
    location: nextLocation,
    answers: nextAnswers,
  };
}

export function applyAnswerToDraft(
  prev: ReportDraftState,
  componentId: string,
  value: string | string[],
  componentType?: AdaptiveComponentType,
): ReportDraftState {
  const resolvedType =
    componentType ?? prev.analysis?.components.find((c) => c.id === componentId)?.type;
  const isLocationField =
    resolvedType === 'location_confirmation' || componentId === 'location';

  const nextAnswers = { ...prev.answers, [componentId]: value };
  let nextLocation = prev.location;

  if (isLocationField && typeof value === 'string') {
    const trimmed = value.trim();
    if (trimmed.length > 0) {
      nextLocation = trimmed;
    }
  }

  return {
    ...prev,
    location: nextLocation,
    answers: nextAnswers,
  };
}
