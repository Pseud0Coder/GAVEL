import type { KbCitation } from '../src/types';

const DEFAULT_MODEL = 'deepseek/deepseek-v4-flash';
const DEFAULT_EMBEDDING_MODEL = 'voyageai/voyage-4-lite';

export interface ChatTurn {
  role: 'system' | 'user' | 'assistant';
  content: string;
}

export interface CompletionOptions {
  messages: ChatTurn[];
  model?: string;
  temperature?: number;
  maxTokens?: number;
  /** JSON Schema for structured outputs. */
  schema?: { name: string; schema: Record<string, unknown> };
  /** Reasoning effort hint; DeepSeek V4.1 defaults to high. */
  reasoningEffort?: 'low' | 'high' | 'max';
  timeoutMs?: number;
}

export interface CompletionResult {
  text: string;
  model: string;
  usage?: { promptTokens: number; completionTokens: number; costUsd?: number };
}

/** Only providers that do not keep or train on prompts. OPENROUTER_ZDR=true also demands zero retention. */
function providerRules(): Record<string, unknown> {
  return { data_collection: 'deny', ...(process.env.OPENROUTER_ZDR === 'true' ? { zdr: true } : {}) };
}

function apiKey(): string | null {
  const key = process.env.OPENROUTER_API_KEY?.trim();
  if (!key || key === 'MY_OPENROUTER_API_KEY') return null;
  return key;
}

export function isConfigured(): boolean {
  return apiKey() !== null;
}

export function mainModel(): string {
  return process.env.OPENROUTER_MODEL?.trim() || DEFAULT_MODEL;
}

export function extractionModel(): string {
  return process.env.OPENROUTER_EXTRACTION_MODEL?.trim() || mainModel();
}

export function embeddingModel(): string {
  const raw = process.env.KB_EMBEDDING_MODEL?.trim();
  if (raw === 'off' || raw === 'none') return '';
  return raw || DEFAULT_EMBEDDING_MODEL;
}

export function baseUrl(): string {
  return (process.env.OPENROUTER_BASE_URL?.trim() || 'https://openrouter.ai/api/v1').replace(/\/$/, '');
}

function headers(): Record<string, string> {
  const key = apiKey() ?? '';
  return {
    Authorization: `Bearer ${key}`,
    'Content-Type': 'application/json',
    'HTTP-Referer': process.env.OPENROUTER_APP_URL?.trim() || 'http://localhost:3000',
    'X-OpenRouter-Title': process.env.OPENROUTER_APP_TITLE?.trim() || 'GAVEL Legal Intake',
  };
}

async function fetchWithTimeout(url: string, init: RequestInit, timeoutMs: number): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...init, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

async function postJson(path: string, body: unknown, timeoutMs: number): Promise<any> {
  let lastError: unknown = null;
  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      const res = await fetchWithTimeout(`${baseUrl()}${path}`, {
        method: 'POST',
        headers: headers(),
        body: JSON.stringify({ ...(body as object), provider: providerRules() }),
      }, timeoutMs);
      if (res.status === 429 || res.status >= 500) {
        const text = await res.text();
        lastError = new Error(`OpenRouter ${res.status}: ${text.slice(0, 300)}`);
        await new Promise((r) => setTimeout(r, 800 * (attempt + 1)));
        continue;
      }
      if (!res.ok) {
        const text = await res.text();
        throw new Error(`OpenRouter ${res.status}: ${text.slice(0, 500)}`);
      }
      return await res.json();
    } catch (err) {
      if (err instanceof Error && err.message.startsWith('OpenRouter')) throw err;
      lastError = err;
      await new Promise((r) => setTimeout(r, 600 * (attempt + 1)));
    }
  }
  throw lastError instanceof Error ? lastError : new Error('OpenRouter request failed');
}

function readCompletion(payload: any, fallbackModel: string): CompletionResult {
  const choice = payload?.choices?.[0];
  const text: string = choice?.message?.content ?? '';
  const usage = payload?.usage
    ? {
        promptTokens: payload.usage.prompt_tokens ?? 0,
        completionTokens: payload.usage.completion_tokens ?? 0,
        costUsd: payload.usage.cost,
      }
    : undefined;
  return { text, model: payload?.model ?? fallbackModel, usage };
}

