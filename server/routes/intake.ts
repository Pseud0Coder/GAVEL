import { randomUUID } from 'crypto';
import { Router } from 'express';
import type { IntakeChannel, Lead } from '../../src/types';
import { runCaseAnalysis } from '../agents/caseAnalysisAgent';
import { runHandoff } from '../agents/handoffAgent';
import { runOutreach } from '../agents/outreachAgent';
import { handle } from '../auth';
import { consentNotice, consentRecord } from '../consent';
import { firmBySlug } from '../firms';
import { handleClientMessage, MAX_MESSAGE_CHARS, outreach, record, threadChannelOf } from '../intake';
import { inOrder } from '../limits';
import { createLead, findLead, matterRef, patchLead } from '../leads';
import { demoEnabled } from '../demo';

/** Public, client-facing endpoints for one firm: /api/public/<firm>/... */
export const intakeRouter = Router();

intakeRouter.param('slug', (req, res, next, slug: string) => {
  const firm = firmBySlug(slug);
  if (!firm || (firm.isDemo && !demoEnabled())) return res.status(404).json({ error: 'Firm not found' });
  req.firm = firm;
  next();
});

function greetingFor(channel: IntakeChannel, firmName: string, name: string): string {
  const first = name.split(' ')[0];
  if (channel === 'web') {
    return `Thank you, ${first}. You have reached the intake desk at ${firmName}. Please tell me what has happened in your own words, and I will take down the details for an advocate to review.`;
  }
  return `Hello ${first}, you have reached the intake desk at ${firmName}. Tell me what has happened in your own words and I will take down the details for an advocate.`;
}

/** What the client's own browser may see: no notes, internal summary, priority or conflict result. */
function clientSafe(lead: Lead) {
  return {
    id: lead.id,
    reference: matterRef(lead),
    threadChannel: threadChannelOf(lead),
    followUp: lead.followUp,
    completed: lead.completed,
    usesAi: Boolean(lead.consent?.ai),
    matterType: lead.analysis?.matterType || lead.matterType,
    messages: (lead.outreach ?? []).map(({ id, direction, content, timestamp }) => ({ id, direction, content, timestamp })),
    summary: lead.analysis?.clientSafeSummary,
    closing: lead.handoff?.clientClosing,
  };
}

const field = (value: unknown, max: number) => (typeof value === 'string' ? value.trim().slice(0, max) : '');

/** Shared by the form and the chat, so both collect consent and contact details before anything else. */
function readContact(body: Record<string, unknown>) {
  const contact = { fullName: field(body.fullName, 120), email: field(body.email, 200), phone: field(body.phone, 40) };
  if (body.consentStore !== true) return { error: 'Please agree that the firm may keep your details, or call the firm instead.' };
  if (!contact.fullName || !(contact.email || contact.phone)) return { error: 'Your name and a phone number or email are required.' };
  return { contact };
}

intakeRouter.get('/public/:slug/config', (req, res) => {
  const { firm } = req;
  res.json({
    ...firm.profile,
    isDemo: firm.isDemo,
    whatsapp: firm.waNumber?.replace(/\D/g, '') || null,
    consent: consentNotice(firm),
  });
});

intakeRouter.post('/public/:slug/intake/form', handle(async (req, res) => {
  const { firm } = req;
  const body = (req.body ?? {}) as Record<string, unknown>;
  const { contact, error } = readContact(body);
  if (!contact) return res.status(400).json({ error });
  const coreIssue = field(body.coreIssue, MAX_MESSAGE_CHARS);
  if (!coreIssue) return res.status(400).json({ error: 'Please describe what has happened.' });

  // The assistant follow-ups are acted out on screen, so they exist in the demo only.
  const requested = body.followUp as Lead['followUp'];
  const followUp = firm.isDemo && (['ai_call', 'ai_whatsapp', 'ai_sms'] as const).includes(requested as never) ? requested! : 'lawyer_callback';

  let lead = createLead(firm.id, {
    id: `form_${randomUUID()}`,
    ...contact,
    coreIssue,
    matterType: field(body.matterType, 100),
    opposingParty: field(body.opposingParty, 300),
    urgency: field(body.urgency, 500),
    channel: 'form',
    followUp,
    source: 'website form',
    consent: consentRecord(firm, body.consentAi === true),
  });

  const analysis = await runCaseAnalysis(firm, lead);
  lead = patchLead(firm.id, lead.id, { analysis }) ?? lead;
  lead =
    followUp === 'lawyer_callback'
      ? await runHandoff(firm, lead, 'lawyer_callback_requested')
      : (await runOutreach(firm, lead, analysis, followUp)).lead;

  res.status(201).json({ session: clientSafe(lead) });
}));

intakeRouter.post('/public/:slug/intake/start', (req, res) => {
  const { firm } = req;
  const body = (req.body ?? {}) as Record<string, unknown>;
  const { contact, error } = readContact(body);
  if (!contact) return res.status(400).json({ error });
  const channel: IntakeChannel = firm.isDemo && (body.channel === 'whatsapp' || body.channel === 'sms') ? body.channel : 'web';

  const lead = createLead(firm.id, {
    id: `${channel}_${randomUUID()}`,
    ...contact,
    channel,
    source: channel === 'web' ? 'website chat' : `${channel} (demo)`,
    consent: consentRecord(firm, body.consentAi === true),
  });
  const greeting = outreach(lead, 'outbound', greetingFor(channel, firm.profile.firmName, contact.fullName), 'chatAgent');
  res.status(201).json({ session: clientSafe(record(firm.id, lead, greeting)) });
});

// A session id is a random UUID held only by the client's browser. Real WhatsApp files are not reachable here.
intakeRouter.param('id', (req, res, next, id: string) => {
  const lead = findLead(req.firm.id, id);
  if (!lead?.consent || lead.source === 'WhatsApp') return res.status(404).json({ error: 'Session not found' });
  next();
});

intakeRouter.post('/public/:slug/intake/:id/reply', handle(async (req, res) => {
  const content = field(req.body?.content, MAX_MESSAGE_CHARS);
  if (!content) return res.status(400).json({ error: 'Message content is required' });
  const lead = await inOrder(`lead:${req.params.id}`, async () =>
    findLead(req.firm.id, req.params.id)?.handoff ? null : handleClientMessage(req.firm, req.params.id, content),
  );
  if (lead === null) return res.status(409).json({ error: 'This enquiry is already with the legal team.' });
  if (!lead) return res.status(404).json({ error: 'Session not found' });
  res.json({ session: clientSafe(lead) });
}));

intakeRouter.post('/public/:slug/intake/:id/withdraw-ai', (req, res) => {
  const lead = findLead(req.firm.id, req.params.id)!;
  const consent = { ...lead.consent!, ai: false, aiWithdrawnAt: new Date().toISOString() };
  res.json({ session: clientSafe(patchLead(req.firm.id, lead.id, { consent }) ?? lead) });
});

intakeRouter.get('/public/:slug/intake/:id', (req, res) => {
  res.json({ session: clientSafe(findLead(req.firm.id, req.params.id)!) });
});
