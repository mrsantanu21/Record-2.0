import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { GeminiService, type GeminiLogEntry } from '../services/geminiService.js';
import { classifyProviderError, redactSecrets } from '../services/geminiErrors.js';

const VALID_ANALYSIS_JSON = JSON.stringify({
  category: 'Public Infrastructure',
  urgency: 'High',
  assistantReply: 'I see a damaged streetlight pole from your photo and description.',
  observedFromImage: ['Bent metal pole near sidewalk'],
  visibleHazards: ['Leaning pole near pedestrian path'],
  evidenceSummary: 'Photo shows a bent metal streetlight pole.',
  uncertainties: ['Exact cross street'],
  safetyNotice: null,
  suggestedTitle: 'Damaged Streetlight Pole on Sidewalk',
  suggestedSummary: 'Reporter described a damaged streetlight; photo shows a bent metal pole.',
  detectedLocation: '',
  components: [
    {
      id: 'location',
      type: 'location_confirmation',
      registryName: 'LocationConfirmationCard',
      question: 'Where is the pole located?',
      optional: true,
    },
    {
      id: 'risk',
      type: 'safety_risk_cards',
      registryName: 'SafetyRiskCards',
      question: 'Are any wires exposed?',
      optional: false,
      options: [
        { id: 'yes', label: 'Yes — Exposed wires', description: 'Live hazard present' },
        { id: 'no', label: 'No — Structural lean only', description: 'No visible wires' },
      ],
    },
  ],
});

const FAST_RETRY = {
  maxAttempts: 3,
  initialDelayMs: 1,
  maxDelayMs: 10,
  jitterRatio: 0,
  timeoutMs: 200,
  sleep: async () => {},
  random: () => 0.5,
};

test('GeminiService reliability, retries, error classification, circuit breaker, and redaction', async (t) => {
  await t.test('1. Successful multimodal analysis sends image inlineData and validates Zod output', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'gemini-mm-'));
    try {
      const imgBytes = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
      fs.writeFileSync(path.join(tmpDir, 'photo.png'), imgBytes);

      let capturedContents: unknown = null;
      const svc = new GeminiService({
        apiKey: 'AIzaTestFakeKey0000000000000',
        retryPolicy: FAST_RETRY,
        logger: () => {},
        clientFactory: () => ({
          models: {
            generateContent: async (params) => {
              capturedContents = params.contents;
              return { text: VALID_ANALYSIS_JSON };
            },
          },
        }),
      });

      const res = await svc.analyzeIncident({
        description: 'Broken streetlight pole',
        uploadsDir: tmpDir,
        attachments: [
          {
            id: 'att-1',
            incidentId: null,
            originalName: 'photo.png',
            storedFilename: 'photo.png',
            mimeType: 'image/png',
            sizeBytes: imgBytes.length,
            isImage: true,
            createdAt: new Date().toISOString(),
          },
        ],
      });

      assert.equal(res.source, 'gemini');
      assert.equal(res.observedFromImage[0], 'Bent metal pole near sidewalk');
      assert.ok(Array.isArray(capturedContents));
      const parts = capturedContents as Array<unknown>;
      assert.equal(parts.length, 2);
      assert.deepEqual(parts[1], {
        inlineData: { data: imgBytes.toString('base64'), mimeType: 'image/png' },
      });
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  await t.test('2. Retries transient 503 failure and succeeds on attempt 2', async () => {
    let calls = 0;
    const logs: GeminiLogEntry[] = [];
    const svc = new GeminiService({
      apiKey: 'AIzaTestFakeKey0000000000000',
      retryPolicy: FAST_RETRY,
      logger: (e) => logs.push(e),
      clientFactory: () => ({
        models: {
          generateContent: async () => {
            calls += 1;
            if (calls === 1) {
              throw Object.assign(new Error('Service unavailable'), { status: 503 });
            }
            return { text: 'Recovered' };
          },
        },
      }),
    });

    const out = await svc.generateText('ping');
    assert.equal(out, 'Recovered');
    assert.equal(calls, 2);
    assert.equal(logs.some((l) => l.outcome === 'retry'), true);
  });

  await t.test('3. Rejects invalid/malformed provider JSON with GEMINI_INVALID_RESPONSE', async () => {
    const svc = new GeminiService({
      apiKey: 'AIzaTestFakeKey0000000000000',
      retryPolicy: FAST_RETRY,
      logger: () => {},
      clientFactory: () => ({
        models: {
          generateContent: async () => ({ text: '{not-valid-json' }),
        },
      }),
    });

    await assert.rejects(
      () => svc.analyzeIncident({ description: 'Tree down', uploadsDir: os.tmpdir() }),
      (err: unknown) => (err as { code?: string }).code === 'GEMINI_INVALID_RESPONSE',
    );
  });

  await t.test('4. Timeout classification triggers GEMINI_TIMEOUT', async () => {
    const svc = new GeminiService({
      apiKey: 'AIzaTestFakeKey0000000000000',
      retryPolicy: { ...FAST_RETRY, maxAttempts: 1, timeoutMs: 25 },
      logger: () => {},
      clientFactory: () => ({
        models: {
          generateContent: () => new Promise(() => {}),
        },
      }),
    });

    await assert.rejects(
      () => svc.generateText('slow'),
      (err: unknown) => (err as { code?: string }).code === 'GEMINI_TIMEOUT',
    );
  });

  await t.test('5. Circuit breaker opens after threshold and recovers via HALF_OPEN', async () => {
    let nowMs = 1000;
    let shouldFail = true;
    const svc = new GeminiService({
      apiKey: 'AIzaTestFakeKey0000000000000',
      retryPolicy: { ...FAST_RETRY, maxAttempts: 1 },
      failureThreshold: 2,
      recoveryTimeoutMs: 5000,
      now: () => nowMs,
      logger: () => {},
      clientFactory: () => ({
        models: {
          generateContent: async () => {
            if (shouldFail) {
              throw Object.assign(new Error('503'), { status: 503 });
            }
            return { text: 'OK' };
          },
        },
      }),
    });

    await assert.rejects(() => svc.generateText('1'));
    await assert.rejects(() => svc.generateText('2'));
    assert.equal(svc.getCircuitState(), 'OPEN');

    nowMs += 5001;
    assert.equal(svc.getCircuitState(), 'HALF_OPEN');
    shouldFail = false;
    const ok = await svc.generateText('3');
    assert.equal(ok, 'OK');
    assert.equal(svc.getCircuitState(), 'CLOSED');
  });

  await t.test('6. Secret redaction strips API keys and Bearer tokens from error causes', () => {
    const redacted = redactSecrets(
      'Failed at https://generativelanguage.googleapis.com?key=AIzaSecret1234567890 with Bearer tok.abc.def',
    );
    assert.equal(redacted.includes('AIzaSecret1234567890'), false);
    assert.equal(redacted.includes('tok.abc.def'), false);

    const classified = classifyProviderError(new Error('API_KEY_INVALID AIzaSecret1234567890'));
    assert.equal(classified.code, 'GEMINI_AUTHENTICATION_FAILED');
    assert.equal(classified.internalCause?.includes('AIzaSecret1234567890'), false);
  });
});
