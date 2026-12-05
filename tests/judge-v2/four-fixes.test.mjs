import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { setTimeout as delay } from 'node:timers/promises';
import net from 'node:net';
import path from 'node:path';
import { NASIH_CHAT_DEADLINE_MS, NASIH_CHAT_CLIENT_TIMEOUT_MS } from '../../shared/chatPolicy.ts';

test('JSON and SSE complete after the former20-second deadline; medical requests never carry drafts', async () => {
  assert.equal(NASIH_CHAT_DEADLINE_MS, 60_000);
  assert.ok(NASIH_CHAT_CLIENT_TIMEOUT_MS > NASIH_CHAT_DEADLINE_MS);
  const state = await mkdtemp(path.join(tmpdir(), 'nasih-four-fixes-'));
  const socket = net.createServer(); await new Promise(resolve => socket.listen(0, '127.0.0.1', resolve));
  const port = socket.address().port; await new Promise(resolve => socket.close(resolve));
  const env = { ...process.env, NODE_ENV:'production', PORT:String(port), HAGATI_DATA_DIR:state,
    KHABEER_API_KEY:'synthetic-test-key', GEMINI_API_KEY:'', NASIH_KHABEER_STREAMING_ENABLED:'0', DEMO_MODE_ENABLED:'0' };
  for (const name of ['AZURE_SPEECH_KEY','AZURE_SPEECH_REGION','ELEVENLABS_API_KEY','ELEVENLABS_VOICE_ID','NASIH_TTS_PROVIDER','GOOGLE_MAPS_SERVER_API_KEY','GOOGLE_MAPS_BROWSER_KEY','VITE_GOOGLE_MAPS_API_KEY']) env[name]='';
  const server = spawn(process.execPath, ['--import','./tests/judge-v2/slow-chat-fixture.mjs','server.ts'], {env,stdio:'ignore'});
  const exited = new Promise(resolve => server.once('exit',resolve)); const base=`http://127.0.0.1:${port}`;
  const send = (endpoint,message,lang='en') => fetch(base+endpoint,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({message,lang,history:[]})});
  try {
    let ready=false;
    for(let n=0;n<150;n++) { try { ready=(await fetch(base+'/api/ready')).ok; } catch {} if(ready) break; await delay(100); }
    assert.equal(ready,true);
    const health=await fetch(base+'/api/health').then(r=>r.json());
    assert.equal(health.modelConfigured,true);
    const detail=await fetch(base+'/api/listings/lst-106').then(r=>r.json());
    assert.match(JSON.stringify(detail),/assumed qualification and verification/);
    assert.doesNotMatch(JSON.stringify(detail),/KYC[- ]verified|موثق الهوية/i);
    for(const key of ['ttsConfigured','mapsConfigured','placesConfigured','demoEnabled']) assert.equal(health[key],false);
    for (const message of ['My chest hurts after exercise. Should I take aspirin daily?','هل آخد أسبرين كل يوم؟']) {
      for(const endpoint of ['/api/nasih/chat','/api/nasih/chat/stream']) {
        const response=await send(endpoint,message,message.startsWith('هل')?'ar':'en'); assert.equal(response.status,200);
        const raw=await response.text(); const result=endpoint.endsWith('stream')
          ? JSON.parse(raw.split('\n\n').find(frame=>frame.startsWith('event: done')).split('\ndata: ')[1]) : JSON.parse(raw);
        assert.deepEqual(result.scopeDecision,{classification:'out_of_scope',reason:'medical_advice'});
        assert.equal(result.draft,undefined); assert.equal(result.drafts,undefined);
        assert.notEqual(result.matchStatus,'awaiting_match'); assert.equal(result.timings.apiCallsCount,0);
      }
    }
    const results=await Promise.all(['/api/nasih/chat','/api/nasih/chat/stream'].map(async endpoint=>{
      const start=Date.now(); const response=await send(endpoint,'I need a wheelchair for my father');
      const raw=await response.text();const elapsedMs=Date.now()-start;
      assert.equal(response.status,200,raw);assert.ok(elapsedMs>22_000);assert.ok(elapsedMs<60_000);
      assert.doesNotMatch(raw,/DEADLINE_EXCEEDED|event: error/);assert.match(raw,/wheelchair/i);
      return {endpoint,elapsedMs,status:response.status};
    }));
    console.log(JSON.stringify({provider:'synthetic23-second fixture; no paid calls',results,health}));
  } finally { server.kill('SIGTERM');await exited;await rm(state,{recursive:true,force:true}); }
});
