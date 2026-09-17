import fs from 'fs';
import path from 'path';

const DATA_DIR = path.join(process.cwd(), 'data');
const KB_DIR = path.join(DATA_DIR, 'kb');

function ensureDir(dir: string) {
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
}

export function dataDir(): string {
  ensureDir(DATA_DIR);
  return DATA_DIR;
}

export function kbDir(): string {
  ensureDir(KB_DIR);
  return KB_DIR;
}

export function readJson<T>(file: string, fallback: T): T {
  try {
    const full = path.join(dataDir(), file);
    if (!fs.existsSync(full)) return fallback;
    return JSON.parse(fs.readFileSync(full, 'utf8')) as T;
  } catch (err) {
    console.error(`[store] failed to read ${file}:`, err);
    return fallback;
  }
}

export function writeJson(file: string, value: unknown): void {
  try {
    const full = path.join(dataDir(), file);
    const tmp = `${full}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(value, null, 2));
    fs.renameSync(tmp, full);
  } catch (err) {
    console.error(`[store] failed to write ${file}:`, err);
  }
}

export function readMarkdown(docId: string): string | null {
  const full = path.join(kbDir(), `${docId}.md`);
  try {
    return fs.existsSync(full) ? fs.readFileSync(full, 'utf8') : null;
  } catch {
    return null;
  }
}

export function writeMarkdown(docId: string, markdown: string): void {
  try {
    fs.writeFileSync(path.join(kbDir(), `${docId}.md`), markdown);
  } catch (err) {
    console.error(`[store] failed to write markdown for ${docId}:`, err);
  }
}

export function removeMarkdown(docId: string): void {
  try {
    const full = path.join(kbDir(), `${docId}.md`);
    if (fs.existsSync(full)) fs.unlinkSync(full);
  } catch (err) {
    console.error(`[store] failed to remove markdown for ${docId}:`, err);
  }
}
