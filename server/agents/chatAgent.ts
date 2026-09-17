import type { ChatMessage, ExtractionResult, IntakeChannel, KbCitation } from '../../src/types';
import { getConfig } from '../config';
import { appendMessages } from '../leads';
import { complete, completeJson, citationsFromText, isConfigured, mainModel, type ChatTurn } from '../openrouter';
import { buildExtractionPrompt, buildIntakeSystemPrompt, EXTRACTION_SCHEMA } from '../prompts';
import { retrieveCitations } from '../kb/index';
import { simulatedExtraction, simulatedReply } from '../simulate';

const HISTORY_WINDOW = 12;

const EMPTY_EXTRACTION: ExtractionResult = {
  fullName: '',
  email: '',
  phone: '',
  coreIssue: '',
  opposingParty: '',
  matterType: '',
  urgency: '',
  completed: false,
};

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
 */
export async function runChatAgent(args: {
  messages: ChatMessage[];
  channel?: IntakeChannel;
  leadId?: string;
}): Promise<ChatAgentResult> {
  const { messages, channel = 'web', leadId } = args;
  const config = getConfig();
  const userMessages = messages.filter((m) => m.role === 'user');
  const lastUser = [...messages].reverse().find((m) => m.role === 'user');
  const retrievalQuery = [lastUser?.content ?? '', ...userMessages.slice(-3, -1).map((m) => m.content)]
    .join(' ')
    .slice(0, 800);
  const citations = await retrieveCitations(retrievalQuery, 4).catch(() => []);

  if (!isConfigured()) {
    const extracted = simulatedExtraction(config, messages);
    const response = simulatedReply(config, messages, extracted, citations, channel);
    if (leadId) {
      appendMessages(leadId, [
        ...messages,
        { id: `model_sim_${Date.now()}`, role: 'model', content: response, timestamp: new Date().toISOString() },
      ]);
    }
    return { response, extracted, citations, model: 'simulation', mode: 'simulation' };
  }

  const systemPrompt = buildIntakeSystemPrompt(config, citations, channel);
  const history: ChatTurn[] = messages
    .filter((m) => m.role !== 'system')
    .slice(-HISTORY_WINDOW)
    .map((m) => ({ role: m.role === 'user' ? 'user' : 'assistant', content: m.content }));

  try {
    const [reply, extraction] = await Promise.all([
      complete({
        messages: [{ role: 'system', content: systemPrompt }, ...history],
        temperature: 0.6,
        maxTokens: channel === 'sms' ? 200 : 420,
        reasoningEffort: 'low',
      }),
      completeJson<ExtractionResult>({
        messages: [{ role: 'user', content: buildExtractionPrompt(config, messages) }],
        schema: EXTRACTION_SCHEMA,
        reasoningEffort: 'low',
        maxTokens: 900,
      }).catch((err) => {
        console.error('[chatAgent] extraction failed:', err);
        return null;
      }),
    ]);

    if (leadId) {
      appendMessages(leadId, [
        ...messages,
        { id: `model_${Date.now()}`, role: 'model', content: reply.text, timestamp: new Date().toISOString() },
      ]);
    }

    return {
      response: reply.text,
      extracted: extraction ?? EMPTY_EXTRACTION,
      citations: citationsFromText(reply.text, citations),
      model: reply.model || mainModel(),
      mode: 'live',
    };
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Chat agent failed';
    console.error('[chatAgent] failed:', message);
    throw err;
  }
}