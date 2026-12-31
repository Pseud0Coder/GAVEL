import { useEffect, useState, type FormEvent } from 'react';
import { CheckCircle2, PlugZap, Plus, RefreshCw, X } from 'lucide-react';
import type { FirmConfig, PlatformStatus } from '../types';
import { TONE_OPTIONS } from '../types';
import { MonoTag, Notice, Panel, SectionLabel, Seal, Spinner } from './ui';

export function FirmSettings({
  config,
  canEdit,
  status,
  onSave,
  onRefreshStatus,
}: {
  config: FirmConfig;
  canEdit: boolean;
  status: PlatformStatus | null;
  onSave: (config: FirmConfig) => Promise<void>;
  onRefreshStatus: () => void;
}) {
  const [draft, setDraft] = useState<FirmConfig>(config);
  const [newArea, setNewArea] = useState('');
  const [saved, setSaved] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setDraft(config);
  }, [config]);

  const update = <K extends keyof FirmConfig>(key: K, value: FirmConfig[K]) => setDraft((d) => ({ ...d, [key]: value }));

  const addArea = () => {
    const value = newArea.trim();
    if (!value || draft.practiceAreas.includes(value)) return;
    update('practiceAreas', [...draft.practiceAreas, value]);
    setNewArea('');
  };

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setError(null);
    try {
      await onSave(draft);
      setSaved(true);
      setTimeout(() => setSaved(false), 2600);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'The profile was not saved.');
    } finally {
      setSaving(false);
    }
  };

  const inputClass =
    'w-full rounded-md border border-line bg-paper px-3.5 py-2.5 text-[13px] text-ink outline-none transition placeholder:text-faint focus:border-brass/60 focus:ring-2 focus:ring-brass/15';

  return (
    <div className="flex h-full flex-col overflow-y-auto">
      <div className="mx-auto w-full max-w-3xl px-6 py-7 md:px-10">
        <SectionLabel index="09" className="mb-3">
          Firm profile
        </SectionLabel>
        <h1 className="font-display text-3xl leading-tight text-ink">
          How the desk <span className="text-faint">represents you</span>
        </h1>
        <p className="mt-2 max-w-2xl text-[13px] leading-relaxed text-muted">
          Everything here constrains the intake assistant. It may only state policy that appears in this profile or
          in the knowledge base — nothing else.
        </p>

        {saved && (
          <div className="mt-5 flex items-center gap-2 rounded-lg border border-ok/30 bg-ok-wash p-3.5 text-[12.5px] text-ok">
            <CheckCircle2 className="h-4 w-4" /> Profile saved. New sessions pick it up immediately.
          </div>
        )}

        {error && <Notice tone="danger" className="mt-5">{error}</Notice>}
        {!canEdit && <Notice tone="info" className="mt-5">Only the firm's owner can change this profile.</Notice>}

        <form onSubmit={submit} className="mt-6 pb-10">
          <fieldset disabled={!canEdit} className="space-y-5">
          <Panel className="space-y-5">
            <div className="grid grid-cols-1 gap-5 sm:grid-cols-2">
              <div>
                <label className="mb-1.5 block font-mono text-[10px] uppercase tracking-[0.16em] text-faint">Firm name</label>
                <input value={draft.firmName} onChange={(e) => update('firmName', e.target.value)} className={inputClass} />
              </div>
              <div>
                <label className="mb-1.5 block font-mono text-[10px] uppercase tracking-[0.16em] text-faint">
                  Jurisdiction & location
                </label>
                <input value={draft.location} onChange={(e) => update('location', e.target.value)} className={inputClass} />
              </div>
              <div>
                <label className="mb-1.5 block font-mono text-[10px] uppercase tracking-[0.16em] text-faint">
                  Urgent matters line
                </label>
                <input
                  value={draft.emergencyPhone}
                  onChange={(e) => update('emergencyPhone', e.target.value)}
                  className={inputClass}
                />
              </div>
              <div>
                <label className="mb-1.5 block font-mono text-[10px] uppercase tracking-[0.16em] text-faint">
                  Consultation & fees
                </label>
                <input value={draft.feeStructure} onChange={(e) => update('feeStructure', e.target.value)} className={inputClass} />
              </div>
            </div>
          </Panel>

          <Panel>
            <SectionLabel className="mb-4">Intake tone</SectionLabel>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              {TONE_OPTIONS.map((option) => {
                const active = draft.tone === option.value;
                return (
                  <button
                    type="button"
                    key={option.value}
                    onClick={() => update('tone', option.value)}
                    className={`rounded-lg border p-4 text-left transition ${
                      active ? 'border-brass bg-brass-wash/60' : 'border-line bg-paper hover:border-line-strong'
                    }`}
                  >
                    <div className="flex items-center justify-between">
                      <span className={`font-display text-lg ${active ? 'text-brass' : 'text-ink'}`}>{option.label}</span>
                      <Seal tone={active ? 'brass' : 'neutral'} size="sm" />
                    </div>
                    <p className="mt-1.5 text-[11.5px] leading-relaxed text-muted">{option.blurb}</p>
                  </button>
                );
              })}
            </div>
          </Panel>

          <Panel>
            <SectionLabel className="mb-4">Practice areas</SectionLabel>
            <div className="flex flex-wrap gap-2">
              {draft.practiceAreas.map((area) => (
                <span
                  key={area}
                  className="flex items-center gap-1.5 rounded-full border border-line bg-paper px-3 py-1.5 text-[12px] text-ink"
                >
                  {area}
                  <button
                    type="button"
                    onClick={() => update('practiceAreas', draft.practiceAreas.filter((a) => a !== area))}
                    className="text-faint transition hover:text-danger"
                  >
                    <X className="h-3 w-3" />
                  </button>
                </span>
              ))}
              {!draft.practiceAreas.length && <span className="text-xs italic text-faint">No areas defined.</span>}
            </div>
            <div className="mt-3.5 flex gap-2">
              <input
                value={newArea}
                onChange={(e) => setNewArea(e.target.value)}
                onKeyDown={(e) => e.key === 'Enter' && (e.preventDefault(), addArea())}
                placeholder="Add a practice area…"
                className={inputClass}
              />
              <button
                type="button"
                onClick={addArea}
                className="flex h-[42px] w-[42px] shrink-0 items-center justify-center rounded-full border border-line-strong text-muted transition hover:border-brass hover:text-brass"
              >
                <Plus className="h-4 w-4" />
              </button>
            </div>
          </Panel>

          <button
            type="submit"
            disabled={saving}
            className="w-full rounded-full bg-brass py-3 text-xs font-medium uppercase tracking-[0.18em] text-paper transition hover:bg-brass-bright disabled:opacity-50"
          >
            {saving ? 'Saving…' : 'Save firm profile'}
          </button>
          </fieldset>
        </form>

        {/* Integrations */}
        <div className="pb-12">
          <SectionLabel
            index="10"
            className="mb-4"
            right={
              <button
                onClick={onRefreshStatus}
                className="flex h-6 w-6 items-center justify-center rounded-full text-faint transition hover:text-brass"
                title="Refresh status"
              >
                {status ? <RefreshCw className="h-3.5 w-3.5" /> : <Spinner />}
              </button>
            }
          >
            Integrations
          </SectionLabel>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <Panel className="space-y-2.5">
              <div className="flex items-center gap-2">
                <Seal tone={status?.openrouter ? 'ok' : 'warn'} pulse={Boolean(status?.openrouter)} />
                <span className="font-mono text-[10px] uppercase tracking-[0.16em] text-faint">OpenRouter</span>
                <span className="ml-auto font-mono text-[10px] uppercase tracking-[0.14em] text-muted">
                  {status?.mode ?? 'unknown'}
                </span>
              </div>
              <div className="space-y-1 text-[11.5px] text-muted">
                <p>
                  main · <span className="font-mono text-ink">{status?.model ?? '—'}</span>
                </p>
                <p>
                  extraction · <span className="font-mono text-ink">{status?.extractionModel ?? '—'}</span>
                </p>
                <p>
                  embeddings · <span className="font-mono text-ink">{status?.embeddingModel ?? '—'}</span>
                </p>
              </div>
            </Panel>
            <Panel className="space-y-2.5">
              <div className="flex items-center gap-2">
                <Seal tone={status?.llamaparse ? 'ok' : 'warn'} />
                <span className="font-mono text-[10px] uppercase tracking-[0.16em] text-faint">LlamaParse</span>
                <PlugZap className="ml-auto h-3.5 w-3.5 text-faint" />
              </div>
              <p className="text-[11.5px] leading-relaxed text-muted">
                {status?.llamaparse
                  ? 'Connected. Uploaded documents are parsed into markdown and indexed.'
                  : 'Not configured. Set LLAMA_CLOUD_API_KEY to enable document parsing.'}
              </p>
              <div className="flex items-center gap-2">
                <MonoTag tone="info">{status?.kb.documents ?? 0} docs</MonoTag>
                <MonoTag tone="info">{status?.kb.chunks ?? 0} chunks</MonoTag>
              </div>
            </Panel>
          </div>
        </div>
      </div>
    </div>
  );
}
