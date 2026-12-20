import { classifyProviderError, GeminiServiceError } from './geminiErrors.js';

export interface RetryPolicy {
  maxAttempts: number;
  initialDelayMs: number;
  maxDelayMs: number;
  backoffMultiplier: number;
  jitterRatio: number;
  timeoutMs: number;
  sleep?: (ms: number) => Promise<void>;
  random?: () => number;
}

export const DEFAULT_RETRY_POLICY: RetryPolicy = {
  maxAttempts: 3,
  initialDelayMs: 500,
  maxDelayMs: 8000,
  backoffMultiplier: 2,
  jitterRatio: 0.25,
  timeoutMs: 15000,
};

function defaultSleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function runWithTimeout<T>(fn: () => Promise<T>, timeoutMs: number): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => {
      reject(new Error(`Request timed out after ${timeoutMs}ms`));
    }, timeoutMs);

    fn()
      .then((res) => {
        clearTimeout(timer);
        resolve(res);
      })
      .catch((err) => {
        clearTimeout(timer);
        reject(err);
      });
  });
}

export function computeBackoffDelay(
  attempt: number,
  policy: RetryPolicy,
  retryAfterMs?: number,
): number {
  const rand = policy.random ?? Math.random;
  if (typeof retryAfterMs === 'number' && retryAfterMs >= 0) {
    return Math.min(retryAfterMs, policy.maxDelayMs);
  }
  const exp = policy.initialDelayMs * Math.pow(policy.backoffMultiplier, Math.max(0, attempt - 1));
  const capped = Math.min(exp, policy.maxDelayMs);
  const jitterRange = capped * policy.jitterRatio;
  const jitter = (rand() * 2 - 1) * jitterRange;
  return Math.max(0, Math.round(capped + jitter));
}

export async function executeWithRetry<T>(
  operation: (attempt: number) => Promise<T>,
  policy: RetryPolicy,
  onRetry?: (info: { attempt: number; delayMs: number; error: GeminiServiceError }) => void,
): Promise<{ value: T; attempts: number }> {
  const sleep = policy.sleep ?? defaultSleep;
  const maxAttempts = Math.max(1, policy.maxAttempts);

  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      const value = await runWithTimeout(() => operation(attempt), policy.timeoutMs);
      return { value, attempts: attempt };
    } catch (err) {
      const classified = classifyProviderError(err, attempt);

      const retryAfterTooLong =
        classified.code === 'GEMINI_RATE_LIMITED' &&
        typeof classified.retryAfterMs === 'number' &&
        classified.retryAfterMs > policy.maxDelayMs;

      if (!classified.retryable || retryAfterTooLong || attempt >= maxAttempts) {
        throw classified;
      }

      const delayMs = computeBackoffDelay(attempt, policy, classified.retryAfterMs);
      onRetry?.({ attempt, delayMs, error: classified });
      if (delayMs > 0) {
        await sleep(delayMs);
      }
    }
  }

  throw new GeminiServiceError({
    code: 'GEMINI_INTERNAL_ERROR',
    statusCode: 500,
    userMessage: 'Retry loop exited unexpectedly.',
    retryable: false,
    attempts: maxAttempts,
  });
}
