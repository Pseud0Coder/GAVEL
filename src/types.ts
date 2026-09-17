export interface FirmConfig {
  firmName: string;
  practiceAreas: string[];
  location: string;
  emergencyPhone: string;
  feeStructure: string;
  tone: 'empathetic' | 'authoritative';
}

export interface ChatMessage {
  id: string;
  role: 'user' | 'model' | 'system';
  content: string;
  timestamp: string;
  citations?: KbCitation[];
}

export interface KbCitation {
  docId: string;
  docName: string;
  page: number | null;
  heading: string | null;
  snippet: string;
  score: number;
}

export type LeadStatus = 'new' | 'reviewed' | 'contacted';

export type IntakeChannel = 'form' | 'web' | 'whatsapp' | 'sms' | 'call';

export type FollowUpPreference = 'ai_call' | 'ai_whatsapp' | 'ai_sms' | 'lawyer_callback';

export type UrgencyLevel = 'low' | 'medium' | 'high' | 'critical';

export interface CaseAnalysis {
  matterType: string;
  urgencyLevel: UrgencyLevel;
  urgencyReason: string;
  summary: string;
  clientSafeSummary: string;
  fit: string;
  priority: number;
  recommendedAction: string;
  generatedAt: string;
  generator: 'model' | 'simulation';
}

export interface OutreachMessage {
  id: string;
  channel: IntakeChannel;
  direction: 'outbound' | 'inbound';
  content: string;
  timestamp: string;
  author: 'outreachAgent' | 'chatAgent' | 'handoffAgent' | 'client';
}

export interface HandoffRecord {
  readyAt: string;
  reason: 'intake_complete' | 'lawyer_callback_requested';
  callbackRequired: boolean;
  advocate: string;
  summary: string;
  clientClosing: string;
}

export interface Lead {
  id: string;
  timestamp: string;
  fullName: string;
  email: string;
  phone: string;
  coreIssue: string;
  opposingParty: string;
  matterType: string;
  urgency: string;
  status: LeadStatus;
  notes: string;
  messages: ChatMessage[];
  aiEvaluation?: string;
  completed: boolean;
  channel?: IntakeChannel;
  followUp?: FollowUpPreference;
  source?: string;
  analysis?: CaseAnalysis;
  outreach?: OutreachMessage[];
  handoff?: HandoffRecord;
}

export const CHANNEL_LABELS: Record<IntakeChannel, string> = {
  form: 'Website form',
  web: 'Web chat',
  whatsapp: 'WhatsApp',
  sms: 'SMS',
  call: 'Call',
};

export const FOLLOW_UP_LABELS: Record<FollowUpPreference, string> = {
  ai_call: 'AI assistant calls me',
  ai_whatsapp: 'AI assistant messages me on WhatsApp',
  ai_sms: 'AI assistant texts me',
  lawyer_callback: 'A lawyer calls me directly',
};

export interface ConflictMatch {
  kind: 'adverse_party' | 'document_mention';
  severity: 'clear' | 'potential' | 'flagged';
  label: string;
  detail: string;
  reference?: string;
  score: number;
}

export interface ConflictScreen {
  status: 'clear' | 'potential' | 'flagged';
  checkedAt: string;
  matches: ConflictMatch[];
}

export interface ExtractionResult {
  fullName: string;
  email: string;
  phone: string;
  coreIssue: string;
  opposingParty: string;
  matterType: string;
  urgency: string;
  completed: boolean;
}

export type KbDocStatus = 'queued' | 'parsing' | 'indexing' | 'ready' | 'failed';

export interface KbDocument {
  id: string;
  name: string;
  sizeBytes: number;
  status: KbDocStatus;
  stage: string;
  error?: string;
  pages: number | null;
  chunkCount: number;
  uploadedAt: string;
  tier: string;
  parseJobId?: string;
}

export interface KbChunkPreview {
  id: string;
  page: number | null;
  heading: string | null;
  text: string;
  tokens: number;
}

export interface KbDocumentDetail extends KbDocument {
  preview: KbChunkPreview[];
}

export interface KbSearchHit {
  chunkId: string;
  docId: string;
  docName: string;
  page: number | null;
  heading: string | null;
  text: string;
  score: number;
  lexical: number;
  semantic: number;
}

export interface PlatformStatus {
  mode: 'live' | 'simulation';
  model: string;
  extractionModel: string;
  embeddingModel: string;
  openrouter: boolean;
  llamaparse: boolean;
  firmName: string;
  kb: { documents: number; chunks: number };
  demo?: { enabled: boolean; resetHours?: number; kbLimit?: number };
}

export type ActiveTab = 'console' | 'knowledge' | 'firm';

export type TranscriptChannel = 'web' | 'whatsapp' | 'voice';

export const TONE_OPTIONS: { value: FirmConfig['tone']; label: string; blurb: string }[] = [
  { value: 'empathetic', label: 'Empathetic', blurb: 'Calm, warm, reassuring. For distressed clients.' },
  { value: 'authoritative', label: 'Authoritative', blurb: 'Crisp, direct, formal. For commercial matters.' },
];

export const STATUS_LABELS: Record<LeadStatus, string> = {
  new: 'Triage / New',
  reviewed: 'Internal Review',
  contacted: 'Contact / Assigned',
};