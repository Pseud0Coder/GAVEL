import { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  FileText,
  Mail,
  PhoneCall,
  RefreshCw,
  Scale,
  Sparkles,
} from 'lucide-react';
import type { ConflictScreen, Lead, LeadStatus } from '../types';
import { CHANNEL_LABELS, FOLLOW_UP_LABELS } from '../types';
import { formatDate, formatTime, matterRef, timeAgo } from '../lib/format';
import { LEAD_STATUS_LABEL, MonoTag, Panel, SectionLabel, Seal, Spinner, conflictTone, leadTone } from './ui';

const STATUS_ORDER: LeadStatus[] = ['new', 'reviewed', 'contacted'];

const CONFLICT_TEXT: Record<'clear' | 'potential' | 'flagged', string> = {
  clear: 'text-ok',
  potential: 'text-warn',
  flagged: 'text-danger',
};

export function MatterFile({
  lead,
  screen,
  screenLoading,
  onRefreshScreen,
  onStatus,
  onSaveNotes,
  onEvaluate,
  evaluating,
}: {
  lead: Lead;
  screen: ConflictScreen | null;
  screenLoading: boolean;
  onRefreshScreen: () => void;
  onStatus: (status: LeadStatus) => void;
  onSaveNotes: (notes: string) => void;
  onEvaluate: () => void;
  evaluating: boolean;
}) {
  const [notes, setNotes] = useState(lead.notes);
  const [saved, setSaved] = useState(true);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    setNotes(lead.notes);
    setSaved(true);
  }, [lead.id, lead.notes]);

  const handleNotes = (value: string) => {
    setNotes(value);
    setSaved(false);
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => {
      onSaveNotes(value);
      setSaved(true);
    }, 700);
  };

  const statusTone = leadTone(lead.status);

  return (
    <div className="mx-auto w-full max-w-4xl space-y-6 px-6 py-7 md:px-9">
      {/* Header */}
      <div className="flex flex-wrap items-start justify-between gap-4 border-b border-line pb-6">
        <div>
          <div className="mb-2 flex items-center gap-2.5">
            <span className="font-mono text-[10px] tracking-[0.18em] text-brass">{matterRef(lead)}</span>
            <span className="h-3 w-px bg-line-strong" />
            <span className="flex items-center gap-1.5 font-mono text-[10px] uppercase tracking-[0.14em] text-faint">
              <Seal tone={statusTone} size="sm" /> {LEAD_STATUS_LABEL[lead.status]}
            </span>
          </div>
          <h2 className="font-display text-3xl leading-tight text-ink">{lead.fullName || 'Unnamed caller'}</h2>
          <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted">
            {lead.phone && (
              <span className="flex items-center gap-1.5">
                <PhoneCall className="h-3.5 w-3.5 text-faint" /> {lead.phone}
              </span>
            )}
            {lead.email && (
              <span className="flex items-center gap-1.5">
                <Mail className="h-3.5 w-3.5 text-faint" /> {lead.email}
              </span>
            )}
            <span className="font-mono text-[10px] uppercase tracking-[0.14em] text-faint">
              opened {timeAgo(lead.timestamp)}
            </span>
          </div>
        </div>

        <div className="flex flex-col items-end gap-2.5">
          <div className="flex items-center gap-1 rounded-full border border-line bg-surface-2/40 p-1">
            {STATUS_ORDER.map((status) => (
              <button
                key={status}
                onClick={() => onStatus(status)}
                className={`rounded-full px-3 py-1.5 font-mono text-[10px] uppercase tracking-[0.12em] transition ${
                  lead.status === status ? 'bg-surface text-brass shadow-sm' : 'text-faint hover:text-ink'
                }`}
              >
                {LEAD_STATUS_LABEL[status]}
              </button>
            ))}
          </div>
          <span className="font-mono text-[10px] uppercase tracking-[0.14em] text-faint">
            {lead.completed ? 'intake complete' : 'intake incomplete'}
          </span>
        </div>
      </div>

      {/* Row: core matter + conflict */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-5">
        <Panel className="lg:col-span-3">
          <SectionLabel index="02" className="mb-4">
            Core matter
          </SectionLabel>
          <p className="text-[13.5px] leading-relaxed text-ink">
            {lead.coreIssue || <span className="italic text-faint">No account of the matter was captured.</span>}
          </p>
          <div className="mt-4 flex flex-wrap gap-2">
            {lead.matterType && <MonoTag tone="info">{lead.matterType}</MonoTag>}
            {lead.urgency && <MonoTag tone="danger">deadline on file</MonoTag>}
            <MonoTag>{lead.messages.length} transcript entries</MonoTag>
          </div>
        </Panel>

        <div className="space-y-5 lg:col-span-2">
          <div
            className={`rounded-lg border p-5 ${
              lead.opposingParty ? 'border-danger/30 bg-danger-wash/60' : 'border-line bg-surface'
            }`}
          >
            <div className="mb-3 flex items-center justify-between">
              <span className="font-mono text-[10px] uppercase tracking-[0.18em] text-danger">Adverse party</span>
              <Scale className="h-3.5 w-3.5 text-danger/70" />
            </div>
            <p className={`font-display text-xl leading-tight ${lead.opposingParty ? 'text-ink' : 'italic text-faint'}`}>
              {lead.opposingParty || 'not named'}
            </p>
          </div>

          <Panel>
            <div className="mb-3 flex items-center justify-between">
              <span className="font-mono text-[10px] uppercase tracking-[0.18em] text-faint">Conflict screen</span>
              <button
                onClick={onRefreshScreen}
                title="Re-run screen"
                className="flex h-6 w-6 items-center justify-center rounded-full text-faint transition hover:text-brass"
              >
                {screenLoading ? <Spinner /> : <RefreshCw className="h-3.5 w-3.5" />}
              </button>
            </div>

            {!lead.opposingParty ? (
              <p className="text-[12.5px] leading-relaxed text-warn">Not checked: the other party has not been named yet.</p>
            ) : screen ? (
              <>
                <div className="flex items-center gap-2">
                  <Seal tone={conflictTone(screen.status)} pulse={screen.status !== 'clear'} />
                  <span className={`font-mono text-xs uppercase tracking-[0.18em] ${CONFLICT_TEXT[screen.status]}`}>
                    {screen.status === 'clear' ? 'clear' : screen.status === 'potential' ? 'review' : 'flagged'}
                  </span>
                </div>
                {screen.matches.length > 0 && (
                  <ul className="mt-3.5 space-y-2.5">
                    {screen.matches.map((match, i) => (
                      <li key={i} className="rounded-lg border border-line bg-paper p-3">
                        <div className="flex items-center gap-2">
                          <Seal tone={match.severity === 'flagged' ? 'danger' : 'warn'} size="sm" />
                          <span className="text-[12px] font-semibold text-ink">{match.label}</span>
                          {match.reference && (
                            <span className="ml-auto font-mono text-[9px] tracking-[0.1em] text-faint">{match.reference}</span>
                          )}
                        </div>
                        <p className="mt-1.5 text-[11px] leading-relaxed text-muted">{match.detail}</p>
                      </li>
                    ))}
                  </ul>
                )}
                <p className="mt-3.5 font-mono text-[9px] uppercase tracking-[0.14em] text-faint">
                  checked {timeAgo(screen.checkedAt)} · client names + firm documents
                </p>
              </>
            ) : (
              <div className="flex items-center gap-2 text-faint">
                {screenLoading ? <Spinner /> : <Clock className="h-3.5 w-3.5" />}
                <span className="text-xs">{screenLoading ? 'running screen…' : 'screen not run'}</span>
              </div>
            )}
          </Panel>
        </div>
      </div>

      {/* Urgency + assessment */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-5">
        <Panel className="lg:col-span-2">
          <SectionLabel index="03" className="mb-4">
            Deadlines & clocks
          </SectionLabel>
          {lead.urgency ? (
            <div className="flex items-start gap-2.5 text-warn">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
              <p className="text-[13px] leading-relaxed text-ink">{lead.urgency}</p>
            </div>
          ) : (
            <p className="text-[13px] italic text-faint">No deadline was stated during intake. Confirm at first contact.</p>
          )}
        </Panel>

        <Panel className="flex flex-col lg:col-span-3">
          <SectionLabel
            index="04"
            className="mb-4"
            right={
              <button
                onClick={onEvaluate}
                disabled={evaluating}
                className="flex items-center gap-1.5 rounded-full border border-line-strong bg-surface px-3.5 py-1.5 font-mono text-[10px] uppercase tracking-[0.14em] text-ink transition hover:border-brass hover:text-brass disabled:cursor-not-allowed disabled:opacity-50"
              >
                {evaluating ? <Spinner /> : <Sparkles className="h-3 w-3" />}
                {evaluating ? 'screening' : lead.aiEvaluation ? 're-run note' : 'run screening'}
              </button>
            }
          >
            Screening note
          </SectionLabel>

          <div className="min-h-[130px] flex-1">
            {lead.aiEvaluation ? (
              <pre className="whitespace-pre-wrap font-sans text-[12.5px] leading-relaxed text-ink">{lead.aiEvaluation}</pre>
            ) : (
              <div className="flex h-full items-center justify-center gap-2 text-faint">
                <FileText className="h-4 w-4" />
                <span className="text-xs">No screening note yet — run the screen to draft one from the file and the knowledge base.</span>
              </div>
            )}
          </div>
        </Panel>
      </div>

      {/* Intake path: how the matter arrived, how it was read, where it stands */}
      {(lead.channel || lead.analysis || lead.handoff || (lead.outreach?.length ?? 0) > 0) && (
        <Panel>
          <SectionLabel index="06" className="mb-4">
            Intake path
          </SectionLabel>

          <div className="grid grid-cols-1 gap-5 md:grid-cols-3">
            <div>
              <p className="font-mono text-[10px] uppercase tracking-[0.16em] text-faint">Arrived via</p>
              <p className="mt-2 text-[13.5px] text-ink">{lead.channel ? CHANNEL_LABELS[lead.channel] : 'advocate simulation'}</p>
              {lead.followUp && (
                <p className="mt-1.5 text-[11.5px] leading-relaxed text-muted">{FOLLOW_UP_LABELS[lead.followUp]}</p>
              )}
              {lead.consent && (
                <p className="mt-1.5 text-[11.5px] leading-relaxed text-muted">
                  Agreed to storage on {formatDate(lead.consent.at)}.{' '}
                  {lead.consent.ai ? 'Agreed to AI.' : lead.consent.aiWithdrawnAt ? 'Withdrew AI consent.' : 'No AI.'}
                </p>
              )}
              {lead.source && <p className="mt-2 font-mono text-[9.5px] uppercase tracking-[0.14em] text-faint">{lead.source}</p>}
            </div>

            <div>
              <p className="font-mono text-[10px] uppercase tracking-[0.16em] text-faint">Case analysis</p>
              {lead.analysis ? (
                <>
                  <div className="mt-2 flex flex-wrap items-center gap-2">
                    <span className={`font-mono text-[11px] uppercase tracking-[0.14em] ${
                      lead.analysis.urgencyLevel === 'critical'
                        ? 'text-danger'
                        : lead.analysis.urgencyLevel === 'high'
                          ? 'text-warn'
                          : 'text-ok'
                    }`}>
                      {lead.analysis.urgencyLevel} urgency
                    </span>
                    <span className="font-mono text-[10px] text-faint tnum">priority {lead.analysis.priority}/5</span>
                    <span className="font-mono text-[9px] uppercase tracking-[0.12em] text-faint">
                      {lead.analysis.generator === 'model' ? 'AI' : 'rules'}
                    </span>
                  </div>
                  <p className="mt-2 text-[11.5px] leading-relaxed text-muted">{lead.analysis.recommendedAction}</p>
                </>
              ) : (
                <p className="mt-2 text-[12px] italic text-faint">No form analysis on this matter.</p>
              )}
            </div>

            <div>
              <p className="font-mono text-[10px] uppercase tracking-[0.16em] text-faint">Handoff</p>
              {lead.handoff ? (
                <>
                  <p className="mt-2 flex items-center gap-2 text-[13.5px] text-ink">
                    <Seal tone={lead.handoff.callbackRequired ? 'warn' : 'ok'} />
                    {lead.handoff.callbackRequired ? 'Advocate callback requested' : 'Ready for review'}
                  </p>
                  <p className="mt-1.5 font-mono text-[9.5px] uppercase tracking-[0.14em] text-faint">
                    {timeAgo(lead.handoff.readyAt)} · {lead.handoff.advocate}
                  </p>
                  <p className="mt-2 text-[11.5px] leading-relaxed text-muted">{lead.handoff.summary}</p>
                </>
              ) : (
                <p className="mt-2 text-[12px] italic text-faint">Intake still open.</p>
              )}
            </div>
          </div>

          {(lead.outreach?.length ?? 0) > 0 && (
            <div className="mt-5 border-t border-line pt-4">
              <p className="mb-3 font-mono text-[10px] uppercase tracking-[0.16em] text-faint">
                Channel log · {lead.outreach?.length ?? 0} {(lead.outreach?.length ?? 0) === 1 ? 'message' : 'messages'}
              </p>
              <div className="space-y-2">
                {(lead.outreach ?? []).slice(-5).map((message) => (
                  <div key={message.id} className="rounded-lg border border-line bg-paper p-3">
                    <div className="flex items-center gap-2">
                      <span className={`font-mono text-[9px] uppercase tracking-[0.14em] ${message.direction === 'outbound' ? 'text-brass' : 'text-info'}`}>
                        {message.direction === 'outbound' ? message.author : 'client'}
                      </span>
                      <span className="font-mono text-[9px] uppercase tracking-[0.12em] text-faint">
                        {CHANNEL_LABELS[message.channel]} · {formatTime(message.timestamp)}
                      </span>
                      {message.failed && <span className="text-[11px] text-danger">not delivered</span>}
                    </div>
                    <p className="mt-1.5 line-clamp-2 text-[11.5px] leading-relaxed text-muted">{message.content}</p>
                  </div>
                ))}
              </div>
            </div>
          )}
        </Panel>
      )}

      {/* Counsel notes */}
      <Panel>
        <SectionLabel
          index="05"
          className="mb-4"
          right={
            <span className={`flex items-center gap-1.5 font-mono text-[10px] uppercase tracking-[0.14em] ${saved ? 'text-ok' : 'text-warn'}`}>
              {saved ? <CheckCircle2 className="h-3 w-3" /> : <Clock className="h-3 w-3" />}
              {saved ? 'synced' : 'saving'}
            </span>
          }
        >
          Counsel notes
        </SectionLabel>
        <textarea
          value={notes}
          onChange={(e) => handleNotes(e.target.value)}
          placeholder="Annotations, follow-up tasks, documents to request. Visible to advocates only."
          className="min-h-[110px] w-full resize-none rounded-xl border border-line bg-paper p-3.5 text-[13px] leading-relaxed text-ink outline-none transition placeholder:text-faint focus:border-brass/60 focus:ring-2 focus:ring-brass/15"
        />
      </Panel>

      <p className="pb-2 text-center font-mono text-[9px] uppercase tracking-[0.18em] text-faint">
        Internal work product · not shown to the client · generated {formatTime(new Date().toISOString())}
      </p>
    </div>
  );
}
