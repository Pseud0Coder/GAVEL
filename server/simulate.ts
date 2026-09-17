import type { ChatMessage, ExtractionResult, FirmConfig, KbCitation } from '../src/types';

const EMAIL_RE = /[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/;
const PHONE_RE = /(?:\+?\d[\d\s().-]{7,}\d)/;

const PARTY_STOP =
  /\s+(?:is|are|was|were|has|have|had|will|would|hasn'?t|haven'?t|threaten\w*|refus\w*|deni\w*|terminat\w*|sued|suing|claim\w*|owes?|owe|did|does|keeps?|won'?t|doesn'?t|didn'?t|because|who|that|which|but|saying|says|unless|and)\b[\s\S]*$/i;

const GREETING_PREFIX = /^\s*(?:hi|hello|hey|good (?:morning|evening|afternoon))[\s,!.]+/i;
const STRONG_URGENCY =
  /(court|hearing|notice|deadline|foreclos|evict|summons|seizure|auction|next month|next week|this week|this month|tomorrow|tonight|within \d+ days|\d{1,2}(?:st|nd|rd|th)?\s+(?:january|february|march|april|may|june|july|august|september|october|november|december)|\b(?:by|before|after|on)\s+the\s+\d{1,2}(?:st|nd|rd|th)?)/i;
const WEAK_URGENCY = /(terminat|discharg|threat|suspend|lock ?out|repossess|withhold)/i;
const NAME_RE = /\b(?:my name is|i am|i'?m|this is|name[:\s]+)\s+([A-Z][a-z]+(?:\s+[A-Z][a-z]+){0,2})/i;
const PARTY_ASK_RE = /(other side|who are you in a dispute with|conflict check|dispute with|name of the person, company, or institution)/i;

const AREA_KEYWORDS: Record<string, string[]> = {
  labour: ['employer', 'employee', 'wage', 'salary', 'termination', 'terminate', 'discharge', 'workplace', 'retrench', 'labour', 'labor', 'factory', 'factories', 'harassment at work'],
  debt: ['debt', 'loan', 'credit card', 'bank', 'insolvency', 'ibc', 'foreclos', 'sarfaesi', 'collector', 'recovery', 'emi'],
  property: ['property', 'land', 'landlord', 'tenant', 'evict', 'rent', 'lease', 'possession', 'title deed', 'builder'],
  family: ['divorce', 'marriage', 'marital', 'custody', 'maintenance', 'dowry', 'matrimonial', 'wife', 'husband'],
  injury: ['accident', 'injury', 'injured', 'medical negligence', 'insurance claim', 'compensation', 'collision'],
  criminal: ['fir', 'police', 'bail', 'arrest', 'criminal', 'cheating', 'fraud'],
  consumer: ['consumer', 'defective', 'refund', 'warranty', 'service deficiency'],
  corporate: ['contract', 'shareholder', 'board', 'compliance', 'agreement', 'vendor', 'supplier'],
};

function stripContactInfo(text: string): string {
  return text.replace(new RegExp(EMAIL_RE.source, 'g'), ' [contact] ').replace(new RegExp(PHONE_RE.source, 'g'), ' [phone] ');
}

function sentences(text: string): string[] {
  return text
    .split(/[.!?\n]+/)
    .map((s) => s.replace(/\s+/g, ' ').replace(GREETING_PREFIX, '').trim())
    .filter(Boolean);
}

export function simulatedExtraction(config: FirmConfig, messages: ChatMessage[]): ExtractionResult {
  const result: ExtractionResult = {
    fullName: '',
    email: '',
    phone: '',
    coreIssue: '',
    opposingParty: '',
    matterType: '',
    urgency: '',
    completed: false,
  };

  const rawUserText = messages
    .filter((m) => m.role === 'user')
    .map((m) => m.content)
    .join('\n');
  const cleaned = stripContactInfo(rawUserText);

  const email = rawUserText.match(EMAIL_RE);
  if (email) result.email = email[0];
  const phone = rawUserText.match(PHONE_RE);
  if (phone) result.phone = phone[0].trim();

  const nameMatch = rawUserText.match(NAME_RE);
  if (nameMatch) result.fullName = nameMatch[1].trim();

  const partyMatch =
    cleaned.match(
      /(?:against|versus|vs\.?|from|by)\s+(?:my\s+)?(?:employer|bank|company|landlord|tenant|collector|builder|insurer)?\s*([A-Z][\w&.,' -]{2,70})/,
    ) ??
    cleaned.match(/\b(?:my|the)\s+(?:employer|bank|company|landlord|tenant|collector|builder|insurer)\s+([A-Z][\w&.,' -]{2,70})/);
  if (partyMatch) {
    result.opposingParty = partyMatch[1].replace(PARTY_STOP, '').replace(/[.,;:\s]+$/, '').trim().slice(0, 70);
  }

  const sentenceList = sentences(cleaned);
  const urgencySentence =
    sentenceList.find((s) => STRONG_URGENCY.test(s)) ?? sentenceList.find((s) => WEAK_URGENCY.test(s));
  if (urgencySentence) result.urgency = urgencySentence.slice(0, 220);

  const factPool = sentenceList
    .filter((s) => !/\[contact\]|\[phone\]/.test(s))
    .filter((s) => !NAME_RE.test(s))
    .filter((s) => s.split(' ').length > 6);
  let factSentences = factPool.filter((s) => s !== urgencySentence).slice(0, 2);
  if (!factSentences.length) factSentences = factPool.slice(0, 2);
  if (factSentences.length) result.coreIssue = factSentences.join('. ').slice(0, 320);

  const lower = cleaned.toLowerCase();
  for (const area of config.practiceAreas) {
    const firstWord = area.split(/\s|&/)[0].toLowerCase();
    const keywords = AREA_KEYWORDS[firstWord] ?? [firstWord];
    if (keywords.some((k) => lower.includes(k))) {
      result.matterType = area;
      break;
    }
  }

  const partyAskedTimes = messages.filter((m) => m.role === 'model' && PARTY_ASK_RE.test(m.content)).length;
  const partySettled = Boolean(result.opposingParty) || partyAskedTimes >= 2;

  result.completed = Boolean(
    result.fullName && (result.email || result.phone) && result.coreIssue && partySettled,
  );
  return result;
}

function compressForChannel(text: string, channel: 'web' | 'whatsapp' | 'sms' | 'form' | 'call'): string {
  if (channel === 'web' || channel === 'call') return text;
  const sentences = text.split(/(?<=[.!?])\s+/).filter(Boolean);
  if (channel === 'whatsapp') {
    const trimmed = sentences.slice(0, 2).join(' ');
    return trimmed.length > 320 ? `${trimmed.slice(0, 317)}…` : trimmed;
  }
  const first = sentences[0] ?? text;
  const short = first.length > 220 ? `${first.slice(0, 217)}…` : first;
  return short;
}

export function simulatedReply(
  config: FirmConfig,
  messages: ChatMessage[],
  extracted: ExtractionResult,
  citations: KbCitation[],
  channel: 'web' | 'whatsapp' | 'sms' | 'form' | 'call' = 'web',
): string {
  const userTurns = messages.filter((m) => m.role === 'user');
  const last = userTurns[userTurns.length - 1]?.content.toLowerCase() ?? '';
  const greeting = /^(hi|hello|hey|good (morning|evening|afternoon))\b/.test(last.trim());
  const kbNote = citations.length
    ? ` I have also pulled ${citations[0].docName}${citations[0].page ? ` (page ${citations[0].page})` : ''} for the team to review.`
    : '';
  const partyAskedTimes = messages.filter((m) => m.role === 'model' && PARTY_ASK_RE.test(m.content)).length;
  const finish = (text: string) => compressForChannel(text, channel);

  if (greeting && !extracted.fullName && !extracted.email && !extracted.phone) {
    return finish(
      `Thank you for reaching out to ${config.firmName}. I can take down the details of what has happened so our advocates can review it properly. Could I start with your full name, and the best phone number or email to reach you on?`,
    );
  }
  if (!extracted.fullName) {
    return finish('Thank you. Before we go further, could I take your full name so the file is opened correctly?');
  }
  if (!extracted.email && !extracted.phone) {
    return finish(`Thank you, ${extracted.fullName.split(' ')[0]}. So the team can follow up, what is the safest phone number or email to reach you on?`);
  }
  if (!extracted.coreIssue || extracted.coreIssue.length < 30) {
    return finish('Noted, and thank you. In your own words, could you tell me briefly what has happened and what the dispute is about?');
  }
  if (!extracted.opposingParty && partyAskedTimes < 2) {
    return finish(
      `Thank you, that helps. The firm must run a conflict check before taking a matter, so could you give the name of the person, company, or institution on the other side?${kbNote}`,
    );
  }
  if (!extracted.urgency) {
    return finish('Thank you. Is there any deadline you have been given, a notice you have received, or a date the other side is threatening to act on?');
  }
  return finish(
    `Thank you. Your file is complete and the legal team at ${config.firmName} will review it${
      extracted.opposingParty ? ', including the conflict check' : ''
    }. An advocate or representative will contact you on ${extracted.phone || extracted.email}. If you have received any document or notice, please keep it safe and do not sign anything before speaking with them.${kbNote}`,
  );
}
