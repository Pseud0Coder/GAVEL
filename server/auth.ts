import { randomBytes, randomUUID } from 'crypto';
import type { NextFunction, Request, RequestHandler, Response } from 'express';
import { one, run } from './db';
import { hashPassword, sha256, verifyPassword } from './crypto';
import { firmById, type Firm } from './firms';

export interface User {
  id: string;
  firm_id: string;
  email: string;
  name: string;
  role: 'owner' | 'member';
  must_change: number;
}

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      user: User;
      firm: Firm;
    }
  }
}

const COOKIE = 'gavel_session';
const SESSION_MS = 7 * 86_400_000;

export const MIN_PASSWORD = 10;

/** Express 4 does not catch rejected promises, so async handlers go through this. */
export const handle =
  (fn: (req: Request, res: Response) => Promise<unknown>): RequestHandler =>
  (req, res, next) => {
    fn(req, res).catch(next);
  };

function tokenFrom(req: Request): string | null {
  for (const part of (req.headers.cookie ?? '').split(';')) {
    const [name, value] = part.trim().split('=');
    if (name === COOKIE && value) return value;
  }
  return null;
}

const cookieOptions = () => ({
  httpOnly: true,
  sameSite: 'lax' as const,
  secure: process.env.NODE_ENV === 'production',
  path: '/',
});

export function startSession(res: Response, userId: string): void {
  const token = randomBytes(32).toString('base64url');
  run('DELETE FROM sessions WHERE expires_at < ?', new Date().toISOString());
  run('INSERT INTO sessions (token_hash, user_id, expires_at) VALUES (?, ?, ?)', sha256(token), userId, new Date(Date.now() + SESSION_MS).toISOString());
  res.cookie(COOKIE, token, { ...cookieOptions(), maxAge: SESSION_MS });
}

export function endSession(req: Request, res: Response): void {
  const token = tokenFrom(req);
  if (token) run('DELETE FROM sessions WHERE token_hash = ?', sha256(token));
  res.clearCookie(COOKIE, cookieOptions());
}

export function currentUser(req: Request): User | undefined {
  const token = tokenFrom(req);
  if (!token) return undefined;
  return one<User>(
    `SELECT u.id, u.firm_id, u.email, u.name, u.role, u.must_change
     FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.token_hash = ? AND s.expires_at > ?`,
    sha256(token),
    new Date().toISOString(),
  );
}

/** Everything behind this only ever sees req.firm, which comes from the session and never from the request. */
export function requireUser(req: Request, res: Response, next: NextFunction) {
  const user = currentUser(req);
  const firm = user && firmById(user.firm_id);
  if (!user || !firm) return res.status(401).json({ error: 'Please sign in.' });
  if (user.must_change) return res.status(403).json({ error: 'Choose a new password first.' });
  req.user = user;
  req.firm = firm;
  next();
}

export function requireOwner(req: Request, res: Response, next: NextFunction) {
  if (req.user.role !== 'owner') return res.status(403).json({ error: 'Only the firm owner can do this.' });
  next();
}

/** Browsers label cross-site requests; none of them should be able to change anything here. */
export function blockCrossSite(req: Request, res: Response, next: NextFunction) {
  const site = req.headers['sec-fetch-site'];
  if (!['GET', 'HEAD'].includes(req.method) && (site === 'cross-site' || site === 'same-site')) {
    return res.status(403).json({ error: 'Cross-site request refused.' });
  }
  next();
}

export const normalizeEmail = (value: unknown) => String(value ?? '').trim().toLowerCase();

export async function createUser(input: { firmId: string; email: string; name: string; role: User['role']; password: string; mustChange?: boolean }): Promise<string> {
  const id = `user_${randomUUID()}`;
  run(
    'INSERT INTO users (id, firm_id, email, name, role, password_hash, must_change, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
    id, input.firmId, input.email, input.name, input.role, await hashPassword(input.password), input.mustChange ? 1 : 0, new Date().toISOString(),
  );
  return id;
}

/** Sets a password and signs the account out everywhere. */
export async function setPassword(userId: string, password: string, mustChange: boolean): Promise<void> {
  const hash = await hashPassword(password);
  run('UPDATE users SET password_hash = ?, must_change = ? WHERE id = ?', hash, mustChange ? 1 : 0, userId);
  run('DELETE FROM sessions WHERE user_id = ?', userId);
}

const DUMMY = `${Buffer.alloc(16).toString('base64')}:${Buffer.alloc(32).toString('base64')}`;

export async function checkLogin(email: string, password: string): Promise<string | null> {
  const row = one<{ id: string; password_hash: string }>('SELECT id, password_hash FROM users WHERE email = ?', email);
  // The hash runs either way, so response time does not reveal which emails exist.
  const ok = await verifyPassword(password, row?.password_hash ?? DUMMY);
  return row && ok ? row.id : null;
}

export const temporaryPassword = () => randomBytes(9).toString('base64url');
