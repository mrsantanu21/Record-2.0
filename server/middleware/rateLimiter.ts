import type { Request, Response, NextFunction, RequestHandler } from 'express';

export interface RateLimitBucket {
  count: number;
  resetAt: number;
}

export interface RateLimiterOptions {
  windowMs: number;
  max: number;
  message?: string;
  now?: () => number;
  maxEntries?: number;
}

/**
 * Lightweight in-memory per-IP rate limiter.
 * Note: This store is per-process and is not distributed across multiple server instances.
 */
export function createRateLimiter(options: RateLimiterOptions): RequestHandler & {
  _store: Map<string, RateLimitBucket>;
} {
  const windowMs = Math.max(1000, options.windowMs);
  const max = Math.max(1, options.max);
  const message =
    options.message || 'Too many requests from this IP address. Please try again later.';
  const nowFn = options.now ?? Date.now;
  const maxEntries = Math.max(100, options.maxEntries ?? 10000);
  const store = new Map<string, RateLimitBucket>();

  const pruneExpired = (now: number) => {
    for (const [key, bucket] of store.entries()) {
      if (bucket.resetAt <= now) {
        store.delete(key);
      }
    }
  };

  const middleware = (req: Request, res: Response, next: NextFunction): void => {
    const now = nowFn();
    const key = req.ip || 'unknown';

    const existing = store.get(key);
    if (!existing || existing.resetAt <= now) {
      if (store.size >= maxEntries) {
        pruneExpired(now);
        if (store.size >= maxEntries) {
          const oldestKey = store.keys().next().value;
          if (oldestKey !== undefined) {
            store.delete(oldestKey);
          }
        }
      }
      store.set(key, { count: 1, resetAt: now + windowMs });
      next();
      return;
    }

    if (existing.count >= max) {
      const retryAfterSeconds = Math.max(1, Math.ceil((existing.resetAt - now) / 1000));
      res.setHeader('Retry-After', String(retryAfterSeconds));
      res.status(429).json({
        error: message,
        code: 'RATE_LIMITED',
        retryAfterSeconds,
      });
      return;
    }

    existing.count += 1;
    next();
  };

  return Object.assign(middleware, { _store: store });
}
