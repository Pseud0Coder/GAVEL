import { useCallback, useEffect, useState } from 'react';
import { Scale } from 'lucide-react';
import type {
  ActiveTab,
  ChatMessage,
  ConflictScreen,
  FirmConfig,
  Lead,
  LeadStatus,
  PlatformStatus,
  SessionInfo,
  TranscriptChannel,
} from './types';
import {
  deleteLead,
  evaluateLead,
  fetchAuth,
  fetchConfig,
  fetchLeads,
  fetchStatus,
  logout,
  onSignedOut,
  saveConfig,
  saveLeadNotes,
  screenLead,
  sendChat,
  updateLeadStatus,
  upsertLead,
  type AuthState,
} from './lib/api';
import { coverage } from './lib/format';
import { Rail } from './components/Rail';
import { Pipeline } from './components/Pipeline';
import { LiveCapture } from './components/LiveCapture';
import { MatterFile } from './components/MatterFile';
import { Transcript } from './components/Transcript';
import { KnowledgeBase } from './components/KnowledgeBase';
import { FirmSettings } from './components/FirmSettings';
import { Account } from './components/Account';
import { Login } from './components/Login';
import { Notice, Panel } from './components/ui';

const generateSessionId = () => `sess_${crypto.randomUUID?.() ?? Math.random().toString(36).slice(2)}`;

const EMPTY_EXTRACTED = {
  fullName: '',
  email: '',
  phone: '',
  coreIssue: '',
  opposingParty: '',
  matterType: '',
  urgency: '',
  completed: false,
};

const SUGGESTIONS = [
  {
    title: 'Discharge after a safety complaint',
    text: 'Hello, I am threatened with a sudden discharge from Bharat Logistics because I pointed out critical fire safety hazards. I got a letter saying I must sign a waiver by Friday.',
  },
  {
    title: 'Foreclosure and mounting debt',
    text: 'I am facing bankruptcy with over ₹12,50,000 in credit card and medical debts. Indus Mutual Bank has scheduled a foreclosure next month.',
  },
  {
    title: 'Unpaid wages after leaving',
    text: 'I am looking for help with an unpaid salary dispute against my former employer, Meridian Textiles. My name is Amit Desai, amit.desai@live.in, +91 90000 12345.',
  },
];

const TABS: ActiveTab[] = ['console', 'knowledge', 'firm', 'account'];

function initialTab(): ActiveTab {
  const requested = new URLSearchParams(window.location.search).get('view');
  return TABS.includes(requested as ActiveTab) ? (requested as ActiveTab) : 'console';
}

/** Shows the desk only once the server confirms who is signed in. */
export default function App() {
  const [auth, setAuth] = useState<AuthState | null>(null);
  const [failed, setFailed] = useState(false);

  const load = useCallback(() => {
    void fetchAuth().then(setAuth).catch(() => setFailed(true));
  }, []);

  useEffect(() => {
    document.documentElement.classList.toggle('dark', localStorage.getItem('gavel-theme') !== 'light');
    onSignedOut(load);
    load();
  }, [load]);

  if (!auth) return failed ? <div className="p-8"><Notice tone="danger">The desk could not be reached. Please refresh the page.</Notice></div> : null;
  const { session } = auth;
  if (!session || session.user.mustChange) return <Login auth={auth} onSession={(next) => setAuth({ ...auth, session: next })} />;
  return <Desk key={session.user.id} session={session} onSignOut={() => void logout().finally(load)} />;
}

