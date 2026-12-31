import type { InputHTMLAttributes, ReactNode } from 'react';
import type { KbDocStatus, LeadStatus } from '../types';

export type Tone = 'brass' | 'ok' | 'warn' | 'danger' | 'info' | 'neutral';

const TONE_TEXT: Record<Tone, string> = {
  brass: 'text-brass',
  ok: 'text-ok',
  warn: 'text-warn',
  danger: 'text-danger',
  info: 'text-info',
  neutral: 'text-faint',
};

const TONE_BG: Record<Tone, string> = {
  brass: 'bg-brass',
  ok: 'bg-ok',
  warn: 'bg-warn',
  danger: 'bg-danger',
  info: 'bg-info',
  neutral: 'bg-faint',
};

export function Seal({ tone, size = 'md', pulse = false }: { tone: Tone; size?: 'sm' | 'md'; pulse?: boolean }) {
  const box = size === 'sm' ? 'h-2 w-2' : 'h-2.5 w-2.5';
  return (
    <span className={`relative inline-flex ${box} items-center justify-center`}>
      <span className={`absolute inset-0 rounded-full ${TONE_BG[tone]} opacity-25`} />
      <span className={`${box} scale-[0.55] rounded-full ${TONE_BG[tone]} ${pulse ? 'animate-pulse' : ''}`} />
    </span>
  );
}

export function MonoTag({
  children,
  tone = 'neutral',
  className = '',
}: {
  children: ReactNode;
  tone?: Tone;
  className?: string;
}) {
  return (
    <span
      className={`inline-flex items-center gap-1 rounded-[3px] border border-line bg-surface-2/60 px-1.5 py-0.5 font-mono text-[10px] uppercase tracking-[0.14em] ${TONE_TEXT[tone]} ${className}`}
    >
      {children}
    </span>
  );
}

export function SectionLabel({
  index,
  children,
  right,
  className = '',
}: {
  index?: string;
  children: ReactNode;
  right?: ReactNode;
  className?: string;
}) {
  return (
    <div className={`flex items-center gap-3 ${className}`}>
      {index && <span className="font-mono text-[10px] tracking-[0.2em] text-brass">{index}</span>}
      <span className="font-mono text-[10px] uppercase tracking-[0.22em] text-faint">{children}</span>
      <span className="h-px flex-1 bg-line" />
      {right}
    </div>
  );
}

export function Panel({
  children,
  className = '',
  flush = false,
}: {
  children: ReactNode;
  className?: string;
  flush?: boolean;
}) {
  return (
    <div
      className={`rounded-lg border border-line bg-surface ${flush ? '' : 'p-5'} ${className}`}
      style={{ boxShadow: 'var(--shadow)' }}
    >
      {children}
    </div>
  );
}

export function Meter({ value, ticks = 5, tone = 'brass' }: { value: number; ticks?: number; tone?: Tone }) {
  const clamped = Math.max(0, Math.min(100, value));
  return (
    <div className="relative h-1.5 w-full overflow-hidden rounded-full bg-surface-2">
      <div
        className={`h-full rounded-full ${TONE_BG[tone]} transition-all duration-700 ease-out`}
        style={{ width: `${clamped}%` }}
      />
      <div className="pointer-events-none absolute inset-0 flex">
        {Array.from({ length: ticks - 1 }).map((_, i) => (
          <div key={i} className="flex-1 border-r border-paper/80 last:border-r-0 dark:border-surface/80" />
        ))}
      </div>
    </div>
  );
}

export function EvidenceField({
  label,
  value,
  placeholder,
  tone = 'brass',
  filled,
  source,
  wide = false,
  big = false,
}: {
  label: string;
  value: string;
  placeholder: string;
  tone?: Tone;
  filled: boolean;
  source?: string;
  wide?: boolean;
  big?: boolean;
}) {
  return (
    <div className={`flex flex-col rounded-lg border bg-surface p-4 transition-colors ${wide ? 'sm:col-span-2' : ''} ${filled ? 'border-line' : 'border-dashed border-line-strong/70'}`}>
      <div className="mb-3 flex items-center justify-between gap-2">
        <span className="font-mono text-[10px] uppercase tracking-[0.18em] text-faint">{label}</span>
        <Seal tone={filled ? tone : 'neutral'} size="sm" />
      </div>
      <p
        className={`leading-snug ${big ? 'font-display text-lg' : 'text-sm font-medium'} ${filled ? 'text-ink' : 'text-faint italic'}`}
      >
        {filled ? value : placeholder}
      </p>
      <div className="mt-3 flex items-center gap-2 border-t border-line/70 pt-2.5">
        <span className="font-mono text-[9px] uppercase tracking-[0.16em] text-faint">
          {filled ? source ?? 'captured from session' : 'awaiting input'}
        </span>
      </div>
    </div>
  );
}

