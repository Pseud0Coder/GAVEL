import { ShieldCheck } from 'lucide-react';
import type { ChatResponse } from '../lib/api';
import { coverage, sessionRef } from '../lib/format';
import { EvidenceField, Meter, MonoTag, SectionLabel } from './ui';

type Extracted = ChatResponse['extracted'];

export function LiveCapture({
  extracted,
  sessionId,
  firmName,
}: {
  extracted: Extracted;
  sessionId: string;
  firmName: string;
}) {
  const pct = coverage(extracted);

  return (
    <div className="mx-auto w-full max-w-3xl px-6 py-7 md:px-9">
      <div className="mb-7 flex items-end justify-between gap-6">
        <div>
          <SectionLabel index="01" className="mb-3">
            Live capture
          </SectionLabel>
          <h2 className="font-display text-3xl leading-tight text-ink">Evidence record</h2>
          <p className="mt-2 max-w-lg text-[13px] leading-relaxed text-muted">
            Every field below is extracted from the conversation and attached to the matter file for {firmName}.
            Nothing is written in until the client states it.
          </p>
        </div>
        <div className="hidden shrink-0 text-right md:block">
          <p className="font-mono text-[10px] uppercase tracking-[0.18em] text-faint">Session</p>
          <p className="mt-1 font-mono text-sm text-brass">{sessionRef(sessionId)}</p>
        </div>
      </div>

      <div className="mb-6 rounded-lg border border-line bg-surface p-4">
        <div className="mb-2.5 flex items-center justify-between">
          <span className="font-mono text-[10px] uppercase tracking-[0.18em] text-faint">Intake coverage</span>
          <span className="font-mono text-xs text-ink tnum">{pct}%</span>
        </div>
        <Meter value={pct} />
        <div className="mt-2.5 flex flex-wrap gap-x-4 gap-y-1">
          {[
            ['Name', Boolean(extracted.fullName)],
            ['Contact', Boolean(extracted.email || extracted.phone)],
            ['Facts', Boolean(extracted.coreIssue)],
            ['Adverse party', Boolean(extracted.opposingParty)],
            ['Deadlines', Boolean(extracted.urgency)],
          ].map(([label, done]) => (
            <span key={String(label)} className={`font-mono text-[10px] uppercase tracking-[0.14em] ${done ? 'text-ok' : 'text-faint'}`}>
              {done ? '■' : '□'} {String(label)}
            </span>
          ))}
        </div>
      </div>

      <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
        <EvidenceField
          label="Client name"
          value={extracted.fullName}
          placeholder="Not yet stated"
          filled={Boolean(extracted.fullName)}
        />
        <EvidenceField
          label="Contact channel"
          value={[extracted.phone, extracted.email].filter(Boolean).join(' · ')}
          placeholder="Awaiting phone or email"
          filled={Boolean(extracted.phone || extracted.email)}
        />
        <EvidenceField
          label="Core facts"
          value={extracted.coreIssue}
          placeholder="Waiting for the client's account of events"
          filled={Boolean(extracted.coreIssue)}
          wide
          big
        />
        <EvidenceField
          label="Adverse party · conflict check"
          value={extracted.opposingParty}
          placeholder="Party not yet named"
          tone="danger"
          filled={Boolean(extracted.opposingParty)}
          source="required before the file can be accepted"
        />
        <EvidenceField
          label="Deadlines & notices"
          value={extracted.urgency}
          placeholder="No deadline stated"
          tone="warn"
          filled={Boolean(extracted.urgency)}
          source="deadline flagged to the advocate on call-back"
        />
        <div className="flex flex-col justify-between rounded-lg border border-line bg-surface-2/50 p-4 sm:col-span-2">
          <div className="flex items-center gap-2">
            <ShieldCheck className="h-4 w-4 text-ok" />
            <span className="font-mono text-[10px] uppercase tracking-[0.18em] text-ok">Guardrail active</span>
          </div>
          <p className="mt-2 text-[12px] leading-relaxed text-muted">
            The assistant does not give legal advice, does not cite law from memory, and may only state firm
            policy that appears in the profile or the firm knowledge base. Anything else is deferred to an advocate.
          </p>
          {extracted.matterType && (
            <div className="mt-3">
              <MonoTag tone="info">classified · {extracted.matterType}</MonoTag>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
