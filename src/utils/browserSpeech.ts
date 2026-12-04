import type { Lang } from '../types.ts';

let activeUtterance: SpeechSynthesisUtterance | null = null;

export function cleanTextForBrowserSpeech(raw: string): string {
  return raw
    .replace(/```[\s\S]*?```/g, '')
    .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
    .replace(/https?:\/\/\S+/g, '')
    .replace(/[#*_>`~|•]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 1400);
}

export function isPredominantlyArabicText(text: string, fallbackLang: Lang): boolean {
  const arabicChars = (text.match(/[\u0600-\u06FF]/g) || []).length;
  const latinChars = (text.match(/[A-Za-z]/g) || []).length;
  if (arabicChars === 0 && latinChars === 0) {
    return fallbackLang === 'ar';
  }
  return arabicChars >= latinChars;
}

export function isBrowserSpeechSupported(): boolean {
  return (
    typeof window !== 'undefined' &&
    'speechSynthesis' in window &&
    typeof window.SpeechSynthesisUtterance !== 'undefined'
  );
}

export async function loadBrowserVoices(): Promise<SpeechSynthesisVoice[]> {
  if (!isBrowserSpeechSupported()) return [];
  const synth = window.speechSynthesis;
  const existing = synth.getVoices();
  if (existing.length > 0) return existing;

  return await new Promise<SpeechSynthesisVoice[]>((resolve) => {
    let settled = false;
    const finish = () => {
      if (settled) return;
      settled = true;
      synth.removeEventListener?.('voiceschanged', onVoicesChanged);
      resolve(synth.getVoices());
    };
    const onVoicesChanged = () => finish();
    synth.addEventListener?.('voiceschanged', onVoicesChanged);
    window.setTimeout(finish, 600);
  });
}

function scoreVoice(voice: SpeechSynthesisVoice, isArabic: boolean): number {
  const lang = (voice.lang || '').toLowerCase();
  const name = (voice.name || '').toLowerCase();

  if (isArabic) {
    if (!lang.startsWith('ar')) return -1;
    let score = 10;
    // Prioritize Egyptian Arabic, then Saudi/UAE/standard Arabic
    if (lang === 'ar-eg') score += 45;
    else if (lang === 'ar-sa' || lang === 'ar-ae') score += 30;
    else score += 20;

    // Prefer natural / warm Arabic voices when available on the device
    if (/shakir|hamed|maged|tarik|naayf|bassel|male/.test(name)) score += 25;
    if (/natural|neural|google|microsoft|siri|enhanced/.test(name)) score += 15;
    if (voice.localService) score += 5;
    return score;
  }

  if (!lang.startsWith('en')) return -1;
  let score = 10;
  if (lang === 'en-us' || lang === 'en-gb') score += 30;
  if (/daniel|george|guy|alex|ryan|male/.test(name)) score += 25;
  if (/natural|neural|google|microsoft|enhanced/.test(name)) score += 15;
  if (voice.localService) score += 5;
  return score;
}

export function pickBestBrowserVoice(
  voices: SpeechSynthesisVoice[],
  isArabic: boolean
): SpeechSynthesisVoice | null {
  let best: SpeechSynthesisVoice | null = null;
  let bestScore = -1;
  for (const voice of voices) {
    const score = scoreVoice(voice, isArabic);
    if (score > bestScore) {
      bestScore = score;
      best = voice;
    }
  }
  return best;
}

export function stopBrowserSpeech(): void {
  if (!isBrowserSpeechSupported()) return;
  activeUtterance = null;
  try {
    window.speechSynthesis.cancel();
  } catch {
    // Ignore browser speech cancel errors
  }
}

export interface BrowserSpeechOptions {
  text: string;
  fallbackLang: Lang;
  rate: number;
  onStart?: () => void;
  onEnd?: () => void;
  onError?: () => void;
  isCurrent?: () => boolean;
}

export async function speakWithBrowserSpeech(
  options: BrowserSpeechOptions
): Promise<{ started: boolean; langTag: string; voiceName?: string; reason?: 'unsupported' | 'empty' | 'no_voice' | 'not_started' | 'failed' | 'cancelled' }> {
  if (!isBrowserSpeechSupported()) {
    return { started: false, langTag: options.fallbackLang === 'ar' ? 'ar-EG' : 'en-US', reason: 'unsupported' };
  }

  const cleanText = cleanTextForBrowserSpeech(options.text);
  if (!cleanText) {
    return { started: false, langTag: options.fallbackLang === 'ar' ? 'ar-EG' : 'en-US', reason: 'empty' };
  }

  const synth = window.speechSynthesis;
  const isArabic = isPredominantlyArabicText(cleanText, options.fallbackLang);
  const voices = await loadBrowserVoices();
  const chosenVoice = pickBestBrowserVoice(voices, isArabic);
  const langTag = chosenVoice?.lang || (isArabic ? 'ar-EG' : 'en-US');
  if (options.isCurrent && !options.isCurrent()) return { started: false, langTag, reason: 'cancelled' };
  if (!chosenVoice) {
    return { started: false, langTag, reason: 'no_voice' };
  }

  // Stop any queued or active utterances before starting the new one
  stopBrowserSpeech();

  const utterance = new window.SpeechSynthesisUtterance(cleanText);
  utterance.lang = langTag;
  if (chosenVoice) {
    utterance.voice = chosenVoice;
  }
  utterance.rate = Math.max(0.5, Math.min(2, options.rate || 1));
  utterance.pitch = 0.96;
  utterance.volume = 1;

  return await new Promise((resolve) => {
    let settled = false;
    const finish = (started: boolean, reason?: 'not_started' | 'failed' | 'cancelled') => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timer);
      resolve({ started, langTag, voiceName: chosenVoice.name, reason });
    };
    const timer = window.setTimeout(() => {
      if (activeUtterance !== utterance) {
        finish(false, 'cancelled');
        return;
      }
      stopBrowserSpeech();
      options.onError?.();
      finish(false, 'not_started');
    }, 2500);
    utterance.onstart = () => {
      if (activeUtterance !== utterance) return finish(false, 'cancelled');
      options.onStart?.();
      finish(true);
    };
    utterance.onend = () => {
      if (activeUtterance === utterance) {
        activeUtterance = null;
        options.onEnd?.();
      }
      finish(false, 'not_started');
    };
    utterance.onerror = (event) => {
      const cancelled = event.error === 'canceled' || event.error === 'interrupted';
      if (activeUtterance === utterance) {
        activeUtterance = null;
        if (cancelled) options.onEnd?.();
        else options.onError?.();
      }
      finish(false, cancelled ? 'cancelled' : 'failed');
    };
    // Retain the utterance until completion; some browsers otherwise stop early.
    activeUtterance = utterance;
    try {
      synth.speak(utterance);
    } catch {
      activeUtterance = null;
      options.onError?.();
      finish(false, 'failed');
    }
  });
}
