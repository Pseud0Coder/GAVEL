import { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  BookOpen,
  FileText,
  FileUp,
  Layers,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import type { KbDocument, KbDocumentDetail, KbSearchHit } from '../types';
import { deleteKbDocument, fetchKbDocument, fetchKbDocuments, searchKb, uploadKbDocument } from '../lib/api';
import { formatBytes, timeAgo } from '../lib/format';
import { EmptyState, MonoTag, Panel, SectionLabel, Seal, Spinner, kbTone } from './ui';

const PENDING = new Set(['queued', 'parsing', 'indexing']);

export function KnowledgeBase({ onIndexChanged }: { onIndexChanged: () => void }) {
  const [docs, setDocs] = useState<KbDocument[]>([]);
  const [tiers, setTiers] = useState<{ value: string; label: string }[]>([]);
  const [tier, setTier] = useState('cost_effective');
  const [configured, setConfigured] = useState(true);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [detail, setDetail] = useState<KbDocumentDetail | null>(null);
  const [uploading, setUploading] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [dragActive, setDragActive] = useState(false);
  const [query, setQuery] = useState('');
  const [searching, setSearching] = useState(false);
  const [hits, setHits] = useState<KbSearchHit[] | null>(null);
  const [searchMode, setSearchMode] = useState<string>('');
  const fileInput = useRef<HTMLInputElement>(null);

  const loadDocs = useCallback(async () => {
    try {
      const data = await fetchKbDocuments();
      setDocs(data.documents);
      setTiers(data.tiers);
      setTier((prev) => (prev === 'cost_effective' ? data.defaultTier : prev));
      setConfigured(data.configured);
    } catch (err) {
      setUploadError(err instanceof Error ? err.message : 'Failed to load documents');
    }
  }, []);

  useEffect(() => {
    void loadDocs();
  }, [loadDocs]);

  const hasPending = docs.some((d) => PENDING.has(d.status));
  useEffect(() => {
    if (!hasPending) return;
    const timer = setInterval(() => void loadDocs(), 1800);
    return () => clearInterval(timer);
  }, [hasPending, loadDocs]);

  useEffect(() => {
    if (!selectedId) {
      setDetail(null);
      return;
    }
    let cancelled = false;
    const load = async () => {
      try {
        const data = await fetchKbDocument(selectedId);
        if (!cancelled) setDetail(data);
      } catch {
        if (!cancelled) setDetail(null);
      }
    };
    void load();
    const timer = setInterval(() => {
      if (detail && !PENDING.has(detail.status)) return;
      void load();
    }, 2000);
    return () => {
      cancelled = true;
      clearInterval(timer);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedId, detail?.status]);

  const handleFiles = async (files: FileList | null) => {
    const file = files?.[0];
    if (!file) return;
    setUploadError(null);
    setUploading(true);
    try {
      const doc = await uploadKbDocument(file, tier);
      setSelectedId(doc.id);
      await loadDocs();
      onIndexChanged();
    } catch (err) {
      setUploadError(err instanceof Error ? err.message : 'Upload failed');
    } finally {
      setUploading(false);
      if (fileInput.current) fileInput.current.value = '';
    }
  };

  const handleDelete = async (id: string) => {
    await deleteKbDocument(id);
    if (selectedId === id) setSelectedId(null);
    await loadDocs();
    onIndexChanged();
  };

  const runSearch = async () => {
    if (!query.trim()) return;
    setSearching(true);
    try {
      const data = await searchKb(query, 6);
      setHits(data.hits);
      setSearchMode(data.mode);
    } catch (err) {
      setUploadError(err instanceof Error ? err.message : 'Search failed');
    } finally {
      setSearching(false);
    }
  };

  return (
    <div className="flex h-full flex-col overflow-y-auto">
      <div className="mx-auto w-full max-w-5xl px-6 py-7 md:px-10">
        <SectionLabel index="06" className="mb-3">
          Firm knowledge base
        </SectionLabel>
        <h1 className="font-display text-3xl leading-tight text-ink">
          The firm's own <span className="text-faint">precedent</span>
        </h1>
        <p className="mt-2 max-w-2xl text-[13px] leading-relaxed text-muted">
          Documents here calibrate the intake assistant and ground the screening notes. Uploaded PDFs are parsed
          by LlamaParse into structured markdown, chunked with heading context, and indexed for hybrid retrieval —
          lexical (BM25) plus embeddings. Every citation the assistant shows points here.
        </p>

        {!configured && (
          <div className="mt-5 flex items-start gap-2.5 rounded-lg border border-warn/40 bg-warn-wash p-4">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-warn" />
            <div className="text-[12.5px] leading-relaxed text-ink">
              <span className="font-semibold">LlamaParse is not connected.</span> Set{' '}
              <code className="rounded bg-surface-2 px-1.5 py-0.5 font-mono text-[11px]">LLAMA_CLOUD_API_KEY</code> in
              your <code className="rounded bg-surface-2 px-1.5 py-0.5 font-mono text-[11px]">.env</code> and restart
              the server to index documents. Saved documents remain viewable meanwhile.
            </div>
          </div>
        )}

        {uploadError && (
          <div className="mt-5 flex items-start justify-between gap-3 rounded-lg border border-danger/30 bg-danger-wash p-3.5 text-[12px] text-danger">
            <span>{uploadError}</span>
            <button onClick={() => setUploadError(null)}>
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        )}

        {/* Upload */}
        <div className="mt-6 grid grid-cols-1 gap-5 lg:grid-cols-3">
          <div
            onDragOver={(e) => {
              e.preventDefault();
              if (configured) setDragActive(true);
            }}
            onDragLeave={() => setDragActive(false)}
            onDrop={(e) => {
              e.preventDefault();
              setDragActive(false);
              if (configured) void handleFiles(e.dataTransfer.files);
            }}
            onClick={() => configured && fileInput.current?.click()}
            title={configured ? undefined : 'Connect LlamaParse to enable indexing'}
            className={`flex flex-col items-center justify-center rounded-2xl border-2 border-dashed p-7 text-center transition lg:col-span-2 ${
              !configured
                ? 'cursor-not-allowed border-line bg-surface-2/40 opacity-70'
                : dragActive
                  ? 'cursor-pointer border-brass bg-brass-wash/50'
                  : 'cursor-pointer border-line-strong/70 bg-surface hover:border-brass/60'
            }`}
          >
            <input
              ref={fileInput}
              type="file"
              accept=".pdf,application/pdf"
              className="hidden"
              onChange={(e) => void handleFiles(e.target.files)}
            />
            <div className="mb-3 flex h-10 w-10 items-center justify-center rounded-full bg-brass-wash text-brass">
              {uploading ? <Spinner /> : <FileUp className="h-4 w-4" />}
            </div>
            <p className="font-display text-lg text-ink">
              {uploading ? 'Uploading and queueing parse…' : 'Drop a PDF to index it'}
            </p>
            <p className="mt-1.5 max-w-sm text-[11.5px] leading-relaxed text-muted">
              Firm manuals, engagement policies, standard letters, checklists. PDF is supported today; more formats
              will plug into the same pipeline.
            </p>
            <div className="mt-3 flex items-center gap-2">
              <MonoTag tone="ok">hybrid retrieval</MonoTag>
              <MonoTag>llamaparse</MonoTag>
            </div>
          </div>

          <Panel className="flex flex-col justify-between">
            <div>
              <span className="font-mono text-[10px] uppercase tracking-[0.18em] text-faint">Parse tier</span>
              <select
                value={tier}
                onChange={(e) => setTier(e.target.value)}
                className="mt-2 w-full rounded-md border border-line bg-paper px-3 py-2.5 text-[12.5px] text-ink outline-none focus:border-brass/60"
              >
                {tiers.map((t) => (
                  <option key={t.value} value={t.value}>
                    {t.label}
                  </option>
                ))}
              </select>
              <p className="mt-3 text-[11.5px] leading-relaxed text-muted">
                Text-heavy policies parse well on cost-effective. Use agentic for scanned notices and dense tables.
              </p>
            </div>
            <div className="mt-4 border-t border-line pt-3">
              <span className="font-mono text-[10px] uppercase tracking-[0.16em] text-faint">
                {docs.length} documents · {docs.reduce((acc, d) => acc + d.chunkCount, 0)} chunks indexed
              </span>
            </div>
          </Panel>
        </div>

        {/* Retrieval test */}
        <div className="mt-8">
          <SectionLabel
            index="07"
            className="mb-4"
            right={searchMode ? <MonoTag tone="info">{searchMode}</MonoTag> : undefined}
          >
            Retrieval test
          </SectionLabel>
          <div className="flex gap-2">
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && void runSearch()}
              placeholder="Ask the knowledge base, e.g. “notice period for probationary employees”"
              className="flex-1 rounded-full border border-line bg-surface px-4 py-2.5 text-[13px] text-ink outline-none transition placeholder:text-faint focus:border-brass/60 focus:ring-2 focus:ring-brass/15"
            />
            <button
              onClick={() => void runSearch()}
              disabled={searching || !query.trim()}
              className="flex items-center gap-2 rounded-full bg-brass px-5 py-2.5 text-xs font-medium text-paper transition hover:bg-brass-bright disabled:cursor-not-allowed disabled:opacity-40"
            >
              {searching ? <Spinner /> : <Search className="h-3.5 w-3.5" />}
              Retrieve
            </button>
          </div>

          {hits && (
            <div className="mt-4 space-y-2.5">
              {hits.length === 0 && (
                <p className="rounded-lg border border-dashed border-line-strong/70 p-4 text-center text-xs italic text-faint">
                  Nothing matched. Index a document above, or try different terms.
                </p>
              )}
              {hits.map((hit) => (
                <div key={hit.chunkId} className="rounded-lg border border-line bg-surface p-4">
                  <div className="mb-2 flex flex-wrap items-center gap-2">
                    <BookOpen className="h-3.5 w-3.5 text-brass" />
                    <span className="text-[12px] font-semibold text-ink">{hit.docName}</span>
                    {hit.page && <MonoTag>p.{hit.page}</MonoTag>}
                    {hit.heading && <MonoTag tone="info">{hit.heading}</MonoTag>}
                    <span className="ml-auto font-mono text-[10px] text-faint tnum">
                      score {hit.score.toFixed(2)} · lex {hit.lexical.toFixed(1)} · sem {hit.semantic.toFixed(2)}
                    </span>
                  </div>
                  <p className="text-[12px] leading-relaxed text-muted">{hit.text.slice(0, 420)}{hit.text.length > 420 ? '…' : ''}</p>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Document list */}
        <div className="mt-9 pb-10">
          <SectionLabel index="08" className="mb-4">
            Indexed sources
          </SectionLabel>

          {docs.length === 0 ? (
            <EmptyState
              icon={<Layers className="h-5 w-5" />}
              title="No sources indexed yet."
              hint="Upload the firm's first document — an intake policy or standard engagement letter is a good start."
            />
          ) : (
            <div className="space-y-2.5">
              {docs.map((doc) => (
                <div key={doc.id} className="rounded-lg border border-line bg-surface">
                  <div className="flex items-center gap-3 p-4">
                    <Seal tone={kbTone(doc.status)} pulse={PENDING.has(doc.status)} />
                    <button onClick={() => setSelectedId(selectedId === doc.id ? null : doc.id)} className="min-w-0 flex-1 text-left">
                      <div className="flex items-center gap-2">
                        <span className="truncate text-[13px] font-semibold text-ink">{doc.name}</span>
                        <MonoTag tone={kbTone(doc.status)}>{doc.status}</MonoTag>
                      </div>
                      <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 font-mono text-[10px] uppercase tracking-[0.12em] text-faint">
                        <span>{formatBytes(doc.sizeBytes)}</span>
                        {doc.pages !== null && <span>{doc.pages} pages</span>}
                        <span>{doc.chunkCount} chunks</span>
                        <span>tier · {doc.tier}</span>
                        <span>{timeAgo(doc.uploadedAt)}</span>
                      </div>
                      {(PENDING.has(doc.status) || doc.error) && (
                        <p className={`mt-1.5 text-[11px] ${doc.error ? 'text-danger' : 'text-warn'}`}>
                          {doc.error ?? doc.stage}
                        </p>
                      )}
                    </button>
                    <button
                      onClick={() => void handleDelete(doc.id)}
                      title="Remove document"
                      className="flex h-7 w-7 items-center justify-center rounded-full text-faint transition hover:bg-danger-wash hover:text-danger"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>

                  {selectedId === doc.id && detail && (
                    <div className="border-t border-line bg-paper/60 p-4">
                      {detail.preview.length === 0 ? (
                        <p className="text-xs italic text-faint">
                          {PENDING.has(detail.status) ? 'Chunks appear once parsing finishes.' : 'No chunks stored.'}
                        </p>
                      ) : (
                        <div className="space-y-3">
                          <div className="flex items-center gap-2 font-mono text-[10px] uppercase tracking-[0.16em] text-faint">
                            <FileText className="h-3 w-3" /> first {detail.preview.length} chunks
                          </div>
                          {detail.preview.slice(0, 8).map((chunk) => (
                            <div key={chunk.id} className="rounded-lg border border-line bg-surface p-3.5">
                              <div className="mb-1.5 flex flex-wrap items-center gap-2">
                                {chunk.page && <MonoTag>p.{chunk.page}</MonoTag>}
                                {chunk.heading && <MonoTag tone="info">{chunk.heading}</MonoTag>}
                                <span className="ml-auto font-mono text-[9px] text-faint">{chunk.tokens} words</span>
                              </div>
                              <p className="whitespace-pre-wrap text-[11.5px] leading-relaxed text-muted">{chunk.text}</p>
                            </div>
                          ))}
                          {detail.preview.length > 8 && (
                            <p className="flex items-center gap-1.5 font-mono text-[10px] uppercase tracking-[0.14em] text-faint">
                              <ArrowRight className="h-3 w-3" /> {detail.chunkCount - 8} more chunks in the index
                            </p>
                          )}
                        </div>
                      )}
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
