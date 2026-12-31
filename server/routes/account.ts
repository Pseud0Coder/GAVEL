import { Router } from 'express';
import type { AccountInfo, AiMode } from '../../src/types';
import { createUser, handle, normalizeEmail, requireOwner, setPassword, temporaryPassword } from '../auth';
import { createPayment, paymentsReady, periodDays, priceInr } from '../billing';
import { seal } from '../crypto';
import { audit, many, one, run } from '../db';
import { billingState, firmByWaPhoneNumberId, setAiMode, setWhatsApp, updateProfile } from '../firms';
import { isConfigured } from '../openrouter';
import { checkNumber, whatsappReady } from '../whatsapp';

export const accountRouter = Router();

accountRouter.get('/config', (req, res) => {
  res.json(req.firm.profile);
});

accountRouter.post('/config', requireOwner, (req, res) => {
  if (req.body?.firmName !== undefined && !String(req.body.firmName).trim()) return res.status(400).json({ error: 'Firm name cannot be empty' });
  const saved = updateProfile(req.firm, req.body ?? {});
  audit(req.firm.id, req.user.name, 'Changed the firm profile');
  res.json(saved);
});

accountRouter.use('/account', requireOwner);

accountRouter.get('/account', (req, res) => {
  const { firm } = req;
  const base = process.env.PUBLIC_URL?.trim().replace(/\/$/, '') || `${req.protocol}://${req.get('host')}`;
  const payload: AccountInfo = {
    intakeUrl: `${base}/f/${firm.slug}`,
    aiMode: firm.aiMode,
    aiAvailable: isConfigured(),
    team: many<AccountInfo['team'][number]>('SELECT id, name, email, role FROM users WHERE firm_id = ? ORDER BY created_at', firm.id),
    whatsapp: { serverReady: whatsappReady(), connected: Boolean(firm.waPhoneNumberId), number: firm.waNumber, phoneNumberId: firm.waPhoneNumberId },
    billing: { state: billingState(firm), paidUntil: firm.paidUntil, priceInr: priceInr(), days: periodDays(), canPay: paymentsReady() },
    audit: many<AccountInfo['audit'][number]>('SELECT at, actor, action, target FROM audit WHERE firm_id = ? ORDER BY id DESC LIMIT 50', firm.id),
  };
  res.json(payload);
});

accountRouter.post('/account/ai', (req, res) => {
  const mode = req.body?.mode as AiMode;
  if (!['off', 'redacted', 'full'].includes(mode)) return res.status(400).json({ error: 'Unknown setting' });
  setAiMode(req.firm.id, mode);
  audit(req.firm.id, req.user.name, 'Changed AI sharing', mode);
  res.json({ success: true });
});

accountRouter.post('/account/team', handle(async (req, res) => {
  const email = normalizeEmail(req.body?.email);
  const name = String(req.body?.name ?? '').trim().slice(0, 120);
  if (!name || !/^\S+@\S+\.\S+$/.test(email)) return res.status(400).json({ error: 'A name and a valid email are required.' });
  if (one('SELECT 1 FROM users WHERE email = ?', email)) return res.status(409).json({ error: 'That email already has an account.' });
  const password = temporaryPassword();
  await createUser({ firmId: req.firm.id, email, name, role: 'member', password, mustChange: true });
  audit(req.firm.id, req.user.name, 'Added a team member', name);
  res.status(201).json({ temporaryPassword: password });
}));

const teammate = (firmId: string, id: string) =>
  one<{ id: string; name: string }>("SELECT id, name FROM users WHERE firm_id = ? AND id = ? AND role = 'member'", firmId, id);

accountRouter.post('/account/team/:id/reset', handle(async (req, res) => {
  const member = teammate(req.firm.id, req.params.id);
  if (!member) return res.status(404).json({ error: 'Team member not found' });
  const password = temporaryPassword();
  await setPassword(member.id, password, true);
  audit(req.firm.id, req.user.name, 'Reset a password', member.name);
  res.json({ temporaryPassword: password });
}));

accountRouter.delete('/account/team/:id', (req, res) => {
  const member = teammate(req.firm.id, req.params.id);
  if (!member) return res.status(404).json({ error: 'Team member not found' });
  run('DELETE FROM users WHERE id = ?', member.id);
  audit(req.firm.id, req.user.name, 'Removed a team member', member.name);
  res.json({ success: true });
});

accountRouter.post('/account/whatsapp', handle(async (req, res) => {
  if (!whatsappReady()) return res.status(409).json({ error: 'WhatsApp is not set up on this server yet.' });
  const phoneNumberId = String(req.body?.phoneNumberId ?? '').trim();
  const token = String(req.body?.token ?? '').trim();
  if (!/^\d{5,30}$/.test(phoneNumberId) || !token) return res.status(400).json({ error: 'The phone number ID (digits only) and access token are required.' });
  const holder = firmByWaPhoneNumberId(phoneNumberId);
  if (holder && holder.id !== req.firm.id) return res.status(409).json({ error: 'That number is already connected to another firm.' });
  let number: string;
  try {
    number = await checkNumber(phoneNumberId, token);
  } catch (err) {
    return res.status(400).json({ error: err instanceof Error ? err.message : 'Could not check the number.' });
  }
  setWhatsApp(req.firm.id, phoneNumberId, number, seal(token));
  audit(req.firm.id, req.user.name, 'Connected WhatsApp', number);
  res.json({ number });
}));

accountRouter.delete('/account/whatsapp', (req, res) => {
  setWhatsApp(req.firm.id, null, null, null);
  audit(req.firm.id, req.user.name, 'Disconnected WhatsApp');
  res.json({ success: true });
});

accountRouter.post('/account/pay', handle(async (req, res) => {
  try {
    res.json({ url: await createPayment(req.firm) });
  } catch (err) {
    res.status(502).json({ error: err instanceof Error ? err.message : 'Payment failed to start.' });
  }
}));
