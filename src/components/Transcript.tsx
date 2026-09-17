import { useEffect, useRef, useState } from 'react';
import { AlertCircle, BookOpen, Lock, Mic, Monitor, PhoneCall, Send, Smartphone } from 'lucide-react';
import type { ChatMessage, TranscriptChannel } from '../types';
import { formatTime } from '../lib/format';
import { Spinner } from './ui';

const CHANNELS: { id: TranscriptChannel; label: string; icon: typeof Monitor }[] = [
  { id: 'web', label: 'Web', icon: Monitor },
  { id: 'whatsapp', label: 'WhatsApp', icon: Smartphone },
  { id: 'voice', label: 'Voice', icon: Mic },
];

function Citations({ citations }: { citations: NonNullable<ChatMessage['citations']> }) {
  const [open, setOpen] = useState<number | null>(null);
  if (!citations.length) return null;
  return (
    <div className="mt-2.5 flex flex-wrap gap-1.5">
      {citations.map((c, i) => (
        <button
          key={`${c.docId}-${i}`}
          onMouseEnter={() => setOpen(i)}
          onMouseLeave={() => setOpen(null)}
          className="group relative flex items-center gap-1.5 rounded-[3px] border border-line bg-surface-2/60 px-2 py-1 font-mono text-[10px] text-muted transition hover:border-brass/50 hover:text-brass"
        >
          <BookOpen className="h-3 w-3" />
          {c.docName}
          {c.page ? ` · p.${c.page}` : ''}
          {open === i && (
            <span className="absolute bottom-full left-0 z-20 mb-1.5 w-60 rounded-md border border-line bg-surface p-2.5 text-left text-[11px] font-normal leading-relaxed text-muted shadow-lg">
              {c.heading && <span className="mb-1 block font-mono text-[9px] uppercase tracking-[0.14em] text-brass">{c.heading}</span>}
              {c.snippet}
            </span>
          )}
        </button>
      ))}
    </div>
  );
}

