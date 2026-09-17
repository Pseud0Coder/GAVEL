/**
 * LlamaParse (LlamaCloud) REST client.
 *
 * Flow (v2 API):
 *   1. POST /api/v1/beta/files                multipart upload  -> { id }
 *   2. POST /api/v2/parse                     { file_id, tier } -> { id }
 *   3. GET  /api/v2/parse/{job}?expand=markdown   poll job.status -> COMPLETED | FAILED | CANCELLED
 */

const DEFAULT_BASE = 'https://api.cloud.llamaindex.ai';

export interface ParsedPage {
  page: number;
  markdown: string;
}

export interface ParseResult {
  jobId: string;
  pages: ParsedPage[];
}

export type ParseTier = 'cost_effective' | 'agentic' | 'agentic_plus';

export const PARSE_TIERS: { value: ParseTier; label: string }[] = [
  { value: 'cost_effective', label: 'Cost effective — text-heavy documents' },
  { value: 'agentic', label: 'Agentic — visually rich documents' },
  { value: 'agentic_plus', label: 'Agentic+ — hardest layouts, max accuracy' },
];

export function defaultTier(): ParseTier {
  const raw = process.env.LLAMA_PARSE_TIER?.trim() as ParseTier | undefined;
  return raw && PARSE_TIERS.some((t) => t.value === raw) ? raw : 'cost_effective';
}

function apiKey(): string | null {
  const key = process.env.LLAMA_CLOUD_API_KEY?.trim();
  if (!key || key === 'MY_LLAMA_CLOUD_API_KEY') return null;
  return key;
}

export function isConfigured(): boolean {
  return apiKey() !== null;
}

function base(): string {
  return (process.env.LLAMA_CLOUD_BASE_URL?.trim() || DEFAULT_BASE).replace(/\/$/, '');
}

function authHeaders(): Record<string, string> {
  return { Authorization: `Bearer ${apiKey() ?? ''}` };
}

async function withTimeout<T>(fn: (signal: AbortSignal) => Promise<T>, ms: number): Promise<T> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), ms);
  try {
    return await fn(controller.signal);
  } finally {
    clearTimeout(timer);
  }
}

async function uploadFile(buffer: Buffer, filename: string): Promise<string> {
  const apiKeyValue = apiKey();
  if (!apiKeyValue) throw new Error('LLAMA_CLOUD_API_KEY is not configured');

  const form = new FormData();
  form.append('purpose', 'parse');
  form.append('file', new Blob([new Uint8Array(buffer)], { type: 'application/pdf' }), filename);

  const res = await withTimeout(
    (signal) =>
      fetch(`${base()}/api/v1/beta/files`, {
        method: 'POST',
        headers: authHeaders(),
        body: form,
        signal,
      }),
    60_000,
  );
  if (!res.ok) {
    throw new Error(`LlamaParse upload failed (${res.status}): ${(await res.text()).slice(0, 300)}`);
  }
  const payload = (await res.json()) as { id: string };
  return payload.id;
}

async function startJob(fileId: string, tier: ParseTier): Promise<string> {
  const res = await withTimeout(
    (signal) =>
      fetch(`${base()}/api/v2/parse`, {
        method: 'POST',
        headers: { ...authHeaders(), 'Content-Type': 'application/json' },
        body: JSON.stringify({ file_id: fileId, tier, version: 'latest' }),
        signal,
      }),
    30_000,
  );
  if (!res.ok) {
    throw new Error(`LlamaParse job start failed (${res.status}): ${(await res.text()).slice(0, 300)}`);
  }
  const payload = (await res.json()) as { id: string };
  return payload.id;
}

interface JobStatus {
  status: string;
  error?: string;
}

async function fetchJob(jobId: string, expand: boolean): Promise<any> {
  const url = `${base()}/api/v2/parse/${jobId}${expand ? '?expand=markdown' : ''}`;
  const res = await withTimeout(
    (signal) => fetch(url, { headers: authHeaders(), signal }),
    30_000,
  );
  if (!res.ok) {
    throw new Error(`LlamaParse result fetch failed (${res.status}): ${(await res.text()).slice(0, 300)}`);
  }
  return res.json();
}

const TERMINAL = new Set(['COMPLETED', 'FAILED', 'CANCELLED']);

export async function parsePdf(
  buffer: Buffer,
  filename: string,
  tier: ParseTier = defaultTier(),
  options: { pollMs?: number; maxWaitMs?: number; onStage?: (stage: string) => void } = {},
): Promise<ParseResult> {
  const pollMs = options.pollMs ?? 2500;
  const maxWaitMs = options.maxWaitMs ?? 5 * 60_000;

  options.onStage?.('Uploading to LlamaParse');
  const fileId = await uploadFile(buffer, filename);

  options.onStage?.('Queueing parse job');
  const jobId = await startJob(fileId, tier);

  options.onStage?.('Parsing document');
  const deadline = Date.now() + maxWaitMs;
  while (Date.now() < deadline) {
    await new Promise((r) => setTimeout(r, pollMs));
    const payload = await fetchJob(jobId, false);
    const job: JobStatus = payload?.job ?? {};
    if (job.status && TERMINAL.has(job.status)) {
      if (job.status !== 'COMPLETED') {
        throw new Error(`LlamaParse job ${job.status.toLowerCase()}${job.error ? `: ${job.error}` : ''}`);
      }
      break;
    }
    options.onStage?.(`Parsing document (${String(job.status ?? 'PENDING').toLowerCase()})`);
  }
  if (Date.now() >= deadline) throw new Error('LlamaParse job timed out');

  const result = await fetchJob(jobId, true);
  const pages: ParsedPage[] = (result?.markdown?.pages ?? [])
    .map((p: any) => ({ page: Number(p?.page_number ?? 0) || 1, markdown: String(p?.markdown ?? '') }))
    .filter((p: ParsedPage) => p.markdown.trim().length > 0);

  if (!pages.length) throw new Error('LlamaParse returned no markdown content');

  return { jobId, pages };
}
