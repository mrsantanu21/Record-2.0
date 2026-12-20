import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import type { AddressInfo } from 'node:net';
import type { Request, Response } from 'express';
import { createDatabase } from '../db.js';
import { createApp } from '../app.js';
import { createRateLimiter } from '../middleware/rateLimiter.js';

function startTestServer(options?: {
  trustProxy?: boolean | number | string;
  rateLimitNow?: () => number;
}) {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'record-rl-'));
  const db = createDatabase(path.join(tmpDir, 'rl.db'));
  const app = createApp({
    db,
    uploadsDir: path.join(tmpDir, 'uploads'),
    coordinatorAccessCode: 'TEST-CODE',
    trustProxy: options?.trustProxy,
    rateLimitNow: options?.rateLimitNow,
  });

  const server = http.createServer(app);
  return new Promise<{
    baseUrl: string;
    close: () => Promise<void>;
  }>((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => {
      server.off('error', reject);
      const { port } = server.address() as AddressInfo;
      resolve({
        baseUrl: `http://127.0.0.1:${port}`,
        close: async () => {
          server.closeIdleConnections?.();
          server.closeAllConnections?.();
          await new Promise<void>((res, rej) =>
            server.close((err) => (err ? rej(err) : res())),
          );
          try {
            db.close();
          } catch {
            // ignore
          }
          try {
            fs.rmSync(tmpDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 });
          } catch {
            // ignore
          }
        },
      });
    });
  });
}

test('createRateLimiter unit: resets expired buckets and bounds store size', () => {
  let nowMs = 10_000;
  const limiter = createRateLimiter({
    windowMs: 60_000,
    max: 2,
    maxEntries: 100,
    now: () => nowMs,
  });

  const invoke = (ip: string) => {
    let nextCalled = false;
    let statusCode = 200;
    const headers: Record<string, string> = {};
    const req = { ip } as Request;
    const res = {
      setHeader(k: string, v: string) {
        headers[k.toLowerCase()] = v;
      },
      status(code: number) {
        statusCode = code;
        return this;
      },
      json() {
        return this;
      },
    } as unknown as Response;

    limiter(req, res, () => {
      nextCalled = true;
    });
    return { nextCalled, statusCode, headers };
  };

  assert.equal(invoke('10.0.0.1').nextCalled, true);
  assert.equal(invoke('10.0.0.1').nextCalled, true);

  const blocked = invoke('10.0.0.1');
  assert.equal(blocked.nextCalled, false);
  assert.equal(blocked.statusCode, 429);
  assert.equal(Number(blocked.headers['retry-after']), 60);

  // Advance past window -> bucket resets
  nowMs += 60_001;
  assert.equal(invoke('10.0.0.1').nextCalled, true);

  // Fill store beyond maxEntries -> bounded
  for (let i = 0; i < 150; i++) {
    invoke(`192.168.1.${i}`);
  }
  assert.ok(limiter._store.size <= 100);
});

test('Rate limiting enforces limits on all 4 protected endpoints and ignores spoofed X-Forwarded-For by default', async () => {
  let nowMs = 1_000_000;
  const srv = await startTestServer({ rateLimitNow: () => nowMs });
  try {
    // 1. POST /api/coordinator/verify (10 / 15 min), spoofing X-Forwarded-For does NOT bypass
    for (let i = 0; i < 10; i++) {
      const res = await fetch(`${srv.baseUrl}/api/coordinator/verify`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Forwarded-For': `203.0.113.${i + 1}`,
        },
        body: JSON.stringify({ code: 'WRONG' }),
      });
      assert.equal(res.status, 401);
    }

    const verify429 = await fetch(`${srv.baseUrl}/api/coordinator/verify`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Forwarded-For': '203.0.113.250',
      },
      body: JSON.stringify({ code: 'WRONG' }),
    });
    assert.equal(verify429.status, 429);
    const retryAfter = Number(verify429.headers.get('retry-after'));
    assert.ok(Number.isFinite(retryAfter) && retryAfter > 0 && retryAfter <= 900);

    // Unrelated endpoint (/api/health) is unaffected
    const healthRes = await fetch(`${srv.baseUrl}/api/health`);
    assert.equal(healthRes.status, 200);

    // 2. POST /api/ai/analyze (30 / 15 min)
    for (let i = 0; i < 30; i++) {
      const res = await fetch(`${srv.baseUrl}/api/ai/analyze`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ description: 'hi' }), // 400 validation, still counted
      });
      assert.equal(res.status, 400);
    }
    const analyze429 = await fetch(`${srv.baseUrl}/api/ai/analyze`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ description: 'hi' }),
    });
    assert.equal(analyze429.status, 429);

    // 3. POST /api/ai/structure (30 / 15 min)
    for (let i = 0; i < 30; i++) {
      const res = await fetch(`${srv.baseUrl}/api/ai/structure`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({}),
      });
      assert.equal(res.status, 400);
    }
    const structure429 = await fetch(`${srv.baseUrl}/api/ai/structure`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({}),
    });
    assert.equal(structure429.status, 429);

    // 4. POST /api/uploads (30 / 15 min)
    for (let i = 0; i < 30; i++) {
      const res = await fetch(`${srv.baseUrl}/api/uploads`, { method: 'POST' });
      assert.equal(res.status, 400);
    }
    const upload429 = await fetch(`${srv.baseUrl}/api/uploads`, { method: 'POST' });
    assert.equal(upload429.status, 429);

    // Advance clock 15m + 1s -> verify resets
    nowMs += 15 * 60 * 1000 + 1000;
    const afterReset = await fetch(`${srv.baseUrl}/api/coordinator/verify`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ code: 'TEST-CODE' }),
    });
    assert.equal(afterReset.status, 200);
  } finally {
    await srv.close();
  }
});

test('Different IPs receive independent limits when TRUST_PROXY is explicitly enabled', async () => {
  const srv = await startTestServer({ trustProxy: 1 });
  try {
    for (let i = 0; i < 10; i++) {
      const res = await fetch(`${srv.baseUrl}/api/coordinator/verify`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Forwarded-For': '198.51.100.10',
        },
        body: JSON.stringify({ code: 'WRONG' }),
      });
      assert.equal(res.status, 401);
    }

    const blockedIp1 = await fetch(`${srv.baseUrl}/api/coordinator/verify`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Forwarded-For': '198.51.100.10',
      },
      body: JSON.stringify({ code: 'WRONG' }),
    });
    assert.equal(blockedIp1.status, 429);

    const allowedIp2 = await fetch(`${srv.baseUrl}/api/coordinator/verify`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Forwarded-For': '198.51.100.20',
      },
      body: JSON.stringify({ code: 'TEST-CODE' }),
    });
    assert.equal(allowedIp2.status, 200);
  } finally {
    await srv.close();
  }
});
