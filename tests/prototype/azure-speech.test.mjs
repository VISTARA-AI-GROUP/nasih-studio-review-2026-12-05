import assert from 'node:assert/strict';
import { test } from 'node:test';
import { spawn } from 'node:child_process';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import net from 'node:net';
import path from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { readFileSync } from 'node:fs';
import { textToEgyptianMp3, buildEgyptianSpeechSsml } from '../../server/azureSpeech.ts';
import { getAzureSpeechConfig } from '../../server/config/azureSpeech.ts';
import { runNasihSpeech } from '../../server/nasihSpeech.ts';

const config = { key: 'unit-test-key', region: 'westeurope', voice: 'ar-EG-ShakirNeural', timeoutMs: 100 };
const mp3 = readFileSync(new URL('./fixtures/speech.mp3', import.meta.url));
const audioResponse = () => new Response(mp3, { headers: { 'content-type': 'audio/mpeg' } });

test('configuration requires the matching region and only Egyptian voices', () => {
  assert.throws(() => getAzureSpeechConfig({}), { code: 'AZURE_SPEECH_NOT_CONFIGURED', status: 503 });
  for (const region of ['https://example.com', '../eastus', 'eastus.example.com']) {
    assert.throws(() => getAzureSpeechConfig({ AZURE_SPEECH_KEY: 'test', AZURE_SPEECH_REGION: region }), { code: 'AZURE_SPEECH_INVALID_CONFIG' });
  }
  assert.throws(() => getAzureSpeechConfig({ AZURE_SPEECH_KEY: 'test', AZURE_SPEECH_REGION: 'eastus', AZURE_SPEECH_VOICE: 'not-a-voice' }), { code: 'AZURE_SPEECH_INVALID_VOICE' });
  assert.equal(getAzureSpeechConfig({ AZURE_SPEECH_KEY: 'test', AZURE_SPEECH_REGION: 'WESTEUROPE' }).voice, 'ar-EG-ShakirNeural');
});

test('plain text is XML escaped and cannot add SSML audio or voices', () => {
  const xml = buildEgyptianSpeechSsml('أهلاً & <audio src="https://example.com"/>\u0001', config.voice);
  assert.ok(xml.includes('xml:lang="ar-EG"'));
  assert.ok(xml.includes('&amp; &lt;audio src=&quot;https://example.com&quot;/&gt;'));
  assert.equal(xml.includes('<audio'), false);
  assert.equal(xml.includes('\u0001'), false);
});

test('empty and oversized input is rejected without a provider call', async () => {
  let calls = 0;
  for (const text of ['', ' ', null, 'ا'.repeat(4001)]) {
    await assert.rejects(textToEgyptianMp3(text, { config, fetchImpl: async () => { calls++; return audioResponse(); } }), { status: 400 });
  }
  assert.equal(calls, 0);
});

test('Egyptian request uses the fixed Microsoft endpoint, correct MP3 format and returns unchanged bytes', async () => {
  let calls = 0;
  const result = await textToEgyptianMp3('أهلاً بيك، أنا ناصح.', { config, fetchImpl: async (url, options) => {
    calls++;
    assert.equal(url, 'https://westeurope.tts.speech.microsoft.com/cognitiveservices/v1');
    assert.equal(options.headers['Ocp-Apim-Subscription-Key'], config.key);
    assert.equal(options.headers['X-Microsoft-OutputFormat'], 'audio-24khz-48kbitrate-mono-mp3');
    assert.equal(options.redirect, 'error');
    assert.ok(options.body.includes('<voice name="ar-EG-ShakirNeural">'));
    return audioResponse();
  } });
  assert.deepEqual(result, mp3);
  assert.equal(calls, 1);
});

