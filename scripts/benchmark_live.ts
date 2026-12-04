import fs from 'fs';
import path from 'path';
import { execFileSync } from 'child_process';

interface TextBenchmarkResult {
  id: number;
  label: string;
  prompt: string;
  lang: string;
  ok: boolean;
  httpStatus: number;
  provider?: string;
  model?: string;
  modelDiscoveryMs?: number;
  firstVisibleMs?: number;
  firstTokenMs?: number;
  firstChunkClientMs?: number;
  responseGenerationMs?: number;
  fallbackAttempts?: number;
  totalMs: number;
  words?: number;
  apiCallsCount?: number;
  sample?: string;
  error?: string;
}

interface AudioBenchmarkResult {
  id: number;
  description: string;
  durationSec: number;
  recognitionLang: string;
  ok: boolean;
  httpStatus: number;
  provider?: string;
  model?: string;
  modelDiscoveryMs?: number;
  transcribeMs: number;
  fallbackAttempts?: number;
  totalMs: number;
  uploadOverheadMs: number;
  transcript?: string;
  error?: string;
}

function synthesizeFliteWav(text: string, outPath: string): Buffer {
  execFileSync(
    'ffmpeg',
    ['-y', '-f', 'lavfi', '-i', `flite=text='${text.replace(/'/g, '')}':voice=slt`, '-ar', '16000', '-ac', '1', outPath],
    { stdio: 'ignore' }
  );
  return fs.readFileSync(outPath);
}

function makeSilentWavBuffer(durationSec: number): Buffer {
  const sampleRate = 16000;
  const numSamples = Math.floor(sampleRate * durationSec);
  const dataByteLength = numSamples * 2;
  const buffer = Buffer.alloc(44 + dataByteLength);
  buffer.write('RIFF', 0, 'ascii');
  buffer.writeUInt32LE(36 + dataByteLength, 4);
  buffer.write('WAVE', 8, 'ascii');
  buffer.write('fmt ', 12, 'ascii');
  buffer.writeUInt32LE(16, 16);
  buffer.writeUInt16LE(1, 20);
  buffer.writeUInt16LE(1, 22);
  buffer.writeUInt32LE(sampleRate, 24);
  buffer.writeUInt32LE(sampleRate * 2, 28);
  buffer.writeUInt16LE(2, 32);
  buffer.writeUInt16LE(16, 34);
  buffer.write('data', 36, 'ascii');
  buffer.writeUInt32LE(dataByteLength, 40);
  return buffer;
}

