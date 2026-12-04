import { canonicalJson } from '../../shared/canonicalJson.ts';

const PREFIX = 'hm_publication_v1:';
const TTL = 24 * 60 * 60 * 1000;
const memory = new Map<string, { key: string; savedAt: number }>();

async function digest(value: string): Promise<string> {
  const bytes = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value));
  return [...new Uint8Array(bytes)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

// Keep the operation identity through a lost response/reload. Cache only hashes
// and random request IDs, never the publication text, photos or session token.
// Re-entering identical details in this tab within 24h recovers the same listing;
// a changed reviewed payload is a separate publication intent.
export async function getListingPublicationKey(accountId: string, payload: unknown): Promise<string> {
  const fingerprint = await digest(canonicalJson([accountId, payload]));
  const storageKey = PREFIX + fingerprint;
  const now = Date.now();
  let record = memory.get(storageKey);
  if (!record) {
    try { record = JSON.parse(sessionStorage.getItem(storageKey) || 'null') ?? undefined; } catch { /* Optional storage. */ }
  }
  if (!record || !/^[A-Za-z0-9._:-]{8,128}$/.test(record.key) ||
      !Number.isFinite(record.savedAt) || now - record.savedAt >= TTL) {
    record = { key: crypto.randomUUID(), savedAt: now };
  }
  memory.set(storageKey, record);
  try {
    sessionStorage.setItem(storageKey, JSON.stringify(record));
    const entries = Object.keys(sessionStorage).filter((key) => key.startsWith(PREFIX))
      .map((key) => ({ key, savedAt: Number(JSON.parse(sessionStorage.getItem(key) || '{}').savedAt) || 0 }))
      .sort((a, b) => b.savedAt - a.savedAt);
    for (const entry of entries.slice(64)) sessionStorage.removeItem(entry.key);
  } catch { /* The in-memory identity still protects retries in this page. */ }
  for (const [key, entry] of memory) if (now - entry.savedAt >= TTL) memory.delete(key);
  return record.key;
}
