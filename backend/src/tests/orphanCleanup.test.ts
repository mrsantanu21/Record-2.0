import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createDatabase, createIncident } from '../db.js';
import {
  cleanupOrphanedDraftUploads,
  DEFAULT_ORPHAN_MAX_AGE_MS,
  startOrphanCleanupScheduler,
} from '../services/orphanCleanup.js';

function createTempEnv() {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'record-orphan-'));
  const db = createDatabase(path.join(tmpDir, 'orphan.db'));
  const uploadsDir = path.join(tmpDir, 'uploads');
  fs.mkdirSync(uploadsDir, { recursive: true });
  return {
    tmpDir,
    db,
    uploadsDir,
    cleanup: () => {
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
  };
}

function insertAttachmentRow(
  db: ReturnType<typeof createDatabase>,
  params: {
    id: string;
    incidentId: string | null;
    storedFilename: string;
    createdAt: string;
  },
) {
  db.prepare(`
    INSERT INTO attachments (
      id, incident_id, original_name, stored_filename, mime_type, size_bytes, is_image, created_at
    ) VALUES (?, ?, ?, ?, 'image/png', 8, 1, ?)
  `).run(
    params.id,
    params.incidentId,
    params.storedFilename,
    params.storedFilename,
    params.createdAt,
  );
}

test('Orphan cleanup handles empty database safely', () => {
  const env = createTempEnv();
  try {
    const res = cleanupOrphanedDraftUploads({
      db: env.db,
      uploadsDir: env.uploadsDir,
    });
    assert.deepEqual(res, {
      scannedCount: 0,
      removedCount: 0,
      missingFileCount: 0,
      errors: [],
    });
  } finally {
    env.cleanup();
  }
});

test('Orphan cleanup retains <24h drafts and incident-linked attachments, removes >24h orphans', () => {
  const env = createTempEnv();
  const nowMs = Date.UTC(2026, 11, 20, 12, 0, 0);
  const oldIso = new Date(nowMs - DEFAULT_ORPHAN_MAX_AGE_MS - 60_000).toISOString();
  const freshIso = new Date(nowMs - 60 * 60 * 1000).toISOString();

  try {
    // 1. Fresh unattached draft (<24h) -> MUST be retained and linkable
    const freshFile = 'fresh-draft.png';
    fs.writeFileSync(path.join(env.uploadsDir, freshFile), Buffer.from([1, 2, 3]));
    insertAttachmentRow(env.db, {
      id: 'att-fresh',
      incidentId: null,
      storedFilename: freshFile,
      createdAt: freshIso,
    });

    // 2. Old unattached draft (>24h) -> MUST be removed (DB + disk)
    const oldFile = 'old-orphan.png';
    fs.writeFileSync(path.join(env.uploadsDir, oldFile), Buffer.from([4, 5, 6]));
    insertAttachmentRow(env.db, {
      id: 'att-old-orphan',
      incidentId: null,
      storedFilename: oldFile,
      createdAt: oldIso,
    });

    // 3. Old attachment linked to a submitted incident -> MUST be retained
    const linkedFile = 'linked-evidence.png';
    fs.writeFileSync(path.join(env.uploadsDir, linkedFile), Buffer.from([7, 8, 9]));
    insertAttachmentRow(env.db, {
      id: 'att-linked',
      incidentId: null,
      storedFilename: linkedFile,
      createdAt: oldIso,
    });
    createIncident(env.db, {
      title: 'Submitted incident with old attachment',
      category: 'Safety',
      originalDescription: 'Linked evidence must never be deleted.',
      aiSummary: 'Linked evidence must never be deleted.',
      urgency: 'Medium',
      severityLabel: 'Medium — Standard Review',
      location: '',
      occurredAt: '',
      additionalDetails: '',
      answers: {},
      attachmentIds: ['att-linked'],
      aiSource: 'manual',
    });

    // Backdate att-linked created_at to >24h ago to confirm incident_id IS NULL predicate protects it
    env.db
      .prepare('UPDATE attachments SET created_at = ? WHERE id = ?')
      .run(oldIso, 'att-linked');

    const res = cleanupOrphanedDraftUploads({
      db: env.db,
      uploadsDir: env.uploadsDir,
      now: () => nowMs,
    });

    assert.equal(res.scannedCount, 1);
    assert.equal(res.removedCount, 1);
    assert.equal(res.missingFileCount, 0);
    assert.equal(res.errors.length, 0);

    assert.equal(fs.existsSync(path.join(env.uploadsDir, oldFile)), false);
    assert.equal(fs.existsSync(path.join(env.uploadsDir, freshFile)), true);
    assert.equal(fs.existsSync(path.join(env.uploadsDir, linkedFile)), true);

    // Fresh draft can still be linked to an active incident
    const inc = createIncident(env.db, {
      title: 'Active report using fresh draft',
      category: 'Safety',
      originalDescription: 'Fresh draft remains linkable.',
      aiSummary: 'Fresh draft remains linkable.',
      urgency: 'Low',
      severityLabel: 'Low',
      location: '',
      occurredAt: '',
      additionalDetails: '',
      answers: {},
      attachmentIds: ['att-fresh'],
      aiSource: 'manual',
    });
    assert.equal(inc.attachments.length, 1);
  } finally {
    env.cleanup();
  }
});

