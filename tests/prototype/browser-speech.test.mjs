import assert from 'node:assert/strict';
import { after, test } from 'node:test';
import { speakWithBrowserSpeech, stopBrowserSpeech } from '../../src/utils/browserSpeech.ts';

let spoken = [], behaviour;
const arabic = { name: 'Arabic test voice', lang: 'ar-EG', localService: true };
const english = { name: 'English test voice', lang: 'en-US', localService: true };
function setup(voices, speak) {
  spoken = []; behaviour = speak;
  globalThis.window = {
    SpeechSynthesisUtterance: class { constructor(text) { this.text = text; } },
    speechSynthesis: {
      getVoices: () => voices,
      speak: utterance => { spoken.push(utterance); behaviour?.(utterance); },
      cancel: () => {}, addEventListener: () => {}, removeEventListener: () => {},
    },
    setTimeout: (cb, ms) => setTimeout(cb, ms === 2500 ? 25 : ms), clearTimeout,
  };
}
after(() => { delete globalThis.window; });

test('Arabic text never falls back to an English device voice', async () => {
  setup([english]);
  const result = await speakWithBrowserSpeech({ text: 'محتاج مساعدة قرب بيتي GPS', fallbackLang: 'en', rate: 1 });
  assert.equal(result.started, false);
  assert.equal(result.reason, 'no_voice');
  assert.equal(result.langTag, 'ar-EG');
  assert.equal(spoken.length, 0);
});
test('speech is reported started only after the actual onstart event', async () => {
  setup([arabic]);
  let resolved = false;
  const promise = speakWithBrowserSpeech({ text: 'أهلاً بك', fallbackLang: 'ar', rate: 1 }).then(r => { resolved = true; return r; });
  await new Promise(r => setTimeout(r, 1));
  assert.equal(resolved, false);
  assert.equal(spoken[0].voice, arabic);
  spoken[0].onstart();
  assert.equal((await promise).started, true);
  spoken[0].onend();
});
test('a silent speech engine returns a useful failure rather than a false success', async () => {
  setup([arabic]);
  const result = await speakWithBrowserSpeech({ text: 'أهلاً بك', fallbackLang: 'ar', rate: 1 });
  assert.equal(result.reason, 'not_started');
  assert.equal(result.started, false);
});
test('closing or superseding speech suppresses stale callbacks', async () => {
  let ended = 0;
  setup([arabic], u => u.onstart());
  const result = await speakWithBrowserSpeech({ text: 'أهلاً بك', fallbackLang: 'ar', rate: 1, onEnd: () => ended++ });
  assert.equal(result.started, true);
  stopBrowserSpeech();
  spoken[0].onend();
  assert.equal(ended, 0);
});
test('a request cancelled during voice loading never starts playback', async () => {
  setup([arabic]);
  const result = await speakWithBrowserSpeech({ text: 'أهلاً بك', fallbackLang: 'ar', rate: 1, isCurrent: () => false });
  assert.equal(result.reason, 'cancelled');
  assert.equal(spoken.length, 0);
});