export function EmptyState({ icon, title, hint }: { icon: ReactNode; title: string; hint?: string }) {
  return (
    <div className="flex flex-col items-center justify-center gap-2 px-6 py-10 text-center">
      <div className="mb-1 text-faint/70">{icon}</div>
      <p className="font-display text-base text-muted">{title}</p>
      {hint && <p className="max-w-[26ch] text-xs leading-relaxed text-faint">{hint}</p>}
    </div>
  );
}

export function IconButton({
  onClick,
  title,
  children,
  tone = 'neutral',
  active = false,
  disabled = false,
}: {
  onClick?: () => void;
  title?: string;
  children: ReactNode;
  tone?: Tone;
  active?: boolean;
  disabled?: boolean;
}) {
  return (
    <button
      type="button"
      title={title}
      onClick={onClick}
      disabled={disabled}
      className={`flex h-8 w-8 items-center justify-center rounded-md border transition ${
        active
          ? `border-line-strong bg-surface-2 ${TONE_TEXT[tone]}`
          : 'border-transparent text-faint hover:border-line hover:bg-surface-2 hover:text-ink'
      } disabled:cursor-not-allowed disabled:opacity-40`}
    >
      {children}
    </button>
  );
}

export function Spinner({ className = '' }: { className?: string }) {
  return (
    <span
      className={`inline-block h-3.5 w-3.5 animate-spin rounded-full border-[1.5px] border-line-strong border-t-brass ${className}`}
    />
  );
}

export function leadTone(status: LeadStatus): Tone {
  if (status === 'new') return 'brass';
  if (status === 'reviewed') return 'info';
  return 'ok';
}

export const LEAD_STATUS_LABEL: Record<LeadStatus, string> = {
  new: 'Triage',
  reviewed: 'Review',
  contacted: 'Assigned',
};

export function kbTone(status: KbDocStatus): Tone {
  switch (status) {
    case 'ready':
      return 'ok';
    case 'failed':
      return 'danger';
    case 'queued':
      return 'neutral';
    case 'parsing':
      return 'warn';
    case 'indexing':
      return 'info';
  }
}

export function conflictTone(status: 'clear' | 'potential' | 'flagged'): Tone {
  if (status === 'clear') return 'ok';
  if (status === 'potential') return 'warn';
  return 'danger';
}

export const buttonClass =
  'rounded-full bg-brass px-5 py-2.5 text-[13px] font-medium text-paper transition hover:bg-brass-bright disabled:opacity-50';

export function Field({ label, ...input }: { label: string } & InputHTMLAttributes<HTMLInputElement>) {
  return (
    <label className="block text-[12.5px] text-muted">
      {label}
      <input
        {...input}
        className="mt-1.5 w-full rounded-md border border-line bg-paper px-3.5 py-2.5 text-[14px] text-ink outline-none transition focus:border-brass/60 focus:ring-2 focus:ring-brass/15"
      />
    </label>
  );
}

const NOTICE: Record<'ok' | 'danger' | 'info', string> = {
  ok: 'border-ok/30 bg-ok-wash text-ok',
  danger: 'border-danger/30 bg-danger-wash text-danger',
  info: 'border-info/30 bg-info-wash text-info',
};

export function Notice({ tone, children, className = '' }: { tone: keyof typeof NOTICE; children: ReactNode; className?: string }) {
  return (
    <div role={tone === 'danger' ? 'alert' : 'status'} className={`rounded-lg border p-3 text-[12.5px] leading-relaxed ${NOTICE[tone]} ${className}`}>
      {children}
    </div>
  );
}
