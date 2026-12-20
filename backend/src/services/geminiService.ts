import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { GoogleGenAI } from '@google/genai';
import { z } from 'zod';
import {
  AiAnalysisResponseSchema,
  AiStructuredReportSchema,
  type AiAnalysisResponse,
  type AiStructuredReport,
  type UrgencyLevel,
} from '../../../shared/schemas.js';
import type { StoredAttachmentRow } from '../db.js';
import { CircuitBreaker, type CircuitState } from './circuitBreaker.js';
import {
  classifyProviderError,
  GeminiServiceError,
  redactSecrets,
} from './geminiErrors.js';
import { DEFAULT_RETRY_POLICY, executeWithRetry, type RetryPolicy } from './retry.js';

export type GeminiContents =
  | string
  | Array<string | { inlineData: { data: string; mimeType: string } }>;

export interface GeminiClientLike {
  models: {
    generateContent: (params: {
      model: string;
      contents: GeminiContents;
      config?: {
        responseMimeType?: string;
        temperature?: number;
      };
    }) => Promise<{ text?: string | null }>;
  };
}

export interface GeminiLogEntry {
  requestId: string;
  operation: string;
  durationMs: number;
  attempt: number;
  errorCode?: string;
  circuitState: CircuitState;
  outcome: 'success' | 'failure' | 'retry';
  detail?: string;
}

export interface GeminiServiceOptions {
  apiKey?: string;
  model?: string;
  retryPolicy?: Partial<RetryPolicy>;
  failureThreshold?: number;
  recoveryTimeoutMs?: number;
  now?: () => number;
  clientFactory?: (apiKey: string) => GeminiClientLike;
  logger?: (entry: GeminiLogEntry) => void;
}

const EnvConfigSchema = z.object({
  GEMINI_MAX_RETRIES: z.coerce.number().int().min(1).max(5).default(3),
  GEMINI_RETRY_INITIAL_DELAY_MS: z.coerce.number().int().min(0).max(10000).default(500),
  GEMINI_RETRY_MAX_DELAY_MS: z.coerce.number().int().min(100).max(60000).default(8000),
  GEMINI_TIMEOUT_MS: z.coerce.number().int().min(500).max(60000).default(15000),
  GEMINI_CIRCUIT_THRESHOLD: z.coerce.number().int().min(1).max(20).default(5),
  GEMINI_CIRCUIT_RECOVERY_MS: z.coerce.number().int().min(1000).max(300000).default(30000),
});

function readValidatedConfig() {
  const parsed = EnvConfigSchema.safeParse(process.env);
  if (parsed.success) return parsed.data;
  return EnvConfigSchema.parse({});
}

function defaultLogger(entry: GeminiLogEntry): void {
  const sanitizedDetail = entry.detail ? redactSecrets(entry.detail) : undefined;
  const payload = sanitizedDetail ? { ...entry, detail: sanitizedDetail } : entry;
  const line = JSON.stringify(payload);
  if (entry.outcome === 'failure') {
    console.error(`[Record GeminiService] ${line}`);
  } else {
    console.info(`[Record GeminiService] ${line}`);
  }
}

