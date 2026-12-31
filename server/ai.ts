import type { ChatMessage, Lead } from '../src/types';
import { billingState, type Firm } from './firms';
import { complete, completeJson, isConfigured, type CompletionOptions, type CompletionResult } from './openrouter';
import { Redactor } from './redact';
import { simulatedExtraction } from './simulate';

type JsonOptions = CompletionOptions & { schema: NonNullable<CompletionOptions['schema']> };

export interface Ai {
  complete(options: CompletionOptions): Promise<CompletionResult>;
  completeJson<T>(options: JsonOptions): Promise<T>;
}

const PLACEHOLDER_NOTE = `PRIVACY PLACEHOLDERS
Personal details have been replaced with placeholders such as [CLIENT_1], [OTHER_PARTY_1], [PHONE_1] or [EMAIL_1]. Treat each one as the real value, already supplied by the client. When you refer to one, copy it exactly, brackets included. Never ask the client to repeat it and never mention placeholders.`;

export function firmUsesAi(firm: Firm): boolean {
  return isConfigured() && firm.aiMode !== 'off' && billingState(firm) !== 'lapsed';
}

/**
 * The only way client text reaches an outside model. Returns null when it may
 * not: the firm switched AI off, the plan lapsed, or this client did not agree.
 * Callers then fall back to the rule-based path, which runs on this server.
 */
export function aiFor(firm: Firm, lead: Partial<Lead>, transcript: ChatMessage[] = lead.messages ?? []): Ai | null {
  if (!firmUsesAi(firm)) return null;
  // Files with a channel came from a client. Files without one were typed in by the firm.
  if (lead.channel && !lead.consent?.ai) return null;
  if (firm.aiMode === 'full') return { complete, completeJson };

  const redactor = new Redactor();
  const spotted = simulatedExtraction(firm.profile, transcript);
  redactor.addPerson(lead.fullName);
  redactor.addPerson(spotted.fullName);
  redactor.addParty(lead.opposingParty);
  redactor.addParty(spotted.opposingParty);

  const mask = <O extends CompletionOptions>(options: O): O => ({
    ...options,
    messages: [
      { role: 'system' as const, content: PLACEHOLDER_NOTE },
      ...options.messages.map((m) => ({ ...m, content: redactor.redact(m.content) })),
    ],
  });

  return {
    async complete(options) {
      const result = await complete(mask(options));
      return { ...result, text: redactor.restore(result.text) };
    },
    async completeJson<T>(options: JsonOptions) {
      return redactor.restoreAll(await completeJson<T>(mask(options)));
    },
  };
}
