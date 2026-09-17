import { Router } from 'express';
import type { ConflictScreen, KbCitation, Lead, LeadStatus } from '../../src/types';
import { getConfig } from '../config';
import {
  deleteLead,
  findLead,
  listLeads,
  screenConflicts,
  setEvaluation,
  setNotes,
  setStatus,
  upsertLead,
  matterRef,
} from '../leads';
import { complete, isConfigured } from '../openrouter';
import { buildEvaluationPrompt } from '../prompts';
import { retrieveCitations } from '../kb/index';

export const leadsRouter = Router();

leadsRouter.get('/leads', (_req, res) => {
  res.json(listLeads());
});

leadsRouter.post('/leads', (req, res) => {
  const payload = req.body as Partial<Lead> & { id?: string };
  if (!payload?.id) return res.status(400).json({ error: 'Lead id is required' });
  const lead = upsertLead({ ...payload, id: payload.id });
  res.json(lead);
});

leadsRouter.post('/leads/:id/status', (req, res) => {
  const { status } = req.body as { status?: LeadStatus };
  if (!status || !['new', 'reviewed', 'contacted'].includes(status)) {
    return res.status(400).json({ error: 'Valid status is required' });
  }
  const lead = setStatus(req.params.id, status);
  if (!lead) return res.status(404).json({ error: 'Lead not found' });
  res.json(lead);
});

leadsRouter.post('/leads/:id/notes', (req, res) => {
  const { notes } = req.body as { notes?: string };
  const lead = setNotes(req.params.id, String(notes ?? ''));
  if (!lead) return res.status(404).json({ error: 'Lead not found' });
  res.json(lead);
});

leadsRouter.get('/leads/:id/conflicts', async (req, res) => {
  const lead = findLead(req.params.id);
  if (!lead) return res.status(404).json({ error: 'Lead not found' });
  const screen = await screenConflicts(lead);
  res.json(screen);
});

leadsRouter.delete('/leads/:id', (req, res) => {
  const removed = deleteLead(req.params.id);
  if (!removed) return res.status(404).json({ error: 'Lead not found' });
  res.json({ success: true, id: req.params.id });
});

leadsRouter.post('/leads/:id/evaluate', async (req, res) => {
  const lead = findLead(req.params.id);
  if (!lead) return res.status(404).json({ error: 'Lead not found' });

  const config = getConfig();
  const screen = await screenConflicts(lead);
  const query = [lead.coreIssue, lead.opposingParty, lead.matterType].filter(Boolean).join(' ').slice(0, 700);
  const citations = await retrieveCitations(query, 3).catch(() => [] as KbCitation[]);

  if (!isConfigured()) {
    const evaluation = simulatedEvaluation(lead, screen, citations);
    const updated = setEvaluation(lead.id, evaluation);
    return res.json(updated);
  }

  try {
    const result = await complete({
      messages: [{ role: 'user', content: buildEvaluationPrompt(lead, config, citations, screen) }],
      temperature: 0.2,
      maxTokens: 600,
      reasoningEffort: 'high',
    });
    const updated = setEvaluation(lead.id, result.text.trim());
    res.json(updated);
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Evaluation failed';
    console.error('[evaluate] failed:', message);
    res.status(502).json({ error: message });
  }
});

function simulatedEvaluation(lead: Lead, screen: ConflictScreen, citations: KbCitation[]): string {
  const conflictLine = screen.matches.length
    ? screen.matches
        .map((m) => `   - ${m.severity.toUpperCase()}: ${m.label} — ${m.detail}${m.reference ? ` (${m.reference})` : ''}`)
        .join('\n')
    : '   - No adverse-party or document matches found.';
  const kbLine = citations.length
    ? citations
        .map((c, i) => `   - [KB:${i + 1}] ${c.docName}${c.page ? `, page ${c.page}` : ''}${c.heading ? ` (${c.heading})` : ''}`)
        .join('\n')
    : '   - No firm documents matched this matter.';

  return [
    '[SIMULATED SCREENING NOTE — OpenRouter key not configured]',
    '',
    `1. MATTER POSTURE`,
    `   ${lead.fullName || 'Unnamed caller'} presents a ${lead.matterType || 'unclassified'} matter against ${lead.opposingParty || 'an unnamed party'}.`,
    '',
    '2. DEADLINES & CLOCKS',
    `   ${lead.urgency || 'No deadline stated during intake. Confirm at first contact.'}`,
    '',
    '3. CONFLICT & CAPACITY',
    `   Screen result: ${screen.status.toUpperCase()}`,
    conflictLine,
    '',
    '4. NEXT ACTIONS',
    `   - Confirm contact details: ${[lead.phone, lead.email].filter(Boolean).join(' / ') || 'none captured'}.`,
    `   - Matter reference for the file: ${matterRef(lead)}.`,
    '   - Firm documents consulted:',
    kbLine,
  ].join('\n');
}
