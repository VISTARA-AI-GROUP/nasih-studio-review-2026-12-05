import { textToEgyptianMp3 } from './azureSpeech.ts';
import { getAzureSpeechConfig, hasAzureSpeechSettings, isAzureSpeechConfigured, AzureSpeechError } from './config/azureSpeech.ts';
import { geminiSpeech } from './geminiSpeech.ts';
import { elevenMp3, elevenConfigured } from './elevenSpeech.ts';
import { cleanTextForSpeech, getCachedKhabeerValidation, getCachedSpeechModel, runNasihTTS } from './nasih.ts';
import type { Lang } from '../src/types.ts';

export function isNasihSpeechConfigured(): boolean {
  const provider = process.env.NASIH_TTS_PROVIDER?.trim();
  if (provider === 'elevenlabs') return elevenConfigured();
  if (provider === 'azure' || (!provider && hasAzureSpeechSettings())) return isAzureSpeechConfigured();
  if (provider === 'gemini' || (!provider && process.env.GEMINI_API_KEY?.trim())) return Boolean(process.env.GEMINI_API_KEY?.trim());
  if (provider) return false;
  return Boolean(process.env.KHABEER_API_KEY?.trim() && getCachedSpeechModel());
}

export async function runNasihSpeech(text: string, lang: Lang, signal?: AbortSignal) {
  const provider = process.env.NASIH_TTS_PROVIDER?.trim();
  if (provider && !['elevenlabs', 'azure', 'gemini'].includes(provider)) throw new AzureSpeechError('SPEECH_INVALID_PROVIDER', 503);
  const cleaned = cleanTextForSpeech(text);
  const arabic = (cleaned.match(/[\u0600-\u06FF]/g) || []).length;
  const latin = (cleaned.match(/[A-Za-z]/g) || []).length;
  const useEgyptian = arabic > 0 ? arabic >= latin : lang === 'ar';
  if (provider === 'elevenlabs') {
    const audio = await elevenMp3(cleaned, useEgyptian ? 'ar' : 'en', signal);
    return { audioBase64: audio.toString('base64'), mimeType: 'audio/mpeg' as const, provider: 'elevenlabs', voice: process.env.ELEVENLABS_VOICE_ID };
  }
  if (provider === 'azure' || (!provider && hasAzureSpeechSettings())) {
    const config = getAzureSpeechConfig();
    if (!useEgyptian) config.voice = process.env.AZURE_SPEECH_EN_VOICE === 'en-US-JennyNeural' ? 'en-US-JennyNeural' : 'en-US-GuyNeural';
    const audio = await textToEgyptianMp3(cleaned, { config, signal });
    return { audioBase64: audio.toString('base64'), mimeType: 'audio/mpeg' as const, provider: 'azure', voice: config.voice };
  }
  if (provider === 'gemini' || (!provider && process.env.GEMINI_API_KEY?.trim())) return geminiSpeech(cleaned, useEgyptian ? 'ar' : 'en', signal);
  if (!process.env.KHABEER_API_KEY?.trim()) throw new AzureSpeechError('SPEECH_NOT_CONFIGURED', 503);
  const catalogue = await getCachedKhabeerValidation(2_500);
  if (!catalogue.connected) throw new AzureSpeechError('SPEECH_PROVIDER_UNAVAILABLE', 503);
  if (!catalogue.capabilities.ttsModels.length) throw new AzureSpeechError('SPEECH_NOT_CONFIGURED', 503);
  return { audioBase64: await runNasihTTS(text, lang, signal), mimeType: 'audio/wav' as const };
}
