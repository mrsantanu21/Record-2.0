import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createLocalJWKSet, exportJWK, generateKeyPair, SignJWT } from 'jose';
import { createApp } from '../app.js';
import { createDatabase } from '../db.js';

const ISSUER = 'https://pkzanbczblufdiafimia.supabase.co/auth/v1';
const AUDIENCE = 'authenticated';

async function signUserJwt(privateKey: CryptoKey, sub: string) {
  return new SignJWT({ role: 'authenticated', email: `${sub}@example.com` })
    .setProtectedHeader({ alg: 'ES256', kid: 'test-kid' })
    .setSubject(sub)
    .setIssuer(ISSUER)
    .setAudience(AUDIENCE)
    .setIssuedAt()
    .setExpirationTime('5m')
    .sign(privateKey);
}

test('Stage 2: Migration v3, authenticated ownership, scope=mine, attachment auth, and reverse geocode', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'record-stage2-'));
  const dbPath = path.join(tmpDir, 'test.db');
  const uploadsDir = path.join(tmpDir, 'uploads');
  const db = createDatabase(dbPath);

  const { publicKey, privateKey } = await generateKeyPair('ES256');
  const jwk = await exportJWK(publicKey);
  jwk.kid = 'test-kid';
  jwk.alg = 'ES256';
  jwk.use = 'sig';
  const jwks = createLocalJWKSet({ keys: [jwk] });

  let failGeocode = false;
  const app = createApp({
    db,
    uploadsDir,
    coordinatorAccessCode: 'TEST-COORD-CODE',
    supabaseAuthConfig: {
      supabaseUrl: 'https://pkzanbczblufdiafimia.supabase.co',
      issuer: ISSUER,
      audience: AUDIENCE,
      jwksGetKey: jwks,
    },
    reverseGeocode: async (lat, lon) => {
      if (failGeocode) throw new Error('Upstream timeout');
      return {
        formattedAddress: `Oak St (${lat.toFixed(2)}, ${lon.toFixed(2)})`,
        locality: 'Central',
        district: 'Metro',
        state: 'State',
        postalCode: '10001',
        fallback: false,
      };
    },
  });

  const server = app.listen(0);
  const addr = server.address();
  const port = typeof addr === 'object' && addr ? addr.port : 0;
  const baseUrl = `http://127.0.0.1:${port}`;

  try {
    // Verify Migration v3 applied
    const migrations = db
      .prepare('SELECT version FROM schema_migrations ORDER BY version')
      .all() as Array<{ version: number }>;
    assert.deepEqual(
      migrations.map((m) => Number(m.version)),
      [1, 2, 3],
    );

    const tokenA = await signUserJwt(privateKey, 'user-a');
    const tokenB = await signUserJwt(privateKey, 'user-b');

    // 1. Anonymous submission: reporterUserId null, occurredAt remains '' (not defaulted to now)
    const anonRes = await fetch(`${baseUrl}/api/incidents`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        title: 'Anonymous street issue',
        category: 'Road & Infrastructure',
        originalDescription: 'Pothole near the corner.',
        aiSummary: 'Reporter notes a pothole near the corner.',
      }),
    });
    assert.equal(anonRes.status, 201);
    const anonBody = (await anonRes.json()) as { reporterUserId: string | null; occurredAt: string };
    assert.equal(anonBody.reporterUserId, null);
    assert.equal(anonBody.occurredAt, '');

    // 2. Invalid Bearer token on POST /api/incidents must fail closed (401)
    const badAuthRes = await fetch(`${baseUrl}/api/incidents`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: 'Bearer invalid.jwt.token',
      },
      body: JSON.stringify({
        title: 'Should reject bad token',
        category: 'Other',
        originalDescription: 'Testing invalid bearer token rejection.',
        aiSummary: 'Testing invalid bearer token rejection.',
      }),
    });
    assert.equal(badAuthRes.status, 401);

    // 3. Upload PNG & submit authenticated report as user-a
    const validPng = Buffer.from(
      'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
      'base64',
    );
    const form = new FormData();
    form.append('file', new Blob([validPng], { type: 'image/png' }), 'evidence.png');
    const upRes = await fetch(`${baseUrl}/api/uploads`, { method: 'POST', body: form });
    assert.equal(upRes.status, 201);
    const att = (await upRes.json()) as { id: string };

    const authRes = await fetch(`${baseUrl}/api/incidents`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${tokenA}`,
      },
      body: JSON.stringify({
        title: 'Authenticated report by user A',
        category: 'Safety & Security',
        originalDescription: 'Broken gate lock at east entrance.',
        aiSummary: 'Broken gate lock reported at east entrance.',
        attachmentIds: [att.id],
      }),
    });
    assert.equal(authRes.status, 201);
    const incA = (await authRes.json()) as { id: string; reporterUserId: string | null };
    assert.equal(incA.reporterUserId, 'user-a');

    // 4. scope=mine requires auth and isolates user-a vs user-b (and excludes anonymous)
    assert.equal((await fetch(`${baseUrl}/api/incidents?scope=mine`)).status, 401);

    const mineARes = await fetch(`${baseUrl}/api/incidents?scope=mine`, {
      headers: { Authorization: `Bearer ${tokenA}` },
    });
    assert.equal(mineARes.status, 200);
    const mineABody = (await mineARes.json()) as { incidents: Array<{ id: string }> };
    assert.deepEqual(
      mineABody.incidents.map((i) => i.id),
      [incA.id],
    );

    const mineBRes = await fetch(`${baseUrl}/api/incidents?scope=mine`, {
      headers: { Authorization: `Bearer ${tokenB}` },
    });
    assert.equal(mineBRes.status, 200);
    const mineBBody = (await mineBRes.json()) as { incidents: Array<{ id: string }> };
    assert.equal(mineBBody.incidents.length, 0);

    // 5. Attachment retrieval: owner user-a 200, non-owner user-b 403
    assert.equal(
      (
        await fetch(`${baseUrl}/api/attachments/${att.id}`, {
          headers: { Authorization: `Bearer ${tokenA}` },
        })
      ).status,
      200,
    );
    assert.equal(
      (
        await fetch(`${baseUrl}/api/attachments/${att.id}`, {
          headers: { Authorization: `Bearer ${tokenB}` },
        })
      ).status,
      403,
    );

    // 6. Deletion ownership: non-owner user-b 403, owner user-a 200
    assert.equal(
      (
        await fetch(`${baseUrl}/api/incidents/${incA.id}`, {
          method: 'DELETE',
          headers: { Authorization: `Bearer ${tokenB}` },
        })
      ).status,
      403,
    );
    assert.equal(
      (
        await fetch(`${baseUrl}/api/incidents/${incA.id}`, {
          method: 'DELETE',
          headers: { Authorization: `Bearer ${tokenA}` },
        })
      ).status,
      200,
    );

    // 7. Reverse geocode validation & fault-tolerant fallback
    assert.equal((await fetch(`${baseUrl}/api/location/reverse?lat=999&lon=10`)).status, 400);
    const geoOk = await fetch(`${baseUrl}/api/location/reverse?lat=22.5726&lon=88.3639`);
    assert.equal(geoOk.status, 200);
    const geoOkBody = (await geoOk.json()) as { formattedAddress: string; fallback: boolean };
    assert.equal(geoOkBody.fallback, false);
    assert.ok(geoOkBody.formattedAddress.includes('Oak St'));

    failGeocode = true;
    const geoFallback = await fetch(`${baseUrl}/api/location/reverse?lat=22.5726&lon=88.3639`);
    assert.equal(geoFallback.status, 200);
    const geoFbBody = (await geoFallback.json()) as { formattedAddress: null; fallback: boolean };
    assert.equal(geoFbBody.fallback, true);
    assert.equal(geoFbBody.formattedAddress, null);
  } finally {
    server.closeAllConnections?.();
    await new Promise<void>((resolve) => server.close(() => resolve()));
    try {
      db.close();
    } catch {
      // ignore close error
    }
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
