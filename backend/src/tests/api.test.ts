import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import { createDatabase } from '../db.js';
import { createApp } from '../app.js';

const TEST_COORD_CODE = 'TEST-COORD-CODE-999';

function startTestServer(options?: {
  existingTmpDir?: string;
  unlinkFile?: (filePath: string) => void;
  coordinatorAccessCode?: string;
}) {
  const tmpDir = options?.existingTmpDir || fs.mkdtempSync(path.join(os.tmpdir(), 'record-api-'));
  const dbPath = path.join(tmpDir, 'test.db');
  const uploadsDir = path.join(tmpDir, 'uploads');
  const db = createDatabase(dbPath);
  const app = createApp({
    db,
    uploadsDir,
    unlinkFile: options?.unlinkFile,
    coordinatorAccessCode: options?.coordinatorAccessCode,
  });

  return new Promise<{
    tmpDir: string;
    dbPath: string;
    uploadsDir: string;
    db: ReturnType<typeof createDatabase>;
    baseUrl: string;
    close: (cleanup?: boolean) => Promise<void>;
  }>((resolve) => {
    const server = http.createServer(app);
    server.listen(0, '127.0.0.1', () => {
      const addr = server.address() as { port: number };
      resolve({
        tmpDir,
        dbPath,
        uploadsDir,
        db,
        baseUrl: `http://127.0.0.1:${addr.port}`,
        close: (cleanup = true) =>
          new Promise<void>((res) => {
            server.close(() => {
              db.close();
              if (cleanup) {
                fs.rmSync(tmpDir, { recursive: true, force: true });
              }
              res();
            });
          }),
      });
    });
  });
}

test('Fail-closed coordinator auth when COORDINATOR_ACCESS_CODE is unset', async () => {
  const prev = process.env.COORDINATOR_ACCESS_CODE;
  delete process.env.COORDINATOR_ACCESS_CODE;
  const srv = await startTestServer();
  try {
    const verifyRes = await fetch(`${srv.baseUrl}/api/coordinator/verify`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ code: 'RECORD-COORD-2026' }),
    });
    assert.equal(verifyRes.status, 503);

    const listRes = await fetch(`${srv.baseUrl}/api/incidents?scope=coordinator`, {
      headers: { 'X-Coordinator-Code': 'RECORD-COORD-2026' },
    });
    assert.equal(listRes.status, 503);
  } finally {
    if (prev !== undefined) process.env.COORDINATOR_ACCESS_CODE = prev;
    await srv.close(true);
  }
});

