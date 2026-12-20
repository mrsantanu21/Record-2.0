import React, { createContext, useContext, useEffect, useState } from 'react';
import type {
  AdaptiveComponentType,
  AiAnalysisResponse,
  AiStructuredReport,
  IncidentRecord,
  UploadedAttachment,
} from '../../../shared/schemas';
import {
  applyAnalysisToDraft,
  applyAnswerToDraft,
  type ReportDraftState,
} from '../../../shared/reportDraft';

export type { ReportDraftState };

const DEFAULT_DRAFT: ReportDraftState = {
  description: '',
  location: '',
  attachments: [],
  analysis: null,
  answers: {},
  structuredReport: null,
  additionalDetails: '',
  submittedIncident: null,
};

const DRAFT_STORAGE_KEY = 'record_active_draft_v1';
const MY_REPORTS_STORAGE_KEY = 'record_my_report_codes_v1';

interface ReportContextValue {
  draft: ReportDraftState;
  setDescription: (description: string) => void;
  setLocation: (location: string) => void;
  addAttachment: (att: UploadedAttachment) => void;
  removeAttachment: (id: string) => void;
  setAnalysis: (analysis: AiAnalysisResponse | null) => void;
  setAnswer: (
    componentId: string,
    value: string | string[],
    componentType?: AdaptiveComponentType,
  ) => void;
  clearAnswers: () => void;
  setStructuredReport: (report: AiStructuredReport | null) => void;
  setAdditionalDetails: (details: string) => void;
  setSubmittedIncident: (incident: IncidentRecord | null) => void;
  resetDraft: () => void;
  myReportCodes: string[];
  rememberSubmittedCode: (code: string) => void;
  forgetSubmittedCode: (code: string) => void;
  flashNotice: string | null;
  setFlashNotice: (message: string | null) => void;
}

const ReportContext = createContext<ReportContextValue | null>(null);

export function ReportProvider({ children }: { children: React.ReactNode }) {
  const [draft, setDraft] = useState<ReportDraftState>(() => {
    try {
      const saved = sessionStorage.getItem(DRAFT_STORAGE_KEY);
      if (saved) {
        return { ...DEFAULT_DRAFT, ...JSON.parse(saved) };
      }
    } catch {
      // ignore storage errors
    }
    return DEFAULT_DRAFT;
  });

  const [myReportCodes, setMyReportCodes] = useState<string[]>(() => {
    try {
      const saved = localStorage.getItem(MY_REPORTS_STORAGE_KEY);
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed)) {
          return parsed.filter((c): c is string => typeof c === 'string' && c.trim().length > 0);
        }
      }
    } catch {
      // ignore storage errors
    }
    return [];
  });

  const [flashNotice, setFlashNotice] = useState<string | null>(null);

  useEffect(() => {
    try {
      sessionStorage.setItem(DRAFT_STORAGE_KEY, JSON.stringify(draft));
    } catch {
      // ignore storage errors
    }
  }, [draft]);

  const setDescription = (description: string) =>
    setDraft((prev) => ({ ...prev, description }));

  const setLocation = (location: string) =>
    setDraft((prev) => ({ ...prev, location }));

  const addAttachment = (att: UploadedAttachment) =>
    setDraft((prev) => ({
      ...prev,
      attachments: [...prev.attachments.filter((a) => a.id !== att.id), att],
    }));

  const removeAttachment = (id: string) =>
    setDraft((prev) => ({
      ...prev,
      attachments: prev.attachments.filter((a) => a.id !== id),
    }));

  const setAnalysis = (analysis: AiAnalysisResponse | null) =>
    setDraft((prev) => applyAnalysisToDraft(prev, analysis));

  const setAnswer = (
    componentId: string,
    value: string | string[],
    componentType?: AdaptiveComponentType,
  ) => setDraft((prev) => applyAnswerToDraft(prev, componentId, value, componentType));

  const clearAnswers = () =>
    setDraft((prev) => ({ ...prev, answers: {} }));

  const setStructuredReport = (structuredReport: AiStructuredReport | null) =>
    setDraft((prev) => ({ ...prev, structuredReport }));

  const setAdditionalDetails = (additionalDetails: string) =>
    setDraft((prev) => ({ ...prev, additionalDetails }));

  const setSubmittedIncident = (submittedIncident: IncidentRecord | null) =>
    setDraft((prev) => ({ ...prev, submittedIncident }));

  const resetDraft = () => setDraft(DEFAULT_DRAFT);

  const rememberSubmittedCode = (code: string) => {
    const normalized = code.trim().toUpperCase();
    if (!normalized) return;
    setMyReportCodes((prev) => {
      const next = [normalized, ...prev.filter((c) => c !== normalized)].slice(0, 50);
      try {
        localStorage.setItem(MY_REPORTS_STORAGE_KEY, JSON.stringify(next));
      } catch {
        // ignore
      }
      return next;
    });
  };

  const forgetSubmittedCode = (code: string) => {
    const normalized = code.trim().toUpperCase();
    setMyReportCodes((prev) => {
      const next = prev.filter((c) => c.toUpperCase() !== normalized);
      try {
        localStorage.setItem(MY_REPORTS_STORAGE_KEY, JSON.stringify(next));
      } catch {
        // ignore
      }
      return next;
    });
  };

  return (
    <ReportContext.Provider
      value={{
        draft,
        setDescription,
        setLocation,
        addAttachment,
        removeAttachment,
        setAnalysis,
        setAnswer,
        clearAnswers,
        setStructuredReport,
        setAdditionalDetails,
        setSubmittedIncident,
        resetDraft,
        myReportCodes,
        rememberSubmittedCode,
        forgetSubmittedCode,
        flashNotice,
        setFlashNotice,
      }}
    >
      {children}
    </ReportContext.Provider>
  );
}

export function useReportDraft(): ReportContextValue {
  const ctx = useContext(ReportContext);
  if (!ctx) {
    throw new Error('useReportDraft must be used within a ReportProvider');
  }
  return ctx;
}
