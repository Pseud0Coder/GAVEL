import { Router } from 'express';
import type { SessionInfo } from '../../src/types';
import {
  checkLogin, createUser, currentUser, endSession, handle, MIN_PASSWORD, normalizeEmail, setPassword, startSession, type User,
} from '../auth';
import { safeEqual } from '../crypto';
import { audit, one } from '../db';
import { demoEnabled, demoUser } from '../demo';
import { createFirm, mustFirm } from '../firms';
import { allow, perIp } from '../limits';

export const authRouter = Router();

const signupCode = () => process.env.SIGNUP_CODE?.trim() ?? '';
const attempts = perIp('auth', () => 30);

function info(user: User): SessionInfo {
  const firm = mustFirm(user.firm_id);
  return {
    user: { id: user.id, name: user.name, email: user.email, role: user.role, mustChange: Boolean(user.must_change) },
    firm: { name: firm.profile.firmName, slug: firm.slug, isDemo: firm.isDemo },
  };
}

authRouter.get('/auth/me', (req, res) => {
  const user = currentUser(req);
  res.json({ session: user ? info(user) : null, signupOpen: Boolean(signupCode()), demo: demoEnabled() });
});

authRouter.post('/auth/login', attempts, handle(async (req, res) => {
  const email = normalizeEmail(req.body?.email);
  if (!allow(`login:${email}`, 10)) return res.status(429).json({ error: 'Too many attempts. Please wait ten minutes.' });
  const userId = await checkLogin(email, String(req.body?.password ?? '').slice(0, 200));
  if (!userId) return res.status(401).json({ error: 'That email and password do not match.' });
  startSession(res, userId);
  const user = one<User>('SELECT * FROM users WHERE id = ?', userId) as User;
  audit(user.firm_id, user.name, 'Signed in');
  res.json({ session: info(user) });
}));

authRouter.post('/auth/logout', (req, res) => {
  endSession(req, res);
  res.json({ success: true });
});

/** Opening a firm needs the access code, so strangers cannot run up AI costs. */
authRouter.post('/auth/signup', attempts, handle(async (req, res) => {
  const code = signupCode();
  if (!code || !safeEqual(String(req.body?.code ?? '').trim(), code)) return res.status(403).json({ error: 'That access code is not valid.' });
  const firmName = String(req.body?.firmName ?? '').trim().slice(0, 120);
  const name = String(req.body?.name ?? '').trim().slice(0, 120);
  const email = normalizeEmail(req.body?.email);
  const password = String(req.body?.password ?? '').slice(0, 200);
  if (!firmName || !name || !/^\S+@\S+\.\S+$/.test(email)) return res.status(400).json({ error: 'Firm name, your name and a valid email are required.' });
  if (password.length < MIN_PASSWORD) return res.status(400).json({ error: `Use a password of at least ${MIN_PASSWORD} characters.` });
  if (one('SELECT 1 FROM users WHERE email = ?', email)) return res.status(409).json({ error: 'That email already has an account.' });
  const firm = createFirm({ firmName });
  const userId = await createUser({ firmId: firm.id, email, name, role: 'owner', password });
  audit(firm.id, name, 'Firm created');
  startSession(res, userId);
  res.status(201).json({ session: info(one<User>('SELECT * FROM users WHERE id = ?', userId) as User) });
}));

authRouter.post('/auth/password', attempts, handle(async (req, res) => {
  const user = currentUser(req);
  if (!user) return res.status(401).json({ error: 'Please sign in.' });
  if (mustFirm(user.firm_id).isDemo) return res.status(403).json({ error: 'Not available in the demo.' });
  const next = String(req.body?.next ?? '').slice(0, 200);
  if ((await checkLogin(user.email, String(req.body?.current ?? '').slice(0, 200))) !== user.id) {
    return res.status(400).json({ error: 'Your current password is not right.' });
  }
  if (next.length < MIN_PASSWORD) return res.status(400).json({ error: `Use a password of at least ${MIN_PASSWORD} characters.` });
  await setPassword(user.id, next, false);
  startSession(res, user.id);
  audit(user.firm_id, user.name, 'Changed their password');
  res.json({ session: info({ ...user, must_change: 0 }) });
}));

authRouter.post('/auth/demo', attempts, (req, res) => {
  const user = demoEnabled() ? demoUser() : undefined;
  if (!user) return res.status(404).json({ error: 'The demo is not running here.' });
  startSession(res, user.id);
  res.json({ session: info(user) });
});
