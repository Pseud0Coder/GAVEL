export function matterRef(lead: { id: string; timestamp: string }): string {
  const date = new Date(lead.timestamp);
  const yy = String(date.getFullYear()).slice(2);
  const mm = String(date.getMonth() + 1).padStart(2, '0');
  let hash = 0;
  for (const ch of lead.id) hash = (hash * 31 + ch.charCodeAt(0)) >>> 0;
  return `GVL-${yy}${mm}-${hash.toString(36).toUpperCase().padStart(4, '0').slice(-4)}`;
}

export function sessionRef(id: string): string {
  return `GVS-${id.replace(/[^a-z0-9]/gi, '').slice(-6).toUpperCase()}`;
}

export function formatDate(iso: string): string {
  return new Date(iso).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' });
}

export function formatTime(iso: string): string {
  return new Date(iso).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
}

export function timeAgo(iso: string): string {
  const diff = Date.now() - new Date(iso).getTime();
  const minutes = Math.floor(diff / 60000);
  if (minutes < 1) return 'just now';
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.floor(hours / 24);
  if (days < 30) return `${days}d ago`;
  return formatDate(iso);
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function expiryLabel(deadlineHint: string): string | null {
  return deadlineHint.trim() ? 'Deadline stated' : null;
}

export function coverage(extracted: {
  fullName: string;
  email: string;
  phone: string;
  coreIssue: string;
  opposingParty: string;
  urgency: string;
}): number {
  let count = 0;
  if (extracted.fullName) count += 1;
  if (extracted.email || extracted.phone) count += 1;
  if (extracted.coreIssue) count += 1;
  if (extracted.opposingParty) count += 1;
  if (extracted.urgency) count += 1;
  return Math.round((count / 5) * 100);
}

export function truncate(text: string, max: number): string {
  return text.length > max ? `${text.slice(0, max).trimEnd()}…` : text;
}
