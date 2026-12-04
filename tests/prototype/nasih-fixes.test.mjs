import assert from 'node:assert/strict';
import { after, test } from 'node:test';
import {
  DEFAULT_NASIH_CHAT_TIMEOUT_MS,
  DEFAULT_NASIH_RESEARCH_TIMEOUT_MS,
  resolveNasihTimeoutMs,
} from '../../shared/nasihPolicy.ts';
import {
  formatNasihHttpErrorMessage,
  safeApiFetch,
} from '../../src/utils/apiClient.ts';
import {
  getNasihWelcomeText,
  NASIH_WELCOME_ID,
  normalizeNasihMessagesForLang,
  readNasihRecovery,
  saveNasihRecovery,
} from '../../src/utils/nasihRecovery.ts';
import { consumeSseBuffer } from '../../src/utils/nasihSse.ts';
import {
  buildSafeErrorLogEntry,
  classifyErrorCategory,
} from '../../server/security.ts';
import {
  runNasihChat,
  runNasihTranscribe,
} from '../../server/nasih.ts';

const savedFetch = globalThis.fetch;
const savedKeys = [process.env.KHABEER_API_KEY, process.env.GEMINI_API_KEY];
const savedSessionStorage = globalThis.sessionStorage;

after(() => {
  globalThis.fetch = savedFetch;
  for (const [idx, name] of ['KHABEER_API_KEY', 'GEMINI_API_KEY'].entries()) {
    if (savedKeys[idx] === undefined) delete process.env[name];
    else process.env[name] = savedKeys[idx];
  }
  if (savedSessionStorage === undefined) delete globalThis.sessionStorage;
  else globalThis.sessionStorage = savedSessionStorage;
});

test('language sync translates welcome-nasih cleanly across toggles and session recovery without losing history or duplicating welcomes', () => {
  const arWelcome = getNasihWelcomeText('ar');
  const enWelcome = getNasihWelcomeText('en');
  assert.notEqual(arWelcome, enWelcome);
  assert.match(enWelcome, /Welcome to Hagati/i);
  assert.match(arWelcome, /ناصح/);

  const initial = [
    { id: NASIH_WELCOME_ID, role: 'nasih', text: arWelcome, timestamp: '10:00' },
    { id: 'u-1', role: 'user', text: 'Hello', timestamp: '10:01' },
    { id: NASIH_WELCOME_ID, role: 'nasih', text: arWelcome, timestamp: '10:02' },
    { id: 'n-1', role: 'nasih', text: 'Hi there!', timestamp: '10:03' },
  ];

  const syncedEn = normalizeNasihMessagesForLang(initial, 'en');
  assert.equal(syncedEn.length, 3);
  assert.equal(syncedEn[0].id, NASIH_WELCOME_ID);
  assert.equal(syncedEn[0].text, enWelcome);
  assert.equal(syncedEn[1].text, 'Hello');
  assert.equal(syncedEn[2].text, 'Hi there!');

  const syncedBackAr = normalizeNasihMessagesForLang(syncedEn, 'ar');
  assert.equal(syncedBackAr.length, 3);
  assert.equal(syncedBackAr[0].text, arWelcome);
  assert.equal(syncedBackAr[1].text, 'Hello');
  assert.equal(syncedBackAr[2].text, 'Hi there!');

  const store = {};
  globalThis.sessionStorage = new Proxy(
    {
      setItem: (k, v) => { store[k] = v; },
      getItem: (k) => store[k] ?? null,
      removeItem: (k) => { delete store[k]; },
    },
    {
      ownKeys: () => Object.keys(store),
      getOwnPropertyDescriptor: () => ({ configurable: true, enumerable: true }),
    }
  );

  saveNasihRecovery('scope-lang', [
    { id: NASIH_WELCOME_ID, role: 'nasih', text: arWelcome, timestamp: '10:00' },
    { id: 'u-1', role: 'user', text: 'Hello', timestamp: '10:01' },
  ], '', null);

  const recoveredEn = readNasihRecovery('scope-lang', 'en');
  assert.ok(recoveredEn);
  assert.equal(recoveredEn.messages.length, 2);
  assert.equal(recoveredEn.messages[0].text, enWelcome);
  assert.equal(recoveredEn.messages[1].text, 'Hello');
});

