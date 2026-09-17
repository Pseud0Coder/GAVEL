import type { ChatMessage, ConflictMatch, ConflictScreen, Lead, LeadStatus, OutreachMessage } from '../src/types';
import { readJson, writeJson } from './store';
import { searchKnowledge } from './kb/index';

const CORPORATE_SUFFIXES = /\b(pvt|private|ltd|limited|llp|llc|inc|incorporated|corp|corporation|co|company|plc|gmbh|advocates|associates)\b/g;

export function normalizeParty(name: string): string {
  return name
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(CORPORATE_SUFFIXES, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function tokenSet(name: string): Set<string> {
  return new Set(normalizeParty(name).split(' ').filter((t) => t.length > 2));
}

export function partySimilarity(a: string, b: string): number {
  const na = normalizeParty(a);
  const nb = normalizeParty(b);
  if (!na || !nb) return 0;
  if (na === nb) return 1;
  if (na.length > 4 && nb.length > 4 && (na.includes(nb) || nb.includes(na))) return 0.9;
  const ta = tokenSet(a);
  const tb = tokenSet(b);
  if (!ta.size || !tb.size) return 0;
  let shared = 0;
  ta.forEach((t) => {
    if (tb.has(t)) shared += 1;
  });
  return shared / Math.max(ta.size, tb.size);
}

export function matterRef(lead: Pick<Lead, 'id' | 'timestamp'>): string {
  const date = new Date(lead.timestamp);
  const yy = String(date.getFullYear()).slice(2);
  const mm = String(date.getMonth() + 1).padStart(2, '0');
  let hash = 0;
  for (const ch of lead.id) hash = (hash * 31 + ch.charCodeAt(0)) >>> 0;
  return `GVL-${yy}${mm}-${hash.toString(36).toUpperCase().padStart(4, '0').slice(-4)}`;
}

const SEED_LEADS: Lead[] = [
  {
    id: 'lead_demo_1',
    timestamp: new Date(Date.now() - 3600000).toISOString(),
    fullName: 'Rahul Sharma',
    email: 'rahul.sharma@gmail.com',
    phone: '+91 98765 43211',
    coreIssue:
      'Threatened with discharge after lodging a Factories Act safety complaint about warehouse fire hazards. Termination letter requires a waiver signature within four days.',
    opposingParty: 'Bharat Logistics Pvt. Ltd.',
    matterType: 'Labour & Employment',
    urgency: 'Immediate — notice of intent to discharge, signature required within 4 days.',
    status: 'new',
    notes: 'Advocate to verify the discharge letter and confirm the whistle-blower protection timeline before the Friday deadline.',
    completed: true,
    messages: [
      { id: '1', role: 'user', content: 'Hello, I think I am about to get fired for complaining about safety.', timestamp: new Date(Date.now() - 3650000).toISOString() },
      { id: '2', role: 'model', content: 'I am sorry you are facing this. Raising a safety complaint is protected, and I want to make sure our employment team reviews what happened. May I take your name and a phone number or email?', timestamp: new Date(Date.now() - 3640000).toISOString() },
      { id: '3', role: 'user', content: 'My name is Rahul Sharma, email rahul.sharma@gmail.com, phone +91 98765 43211', timestamp: new Date(Date.now() - 3630000).toISOString() },
      { id: '4', role: 'model', content: 'Thank you, Rahul. I have recorded your details. Who are you in a dispute with, and is there any deadline you have been given?', timestamp: new Date(Date.now() - 3620000).toISOString() },
      { id: '5', role: 'user', content: 'The company is Bharat Logistics Pvt. Ltd. I got a letter saying they intend to discharge me on Friday unless I sign a waiver.', timestamp: new Date(Date.now() - 3610000).toISOString() },
      { id: '6', role: 'model', content: 'Thank you for sharing that. Please do not sign any waiver before an advocate reviews it. I have flagged the Friday deadline and passed your file to the employment team for a callback.', timestamp: new Date(Date.now() - 3600000).toISOString() },
    ],
  },
  {
    id: 'lead_demo_2',
    timestamp: new Date(Date.now() - 86400000).toISOString(),
    fullName: 'Priya Singh',
    email: 'priya.singh.ibc@outlook.in',
    phone: '+91 99887 76655',
    coreIssue:
      'Credit card and medical debt of ₹12,50,000 following an accident; facing a SARFAESI foreclosure sale next month.',
    opposingParty: 'Apex Collectors & Indus Mutual Bank',
    matterType: 'Debt Settlement & IBC',
    urgency: 'Foreclosure sale scheduled next month; stay window closing.',
    status: 'reviewed',
    notes: 'Insolvency filing may halt the sale. Confirm no structural conflict with either party.',
    completed: true,
    messages: [
      { id: '1', role: 'user', content: 'I have ₹12,50,000 in credit card and medical debts and Indus Mutual Bank is threatening to foreclose next month. Can IBC help?', timestamp: new Date(Date.now() - 86500000).toISOString() },
    ],
  },
];

let leads: Lead[] = readJson<Lead[]>('leads.json', SEED_LEADS);

function persist() {
  writeJson('leads.json', leads);
}

export function listLeads(): Lead[] {
  return leads;
}

export function findLead(id: string): Lead | undefined {
  return leads.find((l) => l.id === id);
}

export function upsertLead(input: Partial<Lead> & { id: string }): Lead {
  const existing = findLead(input.id);
  if (existing) {
    const merged: Lead = {
      ...existing,
      ...input,
      id: existing.id,
      timestamp: existing.timestamp,
      matterType: input.matterType ?? existing.matterType,
      messages: input.messages && input.messages.length ? input.messages : existing.messages,
    };
    leads = leads.map((l) => (l.id === merged.id ? merged : l));
    persist();
    return merged;
  }
  const created: Lead = {
    id: input.id,
    timestamp: new Date().toISOString(),
    fullName: input.fullName ?? '',
    email: input.email ?? '',
    phone: input.phone ?? '',
    coreIssue: input.coreIssue ?? '',
    opposingParty: input.opposingParty ?? '',
    matterType: input.matterType ?? '',
    urgency: input.urgency ?? '',
    status: input.status ?? 'new',
    notes: input.notes ?? '',
    completed: input.completed ?? false,
    messages: input.messages ?? [],
    channel: input.channel,
    followUp: input.followUp,
    source: input.source,
    analysis: input.analysis,
    outreach: input.outreach,
    handoff: input.handoff,
  };
  leads.push(created);
  persist();
  return created;
}

export function setStatus(id: string, status: LeadStatus): Lead | undefined {
  const lead = findLead(id);
  if (!lead) return undefined;
  lead.status = status;
  persist();
  return lead;
}

export function setNotes(id: string, notes: string): Lead | undefined {
  const lead = findLead(id);
  if (!lead) return undefined;
  lead.notes = notes;
  persist();
  return lead;
}

export function setEvaluation(id: string, evaluation: string): Lead | undefined {
  const lead = findLead(id);
  if (!lead) return undefined;
  lead.aiEvaluation = evaluation;
  persist();
  return lead;
}

export function deleteLead(id: string): boolean {
  const before = leads.length;
  leads = leads.filter((l) => l.id !== id);
  if (leads.length !== before) {
    persist();
    return true;
  }
  return false;
}

export async function screenConflicts(lead: Lead): Promise<ConflictScreen> {
  const matches: ConflictMatch[] = [];
  const party = lead.opposingParty?.trim();

  if (party) {
    for (const other of leads) {
      if (other.id === lead.id) continue;
      if (!other.fullName) continue;
      const score = partySimilarity(party, other.fullName);
      if (score >= 0.99) {
        matches.push({
          kind: 'adverse_party',
          severity: 'flagged',
          label: other.fullName,
          detail: 'Name matches an existing client of record. Acting against a current client requires consent or withdrawal.',
          reference: matterRef(other),
          score,
        });
      } else if (score >= 0.5) {
        matches.push({
          kind: 'adverse_party',
          severity: 'potential',
          label: other.fullName,
          detail: 'Close name match against an existing client. Verify identity before accepting instructions.',
          reference: matterRef(other),
          score,
        });
      }
    }

    try {
      const hits = await searchKnowledge(party, 3, { threshold: 0.15 });
      for (const hit of hits) {
        matches.push({
          kind: 'document_mention',
          severity: 'potential',
          label: hit.docName,
          detail: `Party named in firm documents${hit.page ? ` (p. ${hit.page})` : ''}. Review before accepting.`,
          reference: hit.heading ?? undefined,
          score: hit.score,
        });
      }
    } catch {
      // Knowledge base is optional for screening.
    }
  }

  const status: ConflictScreen['status'] = matches.some((m) => m.severity === 'flagged')
    ? 'flagged'
    : matches.length
      ? 'potential'
      : 'clear';

  return { status, checkedAt: new Date().toISOString(), matches: matches.slice(0, 6) };
}

export function appendMessages(id: string, messages: ChatMessage[]): Lead | undefined {
  const lead = findLead(id);
  if (!lead) return undefined;
  lead.messages = messages;
  persist();
  return lead;
}

export function patchLead(id: string, patch: Partial<Lead>): Lead | undefined {
  const lead = findLead(id);
  if (!lead) return undefined;
  Object.assign(lead, patch, { id: lead.id, timestamp: lead.timestamp });
  persist();
  return lead;
}

export function appendOutreach(id: string, message: OutreachMessage): Lead | undefined {
  const lead = findLead(id);
  if (!lead) return undefined;
  lead.outreach = [...(lead.outreach ?? []), message];
  persist();
  return lead;
}
