import fs from 'fs';
import type { NextFunction, Request, Response } from 'express';
import { deleteLead, listLeads } from './leads';
import { listDocuments, deleteDocument } from './kb/index';

/**
 * Public-demo guardrails. Enabled with DEMO_MODE=true.
 * - per-IP rate limit on the LLM endpoints (protects the OpenRouter key)
 * - periodic reset of visitor data, so customers never read each other's matters
 * - a cap on how many documents a visitor can index (protects the LlamaParse credits)
 */

export function demoEnabled(): boolean {
  return process.env.DEMO_MODE === 'true';
}

export function demoResetHours(): number {
  const raw = Number(process.env.DEMO_RESET_HOURS);
  return Number.isFinite(raw) && raw > 0 ? raw : 6;
}

export function demoKbLimit(): number {
  const raw = Number(process.env.DEMO_KB_LIMIT);
  return Number.isFinite(raw) && raw > 0 ? raw : 5;
}

const WINDOW_MS = 10 * 60_000;

function windowLimit(): number {
  const raw = Number(process.env.RATE_LIMIT_PER_10MIN);
  return Number.isFinite(raw) && raw > 0 ? raw : 60;
}

const hits = new Map<string, number[]>();

function clientIp(req: Request): string {
  const forwarded = req.headers['x-forwarded-for'];
  if (typeof forwarded === 'string' && forwarded.length) return forwarded.split(',')[0].trim();
  return req.ip ?? 'unknown';
}

export function rateLimit(req: Request, res: Response, next: NextFunction) {
  if (!demoEnabled()) return next();
  const now = Date.now();
  const ip = clientIp(req);
  const recent = (hits.get(ip) ?? []).filter((t) => now - t < WINDOW_MS);
  const limit = windowLimit();

  if (recent.length >= limit) {
    const retryMinutes = Math.ceil((WINDOW_MS - (now - recent[0])) / 60_000);
    return res.status(429).json({
      error: `This demo allows ${limit} AI requests every ten minutes. Please try again in about ${retryMinutes} minute${retryMinutes === 1 ? '' : 's'}.`,
    });
  }

  recent.push(now);
  hits.set(ip, recent);

  // Keep the map from growing without bound.
  if (hits.size > 5000) {
    for (const [key, times] of hits) {
      if (!times.some((t) => now - t < WINDOW_MS)) hits.delete(key);
    }
  }
  return next();
}

/** Deletes visitor-created matters older than the reset window. Seeded demo matters are kept. */
export function resetVisitorData(): number {
  const cutoff = Date.now() - demoResetHours() * 3_600_000;
  let removed = 0;
  for (const lead of listLeads()) {
    if (lead.id.startsWith('lead_demo')) continue;
    if (new Date(lead.timestamp).getTime() < cutoff) {
      if (deleteLead(lead.id)) removed += 1;
    }
  }
  return removed;
}

export function trimKnowledgeBase(): number {
  if (!demoEnabled()) return 0;
  const docs = listDocuments();
  const limit = demoKbLimit();
  if (docs.length <= limit) return 0;
  let removed = 0;
  for (const doc of docs.slice(limit)) {
    if (deleteDocument(doc.id)) removed += 1;
  }
  return removed;
}

export function startDemoMaintenance() {
  if (!demoEnabled()) return;
  const run = () => {
    const matters = resetVisitorData();
    const docs = trimKnowledgeBase();
    if (matters || docs) {
      console.log(`[demo] reset ${matters} matter(s), trimmed ${docs} document(s)`);
    }
  };
  run();
  setInterval(run, 20 * 60_000).unref();
  console.log(`[demo] shared workspace: visitor data resets after ${demoResetHours()}h, AI limit ${windowLimit()} requests / 10 min`);
}

export function ensureDemoFiles(landingFile: string, demoDir: string, demoFile: string) {
  if (!fs.existsSync(landingFile) || !fs.existsSync(demoDir) || !fs.existsSync(demoFile)) {
    console.warn('[server] landing/ or demo-agency/ is missing; the demo surfaces will not be served');
  }
}