import { randomUUID } from 'crypto';
import type { KbCitation, KbDocument, KbDocumentDetail, KbSearchHit } from '../../src/types';
import { many, one, run, transaction } from '../db';
import { firmUsesAi } from '../ai';
import { mustFirm } from '../firms';
import { embedTexts, embeddingModel } from '../openrouter';
import { parseLocally } from './local';
import { chunkMarkdownPages } from './chunker';
import { isConfigured as llamaConfigured, parsePdf, type ParseTier } from './llamaparse';
import { hybridSearch, snippet, type IndexedChunk } from './retriever';

interface StoredChunk {
  id: string;
  docId: string;
  page: number | null;
  heading: string | null;
  text: string;
  embedding?: number[];
}

interface Row {
  data: string;
}

const CHUNK_ID = (docId: string, index: number) => `${docId}::${String(index).padStart(4, '0')}`;

const indexes = new Map<string, IndexedChunk[]>();

function saveDoc(firmId: string, doc: KbDocument) {
  run('UPDATE kb_docs SET data = ? WHERE firm_id = ? AND id = ?', JSON.stringify(doc), firmId, doc.id);
}

function findDoc(firmId: string, docId: string): KbDocument | undefined {
  const row = one<Row>('SELECT data FROM kb_docs WHERE firm_id = ? AND id = ?', firmId, docId);
  return row && (JSON.parse(row.data) as KbDocument);
}

function index(firmId: string): IndexedChunk[] {
  const cached = indexes.get(firmId);
  if (cached) return cached;
  const names = new Map(listDocuments(firmId).map((d) => [d.id, d.name]));
  const built = many<Row>('SELECT data FROM kb_chunks WHERE firm_id = ? ORDER BY id', firmId).map((row) => {
    const chunk = JSON.parse(row.data) as StoredChunk;
    return { ...chunk, docName: names.get(chunk.docId) ?? 'Firm document' };
  });
  indexes.set(firmId, built);
  return built;
}

/** Interrupted parses should not sit in limbo after a restart. */
export function failInterruptedParses() {
  for (const row of many<Row & { firm_id: string }>('SELECT firm_id, data FROM kb_docs')) {
    const doc = JSON.parse(row.data) as KbDocument;
    if (doc.status === 'ready' || doc.status === 'failed') continue;
    saveDoc(row.firm_id, { ...doc, status: 'failed', stage: 'Failed', error: 'Reading was interrupted by a restart. Upload the document again.' });
  }
}

function updateDoc(firmId: string, docId: string, patch: Partial<KbDocument>) {
  const doc = findDoc(firmId, docId);
  if (doc) saveDoc(firmId, { ...doc, ...patch });
}

export function listDocuments(firmId: string): KbDocument[] {
  return many<Row>('SELECT data FROM kb_docs WHERE firm_id = ? ORDER BY uploaded_at DESC', firmId).map((r) => JSON.parse(r.data) as KbDocument);
}