function extractJsonObject(raw: string): unknown {
  const cleaned = raw
    .trim()
    .replace(/^```json\s*/i, '')
    .replace(/^```\s*/i, '')
    .replace(/```$/i, '')
    .trim();
  return JSON.parse(cleaned);
}

function buildImageParts(
  attachments: StoredAttachmentRow[],
  uploadsDir: string,
): Array<{ inlineData: { data: string; mimeType: string } }> {
  const parts: Array<{ inlineData: { data: string; mimeType: string } }> = [];
  const resolvedBase = path.resolve(uploadsDir);

  for (const att of attachments) {
    if (!att.isImage) continue;
    const safeFilePath = path.resolve(uploadsDir, path.basename(att.storedFilename));
    if (!safeFilePath.startsWith(resolvedBase)) continue;
    if (!fs.existsSync(safeFilePath)) continue;

    const bytes = fs.readFileSync(safeFilePath);
    parts.push({
      inlineData: {
        data: bytes.toString('base64'),
        mimeType: att.mimeType,
      },
    });
  }

  return parts;
}

const COMPONENT_REGISTRY_PROMPT = `
You must return ONLY valid JSON matching this exact schema (no markdown, no code fences, no extra text):
{
  "category": "string (concise human-readable category fitting the actual problem)",
  "subcategory": "string (optional)",
  "urgency": "Low | Medium | High | Critical",
  "urgencyReason": "string",
  "assistantReply": "string (1-2 sentence reply explaining what you understood from the text and any attached images, and what follow-ups are needed)",
  "observedFromImage": ["string (only directly observable facts from attached images; empty array [] if no images were provided or no clear visual details are visible)"],
  "visibleHazards": ["string (potential visible hazards grounded strictly in attached images; empty array [] if none are visible)"],
  "evidenceSummary": "string (1-2 sentence concise summary of relevant visual evidence, or empty string if no images/clear evidence)",
  "uncertainties": ["string (missing information or uncertainties that cannot be confidently determined)"],
  "safetyNotice": null | { "severity": "danger" | "warning" | "info", "title": "string", "body": "string" },
  "suggestedTitle": "string (concise 4-9 word report title)",
  "suggestedSummary": "string (2-3 sentence neutral summary separating what the user reported vs what is observed)",
  "detectedLocation": "string (location extracted from text/image if present, else empty string)",
  "components": [
    {
      "id": "string (unique snake_case id)",
      "type": "one of: location_confirmation | single_choice_chips | multiple_choice_chips | safety_risk_cards | short_text | multiline_text | datetime | image_upload | attachment_upload | voice_input",
      "registryName": "matching PascalCase name: LocationConfirmationCard | SingleChoiceChips | MultipleChoiceChips | SafetyRiskCards | ShortTextInput | MultilineTextInput | DateTimeControl | ImagePreviewCard | AttachmentUploadCard | VoiceInputCard",
      "question": "string (clear contextual question specific to this problem)",
      "optional": true | false,
      "placeholder": "string (optional)",
      "options": [ { "id": "string", "label": "string", "description": "string (optional)" } ]
    }
  ]
}

Rules:
1. Base your analysis strictly on the user's actual description and actual attached images. Separate visible observations from assumptions. Never invent people, locations, damage, objects, or events.
2. Never identify individuals in images, never make medical diagnoses, never treat an image as proof of an accusation, and never declare a situation safe simply because a hazard is not visible.
3. Never automatically assign "Critical" urgency solely because an image contains an ambiguous object; clearly state uncertainty in "uncertainties" instead.
4. Choose 3 to 5 contextual components in "components" tailored to the specific problem and missing information from both text and images.
5. If the problem involves health/medical symptoms, an accident/injury, or a suspected visible hazard (e.g. downed wires, structural collapse, flooding), include a "safetyNotice" with appropriate severity stating that Record does not provide medical diagnoses or automatic emergency dispatch.
6. If the problem involves theft/allegation/interpersonal dispute, include a "safetyNotice" with severity "info" noting that Record documents accounts neutrally as reported information.
7. For "safety_risk_cards", provide exactly 2 options with "label" and "description".
8. For "single_choice_chips" or "multiple_choice_chips", provide 2 to 5 concise options.
`;

export class GeminiService {
  private readonly explicitApiKey?: string;
  private readonly explicitModel?: string;
  private readonly retryPolicy: RetryPolicy;
  private readonly circuitBreaker: CircuitBreaker;
  private readonly clientFactory: (apiKey: string) => GeminiClientLike;
  private readonly logger: (entry: GeminiLogEntry) => void;
  private readonly now: () => number;

  constructor(options?: GeminiServiceOptions) {
    const envCfg = readValidatedConfig();
    this.explicitApiKey = options?.apiKey;
    this.explicitModel = options?.model;
    this.now = options?.now ?? Date.now;
    this.logger = options?.logger ?? defaultLogger;

    this.retryPolicy = {
      ...DEFAULT_RETRY_POLICY,
      maxAttempts: envCfg.GEMINI_MAX_RETRIES,
      initialDelayMs: envCfg.GEMINI_RETRY_INITIAL_DELAY_MS,
      maxDelayMs: envCfg.GEMINI_RETRY_MAX_DELAY_MS,
      timeoutMs: envCfg.GEMINI_TIMEOUT_MS,
      ...options?.retryPolicy,
    };

    this.circuitBreaker = new CircuitBreaker({
      failureThreshold: options?.failureThreshold ?? envCfg.GEMINI_CIRCUIT_THRESHOLD,
      recoveryTimeoutMs: options?.recoveryTimeoutMs ?? envCfg.GEMINI_CIRCUIT_RECOVERY_MS,
      now: this.now,
      onStateChange: (t) => {
        this.logger({
          requestId: 'circuit-breaker',
          operation: 'circuit_transition',
          durationMs: 0,
          attempt: 0,
          circuitState: t.to,
          outcome: t.to === 'CLOSED' ? 'success' : 'failure',
          detail: `${t.from} -> ${t.to} (failures=${t.consecutiveFailures})`,
        });
      },
    });

    this.clientFactory =
      options?.clientFactory ?? ((key: string) => new GoogleGenAI({ apiKey: key }));
  }

  private resolveApiKey(): string {
    const key = (this.explicitApiKey ?? process.env.GEMINI_API_KEY ?? '').trim();
    if (!key) {
      throw new GeminiServiceError({
        code: 'GEMINI_NOT_CONFIGURED',
        statusCode: 503,
        userMessage:
          'Gemini AI is not configured on the server (missing GEMINI_API_KEY). You can continue with manual reporting.',
        retryable: false,
        attempts: 0,
      });
    }
    return key;
  }

  private resolveModel(): string {
    return (this.explicitModel ?? process.env.GEMINI_MODEL ?? 'gemini-3.5-flash-lite').trim();
  }

  isConfigured(): boolean {
    return Boolean((this.explicitApiKey ?? process.env.GEMINI_API_KEY ?? '').trim());
  }

  getCircuitState(): CircuitState {
    return this.circuitBreaker.getState();
  }

  private async executeModelCall<T>(
    operation: string,
    contents: GeminiContents,
    config: { responseMimeType?: string; temperature?: number } | undefined,
    parser: (rawText: string) => T,
  ): Promise<T> {
    const requestId = crypto.randomUUID().slice(0, 8);
    const startMs = this.now();
    const apiKey = this.resolveApiKey();
    const model = this.resolveModel();

    try {
      this.circuitBreaker.assertCanExecute();
    } catch (cbErr) {
      const classified = classifyProviderError(cbErr, 0);
      this.logger({
        requestId,
        operation,
        durationMs: this.now() - startMs,
        attempt: 0,
        errorCode: classified.code,
        circuitState: this.circuitBreaker.getState(),
        outcome: 'failure',
      });
      throw classified;
    }

    const client = this.clientFactory(apiKey);

    try {
      const { value, attempts } = await executeWithRetry(
        async () => {
          const response = await client.models.generateContent({
            model,
            contents,
            config,
          });
          const rawText = response.text;
          if (!rawText) {
            throw new GeminiServiceError({
              code: 'GEMINI_INVALID_RESPONSE',
              statusCode: 502,
              userMessage: 'Gemini returned an empty response. Please continue with manual reporting.',
              retryable: false,
              internalCause: 'Empty response text',
            });
          }
          return parser(rawText);
        },
        this.retryPolicy,
        ({ attempt, delayMs, error }) => {
          this.logger({
            requestId,
            operation,
            durationMs: this.now() - startMs,
            attempt,
            errorCode: error.code,
            circuitState: this.circuitBreaker.getState(),
            outcome: 'retry',
            detail: `Retrying in ${delayMs}ms`,
          });
        },
      );

      this.circuitBreaker.recordSuccess();
      this.logger({
        requestId,
        operation,
        durationMs: this.now() - startMs,
        attempt: attempts,
        circuitState: this.circuitBreaker.getState(),
        outcome: 'success',
      });
      return value;
    } catch (err) {
      const classified = classifyProviderError(err);
      this.circuitBreaker.recordFailure(classified);
      this.logger({
        requestId,
        operation,
        durationMs: this.now() - startMs,
        attempt: classified.attempts,
        errorCode: classified.code,
        circuitState: this.circuitBreaker.getState(),
        outcome: 'failure',
        detail: classified.internalCause,
      });
      throw classified;
    }
  }

  async generateText(prompt: string, temperature = 0.2): Promise<string> {
    return this.executeModelCall(
      'generateText',
      prompt,
      { temperature },
      (rawText) => rawText.trim(),
    );
  }

  async analyzeIncident(input: {
    description: string;
    location?: string;
    locationConfirmed?: boolean;
    knownAnswers?: Record<string, string | string[]>;
    attachments?: StoredAttachmentRow[];
    uploadsDir: string;
    categoryOverride?: string;
  }): Promise<AiAnalysisResponse> {
    const attachments = input.attachments ?? [];
    const imageParts = buildImageParts(attachments, input.uploadsDir);
    const nonImageNames = attachments.filter((a) => !a.isImage).map((a) => a.originalName);
    const knownEntries = Object.entries(input.knownAnswers ?? {}).filter(([, val]) =>
      Array.isArray(val) ? val.length > 0 : typeof val === 'string' && val.trim().length > 0,
    );

    const prompt = `
You are Record AI, the multimodal problem-intake engine for Record (a Universal Problem Reporting & Response Coordination Platform).
Analyze the user's description${imageParts.length > 0 ? ` and the ${imageParts.length} attached photograph(s)` : ''}.

User description: "${input.description}"
${input.location ? `User-provided location: "${input.location}"${input.locationConfirmed ? ' (already confirmed by user)' : ' (unconfirmed/detected)'}` : ''}
${input.categoryOverride ? `User-selected category override: "${input.categoryOverride}" (Use this category and tailor the follow-up components, questions, and safety notice to this category while staying strictly grounded in the description and images.)` : ''}
${nonImageNames.length > 0 ? `Attached non-image documents: ${nonImageNames.join(', ')}` : ''}
${knownEntries.length > 0 ? `Already collected answers (DO NOT ask again): ${JSON.stringify(Object.fromEntries(knownEntries))}` : ''}

Additional context rules:
- If location is already confirmed by the user, do NOT generate a "location_confirmation" question; focus only on missing critical safety, impact, or context details.
- Do NOT repeat questions whose answers are already present in "Already collected answers".
- Never assume the incident occurred at the current reporting time unless the user states it.

${COMPONENT_REGISTRY_PROMPT}
`;

    const contents = imageParts.length > 0 ? [prompt, ...imageParts] : prompt;

    return this.executeModelCall(
      imageParts.length > 0 ? 'analyzeIncidentMultimodal' : 'analyzeIncidentText',
      contents,
      { responseMimeType: 'application/json', temperature: 0.2 },
      (rawText) => {
        const parsedJson = extractJsonObject(rawText) as Record<string, unknown>;
        if (Array.isArray(parsedJson.components)) {
          parsedJson.components = parsedJson.components.map((comp) => {
            if (!comp || typeof comp !== 'object') return comp;
            const c = comp as Record<string, unknown>;
            if (Array.isArray(c.options)) {
              c.options = c.options.map((opt, idx) => {
                if (!opt || typeof opt !== 'object') return opt;
                const o = opt as Record<string, unknown>;
                if (typeof o.id !== 'string' || !o.id.trim()) {
                  const fallbackId =
                    typeof o.label === 'string' && o.label.trim()
                      ? o.label
                          .trim()
                          .toLowerCase()
                          .replace(/[^a-z0-9]+/g, '_')
                          .replace(/^_|_$/g, '') || `opt_${idx + 1}`
                      : `opt_${idx + 1}`;
                  return { ...o, id: fallbackId };
                }
                return o;
              });
            }
            return c;
          });
        }
        return AiAnalysisResponseSchema.parse({
          ...parsedJson,
          source: 'gemini',
        });
      },
    );
  }

  async structureIncidentReport(input: {
    description: string;
    category: string;
    urgency: UrgencyLevel;
    location?: string;
    answers: Record<string, string | string[]>;
    attachments?: StoredAttachmentRow[];
    uploadsDir: string;
  }): Promise<AiStructuredReport> {
    const attachments = input.attachments ?? [];
    const imageParts = buildImageParts(attachments, input.uploadsDir);

    const prompt = `
Synthesize a neutral, structured incident report from the user's original description, follow-up answers, and any attached photographs.
Do NOT fabricate any details that were not provided or directly observed.
Return ONLY valid JSON:
{
  "title": "concise 4-9 word title",
  "category": "category string",
  "summary": "2-3 sentence neutral factual summary",
  "observedFacts": ["observable facts from attached images, or empty array []"],
  "userClaims": ["key claims/details provided by the reporter"],
  "urgency": "Low | Medium | High | Critical",
  "severityLabel": "e.g. 'High — Immediate Safety Risk' or 'Medium — Standard Review'",
  "location": "confirmed location string or empty string",
  "occurredAt": "ISO timestamp or human-readable time if specified, else empty string"
}

Original description: "${input.description}"
Category: "${input.category}"
Initial urgency: "${input.urgency}"
Location: "${input.location || ''}"
Follow-up answers: ${JSON.stringify(input.answers)}
Attachment filenames: ${JSON.stringify(attachments.map((a) => a.originalName))}
`;

    const contents = imageParts.length > 0 ? [prompt, ...imageParts] : prompt;

    return this.executeModelCall(
      'structureIncidentReport',
      contents,
      { responseMimeType: 'application/json', temperature: 0.1 },
      (rawText) => {
        const parsedJson = extractJsonObject(rawText) as Record<string, unknown>;
        return AiStructuredReportSchema.parse({
          ...parsedJson,
          source: 'gemini',
        });
      },
    );
  }
}

export const defaultGeminiService = new GeminiService();
