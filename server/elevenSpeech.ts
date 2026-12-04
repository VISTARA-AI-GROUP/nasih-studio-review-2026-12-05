import { AzureSpeechError } from './config/azureSpeech.ts';
import type { Lang } from '../src/types.ts';
import { validateMp3 } from './speechAudio.ts';

export function elevenConfigured(env = process.env) {
  return Boolean(env.ELEVENLABS_API_KEY && /^[a-zA-Z0-9_-]{8,100}$/.test(env.ELEVENLABS_VOICE_ID || ''));
}

/** Selected account voice only; no cloning, browser key, automatic provider switch or paid retry. */
export async function elevenMp3(text: string, lang: Lang, signal?: AbortSignal): Promise<Buffer> {
  if (!elevenConfigured()) throw new AzureSpeechError('ELEVEN_SPEECH_NOT_CONFIGURED', 503);
  const model = process.env.ELEVENLABS_MODEL_ID || 'eleven_flash_v2_5';
  if (!['eleven_flash_v2_5', 'eleven_multilingual_v2', 'eleven_v4_turbo'].includes(model)) throw new AzureSpeechError('ELEVEN_SPEECH_INVALID_MODEL', 503);
  const bounded = signal ? AbortSignal.any([signal, AbortSignal.timeout(5000)]) : AbortSignal.timeout(5000);
  try {
    const response = await fetch(`https://api.elevenlabs.io/v1/text-to-speech/${process.env.ELEVENLABS_VOICE_ID}?output_format=mp3_44100_128`, {
      method: 'POST', redirect: 'error', signal: bounded,
      headers: { 'xi-api-key': process.env.ELEVENLABS_API_KEY!, 'content-type': 'application/json', accept: 'audio/mpeg' },
      body: JSON.stringify({ text, model_id: model, language_code: lang === 'ar' ? 'ar' : 'en' }),
    });
    if (!response.ok) {
      await response.body?.cancel();
      throw new AzureSpeechError('ELEVEN_SPEECH_PROVIDER_FAILED', response.status === 429 ? 429 : response.status === 401 || response.status === 403 ? 503 : 502);
    }
    if (!response.headers.get('content-type')?.startsWith('audio/mpeg') || !response.body) {
      await response.body?.cancel(); throw new AzureSpeechError('ELEVEN_SPEECH_INVALID_AUDIO', 502);
    }
    const reader = response.body.getReader(); const parts: Uint8Array[] = []; let length = 0;
    try {
      while (true) {
        const { done, value } = await reader.read(); if (done) break;
        length += value.length;
        if (length > 5 * 1024 * 1024) { await reader.cancel(); throw new AzureSpeechError('ELEVEN_SPEECH_INVALID_AUDIO', 502); }
        parts.push(value);
      }
    } finally { reader.releaseLock(); }
    const data = Buffer.concat(parts);
    return validateMp3(data, 'ELEVEN_SPEECH_INVALID_AUDIO');
  } catch (error) {
    if (error instanceof AzureSpeechError) throw error;
    throw new AzureSpeechError(bounded.aborted ? 'ELEVEN_SPEECH_TIMEOUT' : 'ELEVEN_SPEECH_UNAVAILABLE', bounded.aborted ? 504 : 503);
  }
}
