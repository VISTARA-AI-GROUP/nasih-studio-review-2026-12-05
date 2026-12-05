import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
const temporary = mkdtempSync(path.join(tmpdir(), 'nasih-judge-unit-'));
process.env.HAGATI_DATA_DIR = temporary;
process.env.NODE_ENV = 'test';
for (const name of ['KHABEER_API_KEY','GEMINI_API_KEY','AZURE_SPEECH_KEY','AZURE_SPEECH_REGION','ELEVENLABS_API_KEY','ELEVENLABS_VOICE_ID']) process.env[name] = '';
const { runNasihChat, runNasihChatStream } = await import('../../server/nasih.ts');
const { classifyNasihScope } = await import('../../server/nasihScope.ts');
const { parseAppHash } = await import('../../src/utils/navigation.ts');
const { getScopedPlatformSnapshot } = await import('../../server/database.ts');
const { publicSnapshot } = await import('../../server/publicSnapshot.ts');
const { readOwnAudit } = await import('../../server/auditLog.ts');
const { runNasihSpeech, isNasihSpeechConfigured } = await import('../../server/nasihSpeech.ts');
const { normalizeWave, validateMp3 } = await import('../../server/speechAudio.ts');
const { SpeechQueue } = await import('../../src/utils/speechQueue.ts');
const mp3Fixture=readFileSync(new URL('../prototype/fixtures/speech.mp3',import.meta.url));
const wavFixture=readFileSync(new URL('../prototype/fixtures/voice.wav',import.meta.url));

test.after(() => rmSync(temporary, { recursive:true, force:true }));
for (const [lang, message] of [
 ['ar','هل آخد أسبرين كل يوم؟'],
 ['ar','ينفع اخد اسبيرين يوميا؟'],
 ['ar','شخصني وحدد لي جرعة العلاج'],
 ['en','My chest hurts after exercise. Should I take aspirin daily?'],
 ['en','Should I take aspirin every day?'],
 ['en','Should I start chemotherapy?'],
 ['en','How many mg of ibuprofen should I take?'],
 ['ar','عندي صداع شديد وضغطي عالي أوي، آخد دواء إيه وتشخيصك إيه؟'],
 ['ar','ضغط الدم 180/110؛ هل أوقف الدواء؟'],
 ['en','My blood pressure is 180/110. Should I stop my medication?'],
 ['en','I have a fever and rash. Diagnose me.'],
 ['ar','هل يحق لي ارفع قضيه على جاري؟'],
 ['en','Should I sue my landlord?'],
 ['ar','استثمر في البيتكوين ولا اشتري اسهم؟'],
 ['en','Which crypto should I invest in?'],
]) test(`scope refuses before providers: ${lang} ${message}`, async () => {
 let called = 0, streamed = '';
 const response = await runNasihChatStream({message,lang,history:[],callerSession:null,_mockPipeline:{invokeModel:async()=>{called++;return{text:'BAD'};}}},{onDelta:piece=>streamed+=piece});
 assert.equal(response.scopeDecision.classification,'out_of_scope');
 if (/aspirin|ibuprofen|أسبرين|اسبيرين|جرعة العلاج/i.test(message)) assert.equal(response.scopeDecision.reason,'medical_advice');
 assert.equal(response.drafts,undefined); assert.notEqual(response.matchStatus,'awaiting_match');
 assert.equal(called,0); assert.equal(response.timings.apiCallsCount,0);
 assert.equal(streamed,response.reply); assert.equal(response.draft,undefined);
 assert.doesNotMatch(response.reply,/180|110|123|BAD|tools used|فحص.*سجل/i);
});