async function runTextStreamTest(
  id: number,
  label: string,
  prompt: string,
  lang: 'ar' | 'en',
  authHeader?: string
): Promise<TextBenchmarkResult> {
  const t0 = Date.now();
  let firstVisibleMs: number | undefined;
  let firstChunkClientMs: number | undefined;
  let firstTokenMs: number | undefined;
  let modelDiscoveryMs: number | undefined;
  let responseGenerationMs: number | undefined;
  let fallbackAttempts: number | undefined;
  let fullReply = '';
  let streamedText = '';
  let provider: string | undefined;
  let model: string | undefined;
  let apiCallsCount: number | undefined;
  let sseError: string | undefined;

  const reqId = `bench_txt_${id}_${Date.now()}`;

  try {
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
      Accept: 'text/event-stream',
      'X-Nasih-Request-Id': reqId,
    };
    if (authHeader) headers.Authorization = authHeader;

    const res = await fetch('http://127.0.0.1:3000/api/nasih/chat/stream', {
      method: 'POST',
      headers,
      body: JSON.stringify({
        message: prompt,
        lang,
        requestId: reqId,
      }),
    });

    if (!res.ok) {
      const errText = await res.text();
      return {
        id,
        label,
        prompt,
        lang,
        ok: false,
        httpStatus: res.status,
        totalMs: Date.now() - t0,
        error: errText.slice(0, 180),
      };
    }

    const reader = res.body?.getReader();
    if (!reader) {
      throw new Error('No readable stream returned');
    }

    const decoder = new TextDecoder();
    let buffer = '';
    let currentEvent = 'message';

    while (true) {
      const { done, value } = await reader.read();
      if (done) break;

      buffer += decoder.decode(value, { stream: true });
      const lines = buffer.split('\n');
      buffer = lines.pop() || '';

      for (const rawLine of lines) {
        const line = rawLine.trim();
        if (!line) {
          currentEvent = 'message';
          continue;
        }
        if (line.startsWith(':')) continue;
        if (line.startsWith('event:')) {
          currentEvent = line.slice(6).trim();
          continue;
        }
        if (line.startsWith('data:')) {
          const jsonStr = line.slice(5).trim();
          try {
            const data = JSON.parse(jsonStr) as Record<string, any>;
            if (currentEvent === 'meta' && firstVisibleMs === undefined) {
              firstVisibleMs = Date.now() - t0;
            }
            if (currentEvent === 'delta') {
              const chunk = String(data.textChunk ?? data.delta ?? '');
              if (chunk) {
                if (firstChunkClientMs === undefined) {
                  firstChunkClientMs = Date.now() - t0;
                }
                streamedText += chunk;
              }
            }
            if (currentEvent === 'done') {
              if (typeof data.reply === 'string') fullReply = data.reply;
              if (typeof data.providerUsed === 'string') provider = data.providerUsed;
              if (typeof data.modelUsed === 'string') model = data.modelUsed;
              if (typeof data.timings?.modelDiscoveryMs === 'number') {
                modelDiscoveryMs = data.timings.modelDiscoveryMs;
              }
              if (typeof data.timings?.firstTokenMs === 'number') {
                firstTokenMs = data.timings.firstTokenMs;
              }
              if (typeof data.timings?.responseGenerationMs === 'number') {
                responseGenerationMs = data.timings.responseGenerationMs;
              }
              if (typeof data.timings?.fallbackAttempts === 'number') {
                fallbackAttempts = data.timings.fallbackAttempts;
              }
              if (typeof data.timings?.apiCallsCount === 'number') {
                apiCallsCount = data.timings.apiCallsCount;
              }
            }
            if (currentEvent === 'error') {
              sseError = String(data.error || data.code || 'SSE_ERROR');
            }
          } catch {
            // ignore partial/non-json
          }
        }
      }
    }

    const totalMs = Date.now() - t0;
    const finalText = (fullReply || streamedText).trim();
    const words = finalText.split(/\s+/).filter(Boolean).length;

    return {
      id,
      label,
      prompt,
      lang,
      ok: finalText.length > 0 && !sseError,
      httpStatus: res.status,
      provider,
      model,
      modelDiscoveryMs,
      firstVisibleMs,
      firstTokenMs,
      firstChunkClientMs: firstChunkClientMs ?? totalMs,
      responseGenerationMs,
      fallbackAttempts,
      totalMs,
      words,
      apiCallsCount,
      sample: finalText.slice(0, 100).replace(/\n/g, ' '),
      error: sseError,
    };
  } catch (err) {
    return {
      id,
      label,
      prompt,
      lang,
      ok: false,
      httpStatus: 0,
      totalMs: Date.now() - t0,
      error: err instanceof Error ? err.message : String(err),
    };
  }
}

async function runAudioTest(
  id: number,
  description: string,
  audioBuffer: Buffer,
  durationSec: number,
  recognitionLang: 'auto' | 'ar' | 'en',
  authHeader?: string
): Promise<AudioBenchmarkResult> {
  const t0 = Date.now();
  const reqId = `bench_aud_${id}_${Date.now()}`;

  try {
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
      'X-Nasih-Request-Id': reqId,
    };
    if (authHeader) headers.Authorization = authHeader;

    const res = await fetch('http://127.0.0.1:3000/api/nasih/transcribe', {
      method: 'POST',
      headers,
      body: JSON.stringify({
        audioBase64: audioBuffer.toString('base64'),
        mimeType: 'audio/wav',
        lang: recognitionLang === 'en' ? 'en' : 'ar',
        recognitionLang,
        requestId: reqId,
      }),
    });

    const totalMs = Date.now() - t0;
    const data = (await res.json()) as {
      transcript?: string;
      providerUsed?: string;
      modelUsed?: string;
      transcribeMs?: number;
      modelDiscoveryMs?: number;
      attemptsCount?: number;
      timings?: {
        transcribeMs?: number;
        modelDiscoveryMs?: number;
        fallbackAttempts?: number;
      };
      error?: string;
      code?: string;
    };

    const serverTranscribeMs = data?.timings?.transcribeMs ?? data?.transcribeMs ?? totalMs;
    const uploadOverheadMs = Math.max(0, totalMs - serverTranscribeMs);

    if (!res.ok) {
      return {
        id,
        description,
        durationSec,
        recognitionLang,
        ok: false,
        httpStatus: res.status,
        transcribeMs: serverTranscribeMs,
        totalMs,
        uploadOverheadMs,
        error: data.error || `HTTP ${res.status}`,
      };
    }

    return {
      id,
      description,
      durationSec,
      recognitionLang,
      ok: true,
      httpStatus: res.status,
      provider: data.providerUsed,
      model: data.modelUsed,
      modelDiscoveryMs: data.timings?.modelDiscoveryMs ?? data.modelDiscoveryMs,
      transcribeMs: serverTranscribeMs,
      fallbackAttempts: data.timings?.fallbackAttempts,
      totalMs,
      uploadOverheadMs,
      transcript: data.transcript ?? '',
    };
  } catch (err) {
    const totalMs = Date.now() - t0;
    return {
      id,
      description,
      durationSec,
      recognitionLang,
      ok: false,
      httpStatus: 0,
      transcribeMs: totalMs,
      totalMs,
      uploadOverheadMs: 0,
      error: err instanceof Error ? err.message : String(err),
    };
  }
}

