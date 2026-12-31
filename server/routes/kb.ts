import { Router } from 'express';
import multer from 'multer';
import { createDocument, deleteDocument, documentDetail, listDocuments, searchKnowledge } from '../kb/index';
import { handle } from '../auth';
import { audit } from '../db';
import { cleanDemo } from '../demo';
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

kbRouter.get('/kb/documents', (req, res) => {
  res.json({ documents: listDocuments(req.firm.id), tiers: PARSE_TIERS, defaultTier: defaultTier(), llamaparse: isConfigured() });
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
    const allowed = PARSE_TIERS.some((t) => t.value === tier) && (tier === 'local' || isConfigured()) ? tier : 'local';

    const doc = createDocument(req.firm.id, {
      buffer: file.buffer,
      filename: file.originalname,
      sizeBytes: file.size,
      tier: allowed,
      // Anything not marked for clients stays inside the desk.
      audience: req.body?.audience === 'client' ? 'client' : 'internal',
    });
    audit(req.firm.id, req.user.name, 'Added a document', doc.name);
    if (req.firm.isDemo) cleanDemo(req.firm);
    res.status(202).json(doc);
  });
});

kbRouter.get('/kb/documents/:id', (req, res) => {
  const detail = documentDetail(req.firm.id, req.params.id);
  if (!detail) return res.status(404).json({ error: 'Document not found' });
  res.json(detail);
});

kbRouter.delete('/kb/documents/:id', (req, res) => {
  const removed = deleteDocument(req.firm.id, req.params.id);
  if (!removed) return res.status(404).json({ error: 'Document not found' });
  audit(req.firm.id, req.user.name, 'Removed a document');
  res.json({ success: true, id: req.params.id });
});

kbRouter.post('/kb/search', handle(async (req, res) => {
  const { query, k } = req.body as { query?: string; k?: number };
  if (!query || !query.trim()) return res.status(400).json({ error: 'query is required' });
  const limit = Math.min(Math.max(Number(k) || 6, 1), 20);
  try {
    const hits = await searchKnowledge(req.firm.id, query, limit, { threshold: 0.04, semantic: true });
    res.json({ query, hits, mode: hits.some((h) => h.semantic > 0) ? 'hybrid' : 'lexical' });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Search failed';
    res.status(500).json({ error: message });
  }
}));
