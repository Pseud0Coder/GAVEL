import fs from 'fs';
import path from 'path';
import { DatabaseSync, type SQLInputValue } from 'node:sqlite';

/**
 * One SQLite file holds every firm. Each table that carries firm data has a
 * firm_id, and every query in the code that reads firm data filters on it.
 */
const SCHEMA = `
CREATE TABLE firms (
  id TEXT PRIMARY KEY,
  slug TEXT NOT NULL UNIQUE,
  profile TEXT NOT NULL,
  ai_mode TEXT NOT NULL DEFAULT 'redacted',
  is_demo INTEGER NOT NULL DEFAULT 0,
  wa_phone_number_id TEXT UNIQUE,
  wa_number TEXT,
  wa_token_enc TEXT,
  paid_until TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE TABLE users (
  id TEXT PRIMARY KEY,
  firm_id TEXT NOT NULL REFERENCES firms(id) ON DELETE CASCADE,
  email TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  role TEXT NOT NULL CHECK (role IN ('owner', 'member')),
  password_hash TEXT NOT NULL,
  must_change INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL
);
CREATE INDEX users_firm ON users(firm_id);
CREATE TABLE sessions (
  token_hash TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  expires_at TEXT NOT NULL
);
CREATE TABLE leads (
  firm_id TEXT NOT NULL REFERENCES firms(id) ON DELETE CASCADE,
  id TEXT NOT NULL,
  created_at TEXT NOT NULL,
  wa_id TEXT,
  data TEXT NOT NULL,
  PRIMARY KEY (firm_id, id)
);
CREATE INDEX leads_wa ON leads(firm_id, wa_id);
CREATE TABLE kb_docs (
  firm_id TEXT NOT NULL REFERENCES firms(id) ON DELETE CASCADE,
  id TEXT NOT NULL,
  uploaded_at TEXT NOT NULL,
  data TEXT NOT NULL,
  PRIMARY KEY (firm_id, id)
);
CREATE TABLE kb_chunks (
  firm_id TEXT NOT NULL,
  doc_id TEXT NOT NULL,
  id TEXT NOT NULL,
  data TEXT NOT NULL,
  PRIMARY KEY (firm_id, id),
  FOREIGN KEY (firm_id, doc_id) REFERENCES kb_docs(firm_id, id) ON DELETE CASCADE
);
CREATE TABLE audit (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  firm_id TEXT NOT NULL REFERENCES firms(id) ON DELETE CASCADE,
  at TEXT NOT NULL,
  actor TEXT NOT NULL,
  action TEXT NOT NULL,
  target TEXT NOT NULL DEFAULT ''
);
CREATE INDEX audit_firm ON audit(firm_id, id);
CREATE TABLE wa_seen (
  message_id TEXT PRIMARY KEY,
  at TEXT NOT NULL
);
CREATE TABLE payments (
  link_id TEXT PRIMARY KEY,
  firm_id TEXT NOT NULL REFERENCES firms(id) ON DELETE CASCADE,
  amount INTEGER NOT NULL,
  days INTEGER NOT NULL,
  status TEXT NOT NULL,
  created_at TEXT NOT NULL,
  paid_at TEXT
);
`;

let handle: DatabaseSync | null = null;

export function db(): DatabaseSync {
  if (handle) return handle;
  const file = process.env.GAVEL_DB?.trim() || path.join(process.cwd(), 'data', 'gavel.db');
  if (file !== ':memory:') fs.mkdirSync(path.dirname(file), { recursive: true });
  handle = new DatabaseSync(file);
  if (file !== ':memory:') fs.chmodSync(file, 0o600);
  // secure_delete overwrites removed rows, so a deleted client file is not left in the database file.
  handle.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; PRAGMA secure_delete = ON; PRAGMA busy_timeout = 5000;');
  const { user_version: version } = handle.prepare('PRAGMA user_version').get() as { user_version: number };
  if (version === 0) handle.exec(`BEGIN; ${SCHEMA} PRAGMA user_version = 1; COMMIT;`);
  return handle;
}

export function one<T>(sql: string, ...args: SQLInputValue[]): T | undefined {
  return db().prepare(sql).get(...args) as T | undefined;
}

export function many<T>(sql: string, ...args: SQLInputValue[]): T[] {
  return db().prepare(sql).all(...args) as T[];
}

export function run(sql: string, ...args: SQLInputValue[]): number {
  return Number(db().prepare(sql).run(...args).changes);
}

export function transaction<T>(fn: () => T): T {
  db().exec('BEGIN IMMEDIATE');
  try {
    const result = fn();
    db().exec('COMMIT');
    return result;
  } catch (err) {
    db().exec('ROLLBACK');
    throw err;
  }
}

export function audit(firmId: string, actor: string, action: string, target = ''): void {
  run('INSERT INTO audit (firm_id, at, actor, action, target) VALUES (?, ?, ?, ?, ?)', firmId, new Date().toISOString(), actor, action, target);
}
