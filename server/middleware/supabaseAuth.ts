import type { Request, Response, NextFunction, RequestHandler } from 'express';
import {
  createRemoteJWKSet,
  jwtVerify,
  type JWTVerifyGetKey,
  type JWTPayload,
} from 'jose';

export interface VerifiedReporterAuth {
  userId: string;
  email?: string;
  role: 'authenticated';
  sessionId?: string;
}

export interface SupabaseAuthConfig {
  supabaseUrl?: string;
  issuer?: string;
  audience?: string;
  jwksGetKey?: JWTVerifyGetKey;
}

declare global {
  namespace Express {
    interface Request {
      reporterAuth?: VerifiedReporterAuth;
    }
  }
}

export function resolveSupabaseAuthSettings(config?: SupabaseAuthConfig): {
  configured: boolean;
  issuer: string;
  audience: string;
  jwksUrl: string;
} {
  const rawUrl = (config?.supabaseUrl ?? process.env.SUPABASE_URL ?? '').trim().replace(/\/+$/, '');
  const audience = (config?.audience ?? process.env.SUPABASE_JWT_AUDIENCE ?? 'authenticated').trim() || 'authenticated';
  const issuer =
    (config?.issuer ?? process.env.SUPABASE_JWT_ISSUER ?? (rawUrl ? `${rawUrl}/auth/v1` : '')).trim();
  const jwksUrl = rawUrl ? `${rawUrl}/auth/v1/.well-known/jwks.json` : '';

  return {
    configured: Boolean(issuer && (jwksUrl || config?.jwksGetKey)),
    issuer,
    audience,
    jwksUrl,
  };
}

export class SupabaseJwtError extends Error {
  readonly statusCode: number;
  readonly code: string;

  constructor(message: string, statusCode: number, code: string) {
    super(message);
    this.name = 'SupabaseJwtError';
    this.statusCode = statusCode;
    this.code = code;
  }
}

export function createSupabaseJwtVerifier(config?: SupabaseAuthConfig) {
  let cachedJwksUrl = '';
  let cachedRemoteJwks: JWTVerifyGetKey | null = null;

  const getKeyResolver = (): {
    keyResolver: JWTVerifyGetKey;
    issuer: string;
    audience: string;
  } => {
    const settings = resolveSupabaseAuthSettings(config);
    if (!settings.configured) {
      throw new SupabaseJwtError(
        'Supabase authentication is not configured on the server.',
        503,
        'SUPABASE_AUTH_NOT_CONFIGURED',
      );
    }

    if (config?.jwksGetKey) {
      return {
        keyResolver: config.jwksGetKey,
        issuer: settings.issuer,
        audience: settings.audience,
      };
    }

    if (!cachedRemoteJwks || cachedJwksUrl !== settings.jwksUrl) {
      cachedJwksUrl = settings.jwksUrl;
      cachedRemoteJwks = createRemoteJWKSet(new URL(settings.jwksUrl));
    }

    return {
      keyResolver: cachedRemoteJwks,
      issuer: settings.issuer,
      audience: settings.audience,
    };
  };

  const verifyBearerToken = async (token: string): Promise<VerifiedReporterAuth> => {
    const trimmed = token.trim();
    if (!trimmed) {
      throw new SupabaseJwtError('Missing bearer token.', 401, 'UNAUTHORIZED');
    }

    const { keyResolver, issuer, audience } = getKeyResolver();

    let payload: JWTPayload;
    try {
      const verified = await jwtVerify(trimmed, keyResolver, {
        issuer,
        audience,
        algorithms: ['ES256', 'RS256'],
      });
      payload = verified.payload;
    } catch (err) {
      if (err instanceof SupabaseJwtError) {
        throw err;
      }
      throw new SupabaseJwtError(
        'Invalid or expired authentication token.',
        401,
        'UNAUTHORIZED',
      );
    }

    const sub = typeof payload.sub === 'string' ? payload.sub.trim() : '';
    const role = typeof payload.role === 'string' ? payload.role.trim() : '';
    if (!sub || role !== 'authenticated') {
      throw new SupabaseJwtError(
        'Token does not represent an authenticated reporter.',
        401,
        'UNAUTHORIZED',
      );
    }

    return {
      userId: sub,
      email: typeof payload.email === 'string' ? payload.email : undefined,
      role: 'authenticated',
      sessionId: typeof payload.session_id === 'string' ? payload.session_id : undefined,
    };
  };

  const extractBearerFromRequest = (req: Request): string | null => {
    const authHeader = req.header('authorization');
    if (!authHeader) return null;
    const match = /^Bearer\s+(.+)$/i.exec(authHeader.trim());
    return match ? match[1].trim() : '';
  };

  /**
   * Fails closed on any missing, invalid, expired, or unconfigured Supabase JWT.
   */
  const requireReporterAuth: RequestHandler = async (
    req: Request,
    res: Response,
    next: NextFunction,
  ) => {
    const token = extractBearerFromRequest(req);
    if (token === null || token === '') {
      res.status(401).json({
        error: 'Reporter authentication required.',
        code: 'UNAUTHORIZED',
      });
      return;
    }

    try {
      req.reporterAuth = await verifyBearerToken(token);
      next();
    } catch (err) {
      if (err instanceof SupabaseJwtError) {
        res.status(err.statusCode).json({
          error: err.message,
          code: err.code,
        });
        return;
      }
      res.status(401).json({
        error: 'Invalid or expired authentication token.',
        code: 'UNAUTHORIZED',
      });
    }
  };

  /**
   * Optional auth middleware: if no Authorization header is sent, continues anonymously.
   * If an Authorization header IS sent, it must verify cleanly (never silently downgrades bad tokens).
   */
  const optionalReporterAuth: RequestHandler = async (
    req: Request,
    res: Response,
    next: NextFunction,
  ) => {
    const token = extractBearerFromRequest(req);
    if (token === null) {
      next();
      return;
    }
    if (token === '') {
      res.status(401).json({
        error: 'Invalid authorization header.',
        code: 'UNAUTHORIZED',
      });
      return;
    }

    try {
      req.reporterAuth = await verifyBearerToken(token);
      next();
    } catch (err) {
      if (err instanceof SupabaseJwtError) {
        res.status(err.statusCode).json({
          error: err.message,
          code: err.code,
        });
        return;
      }
      res.status(401).json({
        error: 'Invalid or expired authentication token.',
        code: 'UNAUTHORIZED',
      });
    }
  };

  return {
    verifyBearerToken,
    requireReporterAuth,
    optionalReporterAuth,
  };
}
