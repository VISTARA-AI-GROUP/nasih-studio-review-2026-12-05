import assert from 'node:assert/strict';
import { test } from 'node:test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { configureNasihReceiptStore, acquireNasihRequest, completeNasihRequest, computeNasihPayloadHash, resetNasihRequestDedupForTests } from '../../server/nasihRequestDedup.ts';
import { saveNasihRecovery, readNasihRecovery, clearNasihRecovery } from '../../src/utils/nasihRecovery.ts';

// Fresh process retrieval demonstrates disk recovery, with no provider configured.
test('completed reply survives a process restart; receipt remains owner and payload bound', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nasih-receipt-'));
  try {
    const file = path.join(dir, 'receipts.json');
    configureNasihReceiptStore(file);
    const hash = computeNasihPayloadHash({ message: 'My private question', lang: 'en' });
    const acquired = acquireNasihRequest('acct:test-A', 'req_completed_001', hash);
    assert.equal(acquired.status, 'acquired');
    completeNasihRequest(acquired.key, { reply: 'Private completed response' });
    const recoveredFile = path.join(dir, 'fresh-process-result.json');
    const script = `import fs from 'node:fs'; import {configureNasihReceiptStore, acquireNasihRequest} from './server/nasihRequestDedup.ts';
      configureNasihReceiptStore(${JSON.stringify(file)});
      const own = acquireNasihRequest('acct:test-A','req_completed_001',${JSON.stringify(hash)});
      const other = acquireNasihRequest('acct:test-B','req_completed_001',${JSON.stringify(hash)});
      const changed = acquireNasihRequest('acct:test-A','req_completed_001','different');
      fs.writeFileSync(${JSON.stringify(recoveredFile)}, JSON.stringify({own, other, changed}));`;
    const probe = spawnSync(process.execPath, ['--input-type=module', '-e', script], { encoding: 'utf8', stdio: 'inherit' });
    assert.equal(probe.status, 0, probe.stderr);
    const result = JSON.parse(fs.readFileSync(recoveredFile, 'utf8'));
    assert.equal(result.own.status, 'completed');
    assert.equal(result.own.response.reply, 'Private completed response');
    assert.equal(result.other.status, 'acquired');
    assert.equal(result.changed.status, 'payload_mismatch');
    assert.ok(!fs.readFileSync(file, 'utf8').includes('acct:test-A'), 'Receipt filenames/keys must not expose raw caller IDs');
    resetNasihRequestDedupForTests();
    const expired = acquireNasihRequest('acct:test-A', 'req_completed_001', hash, Date.now() + 25 * 60 * 60 * 1000);
    assert.equal(expired.status, 'acquired');
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('tab recovery preserves pending payload and partial text, without voice, photos or draft actions', () => {
  const values = {};
  globalThis.sessionStorage = new Proxy({
    setItem: (k, v) => { values[k] = v; }, getItem: k => values[k] ?? null,
    removeItem: k => { delete values[k]; },
  }, { ownKeys: () => Object.keys(values), getOwnPropertyDescriptor: () => ({ configurable: true, enumerable: true }) });
  const body = JSON.stringify({ requestId: 'req_text_001', message: 'Private text', history: [], lang: 'en', userLatLng: { lat: 30, lng: 31 } });
  const pending = { requestId: 'req_text_001', assistantId: 'n-1', text: 'Private text', body, hasImages: false, forceVoiceReply: false };
  const messages = [{ id: 'n-1', role: 'nasih', text: 'Partial text', timestamp: 'now', isStreaming: true, imagePreview: 'secret-photo', userAudioUrl: 'blob:secret', draft: { titleAr: 'Unapproved action' } }];
  assert.equal(saveNasihRecovery('scope-A', messages, 'Composer draft', pending), true);
  const recovered = readNasihRecovery('scope-A');
  assert.equal(recovered.pending.body, body);
  assert.equal(recovered.messages[0].isPartial, true);
  assert.equal(recovered.input, 'Composer draft');
  assert.equal(recovered.messages[0].draft, undefined);
  assert.equal(readNasihRecovery('scope-B'), null);
  assert.equal(readNasihRecovery('scope-A'), null, 'Changing the confirmed caller must erase the previous tab cache');
  assert.ok(!JSON.stringify(values).includes('secret-photo'));
  saveNasihRecovery('scope-A', messages, '', { ...pending, hasImages: true, body: 'RAW_IMAGE_DATA' });
  assert.equal(readNasihRecovery('scope-A').pending.body, undefined);
  assert.ok(!JSON.stringify(values).includes('RAW_IMAGE_DATA'));
  const key = Object.keys(values)[0];
  const record = JSON.parse(values[key]); record.savedAt = Date.now() - 25 * 60 * 60 * 1000;
  values[key] = JSON.stringify(record);
  assert.equal(readNasihRecovery('scope-A'), null);
  // Mirror real Storage's enumerable keys for logout deletion.
  delete globalThis.sessionStorage;
  globalThis.sessionStorage = Object.assign(values, { removeItem(k) { delete this[k]; } });
  values['hm_nasih_recovery_v1:another'] = '{}';
  clearNasihRecovery();
  assert.equal(values['hm_nasih_recovery_v1:another'], undefined);
  delete globalThis.sessionStorage;
});
