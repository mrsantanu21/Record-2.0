import express from 'express';
import cors from 'cors';
import multer from 'multer';
import path from 'node:path';
import fs from 'node:fs';
import crypto from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import {
  AddInternalNoteRequestSchema,
  AiAnalyzeRequestSchema,
  AiStructureRequestSchema,
  CreateIncidentRequestSchema,
  SoundPreferencesSchema,
  UpdateIncidentStatusRequestSchema,
} from '../../shared/schemas.js';
import {
  addInternalNote,
  AttachmentLinkError,
  createIncident,
  deleteIncidentByCoordinator,
  deleteIncidentByReporter,
  getAttachmentById,
  getAttachmentsByIds,
  getIncidentByIdOrCode,
  getSoundPreferences,
  listIncidents,
  saveAttachmentRecord,
  updateIncidentStatus,
  updateSoundPreferences,
} from './db.js';
import { AiServiceError, analyzeProblem, structureReport } from './ai.js';
import { createRateLimiter } from './middleware/rateLimiter.js';
import {
  createSupabaseJwtVerifier,
  type SupabaseAuthConfig,
} from './middleware/supabaseAuth.js';
import { defaultGeminiService } from './services/geminiService.js';

export interface ReverseGeocodeResult {
  formattedAddress: string | null;
  locality: string | null;
  district: string | null;
  state: string | null;
  postalCode: string | null;
  fallback: boolean;
}

async function defaultReverseGeocode(lat: number, lon: number): Promise<ReverseGeocodeResult> {
  const url = `https://nominatim.openstreetmap.org/reverse?format=jsonv2&lat=${encodeURIComponent(lat)}&lon=${encodeURIComponent(lon)}&zoom=18&addressdetails=1`;
  const res = await fetch(url, {
    headers: {
      'User-Agent': 'Record-2.0-Incident-Platform/2.0 (reverse-geocode)',
      Accept: 'application/json',
    },
    signal: AbortSignal.timeout(4000),
  });
  if (!res.ok) {
    throw new Error(`Nominatim HTTP ${res.status}`);
  }
  const data = (await res.json()) as {
    display_name?: string;
    address?: Record<string, string | undefined>;
  };
  const addr = data.address ?? {};
  const locality = addr.suburb || addr.neighbourhood || addr.village || addr.town || addr.city || null;
  const district = addr.city_district || addr.county || addr.state_district || null;
  const state = addr.state || null;
  const postalCode = addr.postcode || null;
  const parts = [addr.road, locality, district, state, postalCode].filter(
    (p): p is string => Boolean(p && p.trim()),
  );
  const formattedAddress =
    parts.length > 0 ? parts.join(', ') : data.display_name?.trim() || null;

  return {
    formattedAddress,
    locality,
    district,
    state,
    postalCode,
    fallback: !formattedAddress,
  };
}

const ALLOWED_IMAGE_MIME = new Set([
  'image/jpeg',
  'image/png',
  'image/webp',
  'image/gif',
]);

const ALLOWED_DOC_MIME = new Set([
  'application/pdf',
  'text/plain',
  'text/csv',
  'application/msword',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
]);

const MAX_FILE_SIZE_BYTES = 5 * 1024 * 1024; // 5 MB

function validateAttachmentContent(filePath: string, mimeType: string): boolean {
  try {
    const stat = fs.statSync(filePath);
    if (stat.size <= 0) return false;
    const fd = fs.openSync(filePath, 'r');
    const buf = Buffer.alloc(512);
    const bytesRead = fs.readSync(fd, buf, 0, 512, 0);
    fs.closeSync(fd);

    if (mimeType === 'image/jpeg') {
      return bytesRead >= 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff;
    }
    if (mimeType === 'image/png') {
      return (
        bytesRead >= 8 &&
        buf[0] === 0x89 &&
        buf[1] === 0x50 &&
        buf[2] === 0x4e &&
        buf[3] === 0x47 &&
        buf[4] === 0x0d &&
        buf[5] === 0x0a &&
        buf[6] === 0x1a &&
        buf[7] === 0x0a
      );
    }
    if (mimeType === 'image/webp') {
      return (
        bytesRead >= 12 &&
        buf.toString('ascii', 0, 4) === 'RIFF' &&
        buf.toString('ascii', 8, 12) === 'WEBP'
      );
    }
    if (mimeType === 'image/gif') {
      if (bytesRead < 6) return false;
      const sig = buf.toString('ascii', 0, 6);
      return sig === 'GIF87a' || sig === 'GIF89a';
    }
    if (mimeType === 'application/pdf') {
      return bytesRead >= 5 && buf.toString('ascii', 0, 5) === '%PDF-';
    }
    if (mimeType === 'application/vnd.openxmlformats-officedocument.wordprocessingml.document') {
      return bytesRead >= 4 && buf[0] === 0x50 && buf[1] === 0x4b;
    }
    if (mimeType === 'text/plain' || mimeType === 'text/csv') {
      return !buf.subarray(0, bytesRead).includes(0x00);
    }
    return true;
  } catch {
    return false;
  }
}

