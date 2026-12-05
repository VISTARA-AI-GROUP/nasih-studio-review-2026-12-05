import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

const temporary = mkdtempSync(path.join(tmpdir(), 'nasih-nebu-'));
process.env.HAGATI_DATA_DIR = temporary;
process.env.NODE_ENV = 'test';
for (const key of ['KHABEER_API_KEY', 'GEMINI_API_KEY']) process.env[key] = '';
const { classifyNasihIntent } = await import('../../server/intentRouter.ts');
const { runNasihChat, runNasihChatStream, validateKhabeerConnection, resetNasihFailoverCooldownsForTests } = await import('../../server/nasih.ts');
const { isNebuConceptInquiry } = await import('../../server/nebuGuidance.ts');
test.after(() => rmSync(temporary, { recursive: true, force: true }));

const questions = [
  ['ar', 'إزاي نبو بيشتغل وإيه فرق القيمة؟'],
  ['ar', 'ازاي نبو بيشتغل وايه فرق القيمه'],
  ['ar', 'ممكن تشرحلي ايه موضوع نبو انا مش فاهم حاجة'],
  ['ar', 'فهمني ايه موضوع نبو وازاي استخدمه'],
  ['ar', 'ما هو نبو وما المقصود بفروق القيمة؟'],
  ['en', 'How does Nebu work and what is the value difference?'],
  ['en', 'Explain the difference in value using Nebu.'],
];

for (const [lang, message] of questions) {
  test(`Nebu concept uses internal guidance: ${message}`, async () => {
    const intent = classifyNasihIntent({ message, lang, hasImages: false });
    assert.equal(intent.userIntentKind, 'platform_inquiry');
    assert.equal(intent.mode, 'standard_chat');
    assert.equal(intent.needsExternalSearch, false);
    for (const stream of [false, true]) {
      let calls = 0, visible = '';
      const req = { message, lang, history: [], callerSession: null,
        _mockPipeline: { invokeModel: async () => { calls++; throw Error('Concept explanation must not wait for a provider'); } } };
      const started = performance.now();
      const result = stream
        ? await runNasihChatStream(req, { onDelta: part => visible += part })
        : await runNasihChat(req);
      assert.equal(calls, 0);
      assert.equal(result.timings.apiCallsCount, 0);
      assert.ok(performance.now() - started < 1000);
      assert.equal(result.webSearchStatus, 'not_needed');
      assert.equal(result.matchStatus, 'general_guidance');
      assert.equal(result.draft, undefined);
      assert.equal(result.drafts, undefined);
      assert.match(result.reply, /600/);
      assert.match(result.reply, /900/);
      assert.match(result.reply, /300/);
      assert.match(result.reply, lang === 'ar' ? /محاكاة تجريبية/ : /simulated/i);
      if (stream) assert.equal(visible, result.reply);
    }
  });
}

test('value difference follow-up keeps the preceding Nebu topic', async () => {
  const history = [{ role: 'user', text: 'اشرح لي نبو' }, { role: 'nasih', text: 'نبو وحدة قيمة داخل المنصة.' }];
  const message = 'وإيه فرق القيمة؟';
  assert.equal(classifyNasihIntent({ message, history, lang: 'ar', hasImages: false }).userIntentKind, 'platform_inquiry');
  const result = await runNasihChat({ message, history, lang: 'ar', callerSession: null });
  assert.equal(result.timings.apiCallsCount, 0);
  assert.match(result.reply, /300/);
});

test('Nebu mentions do not hijack item valuation, service needs or medical refusals', async () => {
  for (const message of ['ما قيمة لوحة أيفازوفسكي بالنبو؟', 'إيه قيمة اللابتوب بالنبو؟', 'What is my laptop worth in Nebu?']) {
    assert.equal(classifyNasihIntent({ message, lang: 'ar', hasImages: false }).mode, 'web_research');
  }
  const medical = await runNasihChat({ message: 'هل آخد أسبرين كل يوم وهل نبو يساعد؟', lang: 'ar', history: [], callerSession: null });
  assert.equal(medical.scopeDecision.reason, 'medical_advice');
  assert.doesNotMatch(medical.reply, /600|900|300/);
  const need = await runNasihChat({ message: 'محتاج مدرس رياضيات في المعادي', lang: 'ar', history: [], callerSession: null });
  assert.match(need.reply, /350/);
  assert.notEqual(need.matchStatus, 'general_guidance');
});

