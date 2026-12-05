import dotenv from 'dotenv';
import path from 'node:path';

// Optional server-only file. Hosting environment variables take precedence.
dotenv.config({ path: path.resolve('.env.azure-speech'), quiet: true });

export interface AzureSpeechConfig {
  key: string;
  region: string;
  voice: 'ar-EG-ShakirNeural' | 'ar-EG-SalmaNeural' | 'en-US-GuyNeural' | 'en-US-JennyNeural';
  timeoutMs: number;
}

export class AzureSpeechError extends Error {
  status: number;
  code: string;
  retryAfterSec?: number;

  constructor(code: string, status: number, retryAfterSec?: number) {
    super(code);
    this.name = 'Error';
    this.status = status;
    this.code = code;
    this.retryAfterSec = retryAfterSec;
  }
}

export function hasAzureSpeechSettings(env: NodeJS.ProcessEnv = process.env): boolean {
  return Boolean(env.AZURE_SPEECH_KEY || env.AZURE_SPEECH_REGION || env.AZURE_SPEECH_VOICE);
}

export function isAzureSpeechConfigured(): boolean {
  try { getAzureSpeechConfig(); return true; } catch { return false; }
}

export function getAzureSpeechConfig(env: NodeJS.ProcessEnv = process.env): AzureSpeechConfig {
  const key = env.AZURE_SPEECH_KEY?.trim();
  const region = env.AZURE_SPEECH_REGION?.trim().toLowerCase();
  const voice = env.AZURE_SPEECH_VOICE?.trim() || 'ar-EG-ShakirNeural';
  const timeoutMs = Number(env.AZURE_SPEECH_TIMEOUT_MS || 12_000);
  if (!key || !region) throw new AzureSpeechError('AZURE_SPEECH_NOT_CONFIGURED', 503);
  if (!/^[a-z][a-z0-9-]{1,49}$/.test(region) || /[\r\n]/.test(key)) {
    throw new AzureSpeechError('AZURE_SPEECH_INVALID_CONFIG', 503);
  }
  if (!['ar-EG-ShakirNeural', 'ar-EG-SalmaNeural', 'en-US-GuyNeural', 'en-US-JennyNeural'].includes(voice)) {
    throw new AzureSpeechError('AZURE_SPEECH_INVALID_VOICE', 503);
  }
  if (!Number.isInteger(timeoutMs) || timeoutMs < 100 || timeoutMs > 20_000) {
    throw new AzureSpeechError('AZURE_SPEECH_INVALID_CONFIG', 503);
  }
  return { key, region, voice: voice as AzureSpeechConfig['voice'], timeoutMs };
}
