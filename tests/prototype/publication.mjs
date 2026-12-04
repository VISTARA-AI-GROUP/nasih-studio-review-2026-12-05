// Real HTTP + disposable disk faults. No provider keys or real transactions.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import net from 'node:net';
import crypto from 'node:crypto';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const temporary = fs.mkdtempSync(path.join(os.tmpdir(), 'nasih-publication-'));
const state = path.join(temporary, 'platform-state.json');
const backup = path.join(temporary, 'fault-backup.json');
const output = path.join(root, 'docs/verification');
fs.mkdirSync(output, { recursive: true });
const log = fs.openSync(path.join(output, 'publication-server.log'), 'w');
const env = { ...process.env, NODE_ENV: 'production', DEMO_MODE_ENABLED: '1', HAGATI_DATA_DIR: temporary, ENGINE_SIMULATE_AI_FAILURE: '1' };
for (const key of ['KHABEER_API_KEY','GEMINI_API_KEY','GOOGLE_MAPS_SERVER_API_KEY','GOOGLE_PLACES_API_KEY','VITE_GOOGLE_MAPS_API_KEY','SYSTEM_OPERATOR_TOKEN','SESSION_HMAC_SECRET']) delete env[key];
const socket = net.createServer();
await new Promise((resolve, reject) => socket.once('error', reject).listen(0, '127.0.0.1', resolve));
env.PORT = String(socket.address().port);
await new Promise((resolve) => socket.close(resolve));
const base = 'http://127.0.0.1:' + env.PORT;
let server;
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const results = [];
async function stop() {
  if (!server || server.exitCode !== null || server.signalCode !== null) return;
  server.kill('SIGTERM'); await new Promise((resolve) => server.once('exit', resolve));
}
async function start() {
  server = spawn(process.execPath, ['server.ts'], { cwd: root, env, stdio: ['ignore', log, log] });
  for (let attempt = 0; attempt < 150; attempt++) {
    if (server.exitCode !== null) throw new Error('Isolated server did not start');
    try { if ((await fetch(base + '/api/ready')).ok) return; } catch { /* Startup. */ }
    await sleep(100);
  }
  throw new Error('Isolated server readiness timeout');
}
async function call(endpoint, method = 'GET', body, token, key) {
  const r = await fetch(base + endpoint, { method,
    headers: { 'Content-Type': 'application/json', ...(token ? {Authorization: 'Bearer ' + token} : {}), ...(key ? {'Idempotency-Key': key} : {}) },
    ...(body === undefined ? {} : {body: JSON.stringify(body)}) });
  return {status: r.status, json: await r.json(), replay: r.headers.get('X-Idempotent-Replay')};
}
async function check(id, title, fn) {
  try { await fn(); results.push({id, title, status:'passed'}); console.log('[PASS]', id, title); }
  catch (err) { results.push({id, title, status:'failed', error:err.message}); console.error('[FAIL]', id, title, err.message); }
}
const payload = {door:'have', track:'general', titleAr:'سجل صناعي لاختبار الحفظ', descriptionAr:'لا معاملة حقيقية', executionMode:'remote', publishConsent:true, valueNebu:null};
const key = crypto.randomUUID(), faultKey = crypto.randomUUID();
let a, b, firstId, initialCount, diskBeforeFault;
try {
  await start();
  a = (await call('/api/demo/switch-state','POST',{accessState:'phone'})).json;
  b = (await call('/api/demo/switch-state','POST',{accessState:'phone'})).json;
  initialCount = (await call('/api/data')).json.listings.length;
  await check('D01','Publication requires a stable client operation key', async () => {
    const r = await call('/api/listings','POST',payload,a.token);
    assert.equal(r.status,400); assert.equal(r.json.code,'PUBLICATION_KEY_REQUIRED');
  });
  await check('D02','Sequential and concurrent retries create one listing, independent of JSON key order', async () => {
    const first = await call('/api/listings','POST',payload,a.token,key);
    assert.equal(first.status,201); firstId = first.json.listingId;
    const reversed = Object.fromEntries(Object.entries(payload).reverse());
    const retries = await Promise.all([payload,reversed,payload].map((body) => call('/api/listings','POST',body,a.token,key)));
    for (const r of retries) { assert.equal(r.status,200); assert.equal(r.json.listingId,firstId); assert.equal(r.replay,'true'); }
    assert.equal((await call('/api/data')).json.listings.length,initialCount+1);
    assert.ok(!fs.readFileSync(state,'utf8').includes(key),'Raw operation keys must not be stored');
  });
  await check('D03','Changed payload with an existing key is rejected without another write', async () => {
    const r = await call('/api/listings','POST',{...payload,titleAr:'Changed'},a.token,key);
    assert.equal(r.status,409); assert.equal(r.json.code,'PUBLICATION_PAYLOAD_MISMATCH');
    assert.equal((await call('/api/data')).json.listings.length,initialCount+1);
  });
  await check('D04','The same operation key in another account cannot replay the first account result', async () => {
    const r = await call('/api/listings','POST',payload,b.token,key);
    assert.equal(r.status,201); assert.notEqual(r.json.listingId,firstId);
    assert.equal(r.json.listing.ownerAccountId,b.session.accountId);
  });
  await check('D05','Replay still requires authenticated permission and explicit publication consent', async () => {
    assert.equal((await call('/api/listings','POST',payload,undefined,key)).status,401);
    assert.equal((await call('/api/listings','POST',{...payload,publishConsent:false},a.token,key)).status,400);
  });
  await check('D06','Committed listing and receipt survive a same-disk server restart', async () => {
    await stop(); await start();
    const r = await call('/api/listings','POST',payload,a.token,key);
    assert.equal(r.status,200); assert.equal(r.json.listingId,firstId);
    assert.equal((await call('/api/data')).json.listings.length,initialCount+2);
  });
  await check('D07','A real rename failure returns503 and rolls back in-memory listing and receipt', async () => {
    diskBeforeFault = fs.readFileSync(state);
    fs.renameSync(state,backup); fs.mkdirSync(state);
    const r = await call('/api/listings','POST',{...payload,titleAr:'Fault-only record'},a.token,faultKey);
    assert.equal(r.status,503); assert.equal(r.json.code,'PERSISTENCE_UNAVAILABLE');
    assert.equal((await call('/api/ready')).status,503);
    assert.equal((await call('/api/data')).json.listings.length,initialCount+2);
    assert.deepEqual(fs.readFileSync(backup),diskBeforeFault);
    assert.ok(!fs.readdirSync(temporary).some((name) => name.endsWith('.tmp')));
  });
  await check('D08','Failed edits and withdrawals restore the previous fields, version and catalog', async () => {
    const before = (await call('/api/data')).json.listings.find((x) => x.id===firstId);
    assert.equal((await call('/api/listings/'+firstId,'PATCH',{titleAr:'Not committed'},a.token)).status,503);
    assert.equal((await call('/api/listings/'+firstId+'/withdraw','POST',{},a.token)).status,503);
    const after = (await call('/api/data')).json.listings.find((x) => x.id===firstId);
    assert.deepEqual(after,before);
  });
  await check('D09','Repairing the disk allows the same failed key to commit exactly one listing', async () => {
    fs.rmdirSync(state); fs.renameSync(backup,state);
    const body = {...payload,titleAr:'Fault-only record'};
    const r = await call('/api/listings','POST',body,a.token,faultKey);
    assert.equal(r.status,201);
    assert.equal((await call('/api/listings','POST',body,a.token,faultKey)).json.listingId,r.json.listingId);
    assert.equal((await call('/api/ready')).status,200);
    assert.equal((await call('/api/data')).json.listings.length,initialCount+3);
    await stop(); await start();
    assert.equal((await call('/api/listings','POST',body,a.token,faultKey)).status,200);
  });
  await check('D10','Invalid or incompatible existing JSON stops startup and preserves original bytes', async () => {
    await stop();
    const badWallet = JSON.parse(diskBeforeFault.toString('utf8'));
    badWallet.snapshot.wallet = 'invalid';
    for (const bad of ['{"broken":', JSON.stringify({schemaVersion:999,snapshot:{listings:[],wallet:{}}}), JSON.stringify(badWallet)]) {
      fs.writeFileSync(state,bad);
      const child = spawn(process.execPath,['server.ts'],{cwd:root,env,stdio:['ignore',log,log]});
      let timedOut = false;
      const exitCode = await new Promise((resolve) => {
        const timer = setTimeout(() => { timedOut = true; child.kill('SIGKILL'); },5000);
        child.once('exit',(code) => { clearTimeout(timer); resolve(code); });
      });
      assert.equal(timedOut,false,'Invalid state must stop startup, not serve fresh data');
      assert.notEqual(exitCode,0); assert.equal(fs.readFileSync(state,'utf8'),bad);
    }
  });
  await check('D11','Legacy schema3 upgrades without losing existing listings or sessions', async () => {
    const legacy = JSON.parse(diskBeforeFault.toString('utf8'));
    legacy.schemaVersion = 3;
    delete legacy.listingPublications;
    fs.writeFileSync(state,JSON.stringify(legacy));
    await start();
    const migrated = JSON.parse(fs.readFileSync(state,'utf8'));
    assert.equal(migrated.schemaVersion,4);
    assert.deepEqual(migrated.snapshot.listings.map((x) => x.id),legacy.snapshot.listings.map((x) => x.id));
    assert.equal((await call('/api/session','GET',undefined,a.token)).json.session.accountId,a.session.accountId);
    const newKey = crypto.randomUUID();
    const created = await call('/api/listings','POST',payload,a.token,newKey);
    assert.equal(created.status,201);
    await stop(); await start();
    assert.equal((await call('/api/listings','POST',payload,a.token,newKey)).json.listingId,created.json.listingId);
  });
} finally {
  await stop(); fs.closeSync(log); fs.rmSync(temporary,{recursive:true,force:true});
}
const report={executedAt:new Date().toISOString(),paidAiCalls:0,disposableDataOnly:true,total:results.length,passed:results.filter((r)=>r.status==='passed').length,results};
fs.writeFileSync(path.join(root,'tests/prototype/publication-results.json'),JSON.stringify(report,null,2));
fs.writeFileSync(path.join(output,'publication-durability.json'),JSON.stringify(report,null,2));
process.exitCode = report.total===11 && report.passed===11 ? 0 : 1;
