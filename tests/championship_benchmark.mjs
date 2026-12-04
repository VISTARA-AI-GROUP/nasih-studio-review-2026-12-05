import fs from 'fs';

async function runBenchmark() {
  const cases = [
    { name: 'Platform Intro', msg: 'إزاي أستفيد من التطبيق؟', history: [] },
    { name: 'Greeting', msg: 'صباح الخير يا ناصح، إزيك؟', history: [] },
    { name: 'Direct Need', msg: 'عندي لابتوب ديل محتاج تصليح شاشة في المعادي', history: [] },
    { name: 'Direct Have', msg: 'معايا دريل بوش جديد للتبادل مع ماكينة قهوة', history: [] },
    { name: 'Escrow Question', msg: 'يعني إيه ضمان ماعت وعملة نبو؟', history: [] },
  ];

  console.log('--- STARTING NASIH BENCHMARK ---');
  for (const c of cases) {
    const t0 = Date.now();
    try {
      const res = await fetch('http://localhost:3000/api/nasih/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ message: c.msg, history: c.history })
      });
      const data = await res.json();
      const s = ((Date.now() - t0) / 1000).toFixed(2);
      const words = (data.reply || '').split(/\s+/).filter(Boolean).length;
      const lines = (data.reply || '').split('\n').filter(Boolean).length;
      console.log(`[${c.name}] ${s}s | Mode: ${data.executionMode} | Model: ${data.modelUsed} | Words: ${words} | Lines: ${lines} | WebSources: ${data.webSources?.length || 0}`);
      console.log('Sample:', (data.reply || '').slice(0, 100).replace(/\n/g, ' '));
    } catch(err) {
      console.log(`[${c.name}] ERROR: ${err.message}`);
    }
  }
}

async function testAudioTranscription() {
  console.log('--- TESTING AUDIO TRANSCRIBE & TTS ---');
  const audioPath = 'tests/test_speech.wav';
  if (!fs.existsSync(audioPath)) {
    console.log('Audio file not found');
    return;
  }
  const b64 = fs.readFileSync(audioPath).toString('base64');
  const t0 = Date.now();
  try {
    const res = await fetch('http://localhost:3000/api/nasih/transcribe', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ audioBase64: b64, mimeType: 'audio/wav' })
    });
    const data = await res.json();
    const s = ((Date.now() - t0) / 1000).toFixed(2);
    console.log(`[STT Audio] ${s}s | Lang: ${data.detectedLang} | Model: ${data.modelUsed} | Transcript: "${data.transcript}"`);
  } catch(err) {
    console.log(`[STT Audio] ERROR: ${err.message}`);
  }

  // Test TTS
  const t1 = Date.now();
  try {
    const res = await fetch('http://localhost:3000/api/nasih/tts', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ text: 'أهلاً بيك في منصة حاجاتي ومحتاجاتي. الناس للناس.' })
    });
    const s = ((Date.now() - t1) / 1000).toFixed(2);
    const data = await res.json();
    console.log(`[TTS Audio] ${s}s | Status: ${res.status} | HasAudio: ${Boolean(data.audioBase64)} | BrowserFallback: ${Boolean(data.useBrowserSpeech)}`);
  } catch(err) {
    console.log(`[TTS Audio] ERROR: ${err.message}`);
  }
}

async function main() {
  await runBenchmark();
  await testAudioTranscription();
}
main();
