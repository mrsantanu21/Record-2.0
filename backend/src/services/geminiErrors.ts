import { ZodError } from 'zod';

export type GeminiErrorCode =
  | 'GEMINI_NOT_CONFIGURED'
  | 'GEMINI_AUTHENTICATION_FAILED'
  | 'GEMINI_RATE_LIMITED'
  | 'GEMINI_QUOTA_EXCEEDED'
  | 'GEMINI_NETWORK_ERROR'
  | 'GEMINI_TIMEOUT'
  | 'GEMINI_PROVIDER_UNAVAILABLE'
  | 'GEMINI_INVALID_RESPONSE'
  | 'GEMINI_INTERNAL_ERROR';

export function redactSecrets(input: string): string {
  return input
    .replace(/AIza[0-9A-Za-z_-]{10,}/g, '[REDACTED_API_KEY]')
    .replace(/Bearer\s+[A-Za-z0-9._-]+/gi, 'Bearer [REDACTED]')
    .replace(/(GEMINI_API_KEY\s*[=:]\s*)[^\s,;]+/gi, '$1[REDACTED]')
    .replace(/([?&]key=)[^&\s]+/gi, '$1[REDACTED]');
}

export class GeminiServiceError extends Error {
  readonly code: GeminiErrorCode;
  readonly statusCode: number;
  readonly userMessage: string;
  readonly retryable: boolean;
  readonly attempts: number;
  readonly retryAfterMs?: number;
  readonly internalCause?: string;

  constructor(params: {
    code: GeminiErrorCode;
    statusCode: number;
    userMessage: string;
    retryable: boolean;
    attempts?: number;
    retryAfterMs?: number;
    internalCause?: string;
  }) {
    super(params.userMessage);
    this.name = 'GeminiServiceError';
    this.code = params.code;
    this.statusCode = params.statusCode;
    this.userMessage = params.userMessage;
    this.retryable = params.retryable;
    this.attempts = params.attempts ?? 1;
    this.retryAfterMs = params.retryAfterMs;
    this.internalCause = params.internalCause ? redactSecrets(params.internalCause) : undefined;
  }

  isTransientProviderFailure(): boolean {
    return (
      this.code === 'GEMINI_NETWORK_ERROR' ||
      this.code === 'GEMINI_TIMEOUT' ||
      this.code === 'GEMINI_PROVIDER_UNAVAILABLE' ||
      this.code === 'GEMINI_RATE_LIMITED'
    );
  }
}

function parseRetryAfterMs(err: Record<string, unknown>): number | undefined {
  const rawHeader =
    (err.headers as Record<string, unknown> | undefined)?.['retry-after'] ??
    err.retryAfter;
  if (typeof rawHeader === 'number' && Number.isFinite(rawHeader) && rawHeader >= 0) {
    return rawHeader * 1000;
  }
  if (typeof rawHeader === 'string') {
    const sec = Number(rawHeader.trim());
    if (Number.isFinite(sec) && sec >= 0) {
      return sec * 1000;
    }
  }
  return undefined;
}