test('SQLite schema migrations, foreign keys, persistence, uploads, auth, and lifecycle', async (t) => {
  const originalKey = process.env.GEMINI_API_KEY;
  delete process.env.GEMINI_API_KEY;

  const srv = await startTestServer({ coordinatorAccessCode: TEST_COORD_CODE });
  let trackingCode = '';
  let incidentId = '';
  let attachmentId = '';

  t.after(async () => {
    if (originalKey !== undefined) process.env.GEMINI_API_KEY = originalKey;
  });

  await t.test('Database starts empty with schema_migrations and foreign keys enabled', () => {
    const migRows = srv.db.prepare('SELECT version, name FROM schema_migrations').all() as Array<{
      version: number;
      name: string;
    }>;
    assert.ok(migRows.length >= 2);
    const incCount = srv.db.prepare('SELECT COUNT(*) as c FROM incidents').get() as { c: number };
    assert.equal(incCount.c, 0);
    const fk = srv.db.prepare('PRAGMA foreign_keys').get() as { foreign_keys: number };
    assert.equal(fk.foreign_keys, 1);
  });

  await t.test('POST /api/ai/analyze returns 503 GEMINI_NOT_CONFIGURED when key is missing', async () => {
    const res = await fetch(`${srv.baseUrl}/api/ai/analyze`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ description: 'A water pipe burst on 5th Street.' }),
    });
    assert.equal(res.status, 503);
    const body = (await res.json()) as { code: string; manualFallbackAvailable: boolean };
    assert.equal(body.code, 'GEMINI_NOT_CONFIGURED');
    assert.equal(body.manualFallbackAvailable, true);
  });

  await t.test('POST /api/uploads enforces MIME, magic bytes, empty check, and size limits', async () => {
    // Unsupported format
    const badForm = new FormData();
    badForm.append('file', new Blob(['#!/bin/sh'], { type: 'application/x-sh' }), 'evil.sh');
    const badRes = await fetch(`${srv.baseUrl}/api/uploads`, { method: 'POST', body: badForm });
    assert.equal(badRes.status, 400);

    // Disguised PNG (wrong magic bytes)
    const fakePng = new FormData();
    fakePng.append('file', new Blob(['not-a-png'], { type: 'image/png' }), 'fake.png');
    const fakeRes = await fetch(`${srv.baseUrl}/api/uploads`, { method: 'POST', body: fakePng });
    assert.equal(fakeRes.status, 400);

    // Disguised PDF (wrong header)
    const fakePdf = new FormData();
    fakePdf.append('file', new Blob(['not-a-pdf'], { type: 'application/pdf' }), 'fake.pdf');
    const fakePdfRes = await fetch(`${srv.baseUrl}/api/uploads`, { method: 'POST', body: fakePdf });
    assert.equal(fakePdfRes.status, 400);

    // Empty file
    const emptyForm = new FormData();
    emptyForm.append('file', new Blob([], { type: 'image/jpeg' }), 'empty.jpg');
    const emptyRes = await fetch(`${srv.baseUrl}/api/uploads`, { method: 'POST', body: emptyForm });
    assert.equal(emptyRes.status, 400);

    // Oversized (>5 MB)
    const bigBytes = new Uint8Array(5 * 1024 * 1024 + 10);
    bigBytes.set([137, 80, 78, 71, 13, 10, 26, 10]);
    const bigForm = new FormData();
    bigForm.append('file', new Blob([bigBytes], { type: 'image/png' }), 'huge.png');
    const bigRes = await fetch(`${srv.baseUrl}/api/uploads`, { method: 'POST', body: bigForm });
    assert.equal(bigRes.status, 400);

    // Valid PNG
    const pngBytes = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]);
    const okForm = new FormData();
    okForm.append('file', new Blob([pngBytes], { type: 'image/png' }), '../traversal/pothole.png');
    const okRes = await fetch(`${srv.baseUrl}/api/uploads`, { method: 'POST', body: okForm });
    assert.equal(okRes.status, 201);
    const att = (await okRes.json()) as { id: string; originalName: string; isImage: boolean };
    attachmentId = att.id;
    assert.equal(att.isImage, true);
    assert.equal(att.originalName, 'pothole.png'); // path.basename stripped traversal
  });

  await t.test('POST /api/incidents rolls back transaction if an attachmentId is invalid', async () => {
    const res = await fetch(`${srv.baseUrl}/api/incidents`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        title: 'Should roll back',
        category: 'Safety',
        originalDescription: 'Invalid attachment reference test',
        aiSummary: 'Summary for rollback test',
        attachmentIds: ['att-nonexistent'],
      }),
    });
    assert.equal(res.status, 400);
    const countRow = srv.db.prepare('SELECT COUNT(*) as c FROM incidents').get() as { c: number };
    assert.equal(countRow.c, 0);
  });

  await t.test('POST /api/incidents rejects >10 attachments and creates valid incident', async () => {
    const tooMany = Array.from({ length: 11 }, (_, i) => `att-${i}`);
    const overRes = await fetch(`${srv.baseUrl}/api/incidents`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        title: 'Too many attachments',
        category: 'Safety',
        originalDescription: 'Testing max 10 attachment limit',
        aiSummary: 'Testing max 10 attachment limit',
        attachmentIds: tooMany,
      }),
    });
    assert.equal(overRes.status, 400);

    const res = await fetch(`${srv.baseUrl}/api/incidents`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        title: 'Collapsed curb near 5th Ave',
        category: 'Public Infrastructure',
        originalDescription: 'Curb collapsed after heavy rain.',
        aiSummary: 'Reporter notes a collapsed curb near 5th Ave.',
        location: '5th Ave & Pine St',
        urgency: 'High',
        severityLabel: 'High — Immediate Safety Risk',
        attachmentIds: [attachmentId],
        aiSource: 'manual',
      }),
    });
    assert.equal(res.status, 201);
    const created = (await res.json()) as {
      id: string;
      trackingCode: string;
      status: string;
      canDelete: boolean;
    };
    incidentId = created.id;
    trackingCode = created.trackingCode;
    assert.match(trackingCode, /^REC-\d{4}-\d{4,}$/);
    assert.equal(created.status, 'Submitted');
    assert.equal(created.canDelete, true);
  });

  await t.test('Attachment authorization enforces tracking code or coordinator auth', async () => {
    const unauth = await fetch(`${srv.baseUrl}/api/attachments/${attachmentId}`);
    assert.equal(unauth.status, 403);

    const wrongCode = await fetch(`${srv.baseUrl}/api/attachments/${attachmentId}?code=REC-0000-0000`);
    assert.equal(wrongCode.status, 403);

    const okCode = await fetch(
      `${srv.baseUrl}/api/attachments/${attachmentId}?code=${encodeURIComponent(trackingCode)}`,
    );
    assert.equal(okCode.status, 200);

    const okCoord = await fetch(`${srv.baseUrl}/api/attachments/${attachmentId}`, {
      headers: { 'X-Coordinator-Code': TEST_COORD_CODE },
    });
    assert.equal(okCoord.status, 200);
  });

  await t.test('Coordinator auth, internal notes confidentiality, and status transitions', async () => {
    const badVerify = await fetch(`${srv.baseUrl}/api/coordinator/verify`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ code: 'WRONG' }),
    });
    assert.equal(badVerify.status, 401);

    const okVerify = await fetch(`${srv.baseUrl}/api/coordinator/verify`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ code: TEST_COORD_CODE }),
    });
    assert.equal(okVerify.status, 200);

    // Invalid status rejected
    const badStatus = await fetch(`${srv.baseUrl}/api/incidents/${incidentId}/status`, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        'X-Coordinator-Code': TEST_COORD_CODE,
      },
      body: JSON.stringify({ status: 'InvalidStatus' }),
    });
    assert.equal(badStatus.status, 400);

    // Add confidential internal note
    const noteRes = await fetch(`${srv.baseUrl}/api/incidents/${incidentId}/notes`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Coordinator-Code': TEST_COORD_CODE,
      },
      body: JSON.stringify({ note: 'CONFIDENTIAL: Dispatching structural team B.' }),
    });
    assert.equal(noteRes.status, 200);

    // Update status with publicNote -> locks reporter deletion
    const statusRes = await fetch(`${srv.baseUrl}/api/incidents/${incidentId}/status`, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        'X-Coordinator-Code': TEST_COORD_CODE,
      },
      body: JSON.stringify({
        status: 'Under Review',
        publicNote: 'Public update: Crew assigned for inspection.',
      }),
    });
    assert.equal(statusRes.status, 200);

    // Public tracking endpoint exposes publicNote, never internalNotes
    const publicRes = await fetch(`${srv.baseUrl}/api/incidents/${trackingCode}`);
    assert.equal(publicRes.status, 200);
    const publicBody = (await publicRes.json()) as {
      internalNotes?: unknown;
      canDelete: boolean;
      statusHistory: Array<{ message: string }>;
    };
    assert.equal(publicBody.internalNotes, undefined);
    assert.equal(publicBody.canDelete, false);
    assert.ok(publicBody.statusHistory.some((h) => h.message.includes('Crew assigned')));

    // Coordinator scope exposes internalNotes
    const coordRes = await fetch(
      `${srv.baseUrl}/api/incidents/${trackingCode}?scope=coordinator`,
      { headers: { 'X-Coordinator-Code': TEST_COORD_CODE } },
    );
    assert.equal(coordRes.status, 200);
    const coordBody = (await coordRes.json()) as {
      internalNotes?: Array<{ note: string }>;
    };
    assert.equal(coordBody.internalNotes?.length, 1);
    assert.match(coordBody.internalNotes![0].note, /CONFIDENTIAL/);

    // Reporter delete is prohibited once Under Review (409 DELETE_LOCKED)
    const delLocked = await fetch(`${srv.baseUrl}/api/incidents/${incidentId}`, {
      method: 'DELETE',
      headers: { 'X-Tracking-Code': trackingCode },
    });
    assert.equal(delLocked.status, 409);
  });

  await t.test('Persistence across server restart and clean deletion', async () => {
    const tmpDir = srv.tmpDir;
    await srv.close(false);

    const srv2 = await startTestServer({
      existingTmpDir: tmpDir,
      coordinatorAccessCode: TEST_COORD_CODE,
    });
    try {
      const persisted = await fetch(`${srv2.baseUrl}/api/incidents/${trackingCode}`);
      assert.equal(persisted.status, 200);

      // Coordinator can delete locked incident and clean up physical file
      const delCoord = await fetch(`${srv2.baseUrl}/api/incidents/${incidentId}`, {
        method: 'DELETE',
        headers: { 'X-Coordinator-Code': TEST_COORD_CODE },
      });
      assert.equal(delCoord.status, 200);

      const attAfter = await fetch(`${srv2.baseUrl}/api/attachments/${attachmentId}`, {
        headers: { 'X-Coordinator-Code': TEST_COORD_CODE },
      });
      assert.equal(attAfter.status, 404);
    } finally {
      await srv2.close(true);
    }
  });
});

test('Reporter can delete Submitted (unlocked) incident and wrong tracking code is 403', async () => {
  const srv = await startTestServer({ coordinatorAccessCode: TEST_COORD_CODE });
  try {
    const createRes = await fetch(`${srv.baseUrl}/api/incidents`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        title: 'Streetlight flickering',
        category: 'Public Infrastructure',
        originalDescription: 'Lamp post #14 flickering at night.',
        aiSummary: 'Lamp post #14 flickering at night.',
      }),
    });
    const created = (await createRes.json()) as { id: string; trackingCode: string };

    const wrongRes = await fetch(`${srv.baseUrl}/api/incidents/${created.id}`, {
      method: 'DELETE',
      headers: { 'X-Tracking-Code': 'REC-9999-0000' },
    });
    assert.equal(wrongRes.status, 403);

    const okRes = await fetch(`${srv.baseUrl}/api/incidents/${created.id}`, {
      method: 'DELETE',
      headers: { 'X-Tracking-Code': created.trackingCode },
    });
    assert.equal(okRes.status, 200);
  } finally {
    await srv.close(true);
  }
});
