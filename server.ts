import 'dotenv/config';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express, { type NextFunction, type Request, type Response } from 'express';
import { initDatabase } from './src/server/db/database.ts';
import { createApiRouter } from './src/server/routes/api.ts';
import { seedDefaultWorkspace } from './src/server/services/seedDefaults.ts';
import { syncToolsWithDatabase } from './src/server/services/toolRegistry.ts';
import { logger } from './src/server/utils/logger.ts';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

export async function createApp(options?: {
  dbPath?: string;
  toolsDir?: string;
  seed?: boolean;
}) {
  const app = express();
  app.use(express.json({ limit: '1mb' }));

  const dbPath = options?.dbPath ?? path.join(__dirname, 'data/agents.db');
  const toolsDir = options?.toolsDir ?? path.join(__dirname, 'src/tools');

  const db = initDatabase(dbPath);
  const loadedToolsMap = await syncToolsWithDatabase(db, toolsDir);

  if (options?.seed !== false) {
    seedDefaultWorkspace(db, loadedToolsMap);
  }

  app.use('/api', createApiRouter(db, loadedToolsMap, { toolsDir }));

  // Handle malformed JSON request bodies cleanly
  app.use((err: Error & { status?: number }, _req: Request, res: Response, next: NextFunction) => {
    if (err instanceof SyntaxError && err.status === 400) {
      return res.status(400).json({ error: 'Invalid JSON request body.' });
    }
    next(err);
  });

  return { app, db, loadedToolsMap };
}

async function startServer() {
  const { app, loadedToolsMap } = await createApp();
  const isProd = process.env.NODE_ENV === 'production';

  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.join(__dirname, 'dist');
    if (fs.existsSync(distDir)) {
      app.use(express.static(distDir));
      app.get('/{*splat}', (_req, res) => {
        res.sendFile(path.join(distDir, 'index.html'));
      });
    }
  }

  const PORT = Number(process.env.PORT) || 3000;
  app.listen(PORT, '0.0.0.0', () => {
    logger.info('server', `AgentForge Studio listening on http://localhost:${PORT}`, {
      mode: isProd ? 'production' : 'development',
      tools: Array.from(loadedToolsMap.keys()),
    });
  });
}

// Start HTTP server only when executed as entrypoint
const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  startServer().catch((err) => {
    logger.error('server', 'Failed to start server', {
      error: err instanceof Error ? err.message : String(err),
    });
    process.exit(1);
  });
}