function constantTimeEqual(a: string, b: string): boolean {
  const hashA = crypto.createHash('sha256').update(a, 'utf8').digest();
  const hashB = crypto.createHash('sha256').update(b, 'utf8').digest();
  return crypto.timingSafeEqual(hashA, hashB);
}

export function getCoordinatorAccessCode(explicitCode?: string): string | null {
  const raw = explicitCode ?? process.env.COORDINATOR_ACCESS_CODE;
  const trimmed = typeof raw === 'string' ? raw.trim() : '';
  return trimmed.length > 0 ? trimmed : null;
}

export function resolveTrustProxySetting(
  explicit?: boolean | number | string,
): boolean | number | string {
  const raw = explicit !== undefined ? explicit : process.env.TRUST_PROXY;
  if (typeof raw === 'boolean' || typeof raw === 'number') {
    return raw;
  }
  const trimmed = typeof raw === 'string' ? raw.trim() : '';
  if (!trimmed || trimmed.toLowerCase() === 'false' || trimmed === '0') {
    return false;
  }
  if (trimmed.toLowerCase() === 'true') {
    return true;
  }
  const asNum = Number(trimmed);
  if (Number.isInteger(asNum) && asNum > 0) {
    return asNum;
  }
  return trimmed;
}

export function createApp(options: {
  db: DatabaseSync;
  uploadsDir: string;
  unlinkFile?: (filePath: string) => void;
  coordinatorAccessCode?: string;
  trustProxy?: boolean | number | string;
  rateLimitNow?: () => number;
  supabaseAuthConfig?: SupabaseAuthConfig;
  reverseGeocode?: (lat: number, lon: number) => Promise<ReverseGeocodeResult>;
}) {
  const {
    db,
    uploadsDir,
    unlinkFile,
    coordinatorAccessCode,
    trustProxy,
    rateLimitNow,
    supabaseAuthConfig,
    reverseGeocode = defaultReverseGeocode,
  } = options;

  const { optionalReporterAuth, requireReporterAuth, verifyBearerToken } =
    createSupabaseJwtVerifier(supabaseAuthConfig);

  if (!fs.existsSync(uploadsDir)) {
    fs.mkdirSync(uploadsDir, { recursive: true });
  }

  const app = express();
  app.set('trust proxy', resolveTrustProxySetting(trustProxy));
  const corsOrigins = (process.env.CORS_ORIGIN ?? '')
    .split(',')
    .map((o) => o.trim())
    .filter(Boolean);
  app.use(
    cors(
      corsOrigins.length > 0
        ? {
            origin: corsOrigins,
            methods: ['GET', 'POST', 'PATCH', 'PUT', 'DELETE', 'OPTIONS'],
            allowedHeaders: ['Content-Type', 'Authorization', 'X-Coordinator-Code', 'X-Tracking-Code'],
          }
        : undefined,
    ),
  );
  app.use((_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'DENY');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    next();
  });
  app.use(express.json({ limit: '2mb' }));

  const resolveConfiguredCode = (): string | null =>
    getCoordinatorAccessCode(coordinatorAccessCode);

  const isCoordinatorAuthorized = (req: express.Request): boolean => {
    const configured = resolveConfiguredCode();
    if (!configured) return false;
    const provided =
      req.header('x-coordinator-code') ||
      (typeof req.query.coordinatorCode === 'string' ? req.query.coordinatorCode : '');
    const trimmed = provided.trim();
    if (!trimmed) return false;
    return constantTimeEqual(trimmed, configured);
  };

  const requireCoordinatorAuth: express.RequestHandler = (req, res, next) => {
    if (!resolveConfiguredCode()) {
      res.status(503).json({
        error: 'Coordinator authentication is not configured on the server.',
        code: 'COORDINATOR_AUTH_NOT_CONFIGURED',
      });
      return;
    }
    if (!isCoordinatorAuthorized(req)) {
      res.status(401).json({
        error: 'Coordinator authorization required. Please sign in with a valid coordinator access code.',
        code: 'UNAUTHORIZED',
      });
      return;
    }
    next();
  };

  const storage = multer.diskStorage({
    destination: (_req, _file, cb) => cb(null, uploadsDir),
    filename: (_req, file, cb) => {
      const ext = path.extname(file.originalname).toLowerCase().replace(/[^.a-z0-9]/g, '');
      const safeName = `${Date.now()}-${crypto.randomUUID().slice(0, 8)}${ext}`;
      cb(null, safeName);
    },
  });

  const upload = multer({
    storage,
    limits: { fileSize: MAX_FILE_SIZE_BYTES },
    fileFilter: (_req, file, cb) => {
      if (ALLOWED_IMAGE_MIME.has(file.mimetype) || ALLOWED_DOC_MIME.has(file.mimetype)) {
        cb(null, true);
      } else {
        cb(
          new Error(
            'Unsupported file format. Allowed: JPG, PNG, WEBP, GIF, PDF, TXT, CSV, DOC, DOCX.',
          ),
        );
      }
    },
  });

  const WINDOW_15_MIN_MS = 15 * 60 * 1000;
  const verifyRateLimiter = createRateLimiter({
    windowMs: WINDOW_15_MIN_MS,
    max: 10,
    now: rateLimitNow,
    message: 'Too many coordinator verification attempts. Please wait before trying again.',
  });
  const aiAnalyzeRateLimiter = createRateLimiter({
    windowMs: WINDOW_15_MIN_MS,
    max: 30,
    now: rateLimitNow,
    message: 'Too many AI analysis requests. Please wait a moment or continue with manual reporting.',
  });
  const aiStructureRateLimiter = createRateLimiter({
    windowMs: WINDOW_15_MIN_MS,
    max: 30,
    now: rateLimitNow,
    message: 'Too many AI structuring requests. Please wait a moment or continue with manual reporting.',
  });
  const uploadRateLimiter = createRateLimiter({
    windowMs: WINDOW_15_MIN_MS,
    max: 30,
    now: rateLimitNow,
    message: 'Too many file uploads from this IP. Please wait before uploading more files.',
  });
  const geocodeRateLimiter = createRateLimiter({
    windowMs: WINDOW_15_MIN_MS,
    max: 30,
    now: rateLimitNow,
    message: 'Too many location lookup requests. Please enter your location manually.',
  });

  app.get('/api/location/reverse', geocodeRateLimiter, async (req, res) => {
    const lat = Number(req.query.lat);
    const lon = Number(req.query.lon);
    if (!Number.isFinite(lat) || !Number.isFinite(lon) || lat < -90 || lat > 90 || lon < -180 || lon > 180) {
      res.status(400).json({ error: 'Valid lat (-90..90) and lon (-180..180) coordinates are required.' });
      return;
    }

    try {
      const geo = await reverseGeocode(lat, lon);
      res.json(geo);
    } catch {
      res.json({
        formattedAddress: null,
        locality: null,
        district: null,
        state: null,
        postalCode: null,
        fallback: true,
      } satisfies ReverseGeocodeResult);
    }
  });

  app.get('/api/health', (_req, res) => {
    res.json({
      ok: true,
      service: 'record-v2',
      geminiConfigured: defaultGeminiService.isConfigured(),
      geminiCircuitState: defaultGeminiService.getCircuitState(),
      coordinatorAuthConfigured: Boolean(resolveConfiguredCode()),
      timestamp: new Date().toISOString(),
    });
  });

  app.post('/api/coordinator/verify', verifyRateLimiter, (req, res) => {
    const configured = resolveConfiguredCode();
    if (!configured) {
      res.status(503).json({
        error: 'Coordinator authentication is not configured on the server.',
        code: 'COORDINATOR_AUTH_NOT_CONFIGURED',
      });
      return;
    }
    const code = typeof req.body?.code === 'string' ? req.body.code.trim() : '';
    if (!code || !constantTimeEqual(code, configured)) {
      res.status(401).json({
        error: 'Invalid coordinator access code.',
        code: 'UNAUTHORIZED',
      });
      return;
    }
    res.json({ ok: true });
  });

  app.get('/api/settings/sound', (_req, res) => {
    res.json(getSoundPreferences(db));
  });

  app.put('/api/settings/sound', requireCoordinatorAuth, (req, res) => {
    const parsed = SoundPreferencesSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        error: 'Invalid sound preferences payload',
        details: parsed.error.flatten(),
      });
      return;
    }
    const saved = updateSoundPreferences(db, parsed.data);
    res.json(saved);
  });

  app.post('/api/ai/analyze', aiAnalyzeRateLimiter, async (req, res) => {
    const parsed = AiAnalyzeRequestSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        error: 'Validation failed',
        details: parsed.error.flatten(),
      });
      return;
    }

    try {
      const attachments = getAttachmentsByIds(db, parsed.data.attachmentIds ?? []);
      const analysis = await analyzeProblem({
        description: parsed.data.description,
        location: parsed.data.location,
        locationConfirmed: parsed.data.locationConfirmed,
        knownAnswers: parsed.data.knownAnswers,
        attachments,
        uploadsDir,
        categoryOverride: parsed.data.categoryOverride,
      });
      res.json(analysis);
    } catch (err) {
      if (err instanceof AiServiceError) {
        res.status(err.statusCode).json({
          error: err.userMessage,
          code: err.code,
          retryable: err.retryable,
          manualFallbackAvailable: true,
        });
        return;
      }
      console.error('[POST /api/ai/analyze]', err);
      res.status(500).json({
        error: 'Unexpected error during AI analysis.',
        code: 'GEMINI_INTERNAL_ERROR',
        retryable: false,
        manualFallbackAvailable: true,
      });
    }
  });

  app.post('/api/ai/structure', aiStructureRateLimiter, async (req, res) => {
    const parsed = AiStructureRequestSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        error: 'Validation failed',
        details: parsed.error.flatten(),
      });
      return;
    }

    try {
      const attachments = getAttachmentsByIds(db, parsed.data.attachmentIds ?? []);
      const structured = await structureReport({
        description: parsed.data.description,
        category: parsed.data.category,
        urgency: parsed.data.urgency,
        location: parsed.data.location,
        answers: parsed.data.answers,
        attachments,
        uploadsDir,
      });
      res.json(structured);
    } catch (err) {
      if (err instanceof AiServiceError) {
        res.status(err.statusCode).json({
          error: err.userMessage,
          code: err.code,
          retryable: err.retryable,
          manualFallbackAvailable: true,
        });
        return;
      }
      console.error('[POST /api/ai/structure]', err);
      res.status(500).json({
        error: 'Unexpected error during report structuring.',
        code: 'GEMINI_INTERNAL_ERROR',
        retryable: false,
        manualFallbackAvailable: true,
      });
    }
  });

  app.post('/api/uploads', uploadRateLimiter, (req, res) => {
    upload.single('file')(req, res, (err) => {
      if (err) {
        const message =
          err instanceof multer.MulterError && err.code === 'LIMIT_FILE_SIZE'
            ? 'File exceeds 5 MB maximum size.'
            : err.message || 'Upload failed.';
        res.status(400).json({ error: message });
        return;
      }

      if (!req.file) {
        res.status(400).json({ error: 'No file uploaded.' });
        return;
      }

      if (req.file.size <= 0) {
        try {
          (unlinkFile ?? fs.unlinkSync)(req.file.path);
        } catch {
          // ignore cleanup error
        }
        res.status(400).json({ error: 'Uploaded file is empty.' });
        return;
      }

      if (!validateAttachmentContent(req.file.path, req.file.mimetype)) {
        try {
          (unlinkFile ?? fs.unlinkSync)(req.file.path);
        } catch {
          // ignore cleanup error
        }
        res.status(400).json({
          error: 'Uploaded file appears corrupted or does not match its declared format.',
        });
        return;
      }

      const id = `att-${crypto.randomUUID()}`;
      try {
        const attachment = saveAttachmentRecord(db, {
          id,
          originalName: path.basename(req.file.originalname),
          storedFilename: req.file.filename,
          mimeType: req.file.mimetype,
          sizeBytes: req.file.size,
          isImage: ALLOWED_IMAGE_MIME.has(req.file.mimetype),
        });
        res.status(201).json(attachment);
      } catch (dbErr) {
        try {
          if (req.file?.path && fs.existsSync(req.file.path)) {
            (unlinkFile ?? fs.unlinkSync)(req.file.path);
          }
        } catch {
          // Best-effort cleanup of orphaned upload
        }
        console.error('[POST /api/uploads]', dbErr);
        res.status(500).json({ error: 'Failed to store attachment metadata.' });
      }
    });
  });

  app.get('/api/attachments/:id', async (req, res) => {
    const att = getAttachmentById(db, req.params.id);
    if (!att) {
      res.status(404).json({ error: 'Attachment not found.' });
      return;
    }

    let authorized = att.incidentId === null || isCoordinatorAuthorized(req);
    if (!authorized && att.incidentId) {
      const code = typeof req.query.code === 'string' ? req.query.code.trim() : '';
      if (code) {
        const incident = getIncidentByIdOrCode(db, code, false);
        if (incident && incident.id === att.incidentId) {
          authorized = true;
        }
      }
    }

    if (!authorized && att.incidentId) {
      const authHeader = req.header('authorization');
      const match = authHeader ? /^Bearer\s+(.+)$/i.exec(authHeader.trim()) : null;
      if (match?.[1]) {
        try {
          const verified = await verifyBearerToken(match[1]);
          const incident = getIncidentByIdOrCode(db, att.incidentId, false);
          if (incident && incident.reporterUserId && incident.reporterUserId === verified.userId) {
            authorized = true;
          }
        } catch {
          // keep authorized = false
        }
      }
    }

    if (!authorized) {
      res.status(403).json({ error: 'Not authorized to access this attachment.' });
      return;
    }

    const resolvedBase = path.resolve(uploadsDir);
    const filePath = path.resolve(uploadsDir, path.basename(att.storedFilename));
    if (!filePath.startsWith(resolvedBase) || !fs.existsSync(filePath)) {
      res.status(404).json({ error: 'Attachment file is missing on disk.' });
      return;
    }

    res.type(att.mimeType);
    if (!att.isImage) {
      const safeDownloadName = path.basename(att.originalName).replace(/["\r\n]/g, '_');
      res.setHeader('Content-Disposition', `attachment; filename="${safeDownloadName}"`);
    }
    res.sendFile(filePath);
  });

  app.post('/api/incidents', optionalReporterAuth, (req, res) => {
    const parsed = CreateIncidentRequestSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        error: 'Invalid report payload',
        details: parsed.error.flatten(),
      });
      return;
    }

    try {
      const created = createIncident(db, parsed.data, req.reporterAuth?.userId ?? null);
      res.status(201).json(created);
    } catch (err) {
      if (err instanceof AttachmentLinkError) {
        res.status(400).json({ error: err.message, code: 'INVALID_ATTACHMENT' });
        return;
      }
      console.error('[POST /api/incidents]', err);
      res.status(500).json({ error: 'Failed to save incident report.' });
    }
  });

  app.get('/api/incidents', (req, res, next) => {
    const status = typeof req.query.status === 'string' ? req.query.status : undefined;
    const q = typeof req.query.q === 'string' ? req.query.q : undefined;
    const scope = req.query.scope;

    if (scope === 'mine') {
      requireReporterAuth(req, res, () => {
        const incidents = listIncidents(db, {
          status,
          q,
          includeInternal: false,
          reporterUserId: req.reporterAuth?.userId,
        });
        res.json({ incidents });
      });
      return;
    }

    if (scope === 'coordinator') {
      if (!resolveConfiguredCode()) {
        res.status(503).json({
          error: 'Coordinator authentication is not configured on the server.',
          code: 'COORDINATOR_AUTH_NOT_CONFIGURED',
        });
        return;
      }
      if (!isCoordinatorAuthorized(req)) {
        res.status(401).json({
          error: 'Coordinator authorization required.',
          code: 'UNAUTHORIZED',
        });
        return;
      }
      const incidents = listIncidents(db, { status, q, includeInternal: true });
      res.json({ incidents });
      return;
    }

    const rawCodes = typeof req.query.codes === 'string' ? req.query.codes : '';
    const codes = rawCodes
      .split(',')
      .map((c) => c.trim())
      .filter(Boolean);

    if (codes.length === 0) {
      res.json({ incidents: [] });
      return;
    }

    const incidents = listIncidents(db, { status, q, includeInternal: false, codes });
    res.json({ incidents });
  });

  app.get('/api/incidents/:idOrCode', (req, res) => {
    const wantInternal = req.query.scope === 'coordinator';
    if (wantInternal) {
      if (!resolveConfiguredCode()) {
        res.status(503).json({
          error: 'Coordinator authentication is not configured on the server.',
          code: 'COORDINATOR_AUTH_NOT_CONFIGURED',
        });
        return;
      }
      if (!isCoordinatorAuthorized(req)) {
        res.status(401).json({
          error: 'Coordinator authorization required.',
          code: 'UNAUTHORIZED',
        });
        return;
      }
    }
    const incident = getIncidentByIdOrCode(db, req.params.idOrCode, wantInternal);
    if (!incident) {
      res.status(404).json({ error: 'No report found with that ID or tracking reference.' });
      return;
    }
    res.json(incident);
  });

  app.patch('/api/incidents/:id/status', requireCoordinatorAuth, (req, res) => {
    const parsed = UpdateIncidentStatusRequestSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        error: 'Invalid status update',
        details: parsed.error.flatten(),
      });
      return;
    }

    const updated = updateIncidentStatus(
      db,
      String(req.params.id),
      parsed.data.status,
      parsed.data.publicNote,
      parsed.data.actor,
    );
    if (!updated) {
      res.status(404).json({ error: 'Incident not found.' });
      return;
    }
    res.json(updated);
  });

  app.post('/api/incidents/:id/notes', requireCoordinatorAuth, (req, res) => {
    const parsed = AddInternalNoteRequestSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        error: 'Invalid note payload',
        details: parsed.error.flatten(),
      });
      return;
    }

    const updated = addInternalNote(
      db,
      String(req.params.id),
      parsed.data.note,
      parsed.data.actor,
    );
    if (!updated) {
      res.status(404).json({ error: 'Incident not found.' });
      return;
    }
    res.json(updated);
  });

  app.delete('/api/incidents/:id', optionalReporterAuth, (req, res) => {
    const idParam = String(req.params.id ?? '').trim();
    if (!idParam) {
      res.status(400).json({ error: 'Invalid report ID.' });
      return;
    }

    const headerCode = req.header('x-tracking-code');
    const bodyCode =
      typeof req.body?.trackingCode === 'string' ? req.body.trackingCode : undefined;
    const queryCode =
      typeof req.query.code === 'string'
        ? req.query.code
        : typeof req.query.trackingCode === 'string'
          ? req.query.trackingCode
          : undefined;

    const coordinatorAuthorized = isCoordinatorAuthorized(req);
    const trackingCode = (headerCode || bodyCode || queryCode || '').trim();
    const reporterUserId = req.reporterAuth?.userId ?? null;
    if (!coordinatorAuthorized && !trackingCode && !reporterUserId) {
      res.status(401).json({
        error: 'Tracking code, reporter sign-in, or coordinator authorization is required to delete a report.',
        code: 'UNAUTHORIZED',
      });
      return;
    }

    try {
      const result = coordinatorAuthorized
        ? deleteIncidentByCoordinator(db, idParam, uploadsDir, unlinkFile)
        : deleteIncidentByReporter(db, idParam, trackingCode, uploadsDir, unlinkFile, reporterUserId);

      if (result.outcome === 'not_found') {
        res.status(404).json({ error: 'Report not found.' });
        return;
      }

      if (result.outcome === 'unauthorized') {
        res.status(403).json({
          error: 'Invalid tracking code for this report.',
          code: 'FORBIDDEN',
        });
        return;
      }

      if (result.outcome === 'ineligible') {
        res.status(409).json({
          error:
            'This report can no longer be deleted because it has entered coordinator review.',
          code: 'DELETE_LOCKED',
          status: result.status,
          reviewLocked: result.reviewLocked,
        });
        return;
      }

      res.json({
        ok: true,
        deletedId: result.deletedId,
        trackingCode: result.trackingCode,
        message: 'Report deleted successfully.',
        fileCleanupWarnings: result.fileCleanupWarnings,
      });
    } catch (err) {
      console.error('[DELETE /api/incidents/:id]', err);
      res.status(500).json({ error: 'Failed to delete report.' });
    }
  });

  app.use((err: unknown, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
    if (err instanceof SyntaxError) {
      res.status(400).json({
        error: 'Malformed JSON request body.',
        code: 'INVALID_JSON',
      });
      return;
    }
    console.error('[Record API Error]', err);
    res.status(500).json({
      error: 'Internal server error.',
      code: 'INTERNAL_ERROR',
    });
  });

  return app;
}
