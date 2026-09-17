import { AlertTriangle, MessageSquare, Plus, Search, Trash2 } from 'lucide-react';
import type { Lead, LeadStatus } from '../types';
import { CHANNEL_LABELS } from '../types';
import { matterRef, timeAgo, truncate } from '../lib/format';
import { EmptyState, LEAD_STATUS_LABEL, Meter, MonoTag, Seal, leadTone } from './ui';

const FILTERS: Array<{ id: 'all' | LeadStatus; label: string }> = [
  { id: 'all', label: 'All' },
  { id: 'new', label: 'Triage' },
  { id: 'reviewed', label: 'Review' },
  { id: 'contacted', label: 'Assigned' },
];

export function Pipeline({
  leads,
  filter,
  onFilter,
  selectedId,
  onSelect,
  onNew,
  onDelete,
  sessionActive,
  sessionCoverage,
}: {
  leads: Lead[];
  filter: 'all' | LeadStatus;
  onFilter: (f: 'all' | LeadStatus) => void;
  selectedId: string | null;
  onSelect: (id: string) => void;
  onNew: () => void;
  onDelete: (id: string) => void;
  sessionActive: boolean;
  sessionCoverage: number;
}) {
  const filtered = leads.filter((l) => (filter === 'all' ? true : l.status === filter));

  return (
    <div className="flex h-full w-[304px] shrink-0 flex-col border-r border-line bg-paper">
      <div className="shrink-0 border-b border-line px-5 pb-4 pt-5">
        <div className="mb-4 flex items-baseline justify-between">
          <h2 className="font-display text-xl text-ink">Intake queue</h2>
          <span className="font-mono text-[10px] tracking-[0.18em] text-faint">
            {leads.length} {leads.length === 1 ? 'MATTER' : 'MATTERS'}
          </span>
        </div>

        <div className="mb-4 flex items-center gap-1 rounded-full border border-line bg-surface-2/40 p-1">
          {FILTERS.map((f) => (
            <button
              key={f.id}
              onClick={() => onFilter(f.id)}
              className={`flex-1 rounded-full px-2 py-1 font-mono text-[10px] uppercase tracking-[0.12em] transition ${
                filter === f.id ? 'bg-surface text-brass shadow-sm' : 'text-faint hover:text-ink'
              }`}
            >
              {f.label}
            </button>
          ))}
        </div>

        <button
          onClick={onNew}
          className={`flex w-full items-center justify-center gap-2 rounded-full px-3 py-2.5 text-xs font-medium tracking-wide transition ${
            sessionActive
              ? 'bg-brass text-paper hover:bg-brass-bright'
              : 'border border-line-strong bg-surface text-ink hover:border-brass hover:text-brass'
          }`}
        >
          <Plus className="h-3.5 w-3.5" />
          New intake
        </button>
      </div>

      <div className="flex-1 space-y-2.5 overflow-y-auto p-3.5">
        {sessionActive && (
          <div className="rounded-lg border border-brass/40 bg-brass-wash/60 p-3.5 animate-rise">
            <div className="mb-2 flex items-center justify-between">
              <span className="font-mono text-[10px] uppercase tracking-[0.18em] text-brass">Live session</span>
              <Seal tone="brass" pulse />
            </div>
            <p className="font-display text-base text-ink">Client intake in progress</p>
            <p className="mt-1 text-[11px] leading-relaxed text-muted">Recording to a new matter file as details are captured.</p>
            <div className="mt-3">
              <Meter value={sessionCoverage} />
            </div>
          </div>
        )}

        {filtered.map((lead) => {
          const selected = selectedId === lead.id;
          return (
            <div
              key={lead.id}
              onClick={() => onSelect(lead.id)}
              className={`group relative cursor-pointer rounded-lg border p-3.5 transition ${
                selected ? 'border-brass/50 bg-brass-wash/50' : 'border-line bg-surface hover:border-line-strong'
              }`}
            >
              <div className="mb-1.5 flex items-center justify-between">
                <span className="flex items-center gap-1.5">
                  <Seal tone={leadTone(lead.status)} size="sm" />
                  <span className="font-mono text-[10px] tracking-[0.14em] text-faint">{matterRef(lead)}</span>
                </span>
                <span className="font-mono text-[10px] text-faint tnum">{timeAgo(lead.timestamp)}</span>
              </div>

              <h3 className={`font-display text-[17px] leading-tight ${selected ? 'text-brass' : 'text-ink'}`}>
                {lead.fullName || 'Unnamed caller'}
              </h3>

              <p className="mt-1 text-[11px] text-muted">
                <span className="font-mono text-[10px] uppercase tracking-[0.12em] text-faint">v.</span>{' '}
                {lead.opposingParty || 'party pending'}
              </p>

              {lead.coreIssue && (
                <p className="mt-2 text-[11px] leading-relaxed text-muted/90">{truncate(lead.coreIssue, 90)}</p>
              )}

              <div className="mt-3 flex items-center justify-between border-t border-line/70 pt-2.5">
                <span className="flex items-center gap-2.5 font-mono text-[10px] text-faint">
                  <span className="flex items-center gap-1">
                    <MessageSquare className="h-3 w-3" /> {lead.messages.length}
                  </span>
                  <span className="uppercase tracking-[0.12em]">{LEAD_STATUS_LABEL[lead.status]}</span>
                </span>
                <span className="flex items-center gap-2">
                  {lead.channel && <MonoTag tone={lead.handoff ? 'ok' : 'neutral'}>{CHANNEL_LABELS[lead.channel]}</MonoTag>}
                  {lead.urgency && (
                    <span className="flex items-center gap-1 font-mono text-[10px] uppercase tracking-[0.1em] text-danger">
                      <AlertTriangle className="h-3 w-3" /> urgent
                    </span>
                  )}
                </span>
              </div>

              <button
                onClick={(e) => {
                  e.stopPropagation();
                  onDelete(lead.id);
                }}
                title="Dismiss matter"
                className="absolute -top-1.5 right-1 flex h-6 w-6 items-center justify-center rounded-md text-faint opacity-0 transition hover:bg-danger-wash hover:text-danger group-hover:opacity-100"
              >
                <Trash2 className="h-3.5 w-3.5" />
              </button>
            </div>
          );
        })}

        {!filtered.length && (
          <EmptyState
            icon={<Search className="h-5 w-5" />}
            title={filter === 'all' ? 'The queue is clear.' : 'Nothing in this stage.'}
            hint={filter === 'all' ? 'Start a new intake to open the first matter file.' : 'Move a matter or change the filter.'}
          />
        )}
      </div>
    </div>
  );
}
