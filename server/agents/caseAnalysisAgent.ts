import { randomUUID } from 'crypto';
import type { CaseAnalysis, Lead, UrgencyLevel } from '../../src/types';
import { aiFor } from '../ai';
import type { Firm } from '../firms';
import { screenConflicts } from '../leads';
import { buildCaseAnalysisPrompt, CASE_ANALYSIS_SCHEMA } from '../prompts';
import { retrieveCitations } from '../kb/index';

const CRITICAL = /(today|tomorrow|tonight|within \d+ (day|days)|next week|this week|fir|arrest|summons|evict|seizure|auction|foreclos)/i;
const HIGH = /(notice|court|hearing|deadline|terminat|discharg|next month|last month|last week|overdue|past due|statutory|limitation|recovery|sarfaesi|withhold)/i;

function urgencyFrom(lead: Lead): { level: UrgencyLevel; reason: string } {
  const text = [lead.urgency, lead.coreIssue].filter(Boolean).join(' ');
  if (!text.trim()) return { level: 'low', reason: '' };
  if (CRITICAL.test(text)) return { level: 'critical', reason: lead.urgency || 'Immediate action threatened in the submission.' };
  if (HIGH.test(text)) return { level: 'high', reason: lead.urgency || 'Formal notice or hearing indicated in the submission.' };
  if (/\b(soon|urgent|quickly|asap)\b/i.test(text)) return { level: 'medium', reason: 'Client describes the matter as urgent without a date.' };
  return { level: 'medium', reason: 'No deadline stated; confirm at first contact.' };
}

function simulatedAnalysis(firm: Firm, lead: Lead, conflictFlagged: boolean): CaseAnalysis {
  const config = firm.profile;
  const urgency = urgencyFrom(lead);
  const first = lead.fullName.split(' ')[0] || 'the client';
  const matter = lead.matterType || config.practiceAreas[0] || 'unclassified matter';

  let priority = urgency.level === 'critical' ? 5 : urgency.level === 'high' ? 4 : 3;
  if (conflictFlagged) priority = Math.min(5, priority + 1);
  if (!lead.phone && !lead.email) priority = Math.max(1, priority - 1);

  return {
    matterType: lead.matterType || '',
    urgencyLevel: urgency.level,
    urgencyReason: urgency.reason,
    summary: `${first} submitted the website form describing a ${matter} against ${lead.opposingParty || 'an unnamed party'}. ${
      lead.urgency ? `Stated deadline: ${lead.urgency}` : 'No deadline was stated.'
    }`,
    clientSafeSummary: `Thank you, ${first}. We have recorded your ${matter}${
      lead.opposingParty ? ` involving ${lead.opposingParty}` : ''
    }. An advocate will review the file and confirm the next step with you.`,
    fit: config.practiceAreas.includes(lead.matterType)
      ? `Within the firm's practice areas (${lead.matterType}).`
      : `Outside the listed practice areas; confirm whether the firm can act before promising anything.`,
    priority,
    recommendedAction:
      urgency.level === 'critical'
        ? 'Call the client within four hours and request any notice, letter or order they have received.'
        : 'Call or message the client within one working day and request the documents behind the matter.',
    generatedAt: new Date().toISOString(),
    generator: 'simulation',
  };
}

export async function runCaseAnalysis(firm: Firm, lead: Lead): Promise<CaseAnalysis> {
  const config = firm.profile;
  const ai = aiFor(firm, lead);
  const screen = await screenConflicts(firm.id, lead).catch(() => ({ status: 'clear' as const, checkedAt: '', matches: [] }));
  const query = [lead.coreIssue, lead.opposingParty, lead.matterType].filter(Boolean).join(' ').slice(0, 700);
  const citations = await retrieveCitations(firm.id, query, 3, { semantic: Boolean(ai) }).catch(() => []);

  if (ai) {
    try {
      const result = await ai.completeJson<Omit<CaseAnalysis, 'generatedAt' | 'generator'>>({
        messages: [{ role: 'user', content: buildCaseAnalysisPrompt(lead, config, citations, screen) }],
        schema: CASE_ANALYSIS_SCHEMA,
        reasoningEffort: 'high',
        maxTokens: 900,
      });
      return { ...result, generatedAt: new Date().toISOString(), generator: 'model' };
    } catch (err) {
      console.error('[caseAnalysisAgent] model path failed, using simulation:', err);
    }
  }

  return simulatedAnalysis(firm, lead, screen.matches.some((m) => m.severity === 'flagged'));
}

export function messageId(prefix: string): string {
  return `${prefix}_${randomUUID().slice(0, 8)}`;
}