export function Transcript({
  channel,
  onChannel,
  messages,
  isGenerating,
  error,
  input,
  onInput,
  onSend,
  suggestions,
  isSession,
  onSuggestion,
}: {
  channel: TranscriptChannel;
  onChannel: (c: TranscriptChannel) => void;
  messages: ChatMessage[];
  isGenerating: boolean;
  error: string | null;
  input: string;
  onInput: (v: string) => void;
  onSend: () => void;
  suggestions: { title: string; text: string }[];
  isSession: boolean;
  onSuggestion: (text: string) => void;
}) {
  const bottomRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [messages.length, isGenerating]);

  return (
    <div className="flex h-full w-full flex-col bg-surface">
      <div className="flex shrink-0 items-center justify-between border-b border-line px-4 py-3">
        <span className="font-mono text-[10px] uppercase tracking-[0.2em] text-faint">
          {isSession ? 'Channel' : 'Record'}
        </span>
        <div className="flex items-center gap-0.5 rounded-full border border-line bg-surface-2/40 p-0.5">
          {CHANNELS.map(({ id, label, icon: Icon }) => (
            <button
              key={id}
              onClick={() => onChannel(id)}
              title={label}
              className={`flex items-center gap-1.5 rounded-full px-2.5 py-1 font-mono text-[10px] uppercase tracking-[0.1em] transition ${
                channel === id ? 'bg-surface text-brass shadow-sm' : 'text-faint hover:text-ink'
              }`}
            >
              <Icon className="h-3 w-3" />
              <span className="hidden lg:inline">{label}</span>
            </button>
          ))}
        </div>
      </div>

      <div className="flex-1 overflow-y-auto px-4 py-5">
        {channel === 'web' && (
          <div className="space-y-5">
            {messages.map((m, i) => (
              <div key={m.id} className={`flex ${m.role === 'user' ? 'justify-end' : 'justify-start'}`} style={{ animationDelay: `${Math.min(i, 6) * 20}ms` }}>
                <div className={`max-w-[92%] ${m.role === 'user' ? 'text-right' : ''} animate-rise`}>
                  <div className={`mb-1.5 font-mono text-[9px] uppercase tracking-[0.2em] ${m.role === 'user' ? 'text-brass' : 'text-faint'}`}>
                    {m.role === 'user' ? 'Client' : 'Intake agent'}
                  </div>
                  <div
                    className={`rounded-2xl border px-3.5 py-3 text-left text-[13px] leading-relaxed ${
                      m.role === 'user'
                        ? 'rounded-br-md border-brass/25 bg-brass-wash/60 text-ink'
                        : 'rounded-bl-md border-line bg-paper text-ink'
                    }`}
                  >
                    {m.content}
                  </div>
                  <Citations citations={m.citations ?? []} />
                </div>
              </div>
            ))}
          </div>
        )}

        {channel === 'whatsapp' && (
          <div className="space-y-4">
            <div className="mb-5 flex items-center justify-center gap-1.5 font-mono text-[10px] uppercase tracking-[0.18em] text-ok">
              <Lock className="h-3 w-3" /> secured channel · recorded
            </div>
            {messages.map((m) => (
              <div key={m.id} className={`flex ${m.role === 'user' ? 'justify-end' : 'justify-start'}`}>
                <div
                  className={`max-w-[85%] rounded-2xl px-3 py-2.5 text-[13px] leading-relaxed ${
                    m.role === 'user'
                      ? 'rounded-tr-md bg-ok-wash text-ink'
                      : 'rounded-tl-md border border-line bg-paper text-ink'
                  }`}
                >
                  <div>{m.content}</div>
                  <div className="mt-1 text-right font-mono text-[9px] text-faint">{formatTime(m.timestamp)}</div>
                </div>
              </div>
            ))}
          </div>
        )}

        {channel === 'voice' && (
          <div className="space-y-6">
            <div className="flex items-center gap-3 rounded-md border border-line bg-paper p-4">
              <div className="flex h-10 w-10 items-center justify-center rounded-full bg-info-wash text-info">
                <PhoneCall className="h-4 w-4" />
              </div>
              <div>
                <div className="font-mono text-[10px] uppercase tracking-[0.18em] text-info">IVR transcription</div>
                <div className="mt-0.5 text-xs text-muted">{messages.length} exchanges · verbatim record</div>
              </div>
            </div>
            <div className="ml-4 space-y-7 border-l border-line pl-6">
              {messages.map((m) => (
                <div key={m.id} className="relative">
                  <span className="absolute -left-[29px] top-1 h-2.5 w-2.5 rounded-full border-2 border-info bg-surface" />
                  <div className="mb-1 font-mono text-[10px] uppercase tracking-[0.18em] text-faint">
                    {m.role === 'user' ? 'Client · audio' : 'Agent · synthetic voice'}
                  </div>
                  <div className="text-[13px] leading-relaxed text-ink">“{m.content}”</div>
                </div>
              ))}
            </div>
          </div>
        )}

        {isGenerating && (
          <div className="mt-5 flex items-center gap-2 px-1 font-mono text-[10px] uppercase tracking-[0.16em] text-faint">
            <Spinner /> drafting reply
          </div>
        )}

        {error && (
          <div className="mt-4 flex items-start gap-2 rounded-md border border-danger/30 bg-danger-wash p-3 text-[12px] leading-relaxed text-danger">
            <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
            <span>{error}</span>
          </div>
        )}

        <div ref={bottomRef} />
      </div>

      {isSession ? (
        <div className="shrink-0 border-t border-line bg-paper/60">
          {messages.length <= 1 && suggestions.length > 0 && (
            <div className="space-y-1.5 px-4 pb-2 pt-3.5">
              <p className="mb-1 font-mono text-[10px] uppercase tracking-[0.18em] text-faint">Sample intake scenarios</p>
              {suggestions.map((s, i) => (
                <button
                  key={i}
                  onClick={() => onSuggestion(s.text)}
                  className="block w-full rounded-xl border border-line bg-surface px-3 py-2 text-left transition hover:border-brass/50"
                >
                  <span className="block text-[12px] font-semibold text-ink">{s.title}</span>
                  <span className="mt-0.5 block truncate text-[11px] text-muted">{s.text}</span>
                </button>
              ))}
            </div>
          )}
          <div className="flex gap-2 p-3.5">
            <input
              value={input}
              onChange={(e) => onInput(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && !e.shiftKey && (e.preventDefault(), onSend())}
              placeholder="Speak as the client…"
              disabled={isGenerating}
              className="flex-1 rounded-full border border-line bg-surface px-4 py-2.5 text-[13px] text-ink outline-none transition placeholder:text-faint focus:border-brass/60 focus:ring-2 focus:ring-brass/15 disabled:opacity-60"
            />
            <button
              onClick={onSend}
              disabled={isGenerating || !input.trim()}
              className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-brass text-paper transition hover:bg-brass-bright disabled:cursor-not-allowed disabled:opacity-40"
            >
              <Send className="h-4 w-4" />
            </button>
          </div>
        </div>
      ) : (
        <div className="shrink-0 border-t border-line px-4 py-3">
          <p className="font-mono text-[10px] uppercase tracking-[0.16em] text-faint">
            Read-only record · {messages.length} messages
          </p>
        </div>
      )}
    </div>
  );
}
