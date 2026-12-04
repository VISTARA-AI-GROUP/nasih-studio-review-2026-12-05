export const DEFAULT_NASIH_CHAT_TIMEOUT_MS = 45_000;
export const DEFAULT_NASIH_RESEARCH_TIMEOUT_MS = 60_000;
export const DEFAULT_NASIH_SERVER_CHAT_DEADLINE_MS = 38_000;
export const DEFAULT_NASIH_SERVER_RESEARCH_DEADLINE_MS = 52_000;

export function resolveNasihTimeoutMs(
  rawValue: unknown,
  fallbackMs: number,
  minMs = 5_000,
  maxMs = 120_000
): number {
  if (rawValue === undefined || rawValue === null || rawValue === '') {
    return fallbackMs;
  }
  const parsed = Number(rawValue);
  if (!Number.isFinite(parsed) || parsed <= 0) {
    return fallbackMs;
  }
  return Math.min(maxMs, Math.max(minMs, Math.round(parsed)));
}

export type NasihVoiceRecognitionLang = 'auto' | 'ar' | 'en';
