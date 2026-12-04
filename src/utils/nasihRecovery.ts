import type { Lang, NasihMessage } from '../types.ts';

export interface PendingNasihRequest {
  text: string;
  forceVoiceReply: boolean;
  detectedLang?: Lang;
  requestId: string;
  body?: string;
  assistantId: string;
  hasImages: boolean;
}

const PREFIX = 'hm_nasih_recovery_v1:';
const TTL = 24 * 60 * 60 * 1000;

export function clearNasihRecovery(): void {
  try {
    for (const key of Object.keys(sessionStorage)) if (key.startsWith(PREFIX)) sessionStorage.removeItem(key);
  } catch { /* Private browsing may disable storage. */ }
}

// Text only, in this tab, for 24 hours. No bearer tokens, photos, audio, or
// executable draft cards are serialized. A restored card needs a fresh review.
export function saveNasihRecovery(scope: string, messages: NasihMessage[], input: string, pending: PendingNasihRequest | null): boolean {
  try {
    const textMessages = messages.slice(-32).map(({ id, role, text, timestamp, isStreaming, isPartial }) =>
      ({ id, role, text: text.slice(0, 16000), timestamp, isPartial: Boolean(isPartial || isStreaming) }));
    const safePending = pending ? { ...pending, body: pending.hasImages ? undefined : pending.body } : null;
    sessionStorage.setItem(PREFIX + scope, JSON.stringify({ version: 1, savedAt: Date.now(), messages: textMessages, input, pending: safePending }));
    return true;
  } catch { return false; }
}

export function readNasihRecovery(scope: string): { messages: NasihMessage[]; input: string; pending: PendingNasihRequest | null } | null {
  try {
    // A shared tab changing accounts must not retain another caller's transcript.
    // Call only after the server has confirmed the current scope.
    for (const key of Object.keys(sessionStorage)) {
      if (key.startsWith(PREFIX) && key !== PREFIX + scope) sessionStorage.removeItem(key);
    }
    const raw = sessionStorage.getItem(PREFIX + scope);
    if (!raw || raw.length > 1_000_000) return null;
    const data = JSON.parse(raw);
    if (data.version !== 1 || !Number.isFinite(data.savedAt) || Date.now() - data.savedAt > TTL || !Array.isArray(data.messages)) {
      sessionStorage.removeItem(PREFIX + scope);
      return null;
    }
    const messages: NasihMessage[] = data.messages.slice(-32).filter((m: NasihMessage) =>
      m && typeof m.id === 'string' && (m.role === 'user' || m.role === 'nasih') && typeof m.text === 'string'
    ).map((m: NasihMessage) => ({ id: m.id, role: m.role, text: m.text.slice(0, 16000), timestamp: String(m.timestamp || ''), isPartial: Boolean(m.isPartial) }));
    let pending: PendingNasihRequest | null = null;
    const p = data.pending;
    if (p && typeof p.text === 'string' && /^[A-Za-z0-9._:-]{8,96}$/.test(p.requestId) && typeof p.assistantId === 'string') {
      const body = typeof p.body === 'string' && p.body.length < 200_000 ? p.body : undefined;
      const parsed = body ? JSON.parse(body) : null;
      if (!parsed || (parsed.requestId === p.requestId && parsed.message === p.text && !parsed.images && !parsed.imageBase64)) {
        pending = { text: p.text, requestId: p.requestId, assistantId: p.assistantId, body, hasImages: Boolean(p.hasImages), forceVoiceReply: Boolean(p.forceVoiceReply), detectedLang: p.detectedLang === 'en' ? 'en' : 'ar' };
      }
    }
    return { messages, input: typeof data.input === 'string' ? data.input.slice(0, 16000) : '', pending };
  } catch { return null; }
}
