import { spawn } from 'node:child_process';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const temporary = fs.mkdtempSync(path.join(os.tmpdir(), 'hagati-verify-'));
const output = path.join(root, 'docs/verification');
fs.mkdirSync(output, { recursive: true });
const suites = [
  ['nasih-security', 'tests/nasih-phase01-security/run-phase01-mock-tests.ts', 'tests/nasih-phase01-security/results.json'],
  ['nasih-performance', 'tests/nasih-phase02-performance/run-phase02-mock-tests.ts', 'tests/nasih-phase02-performance/results.json'],
  ['nasih-intelligence', 'tests/nasih-phase03-intelligence/run-phase03-mock-tests.ts', 'tests/nasih-phase03-intelligence/results.json'],
  ['prototype-integration', 'tests/prototype/integration.mjs', 'tests/prototype/results.json'],
  ['publication-durability', 'tests/prototype/publication.mjs', 'tests/prototype/publication-results.json'],
];
const socket = net.createServer();
await new Promise((resolve, reject) => socket.once('error', reject).listen(0, '127.0.0.1', resolve));
const port = socket.address().port;
await new Promise((resolve) => socket.close(resolve));
const safeEnv = { ...process.env };
// Explicit empty values also prevent optional server-only dotenv files loading paid voice keys.
safeEnv.AZURE_SPEECH_KEY = '';
safeEnv.AZURE_SPEECH_REGION = '';
for (const key of ['KHABEER_API_KEY', 'GEMINI_API_KEY', 'GOOGLE_MAPS_SERVER_API_KEY', 'VITE_GOOGLE_MAPS_API_KEY', 'GOOGLE_MAPS_BROWSER_KEY', 'ELEVENLABS_API_KEY', 'ELEVENLABS_VOICE_ID']) delete safeEnv[key];
const serverLog = fs.openSync(path.join(output, 'test-server.log'), 'w');
const serverEnv = {
  ...safeEnv, NODE_ENV: 'production', PORT: String(port),
  HAGATI_DATA_DIR: path.join(temporary, 'server'),
  SESSION_HMAC_SECRET: randomBytes(32).toString('hex'),
  SYSTEM_OPERATOR_TOKEN: randomBytes(32).toString('hex'),
  ENGINE_SIMULATE_AI_FAILURE: '1', DEMO_MODE_ENABLED: '1',
};
const startServer = () => spawn(process.execPath, ['server.ts'], {
  cwd: root,
  env: serverEnv,
  stdio: ['ignore', serverLog, serverLog],
});
let server = startServer();
const baseUrl = `http://127.0.0.1:${port}`;
const results = [];
async function waitReady() {
  let ready = false;
  for (let attempt = 0; attempt < 150; attempt++) {
    if (server.exitCode !== null) throw new Error('Verification server exited; see docs/verification/test-server.log');
    try { ready = (await fetch(`${baseUrl}/api/ready`)).ok; } catch { /* startup */ }
    if (ready) break;
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  if (!ready) throw new Error('Isolated verification server did not become ready');
}
try {
  await waitReady();
  const readState = () => JSON.parse(fs.readFileSync(path.join(serverEnv.HAGATI_DATA_DIR, 'platform-state.json'), 'utf8'));
  const initialWallet = JSON.stringify(readState().snapshot.wallet);
  for (const [name, script, report] of suites) {
    const started = Date.now();
    const exitCode = await new Promise((resolve) => {
      const child = spawn(process.execPath, ['--import', 'tsx', script], {
        cwd: root,
        env: { ...safeEnv, NODE_ENV: 'test', TEST_BASE_URL: baseUrl, HAGATI_DATA_DIR: path.join(temporary, name) },
        stdio: 'inherit',
      });
      child.once('error', () => resolve(1));
      child.once('exit', (code) => resolve(code ?? 1));
    });
    results.push({ name, exitCode, durationMs: Date.now() - started });
    const source = path.join(root, report);
    if (fs.existsSync(source)) fs.copyFileSync(source, path.join(output, `${name}.json`));
  }
  const restartStarted = Date.now();
  try {
    const probe = await fetch(`${baseUrl}/api/demo/switch-state`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ accessState: 'phone', role: 'individual' }),
    }).then((r) => r.json());
    const before = readState();
    assert.equal(JSON.stringify(before.snapshot.wallet), initialWallet, 'Discovery must not move wallet funds');
    const shape = (state) => ({
      catalogVersion: state.catalogVersion,
      listings: state.snapshot.listings.map((item) => [item.id, item.version, item.availabilityStatus]),
      runs: state.engineRuns.map((run) => [run.id, run.listingId, run.listingVersion, run.runVersion, run.status]),
    });
    server.kill('SIGTERM');
    await new Promise((resolve) => server.exitCode !== null ? resolve() : server.once('exit', resolve));
    server = startServer();
    await waitReady();
    const resumed = await fetch(`${baseUrl}/api/session`, { headers: { Authorization: `Bearer ${probe.token}` } }).then((r) => r.json());
    assert.equal(resumed.session.accountId, probe.session.accountId);
    assert.deepEqual(shape(readState()), shape(before));
    const report = { executedAt: new Date().toISOString(), passed: true, sameDiskProcessRestart: true, sessionRetained: true, walletUnchanged: true, listingCount: before.snapshot.listings.length, engineRunCount: before.engineRuns.length, managedDatabaseOrRedeployVerified: false };
    fs.writeFileSync(path.join(output, 'persistent-restart.json'), JSON.stringify(report, null, 2));
    results.push({ name: 'persistent-restart', exitCode: 0, durationMs: Date.now() - restartStarted });
    console.log('[PASS] Durable restart preserves session, listing versions and engine runs; discovery never changes wallet funds.');
  } catch (error) {
    results.push({ name: 'persistent-restart', exitCode: 1, durationMs: Date.now() - restartStarted, error: error.message });
    console.error('[FAIL] Durable restart:', error.message);
  }
} finally {
  server.kill('SIGTERM');
  await new Promise((resolve) => server.exitCode !== null ? resolve() : server.once('exit', resolve));
  fs.closeSync(serverLog);
  fs.rmSync(temporary, { recursive: true, force: true });
}
fs.writeFileSync(path.join(output, 'automated-summary.json'), JSON.stringify({
  executedAt: new Date().toISOString(), node: process.version,
  paidAiCalls: 0, mode: 'isolated HTTP integration plus explicitly mocked provider tests',
  liveAiProviderVerified: false, suites: results,
}, null, 2));
process.exitCode = results.length === suites.length + 1 && results.every((r) => r.exitCode === 0) ? 0 : 1;
