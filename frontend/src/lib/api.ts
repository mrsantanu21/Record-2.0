/// <reference types="vite/client" />
import {
  AiAnalysisResponseSchema,
  AiStructuredReportSchema,
  SoundPreferencesSchema,
  type AiAnalysisResponse,
  type AiStructuredReport,
  type CreateIncidentRequest,
  type IncidentRecord,
  type IncidentStatus,
  type SoundPreferences,
  type UploadedAttachment,
  type UrgencyLevel,
} from '../../../shared/schemas';

export const API_BASE_URL = (import.meta.env.VITE_API_BASE_URL ?? '').trim().replace(/\/+$/, '');

export function apiUrl(path: string): string {
  if (!API_BASE_URL) return path;
  if (/^https?:\/\//i.test(path)) return path;
  return `${API_BASE_URL}${path.startsWith('/') ? path : `/${path}`}`;
}

export class ApiError extends Error {
  status: number;
  code?: string;
  manualFallbackAvailable?: boolean;
  retryAfterSeconds?: number;

  constructor(
    message: string,
    status: number,
    code?: string,
    manualFallbackAvailable?: boolean,
    retryAfterSeconds?: number,
  ) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
    this.manualFallbackAvailable = manualFallbackAvailable;
    this.retryAfterSeconds = retryAfterSeconds;
  }
}

function parseRetryAfterSeconds(res: Response, data: Record<string, unknown>): number | undefined {
  if (typeof data?.retryAfterSeconds === 'number' && Number.isFinite(data.retryAfterSeconds)) {
    return Math.max(1, Math.ceil(data.retryAfterSeconds));
  }
  const header = res.headers.get('retry-after');
  if (header) {
    const num = Number(header.trim());
    if (Number.isFinite(num) && num > 0) {
      return Math.ceil(num);
    }
  }
  return undefined;
}

async function handleJson<T>(res: Response): Promise<T> {
  const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  if (!res.ok) {
    const retryAfterSeconds =
      res.status === 429 ? parseRetryAfterSeconds(res, data) : undefined;
    const baseMessage =
      typeof data?.error === 'string' ? data.error : `Request failed (${res.status})`;
    const message =
      res.status === 429 && retryAfterSeconds
        ? `${baseMessage} Try again in ${retryAfterSeconds}s.`
        : baseMessage;
    throw new ApiError(
      message,
      res.status,
      typeof data?.code === 'string' ? data.code : undefined,
      Boolean(data?.manualFallbackAvailable),
      retryAfterSeconds,
    );
  }
  return data as T;
}

export async function getHealth(): Promise<{
  ok: boolean;
  service: string;
  geminiConfigured: boolean;
  geminiCircuitState: string;
  coordinatorAuthConfigured: boolean;
  timestamp: string;
}> {
  const res = await fetch(apiUrl('/api/health'));
  return handleJson(res);
}

export async function reverseGeocodeApi(
  lat: number,
  lon: number,
): Promise<{
  formattedAddress: string | null;
  locality: string | null;
  district: string | null;
  state: string | null;
  postalCode: string | null;
  fallback: boolean;
}> {
  try {
    const res = await fetch(
      apiUrl(`/api/location/reverse?lat=${encodeURIComponent(lat)}&lon=${encodeURIComponent(lon)}`),
    );
    if (!res.ok) {
      return {
        formattedAddress: null,
        locality: null,
        district: null,
        state: null,
        postalCode: null,
        fallback: true,
      };
    }
    return handleJson(res);
  } catch {
    return {
      formattedAddress: null,
      locality: null,
      district: null,
      state: null,
      postalCode: null,
      fallback: true,
    };
  }
}

export async function analyzeProblemApi(payload: {
  description: string;
  location?: string;
  locationConfirmed?: boolean;
  knownAnswers?: Record<string, string | string[]>;
  attachmentIds?: string[];
  categoryOverride?: string;
}): Promise<AiAnalysisResponse> {
  const res = await fetch(apiUrl('/api/ai/analyze'), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  const json = await handleJson<unknown>(res);
  return AiAnalysisResponseSchema.parse(json);
}

export async function structureReportApi(payload: {
  description: string;
  category: string;
  urgency: UrgencyLevel;
  location?: string;
  answers: Record<string, string | string[]>;
  attachmentIds?: string[];
}): Promise<AiStructuredReport> {
  const res = await fetch(apiUrl('/api/ai/structure'), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  const json = await handleJson<unknown>(res);
  return AiStructuredReportSchema.parse(json);
}

export async function uploadFileApi(file: File): Promise<UploadedAttachment> {
  const form = new FormData();
  form.append('file', file);
  const res = await fetch(apiUrl('/api/uploads'), {
    method: 'POST',
    body: form,
  });
  return handleJson<UploadedAttachment>(res);
}

/**
 * Fetches an authorized attachment as a Blob URL so coordinator credentials
 * can be sent via X-Coordinator-Code header without leaking secrets in query strings.
 * Callers must invoke URL.revokeObjectURL(blobUrl) when finished.
 */
export async function fetchProtectedAttachmentBlobUrl(
  attachmentUrl: string,
  coordinatorCode?: string,
): Promise<{ blobUrl: string; mimeType: string }> {
  const headers: Record<string, string> = {};
  if (coordinatorCode) {
    headers['X-Coordinator-Code'] = coordinatorCode;
  }
  const res = await fetch(apiUrl(attachmentUrl), { headers });
  if (!res.ok) {
    const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
    throw new ApiError(
      typeof data?.error === 'string' ? data.error : `Unable to load attachment (${res.status})`,
      res.status,
      typeof data?.code === 'string' ? data.code : undefined,
    );
  }
  const blob = await res.blob();
  const blobUrl = URL.createObjectURL(blob);
  return { blobUrl, mimeType: blob.type || res.headers.get('content-type') || '' };
}

export async function createIncidentApi(
  payload: CreateIncidentRequest,
  accessToken?: string,
): Promise<IncidentRecord> {
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (accessToken) {
    headers.Authorization = `Bearer ${accessToken}`;
  }
  const res = await fetch(apiUrl('/api/incidents'), {
    method: 'POST',
    headers,
    body: JSON.stringify(payload),
  });
  return handleJson<IncidentRecord>(res);
}

export async function verifyCoordinatorCodeApi(code: string): Promise<boolean> {
  const res = await fetch(apiUrl('/api/coordinator/verify'), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ code }),
  });
  await handleJson<{ ok: boolean }>(res);
  return true;
}

