import fs from 'node:fs';
import path from 'node:path';
import type { DatabaseSync } from 'node:sqlite';

export const DEFAULT_ORPHAN_MAX_AGE_MS = 24 * 60 * 60 * 1000; // 24 hours
export const DEFAULT_CLEANUP_INTERVAL_MS = 6 * 60 * 60 * 1000; // 6 hours

export interface OrphanCleanupOptions {
  db: DatabaseSync;
  uploadsDir: string;
  maxAgeMs?: number;
  now?: () => number;
  unlinkFile?: (filePath: string) => void;
}

export interface OrphanCleanupResult {
  scannedCount: number;
  removedCount: number;
  missingFileCount: number;
  errors: Array<{ attachmentId: string; message: string }>;
}

function isContainedInDir(baseDir: string, targetPath: string): boolean {
  const resolvedBase = path.resolve(baseDir);
  const resolvedTarget = path.resolve(targetPath);
  return resolvedTarget.startsWith(`${resolvedBase}${path.sep}`);
}

/**
 * Safely deletes unattached draft uploads (`incident_id IS NULL`) older than `maxAgeMs`.
 * Uses BEGIN IMMEDIATE + per-row SAVEPOINT so DB metadata is rolled back if physical
 * file deletion fails (excluding ENOENT), preserving recoverability and preventing races
 * with active incident creation.
 */
export function cleanupOrphanedDraftUploads(
  options: OrphanCleanupOptions,
): OrphanCleanupResult {
  const {
    db,
    uploadsDir,
    maxAgeMs = DEFAULT_ORPHAN_MAX_AGE_MS,
    now = Date.now,
    unlinkFile = (p) => fs.unlinkSync(p),
  } = options;

  const cutoffIso = new Date(now() - maxAgeMs).toISOString();
  const result: OrphanCleanupResult = {
    scannedCount: 0,
    removedCount: 0,
    missingFileCount: 0,
    errors: [],
  };

  db.exec('BEGIN IMMEDIATE;');
  try {
    const candidates = db
      .prepare(
        'SELECT id, stored_filename FROM attachments WHERE incident_id IS NULL AND created_at < ?',
      )
      .all(cutoffIso) as Array<{ id: string; stored_filename: string }>;

    result.scannedCount = candidates.length;
    const deleteStmt = db.prepare(
      'DELETE FROM attachments WHERE id = ? AND incident_id IS NULL',
    );

    for (const row of candidates) {
      const id = String(row.id);
      const storedFilename = String(row.stored_filename);
      const safeName = path.basename(storedFilename);
      const targetPath = path.resolve(uploadsDir, safeName);

      if (!safeName || safeName !== storedFilename || !isContainedInDir(uploadsDir, targetPath)) {
        result.errors.push({
          attachmentId: id,
          message: 'Skipped unsafe or invalid attachment filename.',
        });
        continue;
      }

      db.exec('SAVEPOINT sp_orphan_cleanup;');
      try {
        const delRes = deleteStmt.run(id);
        if (delRes.changes === 0) {
          db.exec('RELEASE SAVEPOINT sp_orphan_cleanup;');
          continue;
        }

        try {
          unlinkFile(targetPath);
        } catch (fsErr) {
          const code = (fsErr as NodeJS.ErrnoException)?.code;
          if (code === 'ENOENT') {
            result.missingFileCount += 1;
          } else {
            throw fsErr;
          }
        }

        db.exec('RELEASE SAVEPOINT sp_orphan_cleanup;');
        result.removedCount += 1;
      } catch (rowErr) {
        try {
          db.exec('ROLLBACK TO SAVEPOINT sp_orphan_cleanup;');
          db.exec('RELEASE SAVEPOINT sp_orphan_cleanup;');
        } catch {
          // ignore savepoint rollback failure
        }
        result.errors.push({
          attachmentId: id,
          message: (rowErr as Error).message || 'Failed to remove orphaned file.',
        });
      }
    }

    db.exec('COMMIT;');
  } catch (err) {
    try {
      db.exec('ROLLBACK;');
    } catch {
      // ignore rollback error
    }
    throw err;
  }

  return result;
}

export interface OrphanCleanupScheduler {
  runNow: () => OrphanCleanupResult;
  stop: () => void;
}

export function startOrphanCleanupScheduler(
  options: OrphanCleanupOptions & {
    intervalMs?: number;
    runOnStartup?: boolean;
    onError?: (err: unknown) => void;
  },
): OrphanCleanupScheduler {
  const intervalMs = Math.max(100, options.intervalMs ?? DEFAULT_CLEANUP_INTERVAL_MS);
  const runOnStartup = options.runOnStartup ?? true;

  const runNow = () => {
    try {
      return cleanupOrphanedDraftUploads(options);
    } catch (err) {
      options.onError?.(err);
      return {
        scannedCount: 0,
        removedCount: 0,
        missingFileCount: 0,
        errors: [{ attachmentId: 'scheduler', message: (err as Error).message }],
      };
    }
  };

  if (runOnStartup) {
    runNow();
  }

  const timer = setInterval(() => {
    runNow();
  }, intervalMs);
  timer.unref();

  return {
    runNow,
    stop: () => clearInterval(timer),
  };
}
