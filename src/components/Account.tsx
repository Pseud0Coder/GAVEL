import { useCallback, useEffect, useState, type FormEvent } from 'react';
import type { AccountInfo, AiMode } from '../types';
import {
  addTeamMember, connectWhatsApp, disconnectWhatsApp, fetchAccount, removeTeamMember, resetTeamPassword, setAiMode, startPayment,
} from '../lib/api';
import { formatDate, formatTime } from '../lib/format';
import { buttonClass, Field, Notice, Panel, SectionLabel, Seal, Spinner } from './ui';

const AI_CHOICES: { value: AiMode; label: string; blurb: string }[] = [
  { value: 'off', label: 'No outside AI', blurb: 'Clients get fixed questions. Enquiry text never goes to an AI service.' },
  { value: 'redacted', label: 'Masked', blurb: 'Known names, phones, emails and ID numbers are masked first. Other details in the story can still be shared.' },
  { value: 'full', label: 'Unmasked', blurb: 'Text goes as written, and document search also uses AI. Best answers, least private.' },
];

const secondary =
  'rounded-full border border-line-strong px-4 py-2 text-xs text-ink transition hover:border-brass hover:text-brass disabled:opacity-50';

export function Account({ onChanged }: { onChanged: () => void }) {
  const [info, setInfo] = useState<AccountInfo | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [password, setPassword] = useState<{ name: string; value: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState(false);

  const load = useCallback(() => fetchAccount().then(setInfo).catch((err: Error) => setError(err.message)), []);
  useEffect(() => void load(), [load]);

  const act = async (work: () => Promise<unknown>) => {
    setBusy(true);
    setError(null);
    try {
      await work();
      await load();
      onChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'That did not work. Please try again.');
    } finally {
      setBusy(false);
    }
  };

  const onForm = (work: (values: Record<string, string>) => Promise<unknown>) => (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const form = e.currentTarget;
    const values = Object.fromEntries(new FormData(form).entries()) as Record<string, string>;
    void act(async () => {
      await work(values);
      form.reset();
    });
  };

  if (!info) return <div className="flex h-full items-center justify-center">{error ? <Notice tone="danger">{error}</Notice> : <Spinner />}</div>;
  const { billing, whatsapp } = info;

  return (
    <div className="h-full overflow-y-auto">
      <div className="mx-auto w-full max-w-3xl space-y-8 px-6 py-7 pb-14 md:px-10">
        <h1 className="font-display text-3xl leading-tight text-ink">Account</h1>
        {error && <Notice tone="danger">{error}</Notice>}

        <section>
          <SectionLabel className="mb-3">Your enquiry page</SectionLabel>
          <Panel className="flex flex-wrap items-center justify-between gap-3">
            <a href={info.intakeUrl} target="_blank" rel="noreferrer" className="break-all text-[13px] text-brass hover:text-brass-bright">
              {info.intakeUrl}
            </a>
            <button className={secondary} onClick={() => void navigator.clipboard.writeText(info.intakeUrl).then(() => setCopied(true))}>
              {copied ? 'Copied' : 'Copy link'}
            </button>
            <p className="w-full text-[12.5px] text-muted">Link to this from the firm's website. Every enquiry sent there lands in your queue.</p>
          </Panel>
        </section>

        <section>
          <SectionLabel className="mb-3">What outside AI may see</SectionLabel>
          {!info.aiAvailable && (
            <Notice tone="info" className="mb-3">No AI service is connected to this server, so clients get fixed questions whatever you choose here.</Notice>
          )}
          <div role="radiogroup" aria-label="What outside AI may see" className="grid gap-3 sm:grid-cols-3">
            {AI_CHOICES.map((choice) => {
              const active = info.aiMode === choice.value;
              return (
                <button
                  key={choice.value}
                  role="radio"
                  aria-checked={active}
                  disabled={busy}
                  onClick={() => void act(() => setAiMode(choice.value))}
                  className={`flex flex-col rounded-lg border p-4 text-left transition ${active ? 'border-brass bg-brass-wash' : 'border-line bg-surface hover:border-line-strong'}`}
                >
                  <span className="flex w-full items-center justify-between font-display text-base text-ink">
                    {choice.label} <Seal tone={active ? 'brass' : 'neutral'} size="sm" />
                  </span>
                  <span className="mt-1.5 block text-[12px] leading-relaxed text-muted">{choice.blurb}</span>
                </button>
              );
            })}
          </div>
          <p className="mt-3 text-[12.5px] text-muted">Each client is also asked, and one who says no gets fixed questions whichever option you pick.</p>
        </section>

        <section>
          <SectionLabel className="mb-3">Team</SectionLabel>
          <Panel className="space-y-4">
            {password && (
              <Notice tone="ok">
                Temporary password for {password.name}: <code className="select-all font-mono">{password.value}</code>. It is shown once. They choose their own when they sign in.
              </Notice>
            )}
            <ul className="divide-y divide-line">
              {info.team.map((person) => (
                <li key={person.id} className="flex flex-wrap items-center justify-between gap-2 py-2.5 text-[13px]">
                  <span>
                    {person.name} <span className="text-muted">{person.email}</span>
                  </span>
                  {person.role === 'owner' ? (
                    <span className="text-[12px] text-faint">Owner</span>
                  ) : (
                    <span className="flex gap-4 text-[12px]">
                      <button disabled={busy} className="text-muted hover:text-brass" onClick={() => void act(async () => setPassword({ name: person.name, value: (await resetTeamPassword(person.id)).temporaryPassword }))}>
                        Reset password
                      </button>
                      <button disabled={busy} className="text-muted hover:text-danger" onClick={() => window.confirm(`Remove ${person.name}? They are signed out at once.`) && void act(() => removeTeamMember(person.id))}>
                        Remove
                      </button>
                    </span>
                  )}
                </li>
              ))}
            </ul>
            <form onSubmit={onForm(async (v) => setPassword({ name: v.name, value: (await addTeamMember(v.name, v.email)).temporaryPassword }))} className="grid items-end gap-3 sm:grid-cols-[1fr_1fr_auto]">
              <Field label="Name" name="name" required />
              <Field label="Email" name="email" type="email" required />
              <button disabled={busy} className={secondary}>Add person</button>
            </form>
          </Panel>
        </section>

        <section>
          <SectionLabel className="mb-3">WhatsApp</SectionLabel>
          <Panel>
            {whatsapp.connected ? (
              <div className="flex flex-wrap items-center justify-between gap-3 text-[13px]">
                <span>Connected to {whatsapp.number}</span>
                <button disabled={busy} className={secondary} onClick={() => window.confirm('Disconnect WhatsApp? New messages will not reach the desk.') && void act(disconnectWhatsApp)}>
                  Disconnect
                </button>
              </div>
            ) : whatsapp.serverReady ? (
              <form onSubmit={onForm((v) => connectWhatsApp(v.phoneNumberId, v.token))} className="space-y-3">
                <p className="text-[12.5px] text-muted">Both values are in your Meta developer account, under WhatsApp, API setup.</p>
                <Field label="Phone number ID" name="phoneNumberId" inputMode="numeric" autoComplete="off" required />
                <Field label="Permanent access token" name="token" type="password" autoComplete="off" required />
                <button disabled={busy} className={secondary}>Connect WhatsApp</button>
              </form>
            ) : (
              <p className="text-[13px] text-muted">Not available yet. WhatsApp has to be set up on this server first.</p>
            )}
          </Panel>
        </section>

        {billing.state !== 'not_required' && (
          <section>
            <SectionLabel className="mb-3">Plan</SectionLabel>
            <Panel className="flex flex-wrap items-center justify-between gap-3 text-[13px]">
              <span>
                {billing.state === 'active' && `Active until ${formatDate(billing.paidUntil)}.`}
                {billing.state === 'grace' && `Ended on ${formatDate(billing.paidUntil)}. AI help stops a week after that.`}
                {billing.state === 'lapsed' && `Ended on ${formatDate(billing.paidUntil)}. Your files and enquiry page still work, without AI.`}
              </span>
              {billing.canPay && (
                <button disabled={busy} className={buttonClass} onClick={() => void act(async () => window.location.assign((await startPayment()).url))}>
                  Pay ₹{billing.priceInr?.toLocaleString('en-IN')} for {billing.days} days
                </button>
              )}
            </Panel>
          </section>
        )}

        <section>
          <SectionLabel className="mb-3">Recent activity</SectionLabel>
          <Panel>
            {info.audit.length ? (
              <ul className="space-y-2 text-[12.5px]">
                {info.audit.map((entry, i) => (
                  <li key={i} className="flex flex-wrap justify-between gap-x-4">
                    <span>
                      {entry.actor} · {entry.action} {entry.target && <span className="text-muted">({entry.target})</span>}
                    </span>
                    <span className="text-faint">{formatDate(entry.at)}, {formatTime(entry.at)}</span>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-[13px] text-muted">Nothing yet.</p>
            )}
          </Panel>
        </section>
      </div>
    </div>
  );
}
