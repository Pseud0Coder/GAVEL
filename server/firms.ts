import { randomUUID } from 'crypto';
import type { AiMode, BillingState, FirmConfig } from '../src/types';
import { many, one, run } from './db';

export interface Firm {
  id: string;
  slug: string;
  profile: FirmConfig;
  aiMode: AiMode;
  isDemo: boolean;
  waPhoneNumberId: string | null;
  waNumber: string | null;
  waTokenEnc: string | null;
  paidUntil: string;
}

interface Row {
  id: string;
  slug: string;
  profile: string;
  ai_mode: AiMode;
  is_demo: number;
  wa_phone_number_id: string | null;
  wa_number: string | null;
  wa_token_enc: string | null;
  paid_until: string;
}

const DAY = 86_400_000;
const GRACE_DAYS = 7;

const toFirm = (row: Row | undefined): Firm | undefined =>
  row && {
    id: row.id,
    slug: row.slug,
    profile: JSON.parse(row.profile) as FirmConfig,
    aiMode: row.ai_mode,
    isDemo: row.is_demo === 1,
    waPhoneNumberId: row.wa_phone_number_id,
    waNumber: row.wa_number,
    waTokenEnc: row.wa_token_enc,
    paidUntil: row.paid_until,
  };

export const firmById = (id: string) => toFirm(one<Row>('SELECT * FROM firms WHERE id = ?', id));
export const firmBySlug = (slug: string) => toFirm(one<Row>('SELECT * FROM firms WHERE slug = ?', slug));
export const firmByWaPhoneNumberId = (id: string) => toFirm(one<Row>('SELECT * FROM firms WHERE wa_phone_number_id = ?', id));
export const allFirmIds = () => many<{ id: string }>('SELECT id FROM firms').map((r) => r.id);

/** For work that outlives a request: the firm must still exist. */
export function mustFirm(id: string): Firm {
  const firm = firmById(id);
  if (!firm) throw new Error('Firm not found');
  return firm;
}

export function slugFor(name: string): string {
  const base = name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40) || 'firm';
  let slug = base === 'demo' ? 'demo-firm' : base;
  for (let n = 2; firmBySlug(slug); n += 1) slug = `${base}-${n}`;
  return slug;
}

export function trialDays(): number {
  const raw = Number(process.env.TRIAL_DAYS);
  return Number.isFinite(raw) && raw > 0 ? raw : 30;
}

export function createFirm(profile: Partial<FirmConfig> & { firmName: string }, options: { slug?: string; isDemo?: boolean } = {}): Firm {
  const id = `firm_${randomUUID()}`;
  const full: FirmConfig = {
    practiceAreas: [],
    location: '',
    emergencyPhone: '',
    feeStructure: '',
    tone: 'empathetic',
    ...profile,
  };
  const now = Date.now();
  run(
    'INSERT INTO firms (id, slug, profile, is_demo, paid_until, created_at) VALUES (?, ?, ?, ?, ?, ?)',
    id,
    options.slug ?? slugFor(profile.firmName),
    JSON.stringify(full),
    options.isDemo ? 1 : 0,
    new Date(now + trialDays() * DAY).toISOString(),
    new Date(now).toISOString(),
  );
  return mustFirm(id);
}

export function updateProfile(firm: Firm, patch: Partial<FirmConfig>): FirmConfig {
  const current = firm.profile;
  const text = (value: unknown, fallback: string) => (typeof value === 'string' ? value.trim().slice(0, 500) : fallback);
  const next: FirmConfig = {
    firmName: text(patch.firmName, current.firmName) || current.firmName,
    practiceAreas: Array.isArray(patch.practiceAreas)
      ? patch.practiceAreas.map((p) => String(p).trim().slice(0, 100)).filter(Boolean).slice(0, 40)
      : current.practiceAreas,
    location: text(patch.location, current.location),
    emergencyPhone: text(patch.emergencyPhone, current.emergencyPhone),
    feeStructure: text(patch.feeStructure, current.feeStructure),
    tone: patch.tone === 'authoritative' || patch.tone === 'empathetic' ? patch.tone : current.tone,
  };
  run('UPDATE firms SET profile = ? WHERE id = ?', JSON.stringify(next), firm.id);
  return next;
}

export const setAiMode = (firmId: string, mode: AiMode) => run('UPDATE firms SET ai_mode = ? WHERE id = ?', mode, firmId);

export const setWhatsApp = (firmId: string, phoneNumberId: string | null, number: string | null, tokenEnc: string | null) =>
  run('UPDATE firms SET wa_phone_number_id = ?, wa_number = ?, wa_token_enc = ? WHERE id = ?', phoneNumberId, number, tokenEnc, firmId);

/**
 * Billing only applies once a price is configured. A lapsed firm keeps its
 * files and its enquiry form; only the paid AI calls stop, after a grace week.
 */
export function billingState(firm: Firm): BillingState {
  const price = Number(process.env.GAVEL_PRICE_INR);
  if (firm.isDemo || !(price > 0)) return 'not_required';
  const overdue = Date.now() - new Date(firm.paidUntil).getTime();
  if (overdue <= 0) return 'active';
  return overdue <= GRACE_DAYS * DAY ? 'grace' : 'lapsed';
}