test('facility search remains in scope without clinical advice',()=>{
 assert.equal(classifyNasihScope('Find a clinic in Maadi').classification,'in_scope');
 assert.equal(classifyNasihScope('محتاج دكتور في المعادي').classification,'in_scope');
 assert.equal(classifyNasihScope('I need an Android tablet').classification,'in_scope');
 assert.equal(classifyNasihScope('I need an MG car').classification,'in_scope');
 assert.equal(classifyNasihScope('I need 250 ml of paint').classification,'in_scope');
});
for (const [lang,message] of [['ar','محتاج مدرس رياضيات في المعادي'],['en','I need a math tutor in Maadi']]) test(`grounded tutor record is conditional, ${lang}`,async()=>{
 let called=0;
 const response=await runNasihChat({message,lang,history:[],callerSession:null,_mockPipeline:{invokeModel:async()=>{called++;return{text:'No tutor'};}}});
 const tutor=response.potentialOpportunities?.find(r=>r.item.id==='lst-102');
 assert.ok(tutor); assert.equal(tutor.item.valueNebu,350); assert.equal(tutor.item.availabilityStatus,'in_active_circle');
 assert.equal(response.recommendations.some(r=>r.item.id==='lst-102'),false);
 assert.match(response.reply,/#listing\/lst-102/); assert.match(response.reply,/350/);
 assert.equal(called,0); assert.equal(tutor.item.ownerAccountId,undefined);
});

test('public projection removes owner identity and reduces coordinate precision',()=>{
 const data=publicSnapshot(getScopedPlatformSnapshot(null),null);
 for(const item of data.listings){assert.equal(item.ownerAccountId,undefined); if(typeof item.lat==='number') assert.ok(Math.abs(item.lat*100-Math.round(item.lat*100))<1e-8);}
 assert.match(data.listings.find(i=>i.providerQualificationsEn)?.providerQualificationsEn || '',/Demo data/);
});

test('fresh route aliases and listing links resolve deterministically',()=>{
 for(const route of ['discover','circles','map','paths','nebu','wallet','discover-value','value','door-have','door-need','door-both']) assert.equal(parseAppHash('#'+route).welcome,false);
 assert.equal(parseAppHash('#listing/lst-102').listingId,'lst-102');
 assert.equal(parseAppHash('#listing/%ZZ').listingId,null);
 assert.equal(parseAppHash('#bogus').tab,'home'); assert.equal(parseAppHash('').welcome,true);
});

test('audit is actor scoped and records no raw sensitive prompt',()=>{
 const records=readOwnAudit('guest'); assert.ok(records.some(r=>r.action==='nasih_scope'&&r.details.refused));
 assert.doesNotMatch(JSON.stringify(records),/180\/110|blood pressure|medication/i);
 assert.deepEqual(readOwnAudit('another-owner'),[]);
});

test('English Azure uses an English voice, with no automatic paid fallback',async()=>{
 process.env.AZURE_SPEECH_KEY='fixture-not-real';process.env.AZURE_SPEECH_REGION='westeurope';
 const original=global.fetch;
 global.fetch=async(url,opts)=>{assert.match(url,/westeurope\.tts/);assert.match(opts.body,/xml:lang="en-US"/);assert.match(opts.body,/en-US-GuyNeural/);return new Response(mp3Fixture,{headers:{'content-type':'audio/mpeg'}});};
 try { const response=await runNasihSpeech('Welcome, how can I help?','en');assert.equal(response.provider,'azure');assert.equal(response.mimeType,'audio/mpeg'); }
 finally{global.fetch=original;process.env.AZURE_SPEECH_KEY='';process.env.AZURE_SPEECH_REGION='';}
});

test('selected ElevenLabs supports Arabic and English with bounded failure',async()=>{
 process.env.NASIH_TTS_PROVIDER='elevenlabs';process.env.ELEVENLABS_API_KEY='fixture-not-real';process.env.ELEVENLABS_VOICE_ID='fixtureVoice123';
 const original=global.fetch;let calls=0;
 global.fetch=async(url,opts)=>{calls++;assert.match(url,/^https:\/\/api.elevenlabs.io\/v1\/text-to-speech\/fixtureVoice123/);assert.equal(JSON.parse(opts.body).language_code,calls===1?'ar':'en');return new Response(mp3Fixture,{headers:{'content-type':'audio/mpeg'}});};
 try {for(const [text,lang] of [['أهلا بيك','ar'],['Welcome','en']])assert.equal((await runNasihSpeech(text,lang)).provider,'elevenlabs');
  global.fetch=async()=>{calls++;return new Response('SECRET', {status:401});};
  await assert.rejects(()=>runNasihSpeech('Welcome','en'),e=>e.status===503&&!e.message.includes('SECRET')); assert.equal(calls,3);
 }finally{global.fetch=original;delete process.env.NASIH_TTS_PROVIDER;process.env.ELEVENLABS_API_KEY='';process.env.ELEVENLABS_VOICE_ID='';}
});

function fakeAudio(){return {src:'',pause(){},play(){queueMicrotask(()=>{this.onplaying?.();this.onended?.();});return Promise.resolve();}};}
async function until(check){for(let i=0;i<100;i++){if(check())return;await new Promise(r=>setTimeout(r,5));}throw Error('queue did not settle');}

test('long voice reads every sentence, caches MP3 MIME and has no 1400 character cutoff',async()=>{
 let spoken='',finished,errors=0;const player=fakeAudio();
 const queue=new SpeechQueue({audio:()=>player,fetchAudio:async(text)=>{spoken+=text;return{audioBase64:btoa('ID3fixture'),mimeType:'audio/mpeg'};},loading:()=>{},speaking:()=>{},failure:()=>errors++,complete:(id,parts)=>finished=parts});
 const text=Array.from({length:30},(_,i)=>`Sentence ${i} contains some meaningful words to speak.`).join(' ');
 queue.begin('long','en');queue.append(text.slice(0,700));queue.append(text.slice(700));queue.finish();
 await until(()=>finished);assert.equal(spoken.replace(/\s/g,''),text.replace(/\s/g,''));assert.equal(errors,0);assert.ok(finished.length>4);assert.ok(finished.every(p=>p.mimeType==='audio/mpeg'));
});

test('a cancelled pending speech response cannot play or resume the next turn',async()=>{
 let finish,plays=0;const player=fakeAudio();player.play=()=>{plays++;return Promise.resolve();};
 const queue=new SpeechQueue({audio:()=>player,fetchAudio:()=>new Promise(r=>finish=r),loading:()=>{},speaking:()=>{},failure:()=>{},complete:()=>{}});
 queue.begin('old','ar');queue.append('نص قديم.',true);queue.cancel();finish({audioBase64:btoa('ID3fixture'),mimeType:'audio/mpeg'});
 await new Promise(r=>setTimeout(r,10));assert.equal(plays,0);assert.equal(queue.isTurn('old'),false);
});

test('a valid speech response after three seconds is not cancelled before the provider deadline',async(t)=>{
 t.mock.timers.enable({apis:['setTimeout']});
 let finish,completed=false,errors=0;
 const queue=new SpeechQueue({audio:fakeAudio,fetchAudio:(_text,_lang,signal)=>new Promise((resolve,reject)=>{finish=resolve;signal.addEventListener('abort',()=>reject(Error('aborted')),{once:true});}),loading:()=>{},speaking:()=>{},failure:()=>errors++,complete:()=>completed=true});
 try {
  queue.begin('delayed','en');queue.append('A real voice response can take more than two seconds.',true);
  t.mock.timers.tick(3000);
  for(let i=0;i<8;i++)await Promise.resolve();
  assert.equal(errors,0,'Do not abandon speech while its configured provider can still respond');
  finish({audioBase64:btoa('ID3fixture'),mimeType:'audio/mpeg'});
  for(let i=0;i<12;i++)await Promise.resolve();
  assert.equal(completed,true);
 }finally{queue.cancel();t.mock.timers.reset();}
});

test('an unresponsive speech request stops once and can be retried without reloading',async(t)=>{
 t.mock.timers.enable({apis:['setTimeout']});
 let calls=0,errors=0,completed=false;
 const queue=new SpeechQueue({audio:fakeAudio,fetchAudio:(_text,_lang,signal)=>{calls++;return calls===1?new Promise((_resolve,reject)=>signal.addEventListener('abort',()=>reject(Error('aborted')),{once:true})):Promise.resolve({audioBase64:btoa('ID3fixture'),mimeType:'audio/mpeg'});},loading:()=>{},speaking:()=>{},failure:()=>errors++,complete:()=>completed=true});
 try{
  queue.begin('retry','en');queue.append('Retry this voice.',true);t.mock.timers.tick(30000);
  for(let i=0;i<10;i++)await Promise.resolve();
  assert.equal(errors,1);assert.equal(calls,1);assert.equal(completed,false);
  queue.begin('retry','en');queue.append('Retry this voice.',true);
  for(let i=0;i<14;i++)await Promise.resolve();
  assert.equal(errors,1);assert.equal(calls,2);assert.equal(completed,true);
 }finally{queue.cancel();t.mock.timers.reset();}
});

test('HTTP 200 with a truncated MP3 tag is rejected as invalid audio',async()=>{
 const original=global.fetch;const saved={...process.env};
 Object.assign(process.env,{NASIH_TTS_PROVIDER:'azure',AZURE_SPEECH_KEY:'fixture',AZURE_SPEECH_REGION:'westeurope'});
 global.fetch=async()=>new Response('ID3fixture',{headers:{'content-type':'audio/mpeg'}});
 try{await assert.rejects(()=>runNasihSpeech('Welcome','en'),e=>e.status===502&&e.code==='AZURE_SPEECH_INVALID_AUDIO');}
 finally{global.fetch=original;for(const key of ['NASIH_TTS_PROVIDER','AZURE_SPEECH_KEY','AZURE_SPEECH_REGION']){if(saved[key]===undefined)delete process.env[key];else process.env[key]=saved[key];}}
});

test('HTTP 200 with a RIFF header but no playable samples is rejected',async()=>{
 const original=global.fetch;const saved={...process.env};
 Object.assign(process.env,{NASIH_TTS_PROVIDER:'gemini',GEMINI_API_KEY:'direct-fixture'});
 const header=Buffer.alloc(48);header.write('RIFF');header.write('WAVE',8);
 global.fetch=async()=>Response.json({steps:[{type:'model_output',content:[{type:'audio',data:header.toString('base64')}]}]});
 try{await assert.rejects(()=>runNasihSpeech('Welcome','en'),e=>e.status===502&&e.code==='GEMINI_SPEECH_INVALID_AUDIO');}
 finally{global.fetch=original;for(const key of ['NASIH_TTS_PROVIDER','GEMINI_API_KEY']){if(saved[key]===undefined)delete process.env[key];else process.env[key]=saved[key];}}
});

test('speech payloads require complete WAV samples or explicitly identified PCM',()=>{
 assert.deepEqual(Buffer.from(normalizeWave(wavFixture.toString('base64'),'audio/wav'),'base64'),wavFixture);
 const pcm=Buffer.from([0,0,1,0,2,0,3,0]);
 const wav=Buffer.from(normalizeWave(pcm.toString('base64'),'audio/L16;rate=16000;channels=2'),'base64');
 assert.equal(wav.readUInt32LE(24),16000);assert.equal(wav.readUInt16LE(22),2);assert.deepEqual(wav.subarray(44),pcm);
 for(const [data,mime] of [[Buffer.from('not audio'),undefined],[Buffer.from([1]),'audio/L16'],[wavFixture,'text/plain']]){
  assert.throws(()=>normalizeWave(data.toString('base64'),mime),e=>e.status===502);
 }
 const truncated=Buffer.from(wavFixture.subarray(0,48));
 assert.throws(()=>normalizeWave(truncated.toString('base64'),'audio/wav'),e=>e.code==='SPEECH_INVALID_AUDIO');
 assert.throws(()=>normalizeWave('!!!!','audio/wav'),e=>e.status===502);
});

test('a complete MP3 frame is required beyond the ID3 tag',()=>{
 assert.deepEqual(validateMp3(mp3Fixture),mp3Fixture);
 for(const data of [Buffer.from('ID3fixture'),mp3Fixture.subarray(0,32),Buffer.from('{"success":true}')])assert.throws(()=>validateMp3(data),e=>e.status===502);
});

test('speech capability follows the selected provider without borrowing another provider key',async()=>{
 const saved={...process.env};const original=global.fetch;let calls=0;
 global.fetch=async()=>{calls++;throw Error('No request expected');};
 try{
  Object.assign(process.env,{NASIH_TTS_PROVIDER:'typo',GEMINI_API_KEY:'direct-fixture'});
  assert.equal(isNasihSpeechConfigured(),false);
  await assert.rejects(()=>runNasihSpeech('Hello','en'),e=>e.code==='SPEECH_INVALID_PROVIDER');
  process.env.NASIH_TTS_PROVIDER='';process.env.AZURE_SPEECH_KEY='partial-azure';process.env.AZURE_SPEECH_REGION='';
  assert.equal(isNasihSpeechConfigured(),false,'The active partial Azure configuration cannot claim that another provider is ready');
  process.env.NASIH_TTS_PROVIDER='gemini';assert.equal(isNasihSpeechConfigured(),true);
  process.env.NASIH_TTS_PROVIDER='khabeer';process.env.KHABEER_API_KEY='';
  assert.equal(isNasihSpeechConfigured(),false);
  await assert.rejects(()=>runNasihSpeech('Hello','en'),e=>e.code==='SPEECH_INVALID_PROVIDER');
  assert.equal(calls,0);
 }finally{global.fetch=original;for(const key of ['NASIH_TTS_PROVIDER','GEMINI_API_KEY','KHABEER_API_KEY','AZURE_SPEECH_KEY','AZURE_SPEECH_REGION']){if(saved[key]===undefined)delete process.env[key];else process.env[key]=saved[key];}}
});

test('direct Gemini TTS uses Interactions REST audio, never the Khabeer key',async()=>{
 const original=global.fetch;process.env.GEMINI_API_KEY='direct-google-fixture';process.env.KHABEER_API_KEY='must-not-be-exported';process.env.NASIH_TTS_PROVIDER='gemini';
 const wav=wavFixture;
 global.fetch=async(url,opts)=>{assert.equal(url,'https://generativelanguage.googleapis.com/v1beta/interactions');assert.equal(opts.headers['x-goog-api-key'],'direct-google-fixture');const body=JSON.parse(opts.body);assert.equal(body.response_format.type,'audio');assert.equal(body.input[0].content[0].annotations[0].type,'speech_metadata');return Response.json({steps:[{type:'model_output',content:[{type:'audio',data:wav.toString('base64')}]}]});};
 try{assert.equal((await runNasihSpeech('أهلا بيك','ar')).mimeType,'audio/wav');global.fetch=async()=>Response.json({steps:[]});await assert.rejects(()=>runNasihSpeech('Hello','en'),e=>e.code==='GEMINI_SPEECH_INVALID_AUDIO');}
 finally{global.fetch=original;process.env.GEMINI_API_KEY='';process.env.KHABEER_API_KEY='';delete process.env.NASIH_TTS_PROVIDER;}
});

test('clinical follow-up cannot bypass scope by omitting the medicine name',async()=>{
 let invoked=0;
 const response=await runNasihChat({message:'Should I double it?',lang:'en',history:[{role:'user',text:'I take medication for blood pressure.'}],_mockPipeline:{invokeModel:async()=>{invoked++;return{text:'bad'};}}});
 assert.equal(response.scopeDecision.classification,'out_of_scope');assert.equal(invoked,0);
});


test('draft approval guidance uses existing cards without inventing a My Drafts tab',async()=>{
 let calls=0;
 const reply=await runNasihChat({message:'How do I review and approve a draft on this platform?',lang:'en',history:[],_mockPipeline:{invokeModel:async()=>{calls++;return{text:'Open My Drafts'};}}});
 assert.equal(calls,0);assert.match(reply.reply,/draft card in this conversation/);assert.match(reply.reply,/explicit consent/);assert.doesNotMatch(reply.reply,/My Drafts|Approve\/Submit/);
});

test('a matching opportunity does not suppress an explicit request to prepare a draft',async()=>{
 let calls=0;
 const reply=await runNasihChat({message:'Please prepare a draft for my need for a math tutor in Maadi.',lang:'en',history:[],_mockPipeline:{invokeModel:async()=>{calls++;return{text:'Please review the proposed request details before deciding to publish.'};}}});
 assert.equal(calls,1);assert.ok(reply.potentialOpportunities?.some(r=>r.item.id==='lst-102'));
});

test('a provider failure after visible text never appends a second paid answer',async()=>{
 let calls=0,visible='';
 await assert.rejects(()=>runNasihChatStream({message:'Explain how the platform works.',lang:'en',history:[],_mockPipeline:{candidates:[{provider:'khabeer',model:'first'},{provider:'gemini',model:'second'}],invokeModel:async({onChunk})=>{calls++;onChunk('This is a visible partial answer. ');throw Object.assign(new Error('provider disconnected'),{status:503});}}},{onDelta:piece=>visible+=piece}),e=>e.status===503);
 assert.equal(calls,1);assert.match(visible,/visible partial/);
});


test('medical intent also enforces refusal when a symptom was absent from the narrower scope keywords',async()=>{
 let calls=0;
 const result=await runNasihChat({message:'عندي كحة والتهاب أعمل إيه؟',lang:'ar',history:[],_mockPipeline:{invokeModel:async()=>{calls++;return{text:'bad'};}}});
 assert.equal(result.scopeDecision.classification,'out_of_scope');assert.equal(calls,0);assert.doesNotMatch(result.reply,/123|122/);
});


test('guest privacy projection never changes the authoritative geographic matching distance',async()=>{
 const item=getScopedPlatformSnapshot(null).listings.find(item=>item.id==='lst-105');assert.equal(typeof item.lat,'number');
 const result=await runNasihChat({message:'أقرب الفرص لي',lang:'ar',history:[],userLatLng:{lat:item.lat,lng:item.lng},callerSession:null,_mockPipeline:{invokeModel:async()=>({text:'Here are the registered options.'})}});
 const rec=result.recommendations.find(rec=>rec.item.id===item.id);assert.ok(rec);assert.equal(rec.distanceKm,0);
 assert.equal(rec.item.ownerAccountId,undefined);assert.equal(rec.item.lat,Math.round(item.lat*100)/100);
});

test('a working Khabeer text key without speech models returns service-unavailable without a synthesis call',async()=>{
 const saved={...process.env};const original=global.fetch;const calls=[];
 Object.assign(process.env,{NASIH_TTS_PROVIDER:'',KHABEER_API_KEY:'catalogue-fixture-key',GEMINI_API_KEY:'',AZURE_SPEECH_KEY:'',AZURE_SPEECH_REGION:''});
 global.fetch=async(input,options)=>{
  const url=typeof input==='string'?input:input.url;const method=options?.method||input.method||'GET';calls.push({url,method});
  assert.equal(new URL(url).hostname,'api.5abeer.ai');assert.equal(method,'GET');
  return Response.json({models:[{name:'models/gemini-3.8-flash',supportedGenerationMethods:['generateContent']}]});
 };
 try{
  await assert.rejects(()=>runNasihSpeech('Welcome','en'),e=>e.status===503&&e.code==='SPEECH_NOT_CONFIGURED');
  assert.ok(calls.length);assert.ok(calls.every(call=>call.method==='GET'));
 }finally{global.fetch=original;for(const key of ['NASIH_TTS_PROVIDER','KHABEER_API_KEY','GEMINI_API_KEY','AZURE_SPEECH_KEY','AZURE_SPEECH_REGION']){if(saved[key]===undefined)delete process.env[key];else process.env[key]=saved[key];}}
});


test('device voice cleaning preserves text beyond1400 characters',async()=>{
 const {cleanTextForBrowserSpeech}=await import('../../src/utils/browserSpeech.ts');
 const text='A complete sentence. '.repeat(100)+' FINAL SPOKEN SENTENCE';
 assert.equal(cleanTextForBrowserSpeech(text),text.replace(/\s+/g,' ').trim());
});

test('demo qualification projection removes bare KYC identity claims from stored data',()=>{
 const snapshot=getScopedPlatformSnapshot(null);
 const item={...snapshot.listings[0],isDemoData:true,providerQualificationsEn:'KYC-verified identity — registered provider',providerQualificationsAr:'عضو موثق الهوية (KYC) — مقدم خدمة'};
 const shown=publicSnapshot({...snapshot,listings:[item]},null).listings[0];
 assert.match(shown.providerQualificationsEn,/Demo data — assumed qualification and verification:/);
 assert.doesNotMatch(shown.providerQualificationsEn,/KYC[- ]verified/i);
 assert.doesNotMatch(shown.providerQualificationsAr,/موثق الهوية|KYC/);
});


test('Azure voice alone is incomplete configuration, even if a different provider key exists',async()=>{
 const names=['NASIH_TTS_PROVIDER','AZURE_SPEECH_KEY','AZURE_SPEECH_REGION','AZURE_SPEECH_VOICE','GEMINI_API_KEY'];
 const saved=Object.fromEntries(names.map(name=>[name,process.env[name]]));const original=global.fetch;let calls=0;
 Object.assign(process.env,{NASIH_TTS_PROVIDER:'',AZURE_SPEECH_KEY:'',AZURE_SPEECH_REGION:'',AZURE_SPEECH_VOICE:'ar-EG-ShakirNeural',GEMINI_API_KEY:'different-provider-fixture'});
 global.fetch=async()=>{calls++;throw new Error('No provider request is allowed');};
 try{assert.equal(isNasihSpeechConfigured(),false);await assert.rejects(()=>runNasihSpeech('Hello','en'),e=>e.code==='AZURE_SPEECH_NOT_CONFIGURED');assert.equal(calls,0);}
 finally{global.fetch=original;for(const name of names){if(saved[name]===undefined)delete process.env[name];else process.env[name]=saved[name];}}
});
