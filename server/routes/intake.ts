import { Router } from 'express';
import { randomUUID } from 'crypto';
import type { ChatMessage, IntakeChannel, Lead, OutreachMessage } from '../../src/types';
import { getConfig } from '../config';
import { appendMessages, appendOutreach, findLead, patchLead, upsertLead } from '../leads';
import { runCaseAnalysis } from '../agents/caseAnalysisAgent';
import { runChatAgent } from '../agents/chatAgent';
import { runHandoff } from '../agents/handoffAgent';
import { runOutreach } from '../agents/outreachAgent';

export const intakeRouter = Router();

function greetingFor(channel: IntakeChannel, firmName: string): string {
  if (channel === 'sms') {
    return `${firmName}: hello, you have reached the intake desk. Please describe your matter in a line or two and we will take it from there. An advocate reviews every message.`;
  }
  if (channel === 'whatsapp') {
    return `Hello, you have reached the intake desk at ${firmName}. Tell me what has happened in your own words and I will take down the details for an advocate.`;
  }
  return `Welcome to ${firmName}. I can take down the details of what has happened, and our advocates will review them and call you back. May I start with your name, and the best phone or email to reach you?`;
}

function threadChannelOf(lead: Lead): IntakeChannel {
  if (lead.followUp === 'ai_whatsapp') return 'whatsapp';
  if (lead.followUp === 'ai_sms') return 'sms';
  if (lead.followUp === 'ai_call') return 'call';
  return lead.channel ?? 'web';
}

function clientSafe(lead: Lead) {
  return {
    id: lead.id,
    channel: lead.channel ?? 'web',
    threadChannel: threadChannelOf(lead),
    followUp: lead.followUp,
    status: lead.status,
    completed: lead.completed,
    clientName: lead.fullName,
    matterType: lead.matterType,
    messages: lead.outreach ?? [],
    analysis: lead.analysis
      ? {
          clientSafeSummary: lead.analysis.clientSafeSummary,
          urgencyLevel: lead.analysis.urgencyLevel,
          matterType: lead.analysis.matterType,
        }
      : undefined,
    handoff: lead.handoff,
  };
}

function mirrorToMessages(lead: Lead, inbound: OutreachMessage, agentReply: ChatMessage) {
  appendMessages(lead.id, [...lead.messages, inboundAsChat(inbound), agentReply]);
}

function inboundAsChat(message: OutreachMessage): ChatMessage {
  return { id: message.id, role: 'user', content: message.content, timestamp: message.timestamp };
}

/* ---------------------------------------------------------------------------
   1. Website form. The form is analysed, then the client's chosen follow-up
   path decides which agent picks the matter up.
--------------------------------------------------------------------------- */
intakeRouter.post('/intake/form', async (req, res) => {
  const body = req.body as {
    fullName?: string;
    email?: string;
    phone?: string;
    matterType?: string;
    coreIssue?: string;
    opposingParty?: string;
    urgency?: string;
    followUp?: Lead['followUp'];
  };

  if (!body.fullName?.trim() || !(body.email?.trim() || body.phone?.trim()) || !body.coreIssue?.trim()) {
    return res.status(400).json({ error: 'Name, one contact channel, and a description of the matter are required.' });
  }

  const followUp = (['ai_call', 'ai_whatsapp', 'ai_sms', 'lawyer_callback'] as const).includes(body.followUp as never)
    ? (body.followUp as Lead['followUp'])
    : 'lawyer_callback';

  const id = `web_${randomUUID().slice(0, 8)}`;
  let lead = upsertLead({
    id,
    fullName: body.fullName.trim(),
    email: body.email?.trim() ?? '',
    phone: body.phone?.trim() ?? '',
    matterType: body.matterType?.trim() ?? '',
    coreIssue: body.coreIssue.trim(),
    opposingParty: body.opposingParty?.trim() ?? '',
    urgency: body.urgency?.trim() ?? '',
    channel: 'form',
    followUp,
    source: 'website form',
    completed: false,
    messages: [],
  });

  const analysis = await runCaseAnalysis(lead);
  lead = patchLead(lead.id, { analysis }) ?? lead;

  if (followUp === 'lawyer_callback') {
    lead = await runHandoff(lead, 'lawyer_callback_requested');
  } else {
    const result = await runOutreach(lead, analysis, followUp);
    lead = result.lead;
  }

  res.status(201).json({ session: clientSafe(lead), analysis, generator: analysis.generator });
});