test('wallet actions and personal balances keep their existing request path', () => {
  for (const message of ['How do I transfer Nebu?', 'What is my Nebu balance?', 'ازاي أحول نبو لصاحبي؟', 'إيه رصيدي من نبو؟']) {
    assert.equal(isNebuConceptInquiry(message), false, message);
  }
});

test('concise text requests bound provider output and Gemini 2.5 thinking', async () => {
  const originalFetch = globalThis.fetch;
  let generated = 0;
  process.env.KHABEER_API_KEY = 'controlled-test-key';
  globalThis.fetch = async (input, init) => {
    const url = String(input instanceof Request ? input.url : input);
    if (url.endsWith('/v1beta/models')) return Response.json({ models: [{ name: 'models/gemini-2.5-pro', supportedGenerationMethods: ['generateContent'] }] });
    assert.match(url, /gemini-2\.5-pro:generateContent$/);
    const body = JSON.parse(init.body);
    assert.equal(body.generationConfig.maxOutputTokens, 1024);
    assert.equal(body.generationConfig.thinkingConfig.thinkingBudget, 128);
    generated++;
    return Response.json({ candidates: [{ content: { role: 'model', parts: [{ text: 'Describe what you have or need.' }] }, finishReason: 'STOP' }] });
  };
  try {
    const result = await runNasihChat({ message: 'How does the platform work?', lang: 'en', history: [], callerSession: null });
    assert.equal(generated, 1);
    assert.equal(result.timings.apiCallsCount, 1);
    assert.match(result.reply, /Describe what you have/);
  } finally {
    globalThis.fetch = originalFetch;
    process.env.KHABEER_API_KEY = '';
  }
});

test('plain platform explanations use available Argon with Pro retained on a transient failure', async () => {
  const originalFetch = globalThis.fetch;
  const models = [];
  let failArgon = false;
  process.env.KHABEER_API_KEY = 'controlled-test-key';
  globalThis.fetch = async (input) => {
    const url = String(input instanceof Request ? input.url : input);
    if (url.endsWith('/v1beta/models')) return Response.json({ models: ['gemini-2.5-pro', 'gemini-4-argon'].map(id => ({ name: `models/${id}`, supportedGenerationMethods: ['generateContent'] })) });
    const model = url.match(/models\/([^:]+):generateContent$/)?.[1];
    models.push(model);
    if (model === 'gemini-4-argon' && failArgon) return Response.json({ error: { code: 503, status: 'UNAVAILABLE', message: 'Controlled outage' } }, { status: 503 });
    return Response.json({ candidates: [{ content: { role: 'model', parts: [{ text: 'Start by describing what you have or need.' }] }, finishReason: 'STOP' }] });
  };
  try {
    await validateKhabeerConnection();
    const req = { message: 'How does the platform work?', lang: 'en', history: [], callerSession: null };
    const fast = await runNasihChat(req);
    assert.equal(fast.modelUsed, 'gemini-4-argon');
    assert.deepEqual(models, ['gemini-4-argon']);
    models.length = 0; failArgon = true;
    const recovered = await runNasihChat(req);
    assert.deepEqual(models, ['gemini-4-argon', 'gemini-2.5-pro']);
    assert.equal(recovered.modelUsed, 'gemini-2.5-pro');
    assert.equal(recovered.timings.apiCallsBreakdown.model, 2);
  } finally {
    resetNasihFailoverCooldownsForTests();
    globalThis.fetch = originalFetch;
    process.env.KHABEER_API_KEY = '';
  }
});
