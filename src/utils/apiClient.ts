import type { Lang } from '../types.ts';

export interface SafeApiResult<T> {
  ok: boolean;
  status: number;
  data: T | null;
  error: string | null;
}

type InvalidResponseReason =
  | 'html'
  | 'empty'
  | 'invalid_json'
  | 'non_json_content_type'
  | 'body_read'
  | 'timeout'
  | 'network';

function defaultInvalidResponseMessage(lang: Lang, reason: InvalidResponseReason): string {
  if (lang === 'en') {
    if (reason === 'html') return 'Server returned an unexpected HTML page instead of JSON data.';
    if (reason === 'empty') return 'Server returned an empty response.';
    if (reason === 'non_json_content_type') {
      return 'Server returned a non-JSON response content type.';
    }
    if (reason === 'body_read') {
      return 'Connection interrupted while reading the server response.';
    }
    if (reason === 'timeout') {
      return 'The request took longer than expected. Please tap Retry.';
    }
    if (reason === 'invalid_json') return 'Server returned invalid or unreadable JSON data.';
    return 'Could not reach the server. Please check your connection and try again.';
  }
  if (reason === 'html') return 'أعاد الخادم صفحة HTML غير متوقعة بدلاً من استجابة بيانات JSON.';
  if (reason === 'empty') return 'أعاد الخادم استجابة فارغة بدون بيانات.';
  if (reason === 'non_json_content_type') {
    return 'أعاد الخادم نوع محتوى غير JSON ولا يمكن اعتماده كاستجابة API صالحة.';
  }
  if (reason === 'body_read') {
    return 'انقطع الاتصال أثناء قراءة جسم الاستجابة من الخادم. يرجى إعادة المحاولة.';
  }
  if (reason === 'timeout') {
    return 'استغرق الرد وقتاً أطول من المعتاد. يرجى الضغط على «إعادة المحاولة».';
  }
  if (reason === 'invalid_json') return 'أعاد الخادم بيانات JSON غير صالحة أو غير قابلة للقراءة.';
  return 'تعذر الاتصال بالخادم حالياً. يرجى التحقق من الاتصال والمحاولة مرة أخرى.';
}

export function isJsonContentType(contentTypeHeader: string | null | undefined): boolean {
  if (!contentTypeHeader) return false;
  const mediaType = contentTypeHeader.split(';')[0].trim().toLowerCase();
  return mediaType === 'application/json' || /^application\/[a-z0-9.+-]+\+json$/.test(mediaType);
}

let inMemorySessionToken: string | null = null;

export function setApiSessionToken(token: string | null) {
  inMemorySessionToken = token && token.trim() ? token.trim() : null;
}

export function getApiSessionToken(): string | null {
  return inMemorySessionToken;
}

/**
 * F10 Initial API Contract:
 * Strictly enforces JSON/+json Content-Type, catches response body read failures,
 * and treats HTML responses, empty bodies, malformed JSON, and non-object JSON as failures.
 */
export function formatNasihHttpErrorMessage(
  status: number,
  lang: Lang,
  serverMessage?: string | null,
  code?: string | null
): string {
  const cleanServer = typeof serverMessage === 'string' ? serverMessage.trim() : '';
  if (cleanServer) return cleanServer;

  if (status === 401) {
    return lang === 'en'
      ? 'Unauthorized (401): The server or AI provider rejected the request credentials.'
      : 'غير مصرح (401): تعذر التحقق من صلاحية الجلسة أو مفتاح الخدمة على الخادم.';
  }
  if (status === 403) {
    return lang === 'en'
      ? 'Access denied (403): The server or AI provider blocked access to this operation.'
      : 'ممنوع الوصول (403): رفض الخادم أو مزود الذكاء الاصطناعي تنفيذ هذا الطلب.';
  }
  if (status === 404) {
    return lang === 'en'
      ? 'Endpoint or AI model not found (404). Please try again shortly.'
      : 'الخدمة أو النموذج المطلوب غير متاح حالياً (404). يرجى المحاولة بعد قليل.';
  }
  if (status === 408 || status === 504 || code === 'DEADLINE_EXCEEDED') {
    return lang === 'en'
      ? 'The request took too long and timed out. Please tap Retry.'
      : 'انتهت مهلة انتظار الرد. يرجى الضغط على «إعادة المحاولة».';
  }
  if (status === 429) {
    return lang === 'en'
      ? 'Too many requests (429). Please wait briefly before tapping Retry.'
      : 'تم بلوغ حد الطلبات المؤقت (429). يرجى الانتظار قليلاً ثم الضغط على «إعادة المحاولة».';
  }
  if (status >= 500 && status <= 599) {
    return lang === 'en'
      ? `Server or AI service error (HTTP ${status}). Please tap Retry.`
      : `حدث عطل مؤقت في الخادم أو مزود الخدمة (رمز ${status}). يرجى الضغط على «إعادة المحاولة».`;
  }
  return lang === 'en'
    ? `Request failed (HTTP ${status || 'network'}). Please tap Retry.`
    : `تعذر إتمام الطلب (رمز ${status || 'اتصال'}). يرجى الضغط على «إعادة المحاولة».`;
}