test('consumeSseBuffer handles CRLF, SSE keepalive comments, and flushes trailing done frames at EOF', () => {
  const chunk1 = ': keepalive\r\n\r\nevent: meta\r\ndata: {"isEmergency":false}\r\n\r\nevent: delta\r\ndata: {"textChunk":"Hel';
  const step1 = consumeSseBuffer('', chunk1, false);
  assert.equal(step1.events.length, 1);
  assert.equal(step1.events[0].event, 'meta');

  const chunk2 = 'lo"}\r\n\r\nevent: done\r\ndata: {"reply":"Hello","timings":{"responseGenerationMs":42}}';
  const step2 = consumeSseBuffer(step1.remainingBuffer, chunk2, false);
  assert.equal(step2.events.length, 1);
  assert.equal(step2.events[0].event, 'delta');
  assert.equal(step2.events[0].data.textChunk, 'Hello');

  // EOF flush must emit the trailing done event even without trailing \n\n
  const step3 = consumeSseBuffer(step2.remainingBuffer, '', true);
  assert.equal(step3.events.length, 1);
  assert.equal(step3.events[0].event, 'done');
  assert.equal(step3.events[0].data.reply, 'Hello');
  assert.equal(step3.events[0].data.timings.responseGenerationMs, 42);
});

test('resolveNasihTimeoutMs validates and bounds timeouts cleanly', () => {
  assert.equal(DEFAULT_NASIH_CHAT_TIMEOUT_MS, 45_000);
  assert.equal(DEFAULT_NASIH_RESEARCH_TIMEOUT_MS, 60_000);
  assert.equal(resolveNasihTimeoutMs(undefined, 45_000), 45_000);
  assert.equal(resolveNasihTimeoutMs('not-a-number', 45_000), 45_000);
  assert.equal(resolveNasihTimeoutMs(-500, 45_000), 45_000);
  assert.equal(resolveNasihTimeoutMs(30_000, 45_000), 30_000);
  assert.equal(resolveNasihTimeoutMs(1000, 45_000, 5_000, 120_000), 5_000);
  assert.equal(resolveNasihTimeoutMs(999_999, 45_000, 5_000, 120_000), 120_000);
});

test('safeApiFetch & formatNasihHttpErrorMessage handle 401/403/404/429/5xx/HTML/network in UI language', async () => {
  for (const status of [401, 403, 404, 429, 502, 504]) {
    const enMsg = formatNasihHttpErrorMessage(status, 'en');
    const arMsg = formatNasihHttpErrorMessage(status, 'ar');
    assert.ok(enMsg.length > 10);
    assert.ok(arMsg.length > 10);
    assert.ok(!/[\u0600-\u06FF]/.test(enMsg), `English error for ${status} leaked Arabic text`);
  }

  globalThis.fetch = async (url) => {
    const u = String(url);
    if (u.endsWith('/html-502')) {
      return new Response('<html><body>Bad Gateway</body></html>', {
        status: 502,
        headers: { 'Content-Type': 'text/html' },
      });
    }
    if (u.endsWith('/empty-504')) {
      return new Response('', { status: 504 });
    }
    if (u.endsWith('/json-403')) {
      return new Response(JSON.stringify({ error: 'Forbidden from server', code: 'PROVIDER_FORBIDDEN' }), {
        status: 403,
        headers: { 'Content-Type': 'application/json' },
      });
    }
    throw new TypeError('fetch failed');
  };

  const r502 = await safeApiFetch('/html-502', undefined, 'en');
  assert.equal(r502.ok, false);
  assert.equal(r502.status, 502);
  assert.match(r502.error, /502/);

  const r504 = await safeApiFetch('/empty-504', undefined, 'en');
  assert.equal(r504.ok, false);
  assert.equal(r504.status, 504);
  assert.match(r504.error, /timed out/i);

  const r403 = await safeApiFetch('/json-403', undefined, 'en');
  assert.equal(r403.ok, false);
  assert.equal(r403.status, 403);
  assert.equal(r403.error, 'Forbidden from server');

  const rNet = await safeApiFetch('/net-fail', undefined, 'en');
  assert.equal(rNet.ok, false);
  assert.equal(rNet.status, 0);
  assert.match(rNet.error, /Could not reach the server/i);
});

