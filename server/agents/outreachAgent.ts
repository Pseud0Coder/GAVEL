import type { CaseAnalysis, IntakeChannel, Lead, OutreachMessage } from '../../src/types';
import { getConfig } from '../config';
import { appendOutreach, appendMessages, patchLead } from '../leads';
import { complete, isConfigured } from '../openrouter';
import { buildOutreachPrompt } from '../prompts';
import { messageId } from './caseAnalysisAgent';

function simulatedOutreach(lead: Lead, analysis: CaseAnalysis, channel: IntakeChannel): string {
  const firm = getConfig().firmName;
  const first = lead.fullName.split(' ')[0] || 'there';
  const matter = analysis.matterType || lead.matterType || 'your matter';
  const party = lead.opposingParty ? ` with ${lead.opposingParty}` : '';
  const deadline = lead.urgency ? `Deadline noted: ${lead.urgency} ` : '';

  if (channel === 'call') {
    return [
      `[Call script queued by the intake desk]`,
      `Hello ${first}, this is the intake assistant calling on behalf of ${firm}.`,
      `We have received your enquiry about the ${matter}${party}. ${deadline}`.trim(),
      'Do you have any letter, notice or order in front of you that I can note down for the advocate?',
    ].join('\n');
  }

  if (channel === 'sms') {
    return `${firm}: hello ${first}, we have your enquiry about the ${matter}${party}. Has anything arrived in writing, such as a notice or letter? Reply here and an advocate will pick it up.`;
  }

  return `${firm === 'Kapoor & Co. Advocates' ? 'Hello' : 'Hello'} ${first}, this is the intake desk at ${firm}. We have received your enquiry about the ${matter}${party}. ${deadline}Could you tell me whether you have received anything in writing, such as a notice or letter? An advocate will review your file from there.`;
}

export async function runOutreach(
  lead: Lead,
  analysis: CaseAnalysis,
  preference: NonNullable<Lead['followUp']>,
): Promise<{ lead: Lead; message: OutreachMessage }> {
  const config = getConfig();
  const channel: IntakeChannel = preference === 'ai_call' ? 'call' : preference === 'ai_sms' ? 'sms' : 'whatsapp';

  let content = '';
  if (isConfigured()) {
    try {
      const result = await complete({
        messages: [{ role: 'user', content: buildOutreachPrompt(lead, config, channel, preference) }],
        temperature: 0.5,
        maxTokens: 260,
        reasoningEffort: 'low',
      });
      content = result.text.trim();
    } catch (err) {
      console.error('[outreachAgent] model path failed, using simulation:', err);
    }
  }
  if (!content) content = simulatedOutreach(lead, analysis, channel);

  const message: OutreachMessage = {
    id: messageId('out'),
    channel,
    direction: 'outbound',
    content,
    timestamp: new Date().toISOString(),
    author: 'outreachAgent',
  };

  appendOutreach(lead.id, message);
  appendMessages(lead.id, [
    ...lead.messages,
    { id: message.id, role: 'model', content, timestamp: message.timestamp },
  ]);
  const updated = patchLead(lead.id, { followUp: preference });

  return { lead: updated ?? lead, message };
}