test('provider authentication, quota and server failures are bounded and redact provider bodies', async () => {
  for (const [upstream, status, code] of [[401,503,'AZURE_SPEECH_AUTH_FAILED'],[403,503,'AZURE_SPEECH_AUTH_FAILED'],[429,429,'AZURE_SPEECH_RATE_LIMITED'],[500,502,'AZURE_SPEECH_PROVIDER_FAILED']]) {
    let calls = 0;
    await assert.rejects(textToEgyptianMp3('أهلاً', { config, fetchImpl: async () => {
      calls++; return new Response('secret provider error body', { status: upstream, headers: { 'retry-after': '25' } });
    } }), error => {
      assert.equal(error.status, status); assert.equal(error.code, code);
      assert.equal(error.message.includes('secret'), false);
      if (status === 429) assert.equal(error.retryAfterSec, 25);
      return true;
    });
    assert.equal(calls, 1, 'Must not automatically repeat a billable synthesis request');
  }
});

test('request timeout is aborted without an automatic retry', async () => {
  let calls = 0;
  await assert.rejects(textToEgyptianMp3('أهلاً', { config, fetchImpl: async (_url, options) => {
    calls++; await delay(500, null, { signal: options.signal }); return audioResponse();
  } }), { code: 'AZURE_SPEECH_TIMEOUT', status: 504 });
  assert.equal(calls, 1);
});

test('a disconnected caller aborts synthesis', async () => {
  const controller = new AbortController();
  const result = textToEgyptianMp3('أهلاً', { config, signal: controller.signal, fetchImpl: async (_url, options) => {
    await delay(500, null, { signal: options.signal }); return audioResponse();
  } });
  controller.abort();
  await assert.rejects(result, { code: 'AZURE_SPEECH_TIMEOUT' });
});

test('invalid MIME, empty output, HTML and oversized audio are not reported as MP3 success', async () => {
  const responses = [
    new Response('<html>bad</html>', { headers: { 'content-type': 'text/html' } }),
    new Response('', { headers: { 'content-type': 'audio/mpeg' } }),
    new Response('invalid bytes', { headers: { 'content-type': 'audio/mpeg' } }),
    new Response(Buffer.alloc(5 * 1024 * 1024 + 1), { headers: { 'content-type': 'audio/mpeg' } }),
  ];
  for (const response of responses) {
    await assert.rejects(textToEgyptianMp3('أهلاً', { config, fetchImpl: async () => response }), { code: 'AZURE_SPEECH_INVALID_AUDIO', status: 502 });
  }
});

test('configured Nasih Arabic speech selects Azure directly and returns MP3 metadata', async () => {
  const original = globalThis.fetch;
  const saved = { ...process.env };
  Object.assign(process.env, { AZURE_SPEECH_KEY: 'unit-test-key', AZURE_SPEECH_REGION: 'westeurope' });
  delete process.env.AZURE_SPEECH_VOICE;
  let calls = 0;
  globalThis.fetch = async url => { calls++; assert.match(String(url), /westeurope\.tts\.speech\.microsoft\.com/); return audioResponse(); };
  try {
    const result = await runNasihSpeech('أهلاً بيك في ناصح', 'ar');
    assert.equal(result.mimeType, 'audio/mpeg');
    assert.equal(result.provider, 'azure');
    assert.equal(result.voice, 'ar-EG-ShakirNeural');
    assert.deepEqual(Buffer.from(result.audioBase64, 'base64'), mp3);
    assert.equal(calls, 1);
  } finally {
    globalThis.fetch = original;
    for (const key of ['AZURE_SPEECH_KEY','AZURE_SPEECH_REGION','AZURE_SPEECH_VOICE']) {
      if (saved[key] === undefined) delete process.env[key]; else process.env[key] = saved[key];
    }
  }
});

