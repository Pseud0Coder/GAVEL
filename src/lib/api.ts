import type {
  AccountInfo,
  AiMode,
  ConflictScreen,
  FirmConfig,
  KbDocument,
  KbDocumentDetail,
  KbSearchHit,
  Lead,
  LeadStatus,
  PlatformStatus,
  SessionInfo,
} from '../types';

let signedOut = () => {};
/** Called when the server says the session has ended. */
export const onSignedOut = (fn: () => void) => {
  signedOut = fn;
};

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(path, init);
  const isJson = res.headers.get('content-type')?.includes('application/json');
  const payload = isJson ? await res.json() : null;
  if (!res.ok) {
    if (res.status === 401 && !path.startsWith('/api/auth/')) signedOut();
    throw new Error(payload?.error || `Request failed (${res.status})`);
  }
  return payload as T;
}

const json = (method: string, body?: unknown): RequestInit => ({
  method,
  headers: { 'Content-Type': 'application/json' },
  body: body === undefined ? undefined : JSON.stringify(body),
});

// --- sign-in ------------------------------------------------------------------
export interface AuthState {
  session: SessionInfo | null;
  signupOpen: boolean;
  demo: boolean;
}
type Signed = { session: SessionInfo };

export const fetchAuth = () => request<AuthState>('/api/auth/me');
export const login = (email: string, password: string) => request<Signed>('/api/auth/login', json('POST', { email, password }));
export const signUp = (form: Record<string, string>) => request<Signed>('/api/auth/signup', json('POST', form));
export const changePassword = (current: string, next: string) => request<Signed>('/api/auth/password', json('POST', { current, next }));
export const openDemo = () => request<Signed>('/api/auth/demo', json('POST', {}));
export const logout = () => request<{ success: boolean }>('/api/auth/logout', json('POST', {}));

// --- account (owner only) -----------------------------------------------------
type TempPassword = { temporaryPassword: string };

export const fetchAccount = () => request<AccountInfo>('/api/account');
export const setAiMode = (mode: AiMode) => request('/api/account/ai', json('POST', { mode }));
export const addTeamMember = (name: string, email: string) => request<TempPassword>('/api/account/team', json('POST', { name, email }));
export const resetTeamPassword = (id: string) => request<TempPassword>(`/api/account/team/${id}/reset`, json('POST', {}));
export const removeTeamMember = (id: string) => request(`/api/account/team/${id}`, { method: 'DELETE' });
export const connectWhatsApp = (phoneNumberId: string, token: string) => request('/api/account/whatsapp', json('POST', { phoneNumberId, token }));
export const disconnectWhatsApp = () => request('/api/account/whatsapp', { method: 'DELETE' });
export const startPayment = () => request<{ url: string }>('/api/account/pay', json('POST', {}));

// --- status -----------------------------------------------------------------
export const fetchStatus = () => request<PlatformStatus>('/api/status');

// --- firm configuration -----------------------------------------------------
export const fetchConfig = () => request<FirmConfig>('/api/config');
export const saveConfig = (config: FirmConfig) => request<FirmConfig>('/api/config', json('POST', config));

// --- leads ------------------------------------------------------------------
export const fetchLeads = () => request<Lead[]>('/api/leads');
export const upsertLead = (lead: Partial<Lead> & { id: string }) => request<Lead>('/api/leads', json('POST', lead));
export const updateLeadStatus = (id: string, status: LeadStatus) =>
  request<Lead>(`/api/leads/${id}/status`, json('POST', { status }));
export const saveLeadNotes = (id: string, notes: string) =>
  request<Lead>(`/api/leads/${id}/notes`, json('POST', { notes }));
export const deleteLead = (id: string) => request<{ success: boolean }>(`/api/leads/${id}`, { method: 'DELETE' });
export const screenLead = (id: string) => request<ConflictScreen>(`/api/leads/${id}/conflicts`);
export const evaluateLead = (id: string) => request<Lead>(`/api/leads/${id}/evaluate`, { method: 'POST' });

// --- intake conversation ----------------------------------------------------
export interface ChatResponse {
  response: string;
  extracted: {
    fullName: string;
    email: string;
    phone: string;
    coreIssue: string;
    opposingParty: string;
    matterType: string;
    urgency: string;
    completed: boolean;
  };
  citations: { docId: string; docName: string; page: number | null; heading: string | null; snippet: string; score: number }[];
  model: string;
  mode: 'live' | 'simulation';
}

export const sendChat = (messages: unknown[], leadId: string) =>
  request<ChatResponse>('/api/chat', json('POST', { messages, leadId }));

// --- knowledge base ---------------------------------------------------------
export interface KbListResponse {
  documents: KbDocument[];
  tiers: { value: string; label: string }[];
  defaultTier: string;
  llamaparse: boolean;
}

export const fetchKbDocuments = () => request<KbListResponse>('/api/kb/documents');
export const fetchKbDocument = (id: string) => request<KbDocumentDetail>(`/api/kb/documents/${id}`);
export const deleteKbDocument = (id: string) => request<{ success: boolean }>(`/api/kb/documents/${id}`, { method: 'DELETE' });
export const searchKb = (query: string, k = 6) =>
  request<{ query: string; hits: KbSearchHit[]; mode: string }>('/api/kb/search', json('POST', { query, k }));

export async function uploadKbDocument(file: File, tier: string, audience: 'internal' | 'client'): Promise<KbDocument> {
  const form = new FormData();
  form.append('file', file);
  form.append('tier', tier);
  form.append('audience', audience);
  return request<KbDocument>('/api/kb/documents', { method: 'POST', body: form });
}