test('Orphan cleanup handles missing physical files (ENOENT) and preserves DB on FS error', () => {
  const env = createTempEnv();
  const nowMs = Date.UTC(2026, 11, 20, 12, 0, 0);
  const oldIso = new Date(nowMs - DEFAULT_ORPHAN_MAX_AGE_MS - 60_000).toISOString();

  try {
    // Missing file on disk
    insertAttachmentRow(env.db, {
      id: 'att-missing-file',
      incidentId: null,
      storedFilename: 'already-gone.png',
      createdAt: oldIso,
    });

    // Existing file whose unlink throws EPERM
    const lockedFile = 'locked-file.png';
    fs.writeFileSync(path.join(env.uploadsDir, lockedFile), Buffer.from([1, 2, 3]));
    insertAttachmentRow(env.db, {
      id: 'att-fs-error',
      incidentId: null,
      storedFilename: lockedFile,
      createdAt: oldIso,
    });

    const res = cleanupOrphanedDraftUploads({
      db: env.db,
      uploadsDir: env.uploadsDir,
      now: () => nowMs,
      unlinkFile: (p) => {
        if (p.endsWith('locked-file.png')) {
          throw Object.assign(new Error('EPERM: operation not permitted'), { code: 'EPERM' });
        }
        fs.unlinkSync(p);
      },
    });

    assert.equal(res.scannedCount, 2);
    assert.equal(res.removedCount, 1);
    assert.equal(res.missingFileCount, 1);
    assert.equal(res.errors.length, 1);
    assert.equal(res.errors[0].attachmentId, 'att-fs-error');

    // Missing-file DB row was cleaned up
    const goneRow = env.db
      .prepare('SELECT id FROM attachments WHERE id = ?')
      .get('att-missing-file');
    assert.equal(goneRow, undefined);

    // Failed-unlink DB row was rolled back and preserved for recoverability
    const preservedRow = env.db
      .prepare('SELECT id FROM attachments WHERE id = ?')
      .get('att-fs-error');
    assert.ok(preservedRow);
    assert.equal(fs.existsSync(path.join(env.uploadsDir, lockedFile)), true);
  } finally {
    env.cleanup();
  }
});

test('Orphan cleanup scheduler runs on startup and periodic interval without waiting 6 hours', async () => {
  const env = createTempEnv();
  const oldIso = new Date(Date.now() - DEFAULT_ORPHAN_MAX_AGE_MS - 60_000).toISOString();

  try {
    const file1 = 'startup-orphan.png';
    fs.writeFileSync(path.join(env.uploadsDir, file1), Buffer.from([1]));
    insertAttachmentRow(env.db, {
      id: 'att-startup',
      incidentId: null,
      storedFilename: file1,
      createdAt: oldIso,
    });

    const scheduler = startOrphanCleanupScheduler({
      db: env.db,
      uploadsDir: env.uploadsDir,
      intervalMs: 120,
      runOnStartup: true,
    });

    try {
      // Startup cleanup already removed file1
      assert.equal(fs.existsSync(path.join(env.uploadsDir, file1)), false);

      // Insert another orphan and wait for one short interval tick
      const file2 = 'periodic-orphan.png';
      fs.writeFileSync(path.join(env.uploadsDir, file2), Buffer.from([2]));
      insertAttachmentRow(env.db, {
        id: 'att-periodic',
        incidentId: null,
        storedFilename: file2,
        createdAt: oldIso,
      });

      await new Promise((r) => setTimeout(r, 250));
      assert.equal(fs.existsSync(path.join(env.uploadsDir, file2)), false);
    } finally {
      scheduler.stop();
    }
  } finally {
    env.cleanup();
  }
});
