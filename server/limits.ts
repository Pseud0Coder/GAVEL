import type { NextFunction, Request, Response } from 'express';

const WINDOW_MS = 10 * 60_000;
const hits = new Map<string, number[]>();

setInterval(() => {
  const cutoff = Date.now() - WINDOW_MS;
  for (const [key, times] of hits) if (times[times.length - 1] < cutoff) hits.delete(key);
}, WINDOW_MS).unref();

/** Counts one attempt. Returns false once the key has used its allowance for the last ten minutes. */
export function allow(key: string, limit: number): boolean {
  const now = Date.now();
  const recent = (hits.get(key) ?? []).filter((t) => now - t < WINDOW_MS);
  if (recent.length >= limit) return false;
  recent.push(now);
  hits.set(key, recent);
  return true;
}

export function perIp(name: string, limit: () => number) {
  return (req: Request, res: Response, next: NextFunction) => {
    // req.ip only honours X-Forwarded-For when TRUST_PROXY is set, so the header cannot be used to dodge this.
    if (allow(`${name}:${req.ip}`, limit())) return next();
    res.status(429).json({ error: 'Too many requests. Please try again in about ten minutes.' });
  };
}

export function aiRequestLimit(): number {
  const raw = Number(process.env.RATE_LIMIT_PER_10MIN);
  return Number.isFinite(raw) && raw > 0 ? raw : 60;
}

const queues = new Map<string, Promise<unknown>>();

/** Runs work for one key in order, so two quick messages cannot overwrite each other's replies. */
export function inOrder<T>(key: string, work: () => Promise<T>): Promise<T> {
  const next = (queues.get(key) ?? Promise.resolve()).then(work, work);
  const settled = next.catch(() => {}).finally(() => {
    if (queues.get(key) === settled) queues.delete(key);
  });
  queues.set(key, settled);
  return next;
}
