import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type { NasihChatResponse } from './nasih.ts';

const REQUEST_ID_RE = /^[A-Za-z0-9._:-]{8,96}$/;
const COMPLETED_TTL_MS = 90_000;
const IN_FLIGHT_STALE_MS = 95_000;
const RECEIPT_TTL_MS = 24 * 60 * 60 * 1000;
const MAX_RECEIPTS = 500;
let receiptFile: string | null = null;
const receipts = new Map<string, CompletedEntry>();

const receiptKey = (key: string) => crypto.createHash('sha256').update(key).digest('hex');

/** Single-instance, same-disk recovery; this is not a distributed transaction store. */
export function configureNasihReceiptStore(file: string): void {
  receiptFile = file;
  receipts.clear();
  if (!fs.existsSync(file)) return;
  const saved = JSON.parse(fs.readFileSync(file, 'utf8'));
  if (saved.version !== 1 || !Array.isArray(saved.entries)) throw new Error('Invalid Nasih receipt store');
  for (const [key, value] of saved.entries) {
    if (/^[a-f0-9]{64}$/.test(key) && value.status === 'completed' &&
        Date.now() - value.completedAt < RECEIPT_TTL_MS && typeof value.response?.reply === 'string') {
      receipts.set(key, value);
    }
  }
}

function saveReceipts(now: number): void {
  if (!receiptFile) return;
  for (const [key, rec] of receipts) {
    if (now - rec.completedAt >= RECEIPT_TTL_MS) receipts.delete(key);
  }
  while (receipts.size > MAX_RECEIPTS) receipts.delete(receipts.keys().next().value!);
  fs.mkdirSync(path.dirname(receiptFile), { recursive: true });
  const temporary = `${receiptFile}.${crypto.randomUUID()}.tmp`;
  try {
    fs.writeFileSync(temporary, JSON.stringify({ version: 1, entries: [...receipts] }), { mode: 0o600 });
    fs.renameSync(temporary, receiptFile);
  } finally {
    if (fs.existsSync(temporary)) fs.unlinkSync(temporary);
  }
}

interface InFlightEntry {
  status: 'in_flight';
  startedAt: number;
  payloadHash?: string;
}

interface CompletedEntry {
  status: 'completed';
  completedAt: number;
  payloadHash?: string;
  response: NasihChatResponse;
}

type RequestRecord = InFlightEntry | CompletedEntry;

/**
 * Caller-scoped request deduplication store (STRICTLY keyed by callerScopeKey + requestId + payloadHash).
 * - Guest callers are scoped by a server-issued signed guest session ID cookie (`gsid:<id>`), NOT IP alone.
 * - Payload-bound: reusing the same requestId with a different payload returns `payload_mismatch` (HTTP 409)
 *   rather than replaying an incompatible cached response.
 *
 * NOTE (Multi-Instance Production Scaling):
 * In-flight requests are process-local; completed replies can use a bounded same-disk receipt store.
 * Horizontal multi-instance production deployments MUST move
 * both Request Deduplication and Rate Limiting buckets to a shared store (e.g. Redis / Memorystore).
 */
const requestStore = new Map<string, RequestRecord>();

function pruneExpired(now: number): void {
  if (requestStore.size < 250) return;
  for (const [k, rec] of requestStore.entries()) {
    if (rec.status === 'completed' && now - rec.completedAt > COMPLETED_TTL_MS) {
      requestStore.delete(k);
    } else if (rec.status === 'in_flight' && now - rec.startedAt > IN_FLIGHT_STALE_MS) {
      requestStore.delete(k);
    }
  }
}

export function normalizeNasihRequestId(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!REQUEST_ID_RE.test(trimmed)) return null;
  return trimmed;
}

