import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import net from 'node:net';
import { setTimeout as delay } from 'node:timers/promises';

test('Nebu JSON/SSE work without a provider and readiness identifies the running files', async () => {
  const state = await mkdtemp(path.join(tmpdir(), 'nasih-nebu-http-'));
  const socket = net.createServer();
  await new Promise(resolve => socket.listen(0, '127.0.0.1', resolve));
  const port = socket.address().port;
  await new Promise(resolve => socket.close(resolve));
  const env = { ...process.env, NODE_ENV: 'production', PORT: String(port), HAGATI_DATA_DIR: state, DEMO_MODE_ENABLED: '0' };
  for (const key of ['KHABEER_API_KEY', 'GEMINI_API_KEY', 'AZURE_SPEECH_KEY', 'AZURE_SPEECH_REGION', 'AZURE_SPEECH_VOICE', 'NASIH_TTS_PROVIDER', 'ELEVENLABS_API_KEY', 'ELEVENLABS_VOICE_ID', 'GOOGLE_MAPS_SERVER_API_KEY', 'GOOGLE_MAPS_BROWSER_KEY', 'VITE_GOOGLE_MAPS_API_KEY']) env[key] = '';
  const server = spawn(process.execPath, ['server.ts'], { env, stdio: 'ignore' });
  const exited = new Promise(resolve => server.once('exit', resolve));
  const base = `http://127.0.0.1:${port}`;
  try {
    let ready = false;
    for (let n = 0; n < 150; n++) {
      try { ready = (await fetch(base + '/api/ready')).ok; } catch {}
      if (ready) break;
      await delay(100);
    }
    assert.equal(ready, true);
    const response = await fetch(base + '/api/ready');
    assert.equal(response.headers.get('cache-control'), 'no-store');
    const identity = await response.json();
    assert.equal(identity.release, identity.build.id);
    assert.match(identity.build.sourceSha256, /^[a-f0-9]{64}$/);
    assert.match(identity.build.clientSha256, /^[a-f0-9]{64}$/);
    assert.notEqual(identity.release, 'NASIH-JUDGE-V2-2026-12-04');
    assert.equal(identity.checks.aiProviderConfigured, false);
    const rows = [];
    for (const endpoint of ['/api/nasih/chat', '/api/nasih/chat/stream']) {
      for (let attempt = 0; attempt < 4; attempt++) {
        const started = performance.now();
        const res = await fetch(base + endpoint, {
          method: 'POST', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ message: 'إزاي نبو بيشتغل وإيه فرق القيمة؟', lang: 'ar', history: [], requestId: `req_nebu_${Date.now()}_${attempt}` }),
        });
        const raw = await res.text(), elapsedMs = Math.round(performance.now() - started);
        assert.equal(res.status, 200, raw);
        assert.ok(elapsedMs < 1000, String(elapsedMs));
        const result = endpoint.endsWith('stream')
          ? JSON.parse(raw.split('\n\n').find(frame => frame.startsWith('event: done')).split('\ndata: ')[1])
          : JSON.parse(raw);
        assert.equal(result.timings.apiCallsCount, 0);
        assert.equal(result.executionMode, 'standard_chat');
        assert.equal(result.webSearchStatus, 'not_needed');
        assert.equal(result.draft, undefined);
        assert.equal(result.drafts, undefined);
        assert.match(result.reply, /600/); assert.match(result.reply, /900/); assert.match(result.reply, /300/);
        assert.doesNotMatch(raw, /DEADLINE_EXCEEDED|event: error/);
        rows.push({ endpoint, attempt: attempt + 1, status: res.status, elapsedMs });
      }
    }
    console.log(JSON.stringify({ providerCalls: 0, rows, ready: identity }));
  } finally {
    server.kill('SIGTERM'); await exited; await rm(state, { recursive: true, force: true });
  }
});