function Desk({ session, onSignOut }: { session: SessionInfo; onSignOut: () => void }) {
  const isOwner = session.user.role === 'owner';
  const [activeTab, setActiveTab] = useState<ActiveTab>(initialTab);
  const [dark, setDark] = useState(() => {
    const stored = localStorage.getItem('gavel-theme');
    if (stored) return stored === 'dark';
    return true; // ink is the default register
  });
  const [channel, setChannel] = useState<TranscriptChannel>('web');

  const [config, setConfig] = useState<FirmConfig | null>(null);
  const [status, setStatus] = useState<PlatformStatus | null>(null);
  const [leads, setLeads] = useState<Lead[]>([]);
  const [leadFilter, setLeadFilter] = useState<'all' | LeadStatus>('all');

  const [sessionId, setSessionId] = useState(generateSessionId);
  const [chatMessages, setChatMessages] = useState<ChatMessage[]>([]);
  const [userInput, setUserInput] = useState('');
  const [isGenerating, setIsGenerating] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [liveExtracted, setLiveExtracted] = useState(EMPTY_EXTRACTED);

  const [selectedLeadId, setSelectedLeadId] = useState<string | null>(null);
  const [screen, setScreen] = useState<ConflictScreen | null>(null);
  const [screenLoading, setScreenLoading] = useState(false);
  const [evaluating, setEvaluating] = useState(false);

  const refreshStatus = useCallback(() => {
    void fetchStatus().then(setStatus).catch(() => {});
  }, []);

  useEffect(() => {
    document.documentElement.classList.toggle('dark', dark);
    localStorage.setItem('gavel-theme', dark ? 'dark' : 'light');
  }, [dark]);

  // Keep the address bar in step so any screen can be linked directly (?view=client).
  useEffect(() => {
    const url = new URL(window.location.href);
    if (activeTab === 'console') url.searchParams.delete('view');
    else url.searchParams.set('view', activeTab);
    window.history.replaceState(null, '', url.toString());
  }, [activeTab]);

  useEffect(() => {
    void fetchConfig()
      .then((c) => {
        setConfig(c);
        setChatMessages([
          {
            id: 'init',
            role: 'model',
            content: `Welcome to ${c.firmName}. I can take down the details of what has happened, and our advocates will review them and call you back. May I start with your name, and the best phone or email to reach you?`,
            timestamp: new Date().toISOString(),
          },
        ]);
      })
      .catch(() => {});
    void fetchLeads().then(setLeads).catch(() => {});
    refreshStatus();
  }, [refreshStatus]);

  const selectedLead = selectedLeadId && selectedLeadId !== 'new' ? leads.find((l) => l.id === selectedLeadId) ?? null : null;
  const sessionActive = selectedLeadId === 'new';

  const loadScreen = useCallback((leadId: string) => {
    setScreenLoading(true);
    setScreen(null);
    void screenLead(leadId)
      .then((result) => setScreen(result))
      .catch(() => setScreen(null))
      .finally(() => setScreenLoading(false));
  }, []);

  useEffect(() => {
    if (selectedLead) loadScreen(selectedLead.id);
    if (!selectedLead) setScreen(null);
  }, [selectedLead?.id, loadScreen]); // eslint-disable-line react-hooks/exhaustive-deps

  const startNewSession = () => {
    const id = generateSessionId();
    setSessionId(id);
    setSelectedLeadId('new');
    setLiveExtracted(EMPTY_EXTRACTED);
    setErrorMessage(null);
    setChatMessages([
      {
        id: `init_${Date.now()}`,
        role: 'model',
        content: `Welcome to ${config?.firmName ?? 'the firm'}. I can take down the details of what has happened, and our advocates will review them and call you back. May I start with your name, and the best phone or email to reach you?`,
        timestamp: new Date().toISOString(),
      },
    ]);
  };

  const handleSend = async (customText?: string) => {
    const content = customText ?? userInput;
    if (!content.trim() || isGenerating) return;
    if (!customText) setUserInput('');
    setErrorMessage(null);

    const userMessage: ChatMessage = {
      id: `user_${Date.now()}`,
      role: 'user',
      content,
      timestamp: new Date().toISOString(),
    };
    const outgoing = [...chatMessages, userMessage];
    setChatMessages(outgoing);
    setIsGenerating(true);

    try {
      const data = await sendChat(outgoing, sessionId);
      const modelMessage: ChatMessage = {
        id: `model_${Date.now()}`,
        role: 'model',
        content: data.response,
        timestamp: new Date().toISOString(),
        citations: data.citations,
      };
      setChatMessages([...outgoing, modelMessage]);
      setLiveExtracted(data.extracted);

      const hasValues = Object.entries(data.extracted).some(([key, value]) =>
        key === 'completed' ? false : Boolean(value),
      );
      if (hasValues) {
        await upsertLead({
          id: sessionId,
          fullName: data.extracted.fullName,
          email: data.extracted.email,
          phone: data.extracted.phone,
          coreIssue: data.extracted.coreIssue,
          opposingParty: data.extracted.opposingParty,
          matterType: data.extracted.matterType,
          urgency: data.extracted.urgency,
          completed: data.extracted.completed,
          messages: [...outgoing, modelMessage],
        });
        setLeads(await fetchLeads());
      }
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'The intake service did not respond.');
    } finally {
      setIsGenerating(false);
    }
  };

  const handleDeleteLead = async (id: string) => {
    if (!window.confirm('Dismiss this matter file permanently?')) return;
    await deleteLead(id);
    setLeads((prev) => prev.filter((l) => l.id !== id));
    if (selectedLeadId === id) setSelectedLeadId(null);
  };

  const handleStatusChange = async (id: string, next: LeadStatus) => {
    const updated = await updateLeadStatus(id, next);
    setLeads((prev) => prev.map((l) => (l.id === id ? updated : l)));
  };

  const handleSaveConfig = async (next: FirmConfig) => {
    const saved = await saveConfig(next);
    setConfig(saved);
  };

  const handleEvaluate = async () => {
    if (!selectedLead) return;
    setEvaluating(true);
    try {
      const updated = await evaluateLead(selectedLead.id);
      setLeads((prev) => prev.map((l) => (l.id === updated.id ? updated : l)));
      loadScreen(selectedLead.id);
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Screening failed.');
    } finally {
      setEvaluating(false);
    }
  };

  return (
    <div className="app-atmosphere grain-overlay relative flex h-screen overflow-hidden font-sans text-ink">
      <Rail
        active={activeTab}
        onChange={setActiveTab}
        dark={dark}
        onToggleTheme={() => setDark((d) => !d)}
        status={status}
        isOwner={isOwner}
        onSignOut={onSignOut}
      />

      {activeTab === 'console' && (
        <div className="flex h-full flex-1 overflow-hidden">
          <Pipeline
            leads={leads}
            filter={leadFilter}
            onFilter={setLeadFilter}
            selectedId={selectedLeadId}
            onSelect={(id) => {
              setSelectedLeadId(id);
              setErrorMessage(null);
            }}
            onNew={startNewSession}
            onDelete={(id) => void handleDeleteLead(id)}
            sessionActive={sessionActive}
            sessionCoverage={coverage(liveExtracted)}
          />

          <div className="hairline-grid flex min-w-0 flex-1 flex-col overflow-y-auto">
            {sessionActive ? (
              <LiveCapture extracted={liveExtracted} sessionId={sessionId} firmName={config?.firmName ?? 'the firm'} />
            ) : selectedLead ? (
              <MatterFile
                lead={selectedLead}
                screen={screen}
                screenLoading={screenLoading}
                onRefreshScreen={() => loadScreen(selectedLead.id)}
                onStatus={(next) => void handleStatusChange(selectedLead.id, next)}
                onSaveNotes={(notes) => void saveLeadNotes(selectedLead.id, notes)}
                onEvaluate={() => void handleEvaluate()}
                evaluating={evaluating}
              />
            ) : (
              <div className="flex flex-1 items-center justify-center p-10">
                <Panel className="max-w-md p-8 text-center">
                  <div className="mx-auto mb-4 flex h-12 w-12 items-center justify-center rounded-md bg-brass-wash text-brass">
                    <Scale className="h-5 w-5" />
                  </div>
                  <h2 className="font-display text-2xl text-ink">{config?.firmName ?? 'Intake desk'}</h2>
                  <p className="mt-2 text-[12.5px] leading-relaxed text-muted">
                    Select a matter from the queue, or open a new intake session to see live capture, conflict
                    screening, and firm-grounded assessment in one place.
                  </p>
                  <button
                    onClick={startNewSession}
                    className="mt-5 rounded-full bg-brass px-5 py-2.5 text-xs font-medium uppercase tracking-[0.16em] text-paper transition hover:bg-brass-bright"
                  >
                    Open a new intake
                  </button>
                </Panel>
              </div>
            )}
          </div>

          <div className="w-[380px] shrink-0 border-l border-line">
            <Transcript
              channel={channel}
              onChannel={setChannel}
              messages={sessionActive ? chatMessages : selectedLead?.messages ?? []}
              isGenerating={isGenerating}
              error={errorMessage}
              input={userInput}
              onInput={setUserInput}
              onSend={() => void handleSend()}
              suggestions={SUGGESTIONS}
              isSession={sessionActive}
              onSuggestion={(text) => void handleSend(text)}
            />
          </div>
        </div>
      )}

      {activeTab === 'knowledge' && (
        <div className="h-full flex-1 overflow-hidden">
          <KnowledgeBase onIndexChanged={refreshStatus} />
        </div>
      )}

      {activeTab === 'firm' && config && (
        <div className="h-full flex-1 overflow-hidden">
          <FirmSettings config={config} canEdit={isOwner} status={status} onSave={handleSaveConfig} onRefreshStatus={refreshStatus} />
        </div>
      )}

      {activeTab === 'account' && isOwner && (
        <div className="h-full flex-1 overflow-hidden">
          <Account onChanged={refreshStatus} />
        </div>
      )}
    </div>
  );
}