export function computeNasihPayloadHash(input: {
  message?: unknown;
  history?: unknown;
  lang?: unknown;
  userLatLng?: unknown;
  images?: unknown;
}): string {
  const normalizedImages = Array.isArray(input.images)
    ? input.images.map((img) => {
        if (!img || typeof img !== 'object') return null;
        const rec = img as { mimeType?: unknown; base64?: unknown };
        const b64 = typeof rec.base64 === 'string' ? rec.base64 : '';
        return {
          mimeType: typeof rec.mimeType === 'string' ? rec.mimeType : '',
          len: b64.length,
          sha: b64 ? crypto.createHash('sha256').update(b64).digest('hex').slice(0, 24) : '',
        };
      })
    : [];

  const canonical = JSON.stringify({
    message: typeof input.message === 'string' ? input.message.trim() : String(input.message ?? ''),
    history: Array.isArray(input.history)
      ? input.history.slice(-8).map((h) => ({
          role: (h as { role?: unknown })?.role === 'user' ? 'user' : 'nasih',
          text: typeof (h as { text?: unknown })?.text === 'string' ? (h as { text: string }).text.trim() : '',
        }))
      : [],
    lang: input.lang === 'en' ? 'en' : 'ar',
    userLatLng:
      input.userLatLng && typeof input.userLatLng === 'object'
        ? {
            lat: Number((input.userLatLng as { lat?: unknown }).lat),
            lng: Number((input.userLatLng as { lng?: unknown }).lng),
          }
        : null,
    images: normalizedImages,
  });

  return crypto.createHash('sha256').update(canonical).digest('hex');
}

export type AcquireNasihRequestResult =
  | { status: 'acquired'; key: string | null }
  | { status: 'in_flight'; key: string }
  | { status: 'completed'; key: string; response: NasihChatResponse }
  | { status: 'payload_mismatch'; key: string };

export function acquireNasihRequest(
  callerScopeKey: string,
  requestId: string | null,
  payloadHashOrNow?: string | number,
  maybeNow?: number
): AcquireNasihRequestResult {
  if (!requestId) {
    return { status: 'acquired', key: null };
  }
  const payloadHash = typeof payloadHashOrNow === 'string' ? payloadHashOrNow : undefined;
  const now = typeof payloadHashOrNow === 'number' ? payloadHashOrNow : (maybeNow ?? Date.now());
  pruneExpired(now);
  const key = `${callerScopeKey}|${requestId}`;
  const saved = receipts.get(receiptKey(key));
  if (saved && now - saved.completedAt < RECEIPT_TTL_MS) {
    if (saved.payloadHash !== payloadHash) return { status: 'payload_mismatch', key };
    return { status: 'completed', key, response: saved.response };
  }
  const existing = requestStore.get(key);
  if (existing) {
    const isFresh =
      existing.status === 'in_flight'
        ? now - existing.startedAt <= IN_FLIGHT_STALE_MS
        : now - existing.completedAt <= COMPLETED_TTL_MS;

    if (isFresh) {
      if (existing.payloadHash && payloadHash && existing.payloadHash !== payloadHash) {
        return { status: 'payload_mismatch', key };
      }
      if (existing.status === 'in_flight') {
        return { status: 'in_flight', key };
      }
      return { status: 'completed', key, response: existing.response };
    }
    requestStore.delete(key);
  }
  requestStore.set(key, { status: 'in_flight', startedAt: now, payloadHash });
  return { status: 'acquired', key };
}

export function completeNasihRequest(key: string | null, response: NasihChatResponse, now = Date.now()): void {
  if (!key) return;
  const existing = requestStore.get(key);
  const completed: CompletedEntry = {
    status: 'completed',
    completedAt: now,
    payloadHash: existing?.payloadHash,
    response,
  };
  if (receiptFile) {
    // Write before acknowledging success, so a lost response can be retrieved.
    const hashed = receiptKey(key);
    receipts.set(hashed, completed);
    try { saveReceipts(now); } catch (error) { receipts.delete(hashed); throw error; }
  }
  requestStore.set(key, completed);
}

export function releaseNasihRequest(key: string | null): void {
  if (!key) return;
  if (requestStore.get(key)?.status === 'in_flight') requestStore.delete(key);
}

export function resetNasihRequestDedupForTests(): void {
  requestStore.clear();
}