/* ---------------------------------------------------------------------------
   2-4. Hosted chat, WhatsApp, SMS. One agent, segregated by channel.
--------------------------------------------------------------------------- */
intakeRouter.post('/intake/start', (req, res) => {
  const requested = req.body?.channel as IntakeChannel | undefined;
  const channel: IntakeChannel = requested === 'whatsapp' || requested === 'sms' ? requested : 'web';
  const config = getConfig();
  const id = `${channel}_${randomUUID().slice(0, 8)}`;

  const greeting: OutreachMessage = {
    id: `greet_${randomUUID().slice(0, 8)}`,
    channel,
    direction: 'outbound',
    content: greetingFor(channel, config.firmName),
    timestamp: new Date().toISOString(),
    author: 'chatAgent',
  };

  const lead = upsertLead({
    id,
    channel,
    source: channel === 'whatsapp' ? 'WhatsApp' : channel === 'sms' ? 'SMS' : 'website chat',
    messages: [{ id: greeting.id, role: 'model', content: greeting.content, timestamp: greeting.timestamp }],
    outreach: [greeting],
    completed: false,
    analysis: undefined,
    handoff: undefined,
  });

  res.status(201).json({ session: clientSafe(lead) });
});

intakeRouter.post('/intake/:id/reply', async (req, res) => {
  const lead = findLead(req.params.id);
  if (!lead) return res.status(404).json({ error: 'Session not found' });
  const content = String(req.body?.content ?? '').trim();
  if (!content) return res.status(400).json({ error: 'Message content is required' });
  if (lead.handoff) {
    return res.status(409).json({ error: 'This intake is already with the legal team.' });
  }

  const inbound: OutreachMessage = {
    id: `in_${randomUUID().slice(0, 8)}`,
    channel: threadChannelOf(lead),
    direction: 'inbound',
    content,
    timestamp: new Date().toISOString(),
    author: 'client',
  };
  appendOutreach(lead.id, inbound);

  const messages: ChatMessage[] = [...lead.messages, inboundAsChat(inbound)];

  try {
    const result = await runChatAgent({ messages, channel: threadChannelOf(lead) });

    const reply: OutreachMessage = {
      id: `out_${randomUUID().slice(0, 8)}`,
      channel: threadChannelOf(lead),
      direction: 'outbound',
      content: result.response,
      timestamp: new Date().toISOString(),
      author: 'chatAgent',
    };
    appendOutreach(lead.id, reply);

    let updated =
      patchLead(lead.id, {
        fullName: result.extracted.fullName || lead.fullName,
        email: result.extracted.email || lead.email,
        phone: result.extracted.phone || lead.phone,
        coreIssue: result.extracted.coreIssue || lead.coreIssue,
        opposingParty: result.extracted.opposingParty || lead.opposingParty,
        matterType: result.extracted.matterType || lead.matterType,
        urgency: result.extracted.urgency || lead.urgency,
        completed: result.extracted.completed,
      }) ?? lead;

    mirrorToMessages(
      updated,
      inbound,
      { id: reply.id, role: 'model', content: reply.content, timestamp: reply.timestamp },
    );

    if (result.extracted.completed) {
      updated = await runHandoff(updated, 'intake_complete');
    } else {
      updated = findLead(updated.id) ?? updated;
    }

    res.json({ session: clientSafe(updated), mode: result.mode });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'The intake assistant did not respond.';
    res.status(502).json({ error: message });
  }
});

intakeRouter.get('/intake/:id', (req, res) => {
  const lead = findLead(req.params.id);
  if (!lead) return res.status(404).json({ error: 'Session not found' });
  res.json({ session: clientSafe(lead) });
});

/* Convenience for the demo site: recent client sessions, newest first. */
intakeRouter.get('/intake', (_req, res) => {
  res.json({ sessions: [] });
});