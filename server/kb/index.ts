import { randomUUID } from 'crypto';
import type { KbCitation, KbDocument, KbDocumentDetail, KbDocStatus, KbSearchHit } from '../../src/types';
import { readJson, removeMarkdown, writeJson, writeMarkdown } from '../store';
import { embedTexts, embeddingModel, isConfigured as openrouterConfigured } from '../openrouter';
import { chunkMarkdownPages } from './chunker';
import { isConfigured as llamaConfigured, parsePdf, type ParseTier } from './llamaparse';
import { hybridSearch, snippet, type IndexedChunk } from './retriever';

interface StoredDoc extends KbDocument {}

interface StoredChunk {
  id: string;
  docId: string;
  page: number | null;
  heading: string | null;
  text: string;
  embedding?: number[];
}

interface KbState {
  docs: StoredDoc[];
  chunks: StoredChunk[];
}

const CHUNK_ID = (docId: string, index: number) => `${docId}::${String(index).padStart(4, '0')}`;

let state: KbState = readJson<KbState>('kb.json', { docs: [], chunks: [] });

let indexed: IndexedChunk[] | null = null;

function persist() {
  writeJson('kb.json', state);
}

function buildIndex(): IndexedChunk[] {
  const docNames = new Map(state.docs.map((d) => [d.id, d.name]));
  return state.chunks.map((chunk) => ({
    id: chunk.id,
    docId: chunk.docId,
    docName: docNames.get(chunk.docId) ?? 'Firm document',
    page: chunk.page,
    heading: chunk.heading,
    text: chunk.text,
    embedding: chunk.embedding,
  }));
}

function index(): IndexedChunk[] {
  if (!indexed) indexed = buildIndex();
  return indexed;
}

function invalidate() {
  indexed = null;
}

// Interrupted parses should not sit in limbo after a restart.
for (const doc of state.docs) {
  if (doc.status !== 'ready' && doc.status !== 'failed') {
    doc.status = 'failed';
    doc.error = 'Parsing interrupted by server restart. Re-upload the document.';
    doc.stage = 'Failed';
  }
}
persist();

function updateDoc(docId: string, patch: Partial<StoredDoc>) {
  const doc = state.docs.find((d) => d.id === docId);
  if (!doc) return;
  Object.assign(doc, patch);
  persist();
}

export function listDocuments(): KbDocument[] {
  return [...state.docs].sort((a, b) => b.uploadedAt.localeCompare(a.uploadedAt));
}

export function documentDetail(docId: string): KbDocumentDetail | null {
  const doc = state.docs.find((d) => d.id === docId);
  if (!doc) return null;
  const preview = state.chunks
    .filter((c) => c.docId === docId)
    .slice(0, 24)
    .map((c) => ({
      id: c.id,
      page: c.page,
      heading: c.heading,
      text: c.text.length > 900 ? `${c.text.slice(0, 900)}…` : c.text,
      tokens: c.text.split(/\s+/).filter(Boolean).length,
    }));
  return { ...doc, preview };
}

export function kbStats() {
  return { documents: state.docs.length, chunks: state.chunks.length };
}

export function deleteDocument(docId: string): boolean {
  const before = state.docs.length;
  state.docs = state.docs.filter((d) => d.id !== docId);
  state.chunks = state.chunks.filter((c) => c.docId !== docId);
  if (state.docs.length !== before) {
    removeMarkdown(docId);
    invalidate();
    persist();
    return true;
  }
  return false;
}

export interface IngestInput {
  buffer: Buffer;
  filename: string;
  sizeBytes: number;
  tier: ParseTier;
}

export function createDocument(input: IngestInput): KbDocument {
  const doc: StoredDoc = {
    id: `doc_${randomUUID().slice(0, 8)}`,
    name: input.filename,
    sizeBytes: input.sizeBytes,
    status: 'queued',
    stage: 'Queued',
    pages: null,
    chunkCount: 0,
    uploadedAt: new Date().toISOString(),
    tier: input.tier,
  };
  state.docs.push(doc);
  persist();
  void runIngest(doc.id, input);
  return doc;
}

