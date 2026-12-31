import { randomUUID } from 'crypto';
import type { Lead } from '../src/types';
import { firmUsesAi } from './ai';
import { runHandoff } from './agents/handoffAgent';
import { consentRecord } from './consent';
import { open } from './crypto';
import { run } from './db';
import { firmByWaPhoneNumberId, type Firm } from './firms';
import { handleClientMessage, outreach, record } from './intake';
import { allow, inOrder } from './limits';
import { createLead, latestWhatsAppLead, patchLead } from './leads';

/** Both values come from the Meta app; each firm then adds its own number and token in the desk. */
export function whatsappReady(): boolean {
  return Boolean(process.env.WHATSAPP_APP_SECRET?.trim() && process.env.WHATSAPP_VERIFY_TOKEN?.trim() && (process.env.APP_SECRET?.trim().length ?? 0) >= 32);
}

const graph = (path: string) => `https://graph.facebook.com/${process.env.WHATSAPP_API_VERSION?.trim() || 'v24.0'}/${path}`;

/** Confirms a number and token belong together before they are saved. Returns the display number. */
export async function checkNumber(phoneNumberId: string, token: string): Promise<string> {
  const res = await fetch(graph(`${phoneNumberId}?fields=display_phone_number`), {
    headers: { Authorization: `Bearer ${token}` },
    signal: AbortSignal.timeout(15_000),
  });
  const body = (await res.json().catch(() => ({}))) as { display_phone_number?: string; error?: { message?: string } };
  if (!res.ok || !body.display_phone_number) throw new Error(body.error?.message ?? 'Meta did not accept this number and token.');
  return body.display_phone_number;
}

async function send(firm: Firm, to: string, text: string): Promise<boolean> {
  try {
    const res = await fetch(graph(`${firm.waPhoneNumberId}/messages`), {
      method: 'POST',
      headers: { Authorization: `Bearer ${open(firm.waTokenEnc ?? '')}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ messaging_product: 'whatsapp', to, type: 'text', text: { body: text.slice(0, 4096) } }),
      signal: AbortSignal.timeout(20_000),
    });
    if (!res.ok) console.error(`[whatsapp] send failed (${res.status})`);
    return res.ok;
  } catch (err) {
    console.error('[whatsapp] send failed:', err instanceof Error ? err.message : err);
    return false;
  }
}

function notice(firm: Firm): string {
  const name = firm.profile.firmName;
  const keep = `Hello, you have reached the intake desk at ${name}. We keep what you send here to check for conflicts and respond to you. This does not make you a client of the firm.`;
  const shared =
    firm.aiMode === 'full'
      ? 'It would process what you write, including names and contact details.'
      : 'We mask your phone, email and known names first, but other details may be shared.';
  const ai = firmUsesAi(firm) ? `\n\nAn AI service outside the firm can help take your details. ${shared}` : '';
  const choices = ai ? '\n\nReply YES to use the AI assistant, NO for fixed questions without AI, or LAWYER for a call back.' : '\n\nReply YES to continue, or LAWYER for a call back.';
  return keep + ai + choices;
}

/** Sends every outbound message added since `from`, marking any that Meta refused. */
async function deliver(firm: Firm, waId: string, lead: Lead, from: number): Promise<void> {
  const log = [...(lead.outreach ?? [])];
  let failed = false;
  for (let i = from; i < log.length; i += 1) {
    if (log[i].direction !== 'outbound' || (await send(firm, waId, log[i].content))) continue;
    log[i] = { ...log[i], failed: true };
    failed = true;
  }
  if (failed) patchLead(firm.id, lead.id, { outreach: log });
}

async function onMessage(firm: Firm, waId: string, text: string): Promise<void> {
  let lead = latestWhatsAppLead(firm.id, waId);

  if (!lead) {
    lead = createLead(firm.id, { id: `whatsapp_${randomUUID()}`, channel: 'whatsapp', source: 'WhatsApp', phone: `+${waId}`, outreach: [] }, waId);
    lead = record(firm.id, lead, outreach(lead, 'inbound', text, 'client'));
    lead = record(firm.id, lead, outreach(lead, 'outbound', notice(firm), 'chatAgent'));
    return deliver(firm, waId, lead, 1);
  }

  const before = lead.outreach?.length ?? 0;

  // An advocate already has this file: keep the message and bring it back to the top, but let a person answer.
  if (lead.handoff) {
    lead = record(firm.id, lead, outreach(lead, 'inbound', text, 'client'));
    patchLead(firm.id, lead.id, { status: 'new' });
    return;
  }

  const answer = text.trim().toLowerCase().replace(/[.!]+$/, '');

  if (answer === 'lawyer') {
    lead = record(firm.id, lead, outreach(lead, 'inbound', text, 'client'));
    if (!lead.consent) lead = patchLead(firm.id, lead.id, { consent: consentRecord(firm, false) }) ?? lead;
    if (!lead.coreIssue) {
      const said = lead.messages.filter((m) => m.role === 'user').map((m) => m.content).slice(0, -1).join(' ');
      lead = patchLead(firm.id, lead.id, { coreIssue: said.slice(0, 500) }) ?? lead;
    }
    return deliver(firm, waId, await runHandoff(firm, lead, 'lawyer_callback_requested'), before);
  }

  if (!lead.consent) {
    const yes = /^(yes|y|ok|okay|agree|i agree|haan|ha)$/.test(answer);
    const no = /^(no|n|nahi|nahin)$/.test(answer);
    if (!yes && !no) {
      lead = record(firm.id, lead, outreach(lead, 'inbound', text, 'client'));
      const prompt = firmUsesAi(firm) ? 'Please reply YES, NO or LAWYER so we can continue.' : 'Please reply YES or LAWYER so we can continue.';
      lead = record(firm.id, lead, outreach(lead, 'outbound', prompt, 'chatAgent'));
      return deliver(firm, waId, lead, before);
    }
    lead = patchLead(firm.id, lead.id, { consent: consentRecord(firm, yes) }) ?? lead;
  }

  const updated = await handleClientMessage(firm, lead.id, text);
  if (updated) await deliver(firm, waId, updated, before);
}

interface WebhookBody {
  entry?: { changes?: { value?: { metadata?: { phone_number_id?: string }; messages?: { id: string; from: string; type: string; text?: { body: string } }[] } }[] }[];
}

/** Called once the signature is verified. Meta repeats deliveries, so each message id is handled once. */
export async function receive(body: WebhookBody): Promise<void> {
  const jobs: Promise<unknown>[] = [];
  for (const { value } of (body.entry ?? []).flatMap((e) => e.changes ?? [])) {
    const firm = value?.metadata?.phone_number_id ? firmByWaPhoneNumberId(value.metadata.phone_number_id) : undefined;
    if (!firm) continue;
    for (const message of value?.messages ?? []) {
      if (!run('INSERT OR IGNORE INTO wa_seen (message_id, at) VALUES (?, ?)', message.id, new Date().toISOString())) continue;
      if (!allow(`wa:${firm.id}:${message.from}`, 40)) continue;
      const text = message.text?.body?.trim() || `[${message.type} sent on WhatsApp. Not saved here; ask the client to share it with the advocate.]`;
      jobs.push(inOrder(`wa:${firm.id}:${message.from}`, () => onMessage(firm, message.from, text)));
    }
  }
  run('DELETE FROM wa_seen WHERE at < ?', new Date(Date.now() - 7 * 86_400_000).toISOString());
  for (const result of await Promise.allSettled(jobs)) {
    if (result.status === 'rejected') console.error('[whatsapp] message failed:', result.reason);
  }
}
