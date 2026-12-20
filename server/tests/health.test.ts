import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import type { AddressInfo } from 'node:net';
import { createDatabase } from '../db.js';
import { createApp } from '../app.js';

test('GET /api/health returns ok status, config flags, and security headers', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'record-health-'));
  const db = createDatabase(path.join(tmpDir, 'health.db'));
  const app = createApp({ db, uploadsDir: path.join(tmpDir, 'uploads') });
  const server = http.createServer(app);

  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => {
      server.off('error', reject);
      resolve();
    });
  });

  const { port } = server.address() as AddressInfo;

  try {
    const res = await fetch(`http://127.0.0.1:${port}/api/health`);
    assert.equal(res.status, 200);
    assert.equal(res.headers.get('x-content-type-options'), 'nosniff');
    assert.equal(res.headers.get('x-frame-options'), 'DENY');
    assert.equal(
      res.headers.get('referrer-policy'),
      'strict-origin-when-cross-origin',
    );

    const body = (await res.json()) as {
      ok: boolean;
      service: string;
      geminiConfigured: boolean;
      coordinatorAuthConfigured: boolean;
      timestamp: string;
    };
    assert.equal(body.ok, true);
    assert.equal(body.service, 'record-v2');
    assert.equal(typeof body.geminiConfigured, 'boolean');
    assert.equal(typeof body.coordinatorAuthConfigured, 'boolean');
    assert.ok(Date.parse(body.timestamp) > 0);
  } finally {
    try {
      server.closeIdleConnections?.();
      server.closeAllConnections?.();
      await new Promise<void>((resolve, reject) => {
        server.close((err) => (err ? reject(err) : resolve()));
      });
    } finally {
      try {
        db.close();
      } catch {
        // Ignore database close errors during teardown
      }
      try {
        fs.rmSync(tmpDir, {
          recursive: true,
          force: true,
          maxRetries: 5,
          retryDelay: 50,
        });
      } catch {
        // Ignore transient Windows file lock errors on temp dir cleanup
      }
    }
  }
});
