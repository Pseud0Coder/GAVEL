import { randomBytes } from 'crypto';
import { createUser, type User } from './auth';
import { one, run } from './db';
import { createFirm, firmBySlug, type Firm } from './firms';
import { deleteDocument, listDocuments } from './kb/index';
import { deleteLead, demoLeads, listLeads, saveLead } from './leads';

/**
 * With DEMO_MODE=true a made-up firm called "demo" exists beside the real ones.
 * Anyone may open its desk, so its visitor data is cleared on a timer and its
 * account can change no settings.
 */
export const DEMO_SLUG = 'demo';

export const demoEnabled = () => process.env.DEMO_MODE === 'true';

const positive = (raw: string | undefined, fallback: number) => {
  const value = Number(raw);
  return Number.isFinite(value) && value > 0 ? value : fallback;
};
export const demoResetHours = () => positive(process.env.DEMO_RESET_HOURS, 6);
export const demoKbLimit = () => positive(process.env.DEMO_KB_LIMIT, 5);

export const demoUser = () =>
  one<User>('SELECT u.* FROM users u JOIN firms f ON f.id = u.firm_id WHERE f.is_demo = 1 LIMIT 1');

export async function setUpDemo(): Promise<void> {
  if (!demoEnabled() || firmBySlug(DEMO_SLUG)) return;
  const firm = createFirm(
    {
      firmName: 'Kapoor & Co. Advocates',
      practiceAreas: ['Labour & Employment', 'Debt Settlement & IBC', 'Property Disputes', 'Family Law / Divorce', 'Personal Injury'],
      location: 'New Delhi, India (Pan-India jurisdiction)',
      emergencyPhone: '+91 98765 43210',
      feeStructure: 'Free initial 15-minute consultation. Retainers start at ₹15,000 for standard litigation.',
    },
    { slug: DEMO_SLUG, isDemo: true },
  );
  for (const lead of demoLeads()) saveLead(firm.id, lead);
  // Nobody knows this password; the demo is opened with its own button instead.
  await createUser({ firmId: firm.id, email: 'visitor@demo.invalid', name: 'Demo visitor', role: 'member', password: randomBytes(32).toString('hex') });
}

/** Deletes visitor-created matters past the reset window and documents past the cap. Seeded matters stay. */
export function cleanDemo(firm: Firm): void {
  const cutoff = Date.now() - demoResetHours() * 3_600_000;
  for (const lead of listLeads(firm.id)) {
    if (!lead.id.startsWith('lead_demo') && new Date(lead.timestamp).getTime() < cutoff) deleteLead(firm.id, lead.id);
  }
  for (const doc of listDocuments(firm.id)) {
    if (new Date(doc.uploadedAt).getTime() < cutoff) deleteDocument(firm.id, doc.id);
  }
  for (const doc of listDocuments(firm.id).slice(demoKbLimit())) deleteDocument(firm.id, doc.id);
}

export function startDemoMaintenance(): void {
  if (!demoEnabled()) {
    // A demo desk opened earlier must not stay open once the demo is switched off.
    run('DELETE FROM sessions WHERE user_id IN (SELECT u.id FROM users u JOIN firms f ON f.id = u.firm_id WHERE f.is_demo = 1)');
    return;
  }
  const clean = () => {
    const firm = firmBySlug(DEMO_SLUG);
    if (firm) cleanDemo(firm);
  };
  clean();
  setInterval(clean, 20 * 60_000).unref();
}