export async function safeApiFetch<T extends Record<string, unknown>>(
  url: string,
  init?: RequestInit,
  lang: Lang = 'ar'
): Promise<SafeApiResult<T>> {
  const headers = new Headers(init?.headers ?? {});
  if (!headers.has('X-Requested-With')) {
    headers.set('X-Requested-With', 'HagatiClient');
  }
  if (inMemorySessionToken && !headers.has('Authorization')) {
    headers.set('Authorization', `Bearer ${inMemorySessionToken}`);
  }

  let res: Response;
  try {
    res = await fetch(url, {
      ...init,
      headers,
      credentials: 'include',
    });
  } catch (err) {
    const isAbort = (err as { name?: string })?.name === 'AbortError';
    return {
      ok: false,
      status: isAbort ? 408 : 0,
      data: null,
      error: defaultInvalidResponseMessage(lang, isAbort ? 'timeout' : 'network'),
    };
  }

  const contentType = res.headers.get('content-type') || '';
  const contentTypeLower = contentType.toLowerCase();

  let rawText: string;
  try {
    rawText = await res.text();
  } catch {
    return {
      ok: false,
      status: res.status,
      data: null,
      error: defaultInvalidResponseMessage(lang, 'body_read'),
    };
  }

  const trimmed = rawText.trim();

  if (!trimmed) {
    return {
      ok: false,
      status: res.status,
      data: null,
      error: !res.ok
        ? formatNasihHttpErrorMessage(res.status, lang)
        : defaultInvalidResponseMessage(lang, 'empty'),
    };
  }

  const looksLikeHtml =
    contentTypeLower.includes('text/html') ||
    trimmed.startsWith('<!DOCTYPE') ||
    trimmed.startsWith('<!doctype') ||
    trimmed.startsWith('<html');

  if (looksLikeHtml) {
    return {
      ok: false,
      status: res.status,
      data: null,
      error: !res.ok && res.status >= 400
        ? formatNasihHttpErrorMessage(res.status, lang)
        : defaultInvalidResponseMessage(lang, 'html'),
    };
  }

  if (!isJsonContentType(contentType)) {
    return {
      ok: false,
      status: res.status,
      data: null,
      error: !res.ok && res.status >= 400
        ? formatNasihHttpErrorMessage(res.status, lang)
        : defaultInvalidResponseMessage(lang, 'non_json_content_type'),
    };
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(trimmed);
  } catch {
    return {
      ok: false,
      status: res.status,
      data: null,
      error: !res.ok && res.status >= 400
        ? formatNasihHttpErrorMessage(res.status, lang)
        : defaultInvalidResponseMessage(lang, 'invalid_json'),
    };
  }

  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return {
      ok: false,
      status: res.status,
      data: null,
      error: defaultInvalidResponseMessage(lang, 'invalid_json'),
    };
  }

  const dataObj = parsed as T & { error?: unknown; code?: unknown };
  if (!res.ok) {
    const serverError = formatNasihHttpErrorMessage(
      res.status,
      lang,
      typeof dataObj.error === 'string' ? dataObj.error : null,
      typeof dataObj.code === 'string' ? dataObj.code : null
    );
    return {
      ok: false,
      status: res.status,
      data: dataObj,
      error: serverError,
    };
  }

  return {
    ok: true,
    status: res.status,
    data: dataObj,
    error: null,
  };
}

/**
 * Validates that a Nasih chat API payload contains a non-empty string `reply` after trim.
 * Prevents empty/whitespace/malformed replies from being silently masked by fallback filler text.
 */
export function extractValidatedNasihReply<T extends { reply?: unknown }>(
  result: SafeApiResult<T>,
  lang: Lang
): { ok: true; data: T; replyText: string } | { ok: false; error: string } {
  if (!result.ok || !result.data) {
    return {
      ok: false,
      error:
        result.error ||
        (lang === 'en'
          ? 'Could not read Nasih response from server.'
          : 'تعذر قراءة رد ناصح من الخادم.'),
    };
  }

  if (typeof result.data.reply !== 'string') {
    return {
      ok: false,
      error:
        lang === 'en'
          ? 'Nasih response was incomplete or had an invalid reply format. Please retry.'
          : 'جاءت استجابة ناصح ناقصة أو بتنسيق غير صالح للرد. يرجى إعادة المحاولة.',
    };
  }

  const replyText = result.data.reply.trim();
  if (!replyText) {
    return {
      ok: false,
      error:
        lang === 'en'
          ? 'Nasih returned an empty reply. Please tap Retry to try again.'
          : 'أعاد ناصح رداً فارغاً. يرجى الضغط على «إعادة المحاولة».',
    };
  }

  return { ok: true, data: result.data, replyText };
}