export async function listIncidentsApi(params?: {
  status?: string;
  q?: string;
  codes?: string[];
  coordinatorCode?: string;
  accessToken?: string;
}): Promise<IncidentRecord[]> {
  const sp = new URLSearchParams();
  if (params?.status && params.status !== 'all') sp.set('status', params.status);
  if (params?.q?.trim()) sp.set('q', params.q.trim());
  if (params?.coordinatorCode) {
    sp.set('scope', 'coordinator');
  } else if (params?.accessToken) {
    sp.set('scope', 'mine');
  } else if (params?.codes && params.codes.length > 0) {
    sp.set('codes', params.codes.join(','));
  }

  const headers: Record<string, string> = {};
  if (params?.coordinatorCode) {
    headers['X-Coordinator-Code'] = params.coordinatorCode;
  } else if (params?.accessToken) {
    headers.Authorization = `Bearer ${params.accessToken}`;
  }

  const qs = sp.toString();
  const res = await fetch(apiUrl(`/api/incidents${qs ? `?${qs}` : ''}`), { headers });
  const data = await handleJson<{ incidents: IncidentRecord[] }>(res);
  return data.incidents;
}

export async function getIncidentApi(
  idOrCode: string,
  coordinatorCode?: string,
): Promise<IncidentRecord> {
  const qs = coordinatorCode ? '?scope=coordinator' : '';
  const headers: Record<string, string> = {};
  if (coordinatorCode) {
    headers['X-Coordinator-Code'] = coordinatorCode;
  }
  const res = await fetch(apiUrl(`/api/incidents/${encodeURIComponent(idOrCode)}${qs}`), { headers });
  return handleJson<IncidentRecord>(res);
}

export async function updateIncidentStatusApi(
  id: string,
  payload: { status: IncidentStatus; publicNote?: string; actor?: string },
  coordinatorCode: string,
): Promise<IncidentRecord> {
  const res = await fetch(apiUrl(`/api/incidents/${encodeURIComponent(id)}/status`), {
    method: 'PATCH',
    headers: {
      'Content-Type': 'application/json',
      'X-Coordinator-Code': coordinatorCode,
    },
    body: JSON.stringify(payload),
  });
  return handleJson<IncidentRecord>(res);
}

export async function addInternalNoteApi(
  id: string,
  payload: { note: string; actor?: string },
  coordinatorCode: string,
): Promise<IncidentRecord> {
  const res = await fetch(apiUrl(`/api/incidents/${encodeURIComponent(id)}/notes`), {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-Coordinator-Code': coordinatorCode,
    },
    body: JSON.stringify(payload),
  });
  return handleJson<IncidentRecord>(res);
}

export async function deleteIncidentApi(
  idOrCode: string,
  trackingCode: string,
  accessToken?: string,
): Promise<{
  ok: boolean;
  deletedId: string;
  trackingCode: string;
  message: string;
  fileCleanupWarnings?: string[];
}> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    'X-Tracking-Code': trackingCode,
  };
  if (accessToken) {
    headers.Authorization = `Bearer ${accessToken}`;
  }
  const res = await fetch(apiUrl(`/api/incidents/${encodeURIComponent(idOrCode)}`), {
    method: 'DELETE',
    headers,
    body: JSON.stringify({ trackingCode }),
  });
  return handleJson(res);
}

export async function deleteIncidentAsCoordinatorApi(
  idOrCode: string,
  coordinatorCode: string,
): Promise<{
  ok: boolean;
  deletedId: string;
  trackingCode: string;
  message: string;
  fileCleanupWarnings?: string[];
}> {
  const res = await fetch(apiUrl(`/api/incidents/${encodeURIComponent(idOrCode)}`), {
    method: 'DELETE',
    headers: {
      'X-Coordinator-Code': coordinatorCode,
    },
  });
  return handleJson(res);
}

export async function getSoundPreferencesApi(): Promise<SoundPreferences> {
  const res = await fetch(apiUrl('/api/settings/sound'));
  const json = await handleJson<unknown>(res);
  return SoundPreferencesSchema.parse(json);
}

export async function updateSoundPreferencesApi(
  prefs: SoundPreferences,
  coordinatorCode: string,
): Promise<SoundPreferences> {
  const res = await fetch(apiUrl('/api/settings/sound'), {
    method: 'PUT',
    headers: {
      'Content-Type': 'application/json',
      'X-Coordinator-Code': coordinatorCode,
    },
    body: JSON.stringify(prefs),
  });
  const json = await handleJson<unknown>(res);
  return SoundPreferencesSchema.parse(json);
}
