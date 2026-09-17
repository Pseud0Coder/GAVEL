import { Router } from 'express';
import multer from 'multer';
import { createDocument, deleteDocument, documentDetail, listDocuments, searchKnowledge } from '../kb/index';
import { trimKnowledgeBase } from '../demo';
import { defaultTier, isConfigured, PARSE_TIERS, type ParseTier } from '../kb/llamaparse';

export const kbRouter = Router();

const MAX_UPLOAD_BYTES = 25 * 1024 * 1024;

/**
 * Supported types: PDF today. Additional formats (docx, txt, images) plug in
 * here and in the LlamaParse client — the rest of the pipeline is format-agnostic.
 */
export const SUPPORTED_MIME: Record<string, string> = {
  'application/pdf': 'pdf',
};

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_UPLOAD_BYTES, files: 1 },
  fileFilter: (_req, file, cb) => {
    const isPdf = file.mimetype === 'application/pdf' || file.originalname.toLowerCase().endsWith('.pdf');
    if (!isPdf) return cb(new Error('Only PDF documents are supported for now.'));
    cb(null, true);
  },
});

kbRouter.get('/kb/documents', (_req, res) => {
  res.json({ documents: listDocuments(), tiers: PARSE_TIERS, defaultTier: defaultTier(), configured: isConfigured() });
});

kbRouter.post('/kb/documents', (req, res) => {
  upload.single('file')(req, res, (err: unknown) => {
    if (err) {
      const message = err instanceof Error ? err.message : 'Upload failed';
      return res.status(400).json({ error: message });
    }
    const file = req.file;
    if (!file) return res.status(400).json({ error: 'No file received' });

    const tier = (req.body?.tier as ParseTier) || defaultTier();
    const allowed = PARSE_TIERS.some((t) => t.value === tier) ? tier : defaultTier();

    const doc = createDocument({
      buffer: file.buffer,
      filename: file.originalname,
      sizeBytes: file.size,
      tier: allowed,
    });
    const trimmed = trimKnowledgeBase();
    if (trimmed) console.log(`[demo] knowledge base trimmed by ${trimmed} document(s)`);
    res.status(202).json(doc);
  });
});

kbRouter.get('/kb/documents/:id', (req, res) => {
  const detail = documentDetail(req.params.id);
  if (!detail) return res.status(404).json({ error: 'Document not found' });
  res.json(detail);
});

kbRouter.delete('/kb/documents/:id', (req, res) => {
  const removed = deleteDocument(req.params.id);
  if (!removed) return res.status(404).json({ error: 'Document not found' });
  res.json({ success: true, id: req.params.id });
});

kbRouter.post('/kb/search', async (req, res) => {
  const { query, k } = req.body as { query?: string; k?: number };
  if (!query || !query.trim()) return res.status(400).json({ error: 'query is required' });
  const limit = Math.min(Math.max(Number(k) || 6, 1), 20);
  try {
    const hits = await searchKnowledge(query, limit, { threshold: 0.04 });
    res.json({ query, hits, mode: hits.some((h) => h.semantic > 0) ? 'hybrid' : 'lexical' });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Search failed';
    res.status(500).json({ error: message });
  }
});