async function getDemoPhoneAuthHeader(): Promise<string | undefined> {
  try {
    const res = await fetch('http://127.0.0.1:3000/api/demo/switch-state', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Requested-With': 'HagatiClient',
      },
      body: JSON.stringify({ accessState: 'phone', role: 'individual' }),
    });
    if (!res.ok) return undefined;
    const data = (await res.json()) as { token?: string };
    return data.token ? `Bearer ${data.token}` : undefined;
  } catch {
    return undefined;
  }
}

async function main() {
  const partArg = process.argv.find((a) => a.startsWith('--part='))?.split('=')[1];
  const runText = !partArg || partArg === 'text' || partArg === 'all';
  const runAudio = !partArg || partArg === 'audio' || partArg === 'all';

  console.log('=== STARTING NASIH LIVE BENCHMARK SUITE ===\n');
  const authHeader = await getDemoPhoneAuthHeader();
  console.log(`Session scope: ${authHeader ? 'Demo Phone Session (20 req-units/min budget)' : 'Guest fallback'}\n`);

  const textResults: TextBenchmarkResult[] = [];
  if (runText) {
    // Part 1: Five Live Synthetic Egyptian Arabic Text Tests
    console.log('--- PART 1: 5 LIVE SYNTHETIC EGYPTIAN ARABIC TEXT TESTS ---');
    const textPrompts: Array<{ prompt: string; lang: 'ar' | 'en'; label: string }> = [
      {
        label: 'Casual Egyptian Greeting',
        prompt: 'ازيك يا ناصح، عامل ايه النهاردة؟',
        lang: 'ar',
      },
      {
        label: 'Egyptian Local Service (Carpenter in Dokki)',
        prompt: 'أنا محتاج نجار شاطر في الدقي لتصليح باب خشب، تدلني ازاي؟',
        lang: 'ar',
      },
      {
        label: 'Egyptian Valuation / Barter Inquiry',
        prompt: 'عندي عجلة سرعات كويسة وعايز أبدلها بتابلت مستعمل، ينفع؟',
        lang: 'ar',
      },
      {
        label: 'Platform Explanation in Egyptian',
        prompt: 'فهمني بسرعة فكرة حاجاتي ومحتاجاتي بتشتغل ازاي؟',
        lang: 'ar',
      },
      {
        label: 'Cairo Skill-for-Tutoring Barter in Egyptian',
        prompt: 'أهلاً يا ناصح، عندي خبرة في التصميم الجرافيكي وعايز أبدلها بدروس إنجليزي في القاهرة.',
        lang: 'ar',
      },
    ];

    for (let i = 0; i < textPrompts.length; i++) {
      const t = textPrompts[i];
      console.log(`[Text ${i + 1}/5] Sending (${t.label}): "${t.prompt}"...`);
      const result = await runTextStreamTest(i + 1, t.label, t.prompt, t.lang, authHeader);
      textResults.push(result);
      console.log(
        `  -> ok=${result.ok}, http=${result.httpStatus}, model=${result.model}, discovery=${result.modelDiscoveryMs}ms, firstToken=${result.firstTokenMs}ms, firstChunkClient=${result.firstChunkClientMs}ms, total=${result.totalMs}ms, fallbacks=${result.fallbackAttempts}, apiCalls=${result.apiCallsCount}, words=${result.words}`
      );
      console.log(`  -> Sample: "${result.sample || result.error}"\n`);
      if (i + 1 < textPrompts.length) {
        await new Promise((r) => setTimeout(r, 1000));
      }
    }
  }

  const audioResults: AudioBenchmarkResult[] = [];
  if (runAudio) {
    // Part 2: Five Short Audio Tests
    console.log('--- PART 2: 5 SHORT AUDIO TESTS ---');
    const fixtureWavPath = path.resolve(process.cwd(), 'tests/prototype/fixtures/voice.wav');
    const fixtureBuf = fs.readFileSync(fixtureWavPath);

    const audioTests: Array<{
      description: string;
      getBuffer: () => Buffer;
      durationSec: number;
      recognitionLang: 'auto' | 'ar' | 'en';
    }> = [
      {
        description: 'Fixture synthetic speech (2.7s)',
        getBuffer: () => fixtureBuf,
        durationSec: 2.7,
        recognitionLang: 'auto',
      },
      {
        description: 'Synthesized short request 1 (2.0s)',
        getBuffer: () => synthesizeFliteWav('I need a plumber in Maadi today', '/tmp/bench_aud_2.wav'),
        durationSec: 2.0,
        recognitionLang: 'en',
      },
      {
        description: 'Synthesized short request 2 (2.2s)',
        getBuffer: () => synthesizeFliteWav('Can I swap my bicycle for a tablet', '/tmp/bench_aud_3.wav'),
        durationSec: 2.2,
        recognitionLang: 'auto',
      },
      {
        description: 'Synthesized short request 3 (1.8s)',
        getBuffer: () => synthesizeFliteWav('Hello Nasih how are you', '/tmp/bench_aud_4.wav'),
        durationSec: 1.8,
        recognitionLang: 'en',
      },
      {
        description: 'Short silence clip (1.2s, ar mode)',
        getBuffer: () => makeSilentWavBuffer(1.2),
        durationSec: 1.2,
        recognitionLang: 'ar',
      },
    ];

    for (let i = 0; i < audioTests.length; i++) {
      const a = audioTests[i];
      console.log(`[Audio ${i + 1}/5] Testing: ${a.description} (${a.durationSec}s, lang=${a.recognitionLang})...`);
      const buf = a.getBuffer();
      const result = await runAudioTest(i + 1, a.description, buf, a.durationSec, a.recognitionLang, authHeader);
      audioResults.push(result);
      console.log(
        `  -> ok=${result.ok}, http=${result.httpStatus}, model=${result.model}, discovery=${result.modelDiscoveryMs}ms, transcribeMs=${result.transcribeMs}ms, uploadMs=${result.uploadOverheadMs}ms, total=${result.totalMs}ms, fallbacks=${result.fallbackAttempts}`
      );
      console.log(`  -> Transcript: "${result.transcript || result.error || '(silent/empty)'}"\n`);
      if (i + 1 < audioTests.length) {
        await new Promise((r) => setTimeout(r, 1000));
      }
    }
  }

  console.log('=== BENCHMARK SUMMARY REPORT ===\n');
  if (textResults.length > 0) {
    console.log('--- TEXT BENCHMARKS ---');
    console.table(
      textResults.map((r) => ({
        ID: r.id,
        Label: r.label.slice(0, 26),
        Model: r.model,
        Status: r.ok ? 'PASS' : 'FAIL',
        DiscoveryMs: r.modelDiscoveryMs ?? '-',
        FirstTokenMs: r.firstChunkClientMs ?? '-',
        TotalMs: r.totalMs,
        Fallbacks: r.fallbackAttempts ?? '-',
        Words: r.words ?? '-',
      }))
    );
    const textSuccessRate = (textResults.filter((r) => r.ok).length / textResults.length) * 100;
    console.log(`\nText Success Rate: ${textSuccessRate}% (${textResults.filter((r) => r.ok).length}/${textResults.length})`);
  }

  if (audioResults.length > 0) {
    console.log('\n--- AUDIO BENCHMARKS ---');
    console.table(
      audioResults.map((r) => ({
        ID: r.id,
        Duration: `${r.durationSec}s`,
        Lang: r.recognitionLang,
        Model: r.model,
        Status: r.ok ? 'PASS' : 'FAIL',
        DiscoveryMs: r.modelDiscoveryMs ?? '-',
        TranscribeMs: r.transcribeMs,
        UploadMs: r.uploadOverheadMs,
        Transcript: (r.transcript || r.error || '(empty)').slice(0, 36),
      }))
    );
    const audioSuccessRate = (audioResults.filter((r) => r.ok).length / audioResults.length) * 100;
    console.log(`Audio Success Rate: ${audioSuccessRate}% (${audioResults.filter((r) => r.ok).length}/${audioResults.length})`);
  }
}

main().catch(console.error);
