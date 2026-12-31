import { Router } from 'express';
import type { ConflictScreen, KbCitation, Lead, LeadStatus } from '../../src/types';
import { aiFor } from '../ai';
import { handle } from '../auth';
import { audit } from '../db';
import { createLead, deleteLead, findLead, listLeads, matterRef, patchLead, screenConflicts } from '../leads';
import { buildEvaluationPrompt } from '../prompts';
import { retrieveCitations } from '../kb/index';

export const leadsRouter = Router();

const TEXT_FIELDS = ['fullName', 'email', 'phone', 'coreIssue', 'opposingParty', 'matterType', 'urgency'] as const;

leadsRouter.get('/leads', (req, res) => {
  res.json(listLeads(req.firm.id));
});

/** Saves a session run from the desk. Consent, channel and handoff belong to the client side and are not accepted. */
leadsRouter.post('/leads', (req, res) => {
  const body = (req.body ?? {}) as Partial<Lead>;
  if (typeof body.id !== 'string' || !/^[\w-]{1,80}$/.test(body.id)) return res.status(400).json({ error: 'Lead id is required' });
  const fields: Partial<Lead> = { completed: body.completed === true };
  for (const key of TEXT_FIELDS) if (typeof body[key] === 'string') fields[key] = body[key].slice(0, 4000);
  if (Array.isArray(body.messages)) fields.messages = body.messages.slice(-200);
  const updated = patchLead(req.firm.id, body.id, fields);
  if (!updated) audit(req.firm.id, req.user.name, 'Opened a file from the desk');
  res.json(updated ?? createLead(req.firm.id, { ...fields, id: body.id }));
});

leadsRouter.param('id', (req, res, next, id: string) => {
  if (!findLead(req.firm.id, id)) return res.status(404).json({ error: 'Lead not found' });
  next();
});

leadsRouter.post('/leads/:id/status', (req, res) => {
  const { status } = req.body as { status?: LeadStatus };
  if (!status || !['new', 'reviewed', 'contacted'].includes(status)) return res.status(400).json({ error: 'Valid status is required' });
  const lead = patchLead(req.firm.id, req.params.id, { status })!;
  audit(req.firm.id, req.user.name, `Moved a file to ${status}`, matterRef(lead));
  res.json(lead);
});

leadsRouter.post('/leads/:id/notes', (req, res) => {
  const lead = patchLead(req.firm.id, req.params.id, { notes: String(req.body?.notes ?? '').slice(0, 20_000) })!;
  audit(req.firm.id, req.user.name, 'Edited notes', matterRef(lead));
  res.json(lead);
});

leadsRouter.get('/leads/:id/conflicts', handle(async (req, res) => {
  res.json(await screenConflicts(req.firm.id, findLead(req.firm.id, req.params.id)!));
}));

leadsRouter.delete('/leads/:id', (req, res) => {
  const lead = findLead(req.firm.id, req.params.id)!;
  deleteLead(req.firm.id, lead.id);
  audit(req.firm.id, req.user.name, 'Deleted a file', matterRef(lead));
  res.json({ success: true, id: lead.id });
});

leadsRouter.post('/leads/:id/evaluate', handle(async (req, res) => {
  const { firm } = req;
  const lead = findLead(firm.id, req.params.id)!;
  const ai = aiFor(firm, lead);
  const screen = await screenConflicts(firm.id, lead);
  const query = [lead.coreIssue, lead.opposingParty, lead.matterType].filter(Boolean).join(' ').slice(0, 700);
  const citations = await retrieveCitations(firm.id, query, 3, { semantic: Boolean(ai) }).catch(() => [] as KbCitation[]);

  let evaluation = '';
  if (ai) {
    try {
      const result = await ai.complete({
        messages: [{ role: 'user', content: buildEvaluationPrompt(lead, firm.profile, citations, screen) }],
        temperature: 0.2,
        maxTokens: 600,
        reasoningEffort: 'high',
      });
      evaluation = result.text.trim();
    } catch (err) {
      console.error('[evaluate] model path failed, using rules:', err instanceof Error ? err.message : err);
    }
  }
  const updated = patchLead(firm.id, lead.id, { aiEvaluation: evaluation || simulatedEvaluation(lead, screen, citations) });
  audit(firm.id, req.user.name, 'Ran a screening note', matterRef(lead));
  res.json(updated);
}));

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
    '[RULE-BASED NOTE — written on this server, without AI]',
    '',
    `1. MATTER POSTURE`,
    `   ${lead.fullName || 'Unnamed caller'} presents a ${lead.matterType || 'unclassified'} matter against ${lead.opposingParty || 'an unnamed party'}.`,
    '',
    '2. DEADLINES & CLOCKS',
    `   ${lead.urgency || 'No deadline stated during intake. Confirm at first contact.'}`,
    '',
    '3. CONFLICT & CAPACITY',
    `   Screen result: ${lead.opposingParty ? screen.status.toUpperCase() : 'NOT CHECKED, no other party named'}`,
    conflictLine,
    '',
    '4. NEXT ACTIONS',
    `   - Confirm contact details: ${[lead.phone, lead.email].filter(Boolean).join(' / ') || 'none captured'}.`,
    `   - Matter reference for the file: ${matterRef(lead)}.`,
    '   - Firm documents consulted:',
    kbLine,
  ].join('\n');
}
