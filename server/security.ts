import crypto from 'crypto';

export type SafeErrorCategory =
  | 'quota_exceeded'
  | 'rate_limited'
  | 'service_unavailable'
  | 'timeout'
  | 'auth_config'
  | 'not_found'
  | 'network_error'
  | 'invalid_input'
  | 'payload_too_large'
  | 'empty_model_reply'
  | 'upstream_provider_error'
  | 'internal_error';

export type SafeStageTimings = Partial<
  Record<
    | 'transcribeMs'
    | 'modelDiscoveryMs'
    | 'intentRoutingMs'
    | 'internalMatchingMs'
    | 'locationResolutionMs'
    | 'externalSearchMs'
    | 'visionExtractionMs'
    | 'firstTokenMs'
    | 'responseGenerationMs'
    | 'firstVisibleMs'
    | 'totalMs'
    | 'fallbackAttempts',
    number
  >
>;

export interface SafeErrorLogContext {
  route: string;
  operation: string;
  traceId?: string;
  requestId?: string | null;
  provider?: 'khabeer' | 'gemini';
  model?: string;
  stageTimings?: SafeStageTimings;
}

export interface SafeErrorLogEntry {
  timestamp: string;
  traceId: string;
  requestId?: string;
  route: string;
  operation: string;
  provider?: 'khabeer' | 'gemini';
  model?: string;
  errorType: string;
  httpStatus: number | null;
  errorCode: string | null;
  category: SafeErrorCategory;
  stageTimings?: SafeStageTimings;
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
const SAFE_REQUEST_ID_REGEX = /^[A-Za-z0-9._:-]{4,96}$/;
const SAFE_TIMING_KEYS = new Set<keyof SafeStageTimings>([
  'transcribeMs',
  'modelDiscoveryMs',
  'intentRoutingMs',
  'internalMatchingMs',
  'locationResolutionMs',
  'externalSearchMs',
  'visionExtractionMs',
  'firstTokenMs',
  'responseGenerationMs',
  'firstVisibleMs',
  'totalMs',
  'fallbackAttempts',
]);

function pickSafeStageTimings(raw?: SafeStageTimings): SafeStageTimings | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const clean: SafeStageTimings = {};
  let hasAny = false;
  for (const key of SAFE_TIMING_KEYS) {
    const val = raw[key];
    if (typeof val === 'number' && Number.isFinite(val) && val >= 0) {
      clean[key] = Math.round(val);
      hasAny = true;
    }
  }
  return hasAny ? clean : undefined;
}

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
  const causeCode =
    err && typeof err === 'object' && 'cause' in err && (err as { cause?: { code?: unknown } }).cause
      ? String((err as { cause?: { code?: unknown } }).cause?.code ?? '')
      : '';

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
  if (status === 404 || code === 'PROVIDER_NOT_FOUND') {
    return 'not_found';
  }
  if (status === 503 || /high demand|unavailable/i.test(rawMessage)) {
    return 'service_unavailable';
  }
  if (status === 408 || status === 504 || code === 'DEADLINE_EXCEEDED' || (err && typeof err === 'object' && 'name' in err && err.name === 'AbortError') || /timeout|timed out|deadline_exceeded/i.test(rawMessage)) {
    return 'timeout';
  }
  if (
    code === 'UPSTREAM_NETWORK_ERROR' ||
    /^(ECONNREFUSED|ENOTFOUND|ECONNRESET|EAI_AGAIN|ETIMEDOUT|EHOSTUNREACH|UND_ERR_CONNECT_TIMEOUT|UND_ERR_SOCKET)$/.test(
      code || causeCode
    ) ||
    /fetch failed|network error|socket hang up/i.test(rawMessage)
  ) {
    return 'network_error';
  }
  if (status === 401 || status === 403 || code === 'PROVIDER_UNAUTHORIZED' || code === 'PROVIDER_FORBIDDEN') {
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

  if (context.requestId && SAFE_REQUEST_ID_REGEX.test(context.requestId)) {
    entry.requestId = context.requestId;
  }
  if (context.provider === 'khabeer' || context.provider === 'gemini') {
    entry.provider = context.provider;
  }
  if (context.model && SAFE_MODEL_REGEX.test(context.model)) {
    entry.model = context.model;
  }
  const safeTimings = pickSafeStageTimings(context.stageTimings);
  if (safeTimings) {
    entry.stageTimings = safeTimings;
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

export function logSafeNasihOutcome(params: {
  route: string;
  operation: string;
  outcome: 'ok' | 'aborted';
  httpStatus: number;
  traceId: string;
  requestId?: string | null;
  provider?: 'khabeer' | 'gemini';
  model?: string;
  stageTimings?: SafeStageTimings;
}): void {
  const entry: Record<string, unknown> = {
    timestamp: new Date().toISOString(),
    traceId: params.traceId,
    route: params.route,
    operation: params.operation,
    outcome: params.outcome,
    httpStatus: params.httpStatus,
  };
  if (params.requestId && SAFE_REQUEST_ID_REGEX.test(params.requestId)) {
    entry.requestId = params.requestId;
  }
  if (params.provider === 'khabeer' || params.provider === 'gemini') {
    entry.provider = params.provider;
  }
  if (params.model && SAFE_MODEL_REGEX.test(params.model)) {
    entry.model = params.model;
  }
  const safeTimings = pickSafeStageTimings(params.stageTimings);
  if (safeTimings) {
    entry.stageTimings = safeTimings;
  }
  console.info(JSON.stringify(entry));
}
