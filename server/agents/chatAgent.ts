import type { ChatMessage, ExtractionResult, IntakeChannel, KbCitation, Lead } from '../../src/types';
import { aiFor } from '../ai';
import type { Firm } from '../firms';
import { citationsFromText, type ChatTurn } from '../openrouter';
import { buildExtractionPrompt, buildIntakeSystemPrompt, EXTRACTION_SCHEMA } from '../prompts';
import { retrieveCitations } from '../kb/index';
import { simulatedExtraction, simulatedReply } from '../simulate';

const HISTORY_WINDOW = 12;

export interface ChatAgentResult {
  response: string;
  extracted: ExtractionResult;
  citations: KbCitation[];
  model: string;
  mode: 'live' | 'simulation';
}

/**
 * chatAgent — one conversational intake agent, segregated by channel.
 * The channel changes register and length only; guardrails and extraction are identical.
 * Without permission to use outside AI, or when it fails, fixed questions take over.
 */
export async function runChatAgent(args: {
  firm: Firm;
  messages: ChatMessage[];
  channel?: IntakeChannel;
  lead?: Lead;
}): Promise<ChatAgentResult> {
  const { firm, messages, channel = 'web', lead } = args;
  const config = firm.profile;
  const onFile: Partial<ExtractionResult> = lead
    ? { fullName: lead.fullName, email: lead.email, phone: lead.phone, opposingParty: lead.opposingParty, matterType: lead.matterType }
    : {};
  const local = simulatedExtraction(config, messages, onFile);
  const ai = aiFor(firm, lead ?? {}, messages);

  if (ai) {
    const userMessages = messages.filter((m) => m.role === 'user');
    const query = userMessages.slice(-3).reverse().map((m) => m.content).join(' ').slice(0, 800);
    const citations = await retrieveCitations(firm.id, query, 4, { clientOnly: true, semantic: true }).catch(() => []);
    const history: ChatTurn[] = messages
      .filter((m) => m.role !== 'system')
      .slice(-HISTORY_WINDOW)
      .map((m) => ({ role: m.role === 'user' ? 'user' : 'assistant', content: m.content }));

    try {
      const [reply, extraction] = await Promise.all([
        ai.complete({
          messages: [{ role: 'system', content: buildIntakeSystemPrompt(config, citations, channel, onFile) }, ...history],
          temperature: 0.6,
          maxTokens: channel === 'sms' ? 200 : 420,
          reasoningEffort: 'low',
        }),
        ai
          .completeJson<ExtractionResult>({
            messages: [{ role: 'user', content: buildExtractionPrompt(config, messages) }],
            schema: EXTRACTION_SCHEMA,
            reasoningEffort: 'low',
            maxTokens: 900,
          })
          .catch((err) => {
            console.error('[chatAgent] extraction failed, using rules:', err instanceof Error ? err.message : err);
            return local;
          }),
      ]);
      if (!reply.text.trim()) throw new Error('empty reply');

      const extracted: ExtractionResult = {
        ...extraction,
        fullName: onFile.fullName || extraction.fullName,
        email: onFile.email || extraction.email,
        phone: onFile.phone || extraction.phone,
      };
      extracted.completed = Boolean(
        extracted.fullName && (extracted.email || extracted.phone) && extracted.coreIssue && (extraction.completed || extracted.opposingParty),
      );
      return { response: reply.text, extracted, citations: citationsFromText(reply.text, citations), model: reply.model, mode: 'live' };
    } catch (err) {
      console.error('[chatAgent] model path failed, using fixed questions:', err instanceof Error ? err.message : err);
    }
  }

  return { response: simulatedReply(config, messages, local, channel), extracted: local, citations: [], model: 'rules', mode: 'simulation' };
}
