import express from 'express';
import fs from 'fs';
import path from 'path';
import dotenv from 'dotenv';
import { createServer as createViteServer } from 'vite';
import { chatRouter } from './server/routes/chat';
import { intakeRouter } from './server/routes/intake';
import { leadsRouter } from './server/routes/leads';
import { configRouter } from './server/routes/config';
import { kbRouter } from './server/routes/kb';
import { statusRouter } from './server/routes/status';
import { isConfigured as openrouterConfigured, mainModel } from './server/openrouter';
import { isConfigured as llamaConfigured } from './server/kb/llamaparse';
import { getConfig } from './server/config';
import { demoEnabled, rateLimit, startDemoMaintenance, ensureDemoFiles } from './server/demo';

dotenv.config();

const app = express();
const PORT = Number(process.env.PORT) || 3000;

const LANDING_FILE = path.join(process.cwd(), 'landing', 'index.html');
const DEMO_DIR = path.join(process.cwd(), 'demo-agency');
const DEMO_FILE = path.join(DEMO_DIR, 'index.html');
const APP_HTML = path.join(process.cwd(), 'index.html');
const DIST_DIR = path.join(process.cwd(), 'dist');

ensureDemoFiles(LANDING_FILE, DEMO_DIR, DEMO_FILE);

app.use(express.json({ limit: '2mb' }));

// ---------------------------------------------------------------------------
// API
// ---------------------------------------------------------------------------
app.use('/api', statusRouter);
app.use('/api', configRouter);
app.use('/api', leadsRouter);
app.use('/api', kbRouter);
app.use('/api', rateLimit, intakeRouter);
app.use('/api', rateLimit, chatRouter);
app.use('/api', (_req, res) => {
  res.status(404).json({ error: 'Unknown endpoint' });
});

// ---------------------------------------------------------------------------
// Public surfaces
//   /      landing page
//   /desk  advocate desk (app)
//   /demo  client-facing demo agency website
// ---------------------------------------------------------------------------
app.get('/', (_req, res) => res.sendFile(LANDING_FILE));

app.use('/demo', express.static(DEMO_DIR, { index: 'index.html' }));

// eslint-disable-next-line @typescript-eslint/no-explicit-any
app.use((err: any, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
  console.error('[server] unhandled error:', err);
  res.status(500).json({ error: err?.message ?? 'Internal server error' });
});

async function start() {
  if (process.env.NODE_ENV !== 'production') {
    // Vite serves modules and transforms the desk HTML; our handlers keep control of routing.
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'custom',
    });
    app.use(vite.middlewares);

    app.get(['/desk', '/desk/*'], async (req, res, next) => {
      try {
        const raw = await fs.promises.readFile(APP_HTML, 'utf8');
        const html = await vite.transformIndexHtml(req.originalUrl, raw);
        res.status(200).set({ 'Content-Type': 'text/html' }).end(html);
      } catch (err) {
        next(err);
      }
    });
  } else {
    app.use('/assets', express.static(path.join(DIST_DIR, 'assets')));
    app.use(express.static(DIST_DIR, { index: false }));
    app.get(['/desk', '/desk/*'], (_req, res) => res.sendFile(path.join(DIST_DIR, 'index.html')));
  }

  // Anything else lands on the marketing page rather than a dead end.
  app.get('*', (_req, res) => res.sendFile(LANDING_FILE));

  startDemoMaintenance();

  app.listen(PORT, '0.0.0.0', () => {
    const config = getConfig();
    const mode = openrouterConfigured() ? `live · ${mainModel()}` : 'simulation (no OPENROUTER_API_KEY)';
    console.log('');
    console.log(`  GAVEL — ${config.firmName}`);
    console.log(`  http://localhost:${PORT}`);
    console.log('');
    console.log(`  /       landing page`);
    console.log(`  /desk   advocate desk`);
    console.log(`  /demo   client-facing demo agency site`);
    console.log('');
    console.log(`  model      ${mode}`);
    console.log(`  embeddings ${process.env.KB_EMBEDDING_MODEL?.trim() || 'voyageai/voyage-4-lite'}`);
    console.log(`  llamaparse ${llamaConfigured() ? 'connected' : 'not configured (knowledge base disabled)'}`);
    console.log(`  demo mode  ${demoEnabled() ? 'on (shared workspace, rate limited)' : 'off'}`);
    console.log('');
  });
}

start();