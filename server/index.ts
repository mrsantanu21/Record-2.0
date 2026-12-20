import 'dotenv/config';
import path from 'node:path';
import fs from 'node:fs';
import express from 'express';
import { createDatabase } from './db.js';
import { createApp } from './app.js';
import { startOrphanCleanupScheduler } from './services/orphanCleanup.js';

const PORT = Number(process.env.PORT || 3001);
const DB_PATH = path.resolve(process.env.DATABASE_PATH || './data/record.db');
const UPLOADS_DIR = path.resolve(process.env.UPLOADS_DIR || './uploads');

const db = createDatabase(DB_PATH);
const app = createApp({ db, uploadsDir: UPLOADS_DIR });

const cleanupScheduler = startOrphanCleanupScheduler({
  db,
  uploadsDir: UPLOADS_DIR,
  onError: (err) => {
    console.error('[Record 2.0 Cleanup] Orphaned draft upload cleanup error:', (err as Error).message);
  },
});

const distDir = path.resolve('./dist');
if (fs.existsSync(distDir)) {
  app.use(express.static(distDir));
  app.get('*', (_req, res) => {
    res.sendFile(path.join(distDir, 'index.html'));
  });
}

const server = app.listen(PORT, () => {
  console.log(`[Record 2.0 API] Listening on http://localhost:${PORT}`);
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
