import { randomUUID } from 'crypto';

const CORPORATE = /[\s,]+(?:pvt|private|ltd|limited|llp|llc|inc|corp|corporation|company|co)\b\.?/gi;
const DATE = /^\d{1,4}[./\s-]\d{1,2}[./\s-]\d{2,4}/;

const PATTERNS: { kind: string; re: RegExp; keep?: (match: string) => boolean }[] = [
  { kind: 'EMAIL', re: /[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}/gi },
  { kind: 'EMAIL', re: /\b[a-z0-9._-]{2,}@[a-z]{2,}\b/gi }, // UPI ids
  { kind: 'ID', re: /\b[A-Z]{5}\d{4}[A-Z]\b/gi }, // PAN
  { kind: 'ID', re: /\b[A-Z]{4}0[A-Z0-9]{6}\b/g }, // IFSC
  { kind: 'ID', re: /\b\d{4}[ -]?\d{4}[ -]?\d{4}(?:[ -]?\d{4})?\b/g }, // Aadhaar, cards
  {
    kind: 'PHONE',
    re: /\+?\d(?:[\s().-]{0,2}\d){9,14}(?!\d)/g,
    keep: (match) => DATE.test(match),
  },
  { kind: 'ID', re: /\b\d{9,}\b/g }, // account and other long numbers
];

const escape = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/\s+/g, '\\s+');

/**
 * Swaps personal details for placeholders before text leaves the server, and
 * swaps them back in the reply. Known names and anything with a recognisable
 * shape are caught. A person or place mentioned in passing is not, so this
 * lowers what is shared rather than making a story anonymous.
 */
export class Redactor {
  private tokens = new Map<string, string>();
  private byValue = new Map<string, string>();
  private counts = new Map<string, number>();
  private names: { re: RegExp; kind: string }[] = [];

  addPerson(name: string | undefined, kind = 'CLIENT'): void {
    const full = name?.trim();
    if (!full || full.length < 3) return;
    this.addName(full, kind);
    for (const part of full.split(/\s+/)) if (part.length >= 3) this.addName(part, kind);
  }

  addParty(name: string | undefined): void {
    const full = name?.trim();
    if (!full || full.length < 3) return;
    this.addName(full, 'OTHER_PARTY');
    for (const piece of full.split(/\s+(?:and|&)\s+|,\s*/i)) {
      const core = piece.replace(CORPORATE, '').trim();
      if (core.length >= 3) this.addName(core, 'OTHER_PARTY');
    }
  }

  private addName(value: string, kind: string): void {
    // The canonical spelling is stored, so a lower-case mention comes back properly written.
    this.token(value, kind);
    this.names.push({ re: new RegExp(`(?<![\\p{L}\\p{N}])${escape(value)}(?![\\p{L}\\p{N}])`, 'giu'), kind });
    this.names.sort((a, b) => b.re.source.length - a.re.source.length);
  }

  private token(value: string, kind: string): string {
    const key = value.toLowerCase().replace(/\s+/g, ' ');
    const existing = this.byValue.get(key);
    if (existing) return existing;
    const n = (this.counts.get(kind) ?? 0) + 1;
    this.counts.set(kind, n);
    const token = `[${kind}_${n}]`;
    this.byValue.set(key, token);
    this.tokens.set(token, value);
    return token;
  }

  redact(text: string): string {
    // Finished placeholders are set aside so later rules cannot match inside them.
    const mark = randomUUID().slice(0, 8).replace(/\d/g, 'x');
    const parked: string[] = [];
    const park = (token: string) => `\u0000${mark}${String.fromCharCode(0xe000 + parked.push(token) - 1)}\u0000`;
    let out = text;
    for (const { kind, re, keep } of PATTERNS) out = out.replace(re, (m) => (keep?.(m) ? m : park(this.token(m, kind))));
    for (const { re, kind } of this.names) out = out.replace(re, (m) => park(this.token(m, kind)));
    return out.replace(new RegExp(`\u0000${mark}(.)\u0000`, 'g'), (_m, c: string) => parked[c.charCodeAt(0) - 0xe000]);
  }

  restore(text: string): string {
    return text.replace(/\[(?:CLIENT|OTHER_PARTY|EMAIL|PHONE|ID)_\d+\]/g, (token) => this.tokens.get(token) ?? 'the details you gave');
  }

  restoreAll<T>(value: T): T {
    if (typeof value === 'string') return this.restore(value) as T;
    if (Array.isArray(value)) return value.map((item) => this.restoreAll(item)) as T;
    if (value && typeof value === 'object') {
      return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, this.restoreAll(v)])) as T;
    }
    return value;
  }
}
