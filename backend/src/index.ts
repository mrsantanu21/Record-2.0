import dotenv from 'dotenv';
import path from 'node:path';
import fs from 'node:fs';
import express from 'express';
import { createDatabase } from './db.js';
import { createApp } from './app.js';
import { startOrphanCleanupScheduler } from './services/orphanCleanup.js';

// Load .env from cwd or parent workspace root when started from backend/
dotenv.config();
if (!process.env.COORDINATOR_ACCESS_CODE && !process.env.GEMINI_API_KEY) {
  const rootEnv = path.resolve('..', '.env');
  if (fs.existsSync(rootEnv)) {
    dotenv.config({ path: rootEnv });
  }
}

const PORT = Number(process.env.PORT || 3001);
const DB_PATH = path.resolve(process.env.DATABASE_PATH || './storage/record.db');
const UPLOADS_DIR = path.resolve(process.env.UPLOADS_DIR || './storage/uploads');

const db = createDatabase(DB_PATH);
const app = createApp({ db, uploadsDir: UPLOADS_DIR });

const cleanupScheduler = startOrphanCleanupScheduler({
  db,
  uploadsDir: UPLOADS_DIR,
  onError: (err) => {
    console.error('[Record 2.0 Cleanup] Orphaned draft upload cleanup error:', (err as Error).message);
  },
});

const candidateDistDirs = [
  path.resolve('./frontend/dist'),
  path.resolve('../frontend/dist'),
  path.resolve('./dist'),
];
const distDir = candidateDistDirs.find((d) => fs.existsSync(path.join(d, 'index.html')));
if (distDir) {
  app.use(express.static(distDir));
  app.get('*', (_req, res) => {
    res.sendFile(path.join(distDir, 'index.html'));
  });
}

const server = app.listen(PORT, '0.0.0.0', () => {
  console.log(`[Record 2.0 API] Listening on http://0.0.0.0:${PORT}`);
  console.log(`[Record 2.0 API] SQLite database: ${DB_PATH}`);
  console.log(
    `[Record 2.0 API] Gemini integration: ${process.env.GEMINI_API_KEY?.trim() ? 'configured' : 'UNAVAILABLE (missing GEMINI_API_KEY)'}`,
  );
  console.log(
    `[Record 2.0 API] Coordinator auth: ${process.env.COORDINATOR_ACCESS_CODE?.trim() ? 'configured' : 'UNCONFIGURED (fail-closed)'}`,
  );
});

function shutdown(signal: string) {
  console.log(`[Record 2.0 API] Received ${signal}, shutting down cleanly...`);
  cleanupScheduler.stop();
  server.close(() => {
    try {
      db.close();
    } catch {
      // ignore close errors during shutdown
    }
    process.exit(0);
  });
}

process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));
