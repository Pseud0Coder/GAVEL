import type { ChatMessage, ConflictMatch, ConflictScreen, Lead, OutreachMessage } from '../src/types';
import { many, one, run } from './db';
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

/** Made-up matters shown in the demo firm only. */
export const demoLeads = (): Lead[] => [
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

interface Row {
  data: string;
}

const parse = (row: Row | undefined): Lead | undefined => row && (JSON.parse(row.data) as Lead);

export function saveLead(firmId: string, lead: Lead, waId: string | null = null): Lead {
  run(
    `INSERT INTO leads (firm_id, id, created_at, wa_id, data) VALUES (?, ?, ?, ?, ?)
     ON CONFLICT (firm_id, id) DO UPDATE SET data = excluded.data`,
    firmId, lead.id, lead.timestamp, waId, JSON.stringify(lead),
  );
  return lead;
}

export const listLeads = (firmId: string): Lead[] =>
  many<Row>('SELECT data FROM leads WHERE firm_id = ? ORDER BY created_at', firmId).map((row) => JSON.parse(row.data) as Lead);

export const findLead = (firmId: string, id: string): Lead | undefined =>
  parse(one<Row>('SELECT data FROM leads WHERE firm_id = ? AND id = ?', firmId, id));

export const latestWhatsAppLead = (firmId: string, waId: string): Lead | undefined =>
  parse(one<Row>('SELECT data FROM leads WHERE firm_id = ? AND wa_id = ? ORDER BY created_at DESC LIMIT 1', firmId, waId));

export function createLead(firmId: string, input: Partial<Lead> & { id: string }, waId: string | null = null): Lead {
  return saveLead(
    firmId,
    {
      timestamp: new Date().toISOString(),
      fullName: '',
      email: '',
      phone: '',
      coreIssue: '',
      opposingParty: '',
      matterType: '',
      urgency: '',
      status: 'new',
      notes: '',
      completed: false,
      messages: [],
      ...input,
    },
    waId,
  );
}

/** Always merges into the stored row, so a slow AI reply cannot undo an edit made meanwhile. */
export function patchLead(firmId: string, id: string, patch: Partial<Lead>): Lead | undefined {
  const lead = findLead(firmId, id);
  return lead && saveLead(firmId, { ...lead, ...patch, id: lead.id, timestamp: lead.timestamp });
}

export function deleteLead(firmId: string, id: string): boolean {
  return run('DELETE FROM leads WHERE firm_id = ? AND id = ?', firmId, id) > 0;
}

export function appendExchange(firmId: string, id: string, messages: ChatMessage[], outreach: OutreachMessage[] = []): Lead | undefined {
  const lead = findLead(firmId, id);
  return lead && patchLead(firmId, id, { messages: [...lead.messages, ...messages], outreach: [...(lead.outreach ?? []), ...outreach] });
}

export async function screenConflicts(firmId: string, lead: Lead): Promise<ConflictScreen> {
  const matches: ConflictMatch[] = [];
  const party = lead.opposingParty?.trim();

  if (party) {
    for (const other of listLeads(firmId)) {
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
      // Keyword search only: screening must not send a party's name to an outside service.
      const hits = await searchKnowledge(firmId, party, 3, { threshold: 0.15 });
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
