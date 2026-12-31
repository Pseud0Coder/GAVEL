import express from 'express';
import { blockCrossSite, requireUser } from './auth';
import { aiRequestLimit, perIp } from './limits';
import { accountRouter } from './routes/account';
import { authRouter } from './routes/auth';
import { chatRouter } from './routes/chat';
import { intakeRouter } from './routes/intake';
import { kbRouter } from './routes/kb';
import { leadsRouter } from './routes/leads';
import { statusRouter } from './routes/status';
import { webhookRouter } from './routes/webhooks';

/** The API without a port or any pages, so tests can run it directly. */
export function createApi(): express.Express {
  const app = express();
  app.disable('x-powered-by');
  // Set TRUST_PROXY to the number of proxies in front (1 on most hosts), or every visitor shares one rate limit.
  app.set('trust proxy', Number(process.env.TRUST_PROXY) || 0);

  app.use((_req, res, next) => {
    res.set({ 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'same-origin', 'X-Frame-Options': 'SAMEORIGIN' });
    next();
  });
  app.use('/api', (_req, res, next) => {
    res.set('Cache-Control', 'no-store');
    next();
  });

  // Signed by the sender rather than by a session.
  app.use('/api', webhookRouter);

  app.use('/api', blockCrossSite, express.json({ limit: '1mb' }));
  app.use('/api', authRouter);
  app.use('/api/public', (req, res, next) => (req.method === 'POST' ? perIp('public', aiRequestLimit)(req, res, next) : next()));
  app.use('/api', intakeRouter);
  app.use('/api/public', (_req, res) => res.status(404).json({ error: 'Unknown endpoint' }));

  // Everything below needs a signed-in user and only ever reads that user's firm.
  app.use('/api', requireUser);
  app.use('/api', statusRouter, accountRouter, leadsRouter, kbRouter);
  app.use('/api/chat', perIp('chat', aiRequestLimit));
  app.use('/api', chatRouter);
  app.use('/api', (_req, res) => res.status(404).json({ error: 'Unknown endpoint' }));

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  app.use((err: any, _req: express.Request, res: express.Response, next: express.NextFunction) => {
    if (res.headersSent) return next(err);
    const status = err?.status >= 400 && err.status < 500 ? err.status : 500;
    if (status === 500) console.error('[server] unhandled error:', err);
    res.status(status).json({ error: status === 500 ? 'Something went wrong. Please try again.' : 'The request could not be read.' });
  });
  return app;
}
