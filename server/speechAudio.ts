import { AzureSpeechError } from './config/azureSpeech.ts';

const MAX_AUDIO_BYTES = 8 * 1024 * 1024;

function invalid(code: string): never {
  throw new AzureSpeechError(code, 502);
}

/** A tag or magic string alone is not an audio file. Require a complete MP3 frame. */
export function validateMp3(data: Buffer, code = 'SPEECH_INVALID_AUDIO'): Buffer {
  if (!data.length || data.length > MAX_AUDIO_BYTES) invalid(code);
  let start = 0;
  if (data.subarray(0, 3).toString('ascii') === 'ID3') {
    if (data.length < 10 || ![2, 3, 4].includes(data[3])) invalid(code);
    const sizeBytes = [...data.subarray(6, 10)];
    if (sizeBytes.some(byte => byte & 128)) invalid(code);
    const size = sizeBytes.reduce((total, byte) => total * 128 + byte, 0);
    start = 10 + size + (data[3] === 4 && (data[5] & 16) ? 10 : 0);
  }
  for (let offset = start; offset + 4 <= data.length && offset < start + 4096; offset++) {
    if (data[offset] !== 255 || (data[offset + 1] & 224) !== 224) continue;
    const version = (data[offset + 1] >> 3) & 3;
    const layer = (data[offset + 1] >> 1) & 3;
    const bitrateIndex = data[offset + 2] >> 4;
    const sampleIndex = (data[offset + 2] >> 2) & 3;
    if (version === 1 || layer !== 1 || !bitrateIndex || bitrateIndex === 15 || sampleIndex === 3) continue;
    const rates = version === 3 ? [32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320] : [8, 16, 24, 32, 40, 48, 56, 64, 80, 96, 112, 128, 144, 160];
    const sampleRate = [44100, 48000, 32000][sampleIndex] / (version === 3 ? 1 : version === 2 ? 2 : 4);
    const length = Math.floor((version === 3 ? 144000 : 72000) * rates[bitrateIndex - 1] / sampleRate) + ((data[offset + 2] >> 1) & 1);
    if (length >= 24 && offset + length <= data.length) return data;
  }
  return invalid(code);
}

function validWave(data: Buffer): boolean {
  if (data.length < 44 || data.subarray(0, 4).toString('ascii') !== 'RIFF' || data.subarray(8, 12).toString('ascii') !== 'WAVE') return false;
  const end = data.readUInt32LE(4) + 8;
  if (end > data.length || end < 44) return false;
  let blockAlign = 0, samples = 0;
  for (let offset = 12; offset < end;) {
    if (offset + 8 > end) return false;
    const name = data.subarray(offset, offset + 4).toString('ascii');
    const size = data.readUInt32LE(offset + 4), begin = offset + 8;
    if (begin + size > end) return false;
    if (name === 'fmt ') {
      if (size < 16) return false;
      const format = data.readUInt16LE(begin), channels = data.readUInt16LE(begin + 2);
      const sampleRate = data.readUInt32LE(begin + 4), bits = data.readUInt16LE(begin + 14);
      if (format !== 1 || ![1, 2].includes(channels) || ![8, 16, 24, 32].includes(bits) || sampleRate < 8000 || sampleRate > 192000) return false;
      blockAlign = channels * bits / 8;
      if (data.readUInt16LE(begin + 12) !== blockAlign || data.readUInt32LE(begin + 8) !== sampleRate * blockAlign) return false;
    }
    if (name === 'data') samples += size;
    offset = begin + size + (size % 2);
  }
  return blockAlign > 0 && samples >= blockAlign && samples % blockAlign === 0;
}

/** Only explicit PCM may be wrapped; unknown binary or a truncated RIFF is rejected. */
export function normalizeWave(base64: string, mimeType?: string, code = 'SPEECH_INVALID_AUDIO'): string {
  if (typeof base64 !== 'string' || base64.length > Math.ceil(MAX_AUDIO_BYTES / 3) * 4 || !/^[A-Za-z0-9+/]+={0,2}$/.test(base64)) invalid(code);
  const raw = Buffer.from(base64, 'base64');
  if (!raw.length || raw.length > MAX_AUDIO_BYTES || raw.toString('base64').replace(/=+$/, '') !== base64.replace(/=+$/, '')) invalid(code);
  const mime = mimeType?.split(';')[0].trim().toLowerCase();
  if (validWave(raw)) {
    if (mime && !['audio/wav', 'audio/x-wav', 'audio/wave'].includes(mime)) invalid(code);
    return raw.toString('base64');
  }
  if (raw.subarray(0, 4).toString('ascii') === 'RIFF' || !['audio/pcm', 'audio/l16'].includes(mime || '')) invalid(code);
  const sampleRate = Number(mimeType?.match(/(?:^|;)\s*rate=(\d+)/i)?.[1] || 24000);
  const channels = Number(mimeType?.match(/(?:^|;)\s*channels=(\d+)/i)?.[1] || 1);
  if (sampleRate < 8000 || sampleRate > 192000 || ![1, 2].includes(channels) || raw.length % (channels * 2)) invalid(code);
  const header = Buffer.alloc(44), blockAlign = channels * 2;
  header.write('RIFF'); header.writeUInt32LE(36 + raw.length, 4); header.write('WAVE', 8); header.write('fmt ', 12);
  header.writeUInt32LE(16, 16); header.writeUInt16LE(1, 20); header.writeUInt16LE(channels, 22);
  header.writeUInt32LE(sampleRate, 24); header.writeUInt32LE(sampleRate * blockAlign, 28);
  header.writeUInt16LE(blockAlign, 32); header.writeUInt16LE(16, 34); header.write('data', 36); header.writeUInt32LE(raw.length, 40);
  return Buffer.concat([header, raw]).toString('base64');
}
