import type {
  ConflictScreen,
  FirmConfig,
  KbDocument,
  KbDocumentDetail,
  KbSearchHit,
  Lead,
  LeadStatus,
  PlatformStatus,
} from '../types';

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(path, init);
  const isJson = res.headers.get('content-type')?.includes('application/json');
  const payload = isJson ? await res.json() : null;
  if (!res.ok) {
    throw new Error(payload?.error || `Request failed (${res.status})`);
  }
  return payload as T;
}

const json = (method: string, body?: unknown): RequestInit => ({
  method,
  headers: { 'Content-Type': 'application/json' },
  body: body === undefined ? undefined : JSON.stringify(body),
});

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
  configured: boolean;
}

export const fetchKbDocuments = () => request<KbListResponse>('/api/kb/documents');
export const fetchKbDocument = (id: string) => request<KbDocumentDetail>(`/api/kb/documents/${id}`);
export const deleteKbDocument = (id: string) => request<{ success: boolean }>(`/api/kb/documents/${id}`, { method: 'DELETE' });
export const searchKb = (query: string, k = 6) =>
  request<{ query: string; hits: KbSearchHit[]; mode: string }>('/api/kb/search', json('POST', { query, k }));

export async function uploadKbDocument(file: File, tier: string): Promise<KbDocument> {
  const form = new FormData();
  form.append('file', file);
  form.append('tier', tier);
  return request<KbDocument>('/api/kb/documents', { method: 'POST', body: form });
}