export function classifyProviderError(err: unknown, attempts?: number): GeminiServiceError {
  if (err instanceof GeminiServiceError) {
    return new GeminiServiceError({
      code: err.code,
      statusCode: err.statusCode,
      userMessage: err.userMessage,
      retryable: err.retryable,
      attempts: attempts ?? err.attempts,
      retryAfterMs: err.retryAfterMs,
      internalCause: err.internalCause,
    });
  }

  const resolvedAttempts = attempts ?? 1;

  if (err instanceof ZodError) {
    return new GeminiServiceError({
      code: 'GEMINI_INVALID_RESPONSE',
      statusCode: 502,
      userMessage: 'AI returned an unexpected response structure. Please continue with manual reporting.',
      retryable: false,
      attempts: resolvedAttempts,
      internalCause: err.message,
    });
  }

  if (err instanceof SyntaxError) {
    return new GeminiServiceError({
      code: 'GEMINI_INVALID_RESPONSE',
      statusCode: 502,
      userMessage: 'AI returned malformed JSON. Please continue with manual reporting.',
      retryable: false,
      attempts: resolvedAttempts,
      internalCause: err.message,
    });
  }

  const obj = (typeof err === 'object' && err !== null ? err : {}) as Record<string, unknown>;
  const rawMessage = err instanceof Error ? err.message : String(err ?? 'Unknown error');
  const safeCause = redactSecrets(rawMessage);
  const lower = safeCause.toLowerCase();
  const httpStatus = Number(obj.status ?? obj.statusCode ?? 0);
  const netCode = String(obj.code ?? '').toUpperCase();

  if (
    netCode === 'ETIMEDOUT' ||
    netCode === 'ABORT_ERR' ||
    lower.includes('timed out') ||
    lower.includes('timeout')
  ) {
    return new GeminiServiceError({
      code: 'GEMINI_TIMEOUT',
      statusCode: 504,
      userMessage: 'Gemini AI timed out while processing your request. You can retry or continue manually.',
      retryable: true,
      attempts: resolvedAttempts,
      internalCause: safeCause,
    });
  }

  if (
    httpStatus === 401 ||
    httpStatus === 403 ||
    lower.includes('api_key_invalid') ||
    lower.includes('api key not valid') ||
    lower.includes('invalid api key') ||
    lower.includes('permission denied') ||
    lower.includes('unauthenticated')
  ) {
    return new GeminiServiceError({
      code: 'GEMINI_AUTHENTICATION_FAILED',
      statusCode: 503,
      userMessage: 'Gemini AI authentication failed on the server. Please continue with manual reporting.',
      retryable: false,
      attempts: resolvedAttempts,
      internalCause: safeCause,
    });
  }

  if (
    httpStatus === 429 ||
    lower.includes('resource_exhausted') ||
    lower.includes('rate limit') ||
    lower.includes('too many requests') ||
    lower.includes('quota')
  ) {
    const isQuotaExhausted =
      lower.includes('quota') ||
      lower.includes('billing') ||
      lower.includes('exceeded your current quota') ||
      lower.includes('resource_exhausted');

    if (isQuotaExhausted && !lower.includes('temporary')) {
      return new GeminiServiceError({
        code: 'GEMINI_QUOTA_EXCEEDED',
        statusCode: 429,
        userMessage: 'Gemini AI quota is currently exhausted. Please continue with manual reporting.',
        retryable: false,
        attempts: resolvedAttempts,
        internalCause: safeCause,
      });
    }

    const retryAfterMs = parseRetryAfterMs(obj);
    return new GeminiServiceError({
      code: 'GEMINI_RATE_LIMITED',
      statusCode: 429,
      userMessage: 'Gemini AI is temporarily rate-limited. Please wait a moment or continue manually.',
      retryable: true,
      attempts: resolvedAttempts,
      retryAfterMs,
      internalCause: safeCause,
    });
  }

  if (httpStatus === 400 || httpStatus === 404 || httpStatus === 422) {
    return new GeminiServiceError({
      code: 'GEMINI_INTERNAL_ERROR',
      statusCode: 502,
      userMessage: 'Gemini AI could not process this request format. Please continue manually.',
      retryable: false,
      attempts: resolvedAttempts,
      internalCause: safeCause,
    });
  }

  if (
    netCode === 'ECONNRESET' ||
    netCode === 'ECONNREFUSED' ||
    netCode === 'ENOTFOUND' ||
    netCode === 'EAI_AGAIN' ||
    netCode === 'EPIPE' ||
    lower.includes('network') ||
    lower.includes('fetch failed') ||
    lower.includes('socket hang up')
  ) {
    return new GeminiServiceError({
      code: 'GEMINI_NETWORK_ERROR',
      statusCode: 503,
      userMessage: 'Unable to reach Gemini AI due to a network issue. You can retry or continue manually.',
      retryable: true,
      attempts: resolvedAttempts,
      internalCause: safeCause,
    });
  }

  if (httpStatus === 500 || httpStatus === 502 || httpStatus === 503 || httpStatus === 504) {
    return new GeminiServiceError({
      code: 'GEMINI_PROVIDER_UNAVAILABLE',
      statusCode: 503,
      userMessage: 'Gemini AI is temporarily unavailable. You can retry or continue with manual reporting.',
      retryable: true,
      attempts: resolvedAttempts,
      internalCause: safeCause,
    });
  }

  return new GeminiServiceError({
    code: 'GEMINI_INTERNAL_ERROR',
    statusCode: 500,
    userMessage: 'An unexpected AI service error occurred. Please continue with manual reporting.',
    retryable: false,
    attempts: resolvedAttempts,
    internalCause: safeCause,
  });
}
