import type { KbSearchHit } from '../../src/types';

export interface IndexedChunk {
  id: string;
  docId: string;
  docName: string;
  page: number | null;
  heading: string | null;
  text: string;
  embedding?: number[];
}

interface ChunkStats {
  tf: Map<string, number>;
  length: number;
  headingTokens: Set<string>;
}

const STOPWORDS = new Set([
  'the', 'a', 'an', 'and', 'or', 'but', 'if', 'then', 'than', 'that', 'this', 'these', 'those',
  'is', 'are', 'was', 'were', 'be', 'been', 'being', 'do', 'does', 'did', 'has', 'have', 'had',
  'of', 'in', 'on', 'at', 'to', 'for', 'from', 'by', 'with', 'without', 'as', 'into', 'about',
  'it', 'its', 'he', 'she', 'they', 'them', 'his', 'her', 'their', 'we', 'our', 'you', 'your',
  'i', 'me', 'my', 'not', 'no', 'nor', 'so', 'such', 'any', 'all', 'each', 'which', 'who',
  'whom', 'whose', 'when', 'where', 'how', 'what', 'will', 'would', 'can', 'could', 'should',
]);

export function tokenize(text: string): string[] {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9§#./-]+/g, ' ')
    .split(/\s+/)
    .map((t) => t.replace(/^[-./#]+|[-./#]+$/g, ''))
    .filter((t) => t.length > 1 && !STOPWORDS.has(t))
    .map(stem);
}

function stem(token: string): string {
  if (token.length <= 4) return token;
  if (token.endsWith('ies')) return `${token.slice(0, -3)}y`;
  if (token.endsWith('ses') || token.endsWith('xes') || token.endsWith('zes')) return token.slice(0, -2);
  if (token.endsWith('s') && !token.endsWith('ss') && !token.endsWith('us') && !token.endsWith('is')) return token.slice(0, -1);
  return token;
}

const stats = new WeakMap<IndexedChunk, ChunkStats>();

function chunkStats(chunk: IndexedChunk): ChunkStats {
  let cached = stats.get(chunk);
  if (!cached) {
    const tokens = tokenize(chunk.text);
    const tf = new Map<string, number>();
    for (const token of tokens) tf.set(token, (tf.get(token) ?? 0) + 1);
    cached = { tf, length: Math.max(tokens.length, 1), headingTokens: new Set(tokenize(chunk.heading ?? '')) };
    stats.set(chunk, cached);
  }
  return cached;
}

const K1 = 1.35;
const B = 0.72;
const HEADING_BOOST = 2.2;

export function bm25Scores(query: string, chunks: IndexedChunk[]): Map<string, number> {
  const queryTokens = [...new Set(tokenize(query))];
  const scores = new Map<string, number>();
  if (!queryTokens.length || !chunks.length) return scores;

  const df = new Map<string, number>();
  let totalLength = 0;
  for (const chunk of chunks) {
    const { tf, length } = chunkStats(chunk);
    totalLength += length;
    for (const token of queryTokens) {
      if (tf.has(token)) df.set(token, (df.get(token) ?? 0) + 1);
    }
  }
  const avgLength = totalLength / chunks.length;
  const N = chunks.length;

  for (const chunk of chunks) {
    const { tf, length, headingTokens } = chunkStats(chunk);
    let score = 0;
    for (const token of queryTokens) {
      const freq = tf.get(token) ?? 0;
      if (!freq) continue;
      const idf = Math.log(1 + (N - (df.get(token) ?? 0) + 0.5) / ((df.get(token) ?? 0) + 0.5));
      const norm = freq * (K1 + 1) / (freq + K1 * (1 - B + B * (length / avgLength)));
      score += idf * norm;
      if (headingTokens.has(token)) score += idf * HEADING_BOOST * 0.35;
    }
    if (score > 0) scores.set(chunk.id, score);
  }
  return scores;
}

export function cosineSimilarity(a: number[], b: number[]): number {
  let dot = 0;
  let normA = 0;
  let normB = 0;
  const len = Math.min(a.length, b.length);
  for (let i = 0; i < len; i += 1) {
    dot += a[i] * b[i];
    normA += a[i] * a[i];
    normB += b[i] * b[i];
  }
  if (!normA || !normB) return 0;
  return dot / (Math.sqrt(normA) * Math.sqrt(normB));
}

export interface RetrievalOptions {
  /** Minimum hybrid score to accept a hit. */
  threshold?: number;
  /** Weight of the semantic score when embeddings are present. */
  semanticWeight?: number;
  queryEmbedding?: number[] | null;
}

export interface RetrievalResult extends KbSearchHit {
  chunk: IndexedChunk;
}

export function hybridSearch(
  query: string,
  chunks: IndexedChunk[],
  k = 6,
  options: RetrievalOptions = {},
): RetrievalResult[] {
  const threshold = options.threshold ?? 0;
  const semanticWeight = options.semanticWeight ?? 0.55;
  const lexical = bm25Scores(query, chunks);
  const maxLexical = Math.max(1e-6, ...lexical.values());

  const hasSemantic = Boolean(options.queryEmbedding) && chunks.some((c) => c.embedding?.length);
  const semantic = new Map<string, number>();
  let maxSemantic = 1;
  if (hasSemantic && options.queryEmbedding) {
    for (const chunk of chunks) {
      if (!chunk.embedding?.length) continue;
      const sim = cosineSimilarity(options.queryEmbedding, chunk.embedding);
      if (sim > 0) semantic.set(chunk.id, sim);
    }
    maxSemantic = Math.max(0.0001, ...semantic.values());
  }

  const results: RetrievalResult[] = [];
  for (const chunk of chunks) {
    const lex = (lexical.get(chunk.id) ?? 0) / maxLexical;
    const sem = (semantic.get(chunk.id) ?? 0) / maxSemantic;
    const score = hasSemantic ? semanticWeight * sem + (1 - semanticWeight) * lex : lex;
    if (score <= threshold) continue;
    results.push({
      chunkId: chunk.id,
      docId: chunk.docId,
      docName: chunk.docName,
      page: chunk.page,
      heading: chunk.heading,
      text: chunk.text,
      score,
      lexical: lexical.get(chunk.id) ?? 0,
      semantic: semantic.get(chunk.id) ?? 0,
      chunk,
    });
  }

  results.sort((a, b) => b.score - a.score);

  // Keep chunks from dominating: cap per document at ceil(k / 2).
  const perDoc = new Map<string, number>();
  const capped: RetrievalResult[] = [];
  const cap = Math.max(1, Math.ceil(k / 2));
  for (const hit of results) {
    const count = perDoc.get(hit.docId) ?? 0;
    if (count >= cap) continue;
    perDoc.set(hit.docId, count + 1);
    capped.push(hit);
    if (capped.length >= k) break;
  }
  return capped;
}

export function snippet(text: string, query: string, maxChars = 320): string {
  const clean = text.replace(/\s+/g, ' ').trim();
  if (clean.length <= maxChars) return clean;
  const tokens = tokenize(query);
  let bestIndex = 0;
  let bestScore = 0;
  const lower = clean.toLowerCase();
  for (const token of tokens) {
    const idx = lower.indexOf(token);
    if (idx === -1) continue;
    let score = 0;
    for (const other of tokens) if (lower.slice(Math.max(0, idx - 120), idx + 120).includes(other)) score += 1;
    if (score > bestScore) {
      bestScore = score;
      bestIndex = idx;
    }
  }
  const start = Math.max(0, bestIndex - Math.floor(maxChars / 3));
  const slice = clean.slice(start, start + maxChars);
  return `${start > 0 ? '…' : ''}${slice.trim()}${start + maxChars < clean.length ? '…' : ''}`;
}
