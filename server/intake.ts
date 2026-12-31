import { randomUUID } from 'crypto';
import type { ChatMessage, IntakeChannel, Lead, OutreachMessage } from '../src/types';
import { runChatAgent } from './agents/chatAgent';
import { runHandoff } from './agents/handoffAgent';
import type { Firm } from './firms';
import { appendExchange, findLead, patchLead } from './leads';

/** After this many client messages the file goes to an advocate, which also caps what one visitor can spend. */
const MAX_CLIENT_MESSAGES = 30;
export const MAX_MESSAGE_CHARS = 4000;

export function threadChannelOf(lead: Lead): IntakeChannel {
  if (lead.followUp === 'ai_whatsapp') return 'whatsapp';
  if (lead.followUp === 'ai_sms') return 'sms';
  if (lead.followUp === 'ai_call') return 'call';
  return lead.channel ?? 'web';
}

export const outreach = (lead: Lead, direction: 'inbound' | 'outbound', content: string, author: OutreachMessage['author']): OutreachMessage => ({
  id: `${direction === 'inbound' ? 'in' : 'out'}_${randomUUID().slice(0, 8)}`,
  channel: threadChannelOf(lead),
  direction,
  content,
  timestamp: new Date().toISOString(),
  author,
});

const asChat = (m: OutreachMessage): ChatMessage => ({
  id: m.id,
  role: m.direction === 'inbound' ? 'user' : 'model',
  content: m.content,
  timestamp: m.timestamp,
});

/** Records one message on both the transcript and the channel log. */
export function record(firmId: string, lead: Lead, message: OutreachMessage): Lead {
  return appendExchange(firmId, lead.id, [asChat(message)], [message]) ?? lead;
}

/**
 * Takes one client message on any channel and returns the updated file. The
 * messages to deliver are whatever was added to lead.outreach as outbound.
 */
export async function handleClientMessage(firm: Firm, leadId: string, content: string): Promise<Lead | undefined> {
  const existing = findLead(firm.id, leadId);
  if (!existing) return undefined;
  let lead = record(firm.id, existing, outreach(existing, 'inbound', content.slice(0, MAX_MESSAGE_CHARS), 'client'));

  if (lead.messages.filter((m) => m.role === 'user').length > MAX_CLIENT_MESSAGES) {
    return runHandoff(firm, lead, 'lawyer_callback_requested');
  }

  const { response, extracted } = await runChatAgent({ firm, messages: lead.messages, channel: threadChannelOf(lead), lead });

  lead =
    patchLead(firm.id, lead.id, {
      fullName: extracted.fullName || lead.fullName,
      email: extracted.email || lead.email,
      phone: extracted.phone || lead.phone,
      coreIssue: extracted.coreIssue || lead.coreIssue,
      opposingParty: extracted.opposingParty || lead.opposingParty,
      matterType: extracted.matterType || lead.matterType,
      urgency: extracted.urgency || lead.urgency,
      completed: extracted.completed,
    }) ?? lead;
  lead = record(firm.id, lead, outreach(lead, 'outbound', response, 'chatAgent'));

  return extracted.completed ? runHandoff(firm, lead, 'intake_complete') : lead;
}
