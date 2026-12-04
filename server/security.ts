import crypto from 'crypto';

export type SafeErrorCategory =
  | 'quota_exceeded'
  | 'rate_limited'
  | 'service_unavailable'
  | 'timeout'
  | 'auth_config'
  | 'invalid_input'
  | 'payload_too_large'
  | 'empty_model_reply'
  | 'upstream_provider_error'
  | 'internal_error';

export interface SafeErrorLogContext {
  route: string;
  operation: string;
  traceId?: string;
  model?: string;
}

export interface SafeErrorLogEntry {
  timestamp: string;
  traceId: string;
  route: string;
  operation: string;
  model?: string;
  errorType: string;
  httpStatus: number | null;
  errorCode: string | null;
  category: SafeErrorCategory;
}

const SAFE_ERROR_TYPES = new Set([
  'Error',
  'TypeError',
  'RangeError',
  'SyntaxError',
  'AbortError',
  'ApiError',
  'TimeoutError',
]);

const SAFE_CODE_REGEX = /^[A-Z][A-Z0-9_]{1,39}$/;
const SAFE_MODEL_REGEX = /^[a-z0-9][a-z0-9._-]{1,47}$/i;

export function createTraceId(): string {
  return `tr_${crypto.randomBytes(6).toString('hex')}`;
}

function extractSafeHttpStatus(err: unknown): number | null {
  if (!err || typeof err !== 'object') return null;
  const candidate =
    (err as { status?: unknown; statusCode?: unknown }).status ??
    (err as { statusCode?: unknown }).statusCode;
  if (typeof candidate === 'number' && Number.isInteger(candidate) && candidate >= 100 && candidate <= 599) {
    return candidate;
  }
  return null;
}

function extractSafeErrorCode(err: unknown): string | null {
  if (!err || typeof err !== 'object') return null;
  const rawCode = (err as { code?: unknown }).code;
  if (typeof rawCode === 'string' && SAFE_CODE_REGEX.test(rawCode)) {
    return rawCode;
  }
  return null;
}

function extractSafeErrorType(err: unknown): string {
  if (err instanceof Error && SAFE_ERROR_TYPES.has(err.name)) {
    return err.name;
  }
  if (err && typeof err === 'object' && 'name' in err) {
    const name = String((err as { name?: unknown }).name ?? '');
    if (SAFE_ERROR_TYPES.has(name)) return name;
  }
  return 'UnknownError';
}

/**
 * Classifies errors in memory into a closed static category enum without ever copying
 * raw provider text, user messages, phone numbers, emails, or media payloads into logs.
 */
export function classifyErrorCategory(err: unknown): SafeErrorCategory {
  const status = extractSafeHttpStatus(err);
  const code = extractSafeErrorCode(err);
  const rawMessage = err instanceof Error ? err.message : typeof err === 'string' ? err : '';

  if (code === 'EMPTY_MODEL_REPLY' || rawMessage === 'EMPTY_MODEL_REPLY') {
    return 'empty_model_reply';
  }
  if (code === 'PAYLOAD_TOO_LARGE' || status === 413 || /voice clip is too long/i.test(rawMessage)) {
    return 'payload_too_large';
  }
  if (code === 'MISSING_API_KEY' || /(GEMINI|KHABEER)_API_KEY is not configured|No AI provider API key/i.test(rawMessage)) {
    return 'auth_config';
  }
  if (
    status === 429 ||
    /quota exceeded|resource_exhausted|daily quota|insufficient account balance|insufficient balance/i.test(rawMessage)
  ) {
    return /quota|per day|daily|balance/i.test(rawMessage) ? 'quota_exceeded' : 'rate_limited';
  }
  if (status === 503 || /high demand|unavailable/i.test(rawMessage)) {
    return 'service_unavailable';
  }
  if (status === 408 || status === 504 || (err && typeof err === 'object' && 'name' in err && err.name === 'AbortError') || /timeout|timed out|deadline_exceeded/i.test(rawMessage)) {
    return 'timeout';
  }
  if (status === 401 || status === 403) {
    return 'auth_config';
  }
  if (status === 400 || status === 422 || /unsupported audio/i.test(rawMessage)) {
    return 'invalid_input';
  }
  if (status !== null && status >= 500) {
    return 'upstream_provider_error';
  }
  return 'internal_error';
}

/**
 * F23: Allowlist-only structured error log builder.
 * Never includes err.message, err.stack, raw provider text, user input, PII, or media data.
 */
export function buildSafeErrorLogEntry(
  context: SafeErrorLogContext,
  err: unknown
): SafeErrorLogEntry {
  const entry: SafeErrorLogEntry = {
    timestamp: new Date().toISOString(),
    traceId: context.traceId || createTraceId(),
    route: context.route,
    operation: context.operation,
    errorType: extractSafeErrorType(err),
    httpStatus: extractSafeHttpStatus(err),
    errorCode: extractSafeErrorCode(err),
    category: classifyErrorCategory(err),
  };

  if (context.model && SAFE_MODEL_REGEX.test(context.model)) {
    entry.model = context.model;
  }

  return entry;
}

export function logSafeServerError(
  level: 'warn' | 'error',
  context: SafeErrorLogContext,
  err: unknown
): SafeErrorLogEntry {
  const entry = buildSafeErrorLogEntry(context, err);
  const serialized = JSON.stringify(entry);
  if (level === 'warn') {
    console.warn(serialized);
  } else {
    console.error(serialized);
  }
  return entry;
}
