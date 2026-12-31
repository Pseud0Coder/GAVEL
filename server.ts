import express, { type NextFunction, type Request, type Response } from 'express';
import fs from 'fs';
import path from 'path';
import dotenv from 'dotenv';
import { createApi } from './server/app';
import { db } from './server/db';
import { demoEnabled, setUpDemo, startDemoMaintenance } from './server/demo';
import { firmBySlug } from './server/firms';
import { failInterruptedParses } from './server/kb/index';
import { isConfigured as openrouterConfigured, mainModel } from './server/openrouter';
import { paymentsReady } from './server/billing';
import { whatsappReady } from './server/whatsapp';

dotenv.config();

const PORT = Number(process.env.PORT) || 3000;

const LANDING_FILE = path.join(process.cwd(), 'landing', 'index.html');
const CLIENT_FILE = path.join(process.cwd(), 'client-intake', 'index.html');
const APP_HTML = path.join(process.cwd(), 'index.html');
const DIST_DIR = path.join(process.cwd(), 'dist');

const app = createApi();

// ---------------------------------------------------------------------------
// Pages
//   /          landing page
//   /desk      advocate desk (sign-in required)
//   /f/<firm>  that firm's public enquiry page
//   /demo      the same page for the made-up demo firm (DEMO_MODE=true only)
// ---------------------------------------------------------------------------
app.get('/', (_req, res) => res.sendFile(LANDING_FILE));

app.get('/demo', (_req, res) => (demoEnabled() ? res.sendFile(CLIENT_FILE) : res.redirect('/')));

app.get('/f/:slug', (req, res) => {
  const firm = firmBySlug(req.params.slug);
  if (!firm || firm.isDemo) return res.status(404).type('text/plain').send('This enquiry page does not exist.');
  res.sendFile(CLIENT_FILE);
});

async function start() {
  if (process.env.NODE_ENV !== 'production') {
    // Vite serves modules and transforms the desk HTML; our handlers keep control of routing.
    const { createServer } = await import('vite');
    const vite = await createServer({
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

  app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    console.error('[server] page failed:', err);
    res.status(500).type('text/plain').send('Something went wrong. Please try again.');
  });

  db();
  failInterruptedParses();
  await setUpDemo();
  startDemoMaintenance();

  app.listen(PORT, '0.0.0.0', () => {
    const state = (ready: boolean) => (ready ? 'ready' : 'not set up');
    console.log(`
  GAVEL  http://localhost:${PORT}

  /desk       advocate desk (sign in)
  /f/<firm>   a firm's public enquiry page
  /demo       ${demoEnabled() ? 'made-up demo firm' : 'off (DEMO_MODE=false)'}

  new firms   ${process.env.SIGNUP_CODE?.trim() ? 'open with the access code' : 'closed (set SIGNUP_CODE to open)'}
  model       ${openrouterConfigured() ? mainModel() : 'none, fixed questions only'}
  whatsapp    ${state(whatsappReady())}
  payments    ${state(paymentsReady())}
`);
  });
}

void start();
