import test from 'node:test';
import assert from 'node:assert/strict';
import type { AddressInfo } from 'node:net';
import { createApp } from '../app.js';

test('GET /api/health returns ok status and security headers', async () => {
  const app = createApp();
  const server = app.listen(0);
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
      timestamp: string;
    };
    assert.equal(body.ok, true);
    assert.equal(body.service, 'record-v2');
    assert.ok(Date.parse(body.timestamp) > 0);
  } finally {
    await new Promise<void>((resolve, reject) => {
      server.close((err) => (err ? reject(err) : resolve()));
    });
  }
});