async function runIngest(docId: string, input: IngestInput) {
  try {
    if (!llamaConfigured()) {
      updateDoc(docId, {
        status: 'failed',
        stage: 'Failed',
        error: 'LlamaParse is not configured. Set LLAMA_CLOUD_API_KEY to index documents.',
      });
      return;
    }

    updateDoc(docId, { status: 'parsing', stage: 'Uploading to LlamaParse' });
    const result = await parsePdf(input.buffer, input.filename, input.tier, {
      onStage: (stage) => {
        const mapped = stage.startsWith('Parsing document (') ? `Parsing · ${stage.match(/\(([^)]+)\)/)?.[1] ?? ''}` : stage;
        updateDoc(docId, { stage: mapped });
      },
    });

    writeMarkdown(docId, result.pages.map((p) => `<!-- page ${p.page} -->\n${p.markdown}`).join('\n\n'));

    updateDoc(docId, {
      status: 'indexing',
      stage: 'Chunking text',
      pages: result.pages.length,
      parseJobId: result.jobId,
    });

    const rawChunks = chunkMarkdownPages(result.pages);
    const stored: StoredChunk[] = rawChunks.map((chunk, i) => ({
      id: CHUNK_ID(docId, i),
      docId,
      page: chunk.page,
      heading: chunk.heading,
      text: chunk.text,
    }));

    if (stored.length && embeddingModel() && openrouterConfigured()) {
      try {
        updateDoc(docId, { stage: 'Computing embeddings' });
        const embeddings = await embedTexts(stored.map((c) => c.text));
        embeddings.forEach((embedding, i) => {
          if (stored[i]) stored[i].embedding = embedding;
        });
      } catch (err) {
        console.error('[kb] embedding failed, keeping lexical index only:', err);
      }
    }

    state.chunks = [...state.chunks.filter((c) => c.docId !== docId), ...stored];
    invalidate();
    updateDoc(docId, {
      status: 'ready',
      stage: 'Ready',
      chunkCount: stored.length,
      error: undefined,
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Unknown parsing error';
    console.error(`[kb] ingest failed for ${docId}:`, message);
    updateDoc(docId, { status: 'failed', stage: 'Failed', error: message });
  }
}

export async function searchKnowledge(
  query: string,
  k = 5,
  options: { threshold?: number; semanticWeight?: number } = {},
): Promise<KbSearchHit[]> {
  const chunks = index();
  if (!chunks.length || !query.trim()) return [];

  let queryEmbedding: number[] | null = null;
  if (embeddingModel() && openrouterConfigured() && chunks.some((c) => c.embedding?.length)) {
    try {
      const [embedding] = await embedTexts([query]);
      queryEmbedding = embedding ?? null;
    } catch (err) {
      console.error('[kb] query embedding failed, lexical only:', err);
    }
  }

  const hits = hybridSearch(query, chunks, k, { ...options, queryEmbedding });
  return hits.map((hit) => ({
    chunkId: hit.chunkId,
    docId: hit.docId,
    docName: hit.docName,
    page: hit.page,
    heading: hit.heading,
    text: hit.chunk.text,
    score: Number(hit.score.toFixed(4)),
    lexical: Number(hit.lexical.toFixed(3)),
    semantic: Number(hit.semantic.toFixed(3)),
  }));
}

export async function retrieveCitations(query: string, k = 4): Promise<KbCitation[]> {
  const hits = await searchKnowledge(query, k, { threshold: 0.08 });
  return hits.map((hit) => ({
    docId: hit.docId,
    docName: hit.docName,
    page: hit.page,
    heading: hit.heading,
    snippet: snippet(hit.text, query),
    score: hit.score,
  }));
}

export { snippet };