export function documentDetail(firmId: string, docId: string): KbDocumentDetail | null {
  const doc = findDoc(firmId, docId);
  if (!doc) return null;
  const preview = index(firmId)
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

export function kbStats(firmId: string) {
  return { documents: listDocuments(firmId).length, chunks: index(firmId).length };
}

export function deleteDocument(firmId: string, docId: string): boolean {
  indexes.delete(firmId);
  return run('DELETE FROM kb_docs WHERE firm_id = ? AND id = ?', firmId, docId) > 0;
}

export interface IngestInput {
  buffer: Buffer;
  filename: string;
  sizeBytes: number;
  tier: ParseTier;
  audience: KbDocument['audience'];
}

export function createDocument(firmId: string, input: IngestInput): KbDocument {
  const doc: KbDocument = {
    id: `doc_${randomUUID().slice(0, 8)}`,
    name: input.filename,
    sizeBytes: input.sizeBytes,
    status: 'queued',
    stage: 'Queued',
    pages: null,
    chunkCount: 0,
    uploadedAt: new Date().toISOString(),
    tier: input.tier,
    audience: input.audience,
  };
  run('INSERT INTO kb_docs (firm_id, id, uploaded_at, data) VALUES (?, ?, ?, ?)', firmId, doc.id, doc.uploadedAt, JSON.stringify(doc));
  void runIngest(firmId, doc.id, input);
  return doc;
}

async function runIngest(firmId: string, docId: string, input: IngestInput) {
  try {
    if (input.tier !== 'local' && !llamaConfigured()) {
      updateDoc(firmId, docId, {
        status: 'failed',
        stage: 'Failed',
        error: 'LlamaParse is not configured. Set LLAMA_CLOUD_API_KEY to index documents.',
      });
      return;
    }

    updateDoc(firmId, docId, { status: 'parsing', stage: input.tier === 'local' ? 'Reading on this server' : 'Uploading to LlamaParse' });
    const result = input.tier === 'local' ? await parseLocally(input.buffer) : await parsePdf(input.buffer, input.filename, input.tier, {
      onStage: (stage) => {
        const mapped = stage.startsWith('Parsing document (') ? `Parsing · ${stage.match(/\(([^)]+)\)/)?.[1] ?? ''}` : stage;
        updateDoc(firmId, docId, { stage: mapped });
      },
    });

    updateDoc(firmId, docId, {
      status: 'indexing',
      stage: 'Chunking text',
      pages: result.pages.length,
    });

    const rawChunks = chunkMarkdownPages(result.pages);
    const stored: StoredChunk[] = rawChunks.map((chunk, i) => ({
      id: CHUNK_ID(docId, i),
      docId,
      page: chunk.page,
      heading: chunk.heading,
      text: chunk.text,
    }));

    if (stored.length && embeddingModel() && embeddingsAllowed(firmId)) {
      try {
        updateDoc(firmId, docId, { stage: 'Computing embeddings' });
        const embeddings = await embedTexts(stored.map((c) => c.text));
        embeddings.forEach((embedding, i) => {
          if (stored[i]) stored[i].embedding = embedding;
        });
      } catch (err) {
        console.error('[kb] embedding failed, keeping lexical index only:', err);
      }
    }

    // The document may have been removed while it was being read.
    if (!findDoc(firmId, docId)) return;
    transaction(() => {
      for (const chunk of stored) {
        run('INSERT INTO kb_chunks (firm_id, doc_id, id, data) VALUES (?, ?, ?, ?)', firmId, docId, chunk.id, JSON.stringify(chunk));
      }
    });
    indexes.delete(firmId);
    updateDoc(firmId, docId, {
      status: 'ready',
      stage: 'Ready',
      chunkCount: stored.length,
      error: undefined,
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Unknown parsing error';
    console.error(`[kb] ingest failed for ${docId}:`, message);
    updateDoc(firmId, docId, { status: 'failed', stage: 'Failed', error: message });
  }
}

/** Search by meaning sends text to an outside service, so it needs the firm to have allowed unmasked text. */
const embeddingsAllowed = (firmId: string) => {
  const firm = mustFirm(firmId);
  return firm.aiMode === 'full' && firmUsesAi(firm);
};

export async function searchKnowledge(
  firmId: string,
  query: string,
  k = 5,
  options: { threshold?: number; semanticWeight?: number; clientOnly?: boolean; semantic?: boolean } = {},
): Promise<KbSearchHit[]> {
  let chunks = index(firmId);
  if (options.clientOnly) {
    const shared = new Set(listDocuments(firmId).filter((d) => d.audience === 'client').map((d) => d.id));
    chunks = chunks.filter((c) => shared.has(c.docId));
  }
  if (!chunks.length || !query.trim()) return [];

  let queryEmbedding: number[] | null = null;
  if (options.semantic && embeddingModel() && embeddingsAllowed(firmId) && chunks.some((c) => c.embedding?.length)) {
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

export async function retrieveCitations(
  firmId: string,
  query: string,
  k = 4,
  options: { clientOnly?: boolean; semantic?: boolean } = {},
): Promise<KbCitation[]> {
  const hits = await searchKnowledge(firmId, query, k, { threshold: 0.08, ...options });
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