export async function complete(options: CompletionOptions): Promise<CompletionResult> {
  if (!isConfigured()) throw new Error('OPENROUTER_API_KEY is not configured');

  const model = options.model || mainModel();
  const body: Record<string, unknown> = {
    model,
    messages: options.messages,
  };
  if (options.temperature !== undefined) body.temperature = options.temperature;
  if (options.maxTokens !== undefined) body.max_tokens = options.maxTokens;
  if (options.reasoningEffort) body.reasoning = { effort: options.reasoningEffort };
  if (options.schema) {
    body.response_format = {
      type: 'json_schema',
      json_schema: { name: options.schema.name, strict: true, schema: options.schema.schema },
    };
  }

  const timeoutMs = options.timeoutMs ?? 90_000;
  const payload = await postJson('/chat/completions', body, timeoutMs);
  return readCompletion(payload, model);
}

/**
 * Structured JSON call with graceful degradation:
 * strict json_schema -> json_object -> best-effort brace extraction.
 */
export async function completeJson<T>(options: CompletionOptions & { schema: NonNullable<CompletionOptions['schema']> }): Promise<T> {
  const attempts: Array<NonNullable<CompletionOptions['schema']> | undefined> = [
    options.schema,
    undefined,
  ];

  let lastError: unknown = null;
  for (const schema of attempts) {
    try {
      const body: Record<string, unknown> = {
        model: options.model || extractionModel(),
        messages: options.messages,
        temperature: options.temperature ?? 0,
        max_tokens: options.maxTokens ?? 1200,
        response_format: schema
          ? { type: 'json_schema', json_schema: { name: schema.name, strict: true, schema: schema.schema } }
          : { type: 'json_object' },
      };
      if (options.reasoningEffort) body.reasoning = { effort: options.reasoningEffort };

      const payload = await postJson('/chat/completions', body, options.timeoutMs ?? 90_000);
      const text = readCompletion(payload, options.model || extractionModel()).text;
      const parsed = extractJson(text);
      if (parsed) return parsed as T;
      lastError = new Error('Model returned unparseable JSON');
    } catch (err) {
      lastError = err;
    }
  }
  throw lastError instanceof Error ? lastError : new Error('Structured completion failed');
}

export function extractJson(text: string): unknown | null {
  const trimmed = text.trim();
  if (!trimmed) return null;
  const candidates = [trimmed];
  const fenced = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fenced) candidates.push(fenced[1].trim());
  const first = trimmed.indexOf('{');
  const last = trimmed.lastIndexOf('}');
  if (first !== -1 && last > first) candidates.push(trimmed.slice(first, last + 1));
  for (const candidate of candidates) {
    try {
      return JSON.parse(candidate);
    } catch {
      // try next candidate
    }
  }
  return null;
}

export async function embedTexts(texts: string[], modelOverride?: string): Promise<number[][]> {
  const model = modelOverride ?? embeddingModel();
  if (!model) throw new Error('Embeddings disabled (KB_EMBEDDING_MODEL=off)');
  if (!isConfigured()) throw new Error('OPENROUTER_API_KEY is not configured');
  if (!texts.length) return [];

  const payload = await postJson('/embeddings', {
    model,
    input: texts,
    encoding_format: 'float',
  }, 60_000);

  const rows: Array<{ index: number; embedding: number[] }> = payload?.data ?? [];
  return rows
    .slice()
    .sort((a, b) => a.index - b.index)
    .map((row) => row.embedding);
}

export function citationsFromText(text: string, known: KbCitation[]): KbCitation[] {
  if (!text.includes('[KB:')) return known;
  const referenced = new Set<string>();
  const regex = /\[KB:([^\]]+)\]/g;
  let match: RegExpExecArray | null;
  while ((match = regex.exec(text)) !== null) referenced.add(match[1].toLowerCase());
  const filtered = known.filter((c) =>
    [...referenced].some((ref) => ref.includes(c.docName.toLowerCase().slice(0, 24))),
  );
  return filtered.length ? filtered : known;
}