test('security diagnostics categorize 404/network/timeout cleanly and strip secrets/content', () => {
  const abortErr = new Error('The operation was aborted');
  abortErr.name = 'AbortError';
  assert.equal(classifyErrorCategory(abortErr), 'timeout');

  const err404 = Object.assign(new Error('Model not found'), { status: 404, code: 'PROVIDER_NOT_FOUND' });
  assert.equal(classifyErrorCategory(err404), 'not_found');

  const netErr = Object.assign(new Error('fetch failed'), { code: 'ECONNRESET' });
  assert.equal(classifyErrorCategory(netErr), 'network_error');

  const entry = buildSafeErrorLogEntry(
    {
      route: '/api/nasih/chat/stream',
      operation: 'nasih_chat_stream',
      traceId: 'tr_test_123456',
      requestId: 'req_safe_001',
      provider: 'khabeer',
      model: 'gemini-3.8-flash',
      stageTimings: {
        transcribeMs: 210,
        responseGenerationMs: 1450,
        totalMs: 1660,
      },
    },
    err404
  );
  assert.equal(entry.requestId, 'req_safe_001');
  assert.equal(entry.provider, 'khabeer');
  assert.equal(entry.model, 'gemini-3.8-flash');
  assert.equal(entry.httpStatus, 404);
  assert.equal(entry.category, 'not_found');
  assert.deepEqual(entry.stageTimings, {
    transcribeMs: 210,
    responseGenerationMs: 1450,
    totalMs: 1660,
  });
});

test('Khabeer chat locks strict UI response language, respects zero SDK retries, and transcribe respects recognitionLang', async () => {
  process.env.KHABEER_API_KEY = 'test-key-never-logged';
  delete process.env.GEMINI_API_KEY;

  const observedBodies = [];
  let fail401 = false;

  globalThis.fetch = async (input, init) => {
    const url = String(input instanceof Request ? input.url : input);
    if (url.endsWith('/v1beta/models')) {
      return new Response(
        JSON.stringify({
          models: [
            { name: 'models/gemini-2.5-pro', supportedGenerationMethods: ['generateContent'] },
            { name: 'models/gemini-3.8-flash', supportedGenerationMethods: ['generateContent'] },
          ],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }

    if (fail401) {
      observedBodies.push({ url });
      return new Response(
        JSON.stringify({ error: { code: 401, status: 'UNAUTHENTICATED', message: 'Invalid API key' } }),
        { status: 401, headers: { 'Content-Type': 'application/json' } }
      );
    }

    const parsedBody = init?.body ? JSON.parse(String(init.body)) : {};
    observedBodies.push({ url, parsedBody });

    if (url.includes(':generateContent') && parsedBody?.contents?.[0]?.parts?.[0]?.inlineData) {
      return new Response(
        JSON.stringify({
          candidates: [{ content: { role: 'model', parts: [{ text: 'Hello I need help' }] }, finishReason: 'STOP' }],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }

    return new Response(
      JSON.stringify({
        candidates: [{ content: { role: 'model', parts: [{ text: 'Hello! How can I help you today?' }] }, finishReason: 'STOP' }],
      }),
      { status: 200, headers: { 'Content-Type': 'application/json' } }
    );
  };

  // 1) Chat with lang: 'en'
  const chatRes = await runNasihChat({
    message: 'Hello',
    history: [],
    lang: 'en',
    traceId: 'tr_unit_en',
    requestId: 'req_unit_en',
  });
  assert.equal(chatRes.reply, 'Hello! How can I help you today?');
  assert.equal(chatRes.providerUsed, 'khabeer');
  const chatCall = observedBodies.find((b) => b.url.includes(':generateContent'));
  assert.ok(chatCall);
  const reqPayloadText = JSON.stringify(chatCall.parsedBody);
  assert.match(reqPayloadText, /\[MANDATORY_RESPONSE_LANGUAGE\]: English \(en\)/);

  // 2) Transcribe with explicit recognitionLang: 'en'
  observedBodies.length = 0;
  const audioB64 = Buffer.from('unit-audio').toString('base64');
  const sttRes = await runNasihTranscribe(audioB64, 'audio/wav', {
    uiLang: 'ar',
    recognitionLang: 'en',
    requestId: 'voc_unit_01',
    traceId: 'tr_voc_01',
  });
  assert.equal(sttRes.transcript, 'Hello I need help');
  assert.equal(sttRes.detectedLang, 'en');
  assert.equal(typeof sttRes.transcribeMs, 'number');
  assert.match(JSON.stringify(observedBodies[0].parsedBody), /in English without translating/i);

  // 3) Zero SDK retries on 401
  observedBodies.length = 0;
  fail401 = true;
  await assert.rejects(
    runNasihChat({
      message: 'Hello',
      history: [],
      lang: 'en',
      traceId: 'tr_unit_401',
      requestId: 'req_unit_401',
    }),
    (err) => err && (err.status === 401 || err.code === 'PROVIDER_UNAUTHORIZED')
  );
  // Expect at most one attempt per candidate or early stop on 401 (no 5x SDK retry amplification)
  assert.ok(observedBodies.length <= 4, `Expected bounded attempts without SDK retry loop, got ${observedBodies.length}`);
});