test('HTTP JSON and file endpoints preserve MP3 format, reject bad input, and keep keys private', async () => {
  const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
  const temporary = await mkdtemp(path.join(tmpdir(), 'nasih-azure-test-'));
  const socket = net.createServer();
  await new Promise(resolve => socket.listen(0, '127.0.0.1', resolve));
  const port = socket.address().port;
  await new Promise(resolve => socket.close(resolve));
  const env = { ...process.env, NODE_ENV: 'production', PORT: String(port), HAGATI_DATA_DIR: temporary, AZURE_SPEECH_KEY: 'http-test-key', AZURE_SPEECH_REGION: 'westeurope', AZURE_SPEECH_VOICE: 'ar-EG-ShakirNeural', ENGINE_SIMULATE_AI_FAILURE: '1' };
  for (const name of ['KHABEER_API_KEY','GEMINI_API_KEY','GOOGLE_MAPS_SERVER_API_KEY','VITE_GOOGLE_MAPS_API_KEY','SESSION_HMAC_SECRET','SYSTEM_OPERATOR_TOKEN']) delete env[name];
  const child = spawn(process.execPath, ['--import','./tests/prototype/azure-speech-fetch-fixture.mjs','server.ts'], { cwd: root, env, stdio: 'ignore' });
  const exited = new Promise(resolve => child.once('exit', resolve));
  const base = `http://127.0.0.1:${port}`;
  try {
    let ready = false;
    for (let i = 0; i < 150; i++) {
      if (child.exitCode !== null) throw new Error('Test server exited');
      try { ready = (await fetch(base + '/api/ready')).ok; } catch { /* startup */ }
      if (ready) break;
      await delay(100);
    }
    assert.equal(ready, true, 'Test server did not become ready');
    const azureHealth = await fetch(base + '/api/health').then(r => r.json());
    assert.equal(azureHealth.ttsConfigured, true, 'key and matching region enable the selected Azure adapter');
    const readiness = await fetch(base + '/api/nasih/provider-status').then(r => r.json());
    assert.equal(readiness.activeRouting.tts.configured, true);
    assert.equal(JSON.stringify(readiness).includes('http-test-key'), false);
    const request = endpoint => fetch(base + endpoint, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ text: 'أهلاً بيك، أنا ناصح.', lang: 'ar' }) });
    const file = await request('/api/nasih/tts.mp3');
    assert.equal(file.status, 200);
    assert.equal(file.headers.get('content-type'), 'audio/mpeg');
    assert.match(file.headers.get('content-disposition'), /nasih\.mp3/);
    assert.equal(file.headers.get('cache-control'), 'no-store');
    assert.deepEqual(Buffer.from(await file.arrayBuffer()), mp3);
    const json = await request('/api/nasih/tts');
    assert.equal(json.status, 200);
    const result = await json.json();
    assert.equal(result.mimeType, 'audio/mpeg');
    assert.equal(result.provider, 'azure');
    assert.equal(JSON.stringify(result).includes('http-test-key'), false);
    const bad = await fetch(base + '/api/nasih/tts.mp3', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ text: '' }) });
    assert.equal(bad.status, 400);
  } finally {
    child.kill('SIGTERM'); await exited;
    await rm(temporary, { recursive: true, force: true });
  }
});


test('each long-text synthesis reads current server credentials and voice', async () => {
  const names=['AZURE_SPEECH_KEY','AZURE_SPEECH_REGION','AZURE_SPEECH_VOICE'];
  const saved=Object.fromEntries(names.map(name=>[name,process.env[name]]));const original=global.fetch;
  const longText='كلام عربي كامل. '.repeat(130)+'نهاية النص الطويل';
  try {
    for (const [region,key,voice] of [['westeurope','first-fixture-key','ar-EG-ShakirNeural'],['eastus','second-fixture-key','ar-EG-SalmaNeural']]) {
      Object.assign(process.env,{AZURE_SPEECH_KEY:key,AZURE_SPEECH_REGION:region,AZURE_SPEECH_VOICE:voice});
      global.fetch=async(url,options)=>{
        assert.equal(url,`https://${region}.tts.speech.microsoft.com/cognitiveservices/v1`);
        assert.equal(options.headers['Ocp-Apim-Subscription-Key'],key);
        assert.ok(options.body.includes(`<voice name="${voice}">`));assert.ok(options.body.includes('نهاية النص الطويل'));
        return audioResponse();
      };
      assert.deepEqual(await textToEgyptianMp3(longText),mp3);
    }
  } finally {global.fetch=original;for(const name of names){if(saved[name]===undefined)delete process.env[name];else process.env[name]=saved[name];}}
});
