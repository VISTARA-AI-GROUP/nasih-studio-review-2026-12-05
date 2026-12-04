import { AzureSpeechError, getAzureSpeechConfig } from './config/azureSpeech.ts';
import type { AzureSpeechConfig } from './config/azureSpeech.ts';
import { validateMp3 } from './speechAudio.ts';

const MAX_TEXT_LENGTH = 4_000;
const MAX_AUDIO_BYTES = 5 * 1024 * 1024;

function escapeXml(text: string): string {
  return text.replace(/[&<>"']/g, (character) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;',
  })[character]!);
}

/** Plain text only: callers cannot inject SSML, remote audio, or a different voice. */
export function buildEgyptianSpeechSsml(text: unknown, voice: AzureSpeechConfig['voice']): string {
  if (typeof text !== 'string' || !text.trim()) {
    throw new AzureSpeechError('AZURE_SPEECH_TEXT_REQUIRED', 400);
  }
  if (text.length > MAX_TEXT_LENGTH) {
    throw new AzureSpeechError('AZURE_SPEECH_TEXT_TOO_LONG', 400);
  }
  if (!['ar-EG-ShakirNeural', 'ar-EG-SalmaNeural', 'en-US-GuyNeural', 'en-US-JennyNeural'].includes(voice)) {
    throw new AzureSpeechError('AZURE_SPEECH_INVALID_VOICE', 503);
  }
  // XML 1.0 disallows these controls even when the text is escaped.
  const cleanText = text.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\uFFFE\uFFFF]/g, '').trim();
  if (!cleanText) throw new AzureSpeechError('AZURE_SPEECH_TEXT_REQUIRED', 400);
  const locale = voice.startsWith('en-') ? 'en-US' : 'ar-EG';
  return `<speak version="1.0" xmlns="http://www.w3.org/2001/10/synthesis" xml:lang="${locale}"><voice name="${voice}">${escapeXml(cleanText)}</voice></speak>`;
}

export interface AzureSpeechOptions {
  config?: AzureSpeechConfig;
  fetchImpl?: typeof fetch;
  signal?: AbortSignal;
}

/** Returns real MP3 bytes; never a key, token, or provider error body. No automatic paid retries. */
export async function textToEgyptianMp3(text: unknown, options: AzureSpeechOptions = {}): Promise<Buffer> {
  const config = options.config ?? getAzureSpeechConfig();
  // Validate configuration even when explicitly supplied (e.g. by a server-side caller).
  const validated = getAzureSpeechConfig({
    AZURE_SPEECH_KEY: config.key, AZURE_SPEECH_REGION: config.region,
    AZURE_SPEECH_VOICE: config.voice, AZURE_SPEECH_TIMEOUT_MS: String(config.timeoutMs),
  });
  const ssml = buildEgyptianSpeechSsml(text, validated.voice);
  const timeout = AbortSignal.timeout(validated.timeoutMs);
  const signal = options.signal ? AbortSignal.any([timeout, options.signal]) : timeout;
  const fetchImpl = options.fetchImpl ?? fetch;

  try {
    const response = await fetchImpl(`https://${validated.region}.tts.speech.microsoft.com/cognitiveservices/v1`, {
      method: 'POST', redirect: 'error', signal,
      headers: {
        'Ocp-Apim-Subscription-Key': validated.key,
        'Content-Type': 'application/ssml+xml; charset=utf-8',
        'X-Microsoft-OutputFormat': 'audio-24khz-48kbitrate-mono-mp3',
        'User-Agent': 'VISTARA-NASIH',
      },
      body: ssml,
    });
    if (!response.ok) {
      // Provider response bodies can contain private data; never log or forward them.
      await response.body?.cancel();
      if (response.status === 401 || response.status === 403) {
        throw new AzureSpeechError('AZURE_SPEECH_AUTH_FAILED', 503);
      }
      if (response.status === 429) {
        const rawRetry = response.headers.get('retry-after');
        const retryDate = rawRetry ? Date.parse(rawRetry) : NaN;
        const retry = rawRetry && /^\d+$/.test(rawRetry) ? Number(rawRetry) : Number.isFinite(retryDate) ? Math.ceil((retryDate - Date.now()) / 1000) : 60;
        throw new AzureSpeechError('AZURE_SPEECH_RATE_LIMITED', 429, Math.min(3600, Math.max(1, retry)));
      }
      throw new AzureSpeechError('AZURE_SPEECH_PROVIDER_FAILED', 502);
    }
    const mimeType = response.headers.get('content-type')?.split(';')[0].trim().toLowerCase();
    if (!['audio/mpeg', 'audio/mp3', 'application/octet-stream'].includes(mimeType || '') || !response.body) {
      await response.body?.cancel();
      throw new AzureSpeechError('AZURE_SPEECH_INVALID_AUDIO', 502);
    }
    const reader = response.body.getReader();
    const chunks: Uint8Array[] = [];
    let length = 0;
    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        length += value.length;
        if (length > MAX_AUDIO_BYTES) {
          await reader.cancel();
          throw new AzureSpeechError('AZURE_SPEECH_INVALID_AUDIO', 502);
        }
        chunks.push(value);
      }
    } finally {
      reader.releaseLock();
    }
    const mp3 = Buffer.concat(chunks);
    return validateMp3(mp3, 'AZURE_SPEECH_INVALID_AUDIO');
  } catch (error) {
    if (error instanceof AzureSpeechError) throw error;
    if (signal.aborted) throw new AzureSpeechError('AZURE_SPEECH_TIMEOUT', 504);
    throw new AzureSpeechError('AZURE_SPEECH_UNAVAILABLE', 503);
  }
}
