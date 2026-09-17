import type { HandoffRecord, Lead } from '../../src/types';
import { getConfig } from '../config';
import { appendMessages, appendOutreach, patchLead } from '../leads';
import { completeJson, isConfigured } from '../openrouter';
import { buildHandoffPrompt, HANDOFF_SCHEMA } from '../prompts';
import { messageId } from './caseAnalysisAgent';

function simulatedHandoff(lead: Lead, reason: HandoffRecord['reason']): { summary: string; clientClosing: string } {
  const config = getConfig();
  const first = lead.fullName.split(' ')[0] || 'the client';
  const contact = [lead.phone, lead.email].filter(Boolean).join(' / ') || 'no contact channel captured';
  const summary = [
    `${first} arrived through ${lead.channel ?? 'web'} intake${lead.matterType ? ` classified as ${lead.matterType}` : ''}.`,
    `Matter: ${lead.coreIssue || 'not captured'}.`,
    `Adverse party: ${lead.opposingParty || 'not named'}.`,
    lead.urgency ? `Urgency on file: ${lead.urgency}.` : 'No deadline was stated.',
    `Contact: ${contact}.`,
    lead.analysis ? `Desk priority ${lead.analysis.priority}/5, recommended action: ${lead.analysis.recommendedAction}` : '',
  ]
    .filter(Boolean)
    .join(' ');

  const closing =
    reason === 'lawyer_callback_requested'
      ? `Your file is with the legal team at ${config.firmName}. An advocate will call you on ${lead.phone || 'the number you shared'}${
          lead.urgency ? ', and the deadline you mentioned has been flagged as urgent' : ''
        }. Please do not sign or pay anything before that call.`
      : `Your file is complete and the legal team at ${config.firmName} will now review it${lead.urgency ? ', with the deadline you mentioned flagged as urgent' : ''}. An advocate or representative will make contact on ${
          lead.phone || lead.email || 'the details you shared'
        }.`;

  return { summary, clientClosing: closing };
}

export async function runHandoff(lead: Lead, reason: HandoffRecord['reason']): Promise<Lead> {
  const config = getConfig();
  let result = simulatedHandoff(lead, reason);

  if (isConfigured()) {
    try {
      result = await completeJson<{ summary: string; clientClosing: string }>({
        messages: [{ role: 'user', content: buildHandoffPrompt(lead, config, reason) }],
        schema: HANDOFF_SCHEMA,
        temperature: 0.3,
        maxTokens: 500,
        reasoningEffort: 'low',
      });
    } catch (err) {
      console.error('[handoffAgent] model path failed, using simulation:', err);
    }
  }

  const record: HandoffRecord = {
    readyAt: new Date().toISOString(),
    reason,
    callbackRequired: reason === 'lawyer_callback_requested',
    advocate: 'Unassigned — triage queue',
    summary: result.summary,
    clientClosing: result.clientClosing,
  };

  const message = {
    id: messageId('handoff'),
    channel: lead.channel ?? 'web',
    direction: 'outbound' as const,
    content: result.clientClosing,
    timestamp: record.readyAt,
    author: 'handoffAgent' as const,
  };

  appendOutreach(lead.id, message);
  appendMessages(lead.id, [...lead.messages, { id: message.id, role: 'model', content: message.content, timestamp: message.timestamp }]);

  const updated = patchLead(lead.id, { handoff: record, completed: true });
  return updated ?? lead;
}