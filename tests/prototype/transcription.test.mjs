import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { runNasihTranscribe } from '../../server/nasih.ts';
import { encodeMonoWav } from '../../src/utils/transcriptionAudio.ts';
import {
  TRANSCRIPTION_CLIENT_TIMEOUT_MS,
  TRANSCRIPTION_SERVER_DEADLINE_MS,
  TRANSCRIPTION_ATTEMPT_CAP_MS,
} from '../../shared/transcriptionPolicy.ts';

const savedFetch = globalThis.fetch;
const savedKeys = [process.env.KHABEER_API_KEY, process.env.GEMINI_API_KEY];
let replies = [];
let calls = [];
const audioBase64 = Buffer.from('controlled-audio-fixture').toString('base64');
const json = (value, status = 200) => new Response(JSON.stringify(value), {
  status, headers: {'Content-Type': 'application/json'},
});

before(() => {
  process.env.KHABEER_API_KEY = 'test-transcription-no-network';
  delete process.env.GEMINI_API_KEY;
  globalThis.fetch = async (input, init) => {
    const url = String(input instanceof Request ? input.url : input);
    if (url.endsWith('/v1beta/models')) {
      return json({models: ['gemini-2.5-pro', 'gemini-3.8-flash'].map(id => ({
        name: `models/${id}`, supportedGenerationMethods: ['generateContent'],
      }))});
    }
    assert.match(url, /\/v1beta\/models\/gemini-(2\.5-pro|3\.8-flash):generateContent$/);
    const body = JSON.parse(init.body);
    calls.push({url, body});
    assert.ok(replies.length, 'Unexpected automatic provider retry');
    const next = replies.shift();
    if (next.status) return json({error: {code: next.status, status: 'UNAVAILABLE', message: 'Controlled provider failure'}}, next.status);
    return json({candidates: [{content: {role: 'model', parts: [{text: next.text}]}, finishReason: 'STOP'}]});
  };
});

after(() => {
  globalThis.fetch = savedFetch;
  for (const [index, name] of ['KHABEER_API_KEY', 'GEMINI_API_KEY'].entries()) {
    if (savedKeys[index] === undefined) delete process.env[name];
    else process.env[name] = savedKeys[index];
  }
});

test('transcription returns provider text with bounded generation and room for the full server deadline', async () => {
  calls = [];
  replies = [{text: 'محتاج خدمة قريبة مني'}];
  const result = await runNasihTranscribe(audioBase64, 'audio/webm');
  assert.equal(result.transcript, 'محتاج خدمة قريبة مني');
  assert.equal(result.detectedLang, 'ar');
  assert.equal(result.providerUsed, 'khabeer');
  assert.equal(calls.length, 1);
  assert.equal(calls[0].body.contents[0].parts[0].inlineData.mimeType, 'audio/webm');
  assert.equal(calls[0].body.contents[0].parts[0].inlineData.data, audioBase64);
  const config = calls[0].body.generationConfig;
  assert.ok(config.maxOutputTokens <= 2048);
  assert.equal(config.thinkingConfig.thinkingLevel, 'MINIMAL');
  assert.ok(TRANSCRIPTION_ATTEMPT_CAP_MS <= TRANSCRIPTION_SERVER_DEADLINE_MS);
  assert.ok(TRANSCRIPTION_CLIENT_TIMEOUT_MS >= TRANSCRIPTION_SERVER_DEADLINE_MS + 4000);
});

test('a busy primary model falls back once, with no hidden SDK retry loop', async () => {
  calls = [];
  replies = [{status: 503}, {text: 'I need a repair service.'}];
  const result = await runNasihTranscribe(audioBase64, 'audio/wav');
  assert.equal(result.modelUsed, 'gemini-2.5-pro');
  assert.equal(result.transcript, 'I need a repair service.');
  assert.equal(calls.length, 2);
  assert.notEqual(calls[0].url, calls[1].url);
});

test('provider failure is reported after bounded attempts instead of fabricating a transcript', async () => {
  calls = [];
  replies = [{status: 503}, {status: 503}];
  await assert.rejects(runNasihTranscribe(audioBase64, 'audio/wav'));
  assert.equal(calls.length, 2);
});

test('silent input never produces invented words', async () => {
  calls = [];
  replies = [{text: ''}];
  const result = await runNasihTranscribe(audioBase64, 'audio/wav');
  assert.equal(result.transcript, '');
  assert.equal(calls.length, 1);
});

test('normalized audio is a valid mono 16 kHz PCM WAV with bounded samples', async () => {
  const samples = new Float32Array([-2, -1, 0, 0.5, 1, 2]);
  const wav = encodeMonoWav(samples);
  assert.equal(wav.type, 'audio/wav');
  const bytes = Buffer.from(await wav.arrayBuffer());
  assert.equal(bytes.toString('ascii', 0, 4), 'RIFF');
  assert.equal(bytes.toString('ascii', 8, 12), 'WAVE');
  assert.equal(bytes.readUInt32LE(4) + 8, bytes.length);
  assert.equal(bytes.readUInt16LE(20), 1);
  assert.equal(bytes.readUInt16LE(22), 1);
  assert.equal(bytes.readUInt32LE(24), 16000);
  assert.equal(bytes.readUInt16LE(34), 16);
  assert.equal(bytes.readUInt32LE(40), samples.length * 2);
  assert.equal(bytes.readInt16LE(44), -32768);
  assert.equal(bytes.readInt16LE(54), 32767);
  assert.deepEqual(Array.from(samples), [-2, -1, 0, 0.5, 1, 2]);
});
