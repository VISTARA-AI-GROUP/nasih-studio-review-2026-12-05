// Test-only preload. Production does not import this module or accept a custom endpoint.
import { readFileSync } from 'node:fs';
const mp3 = readFileSync(new URL('./fixtures/speech.mp3', import.meta.url));
const realFetch = globalThis.fetch;
globalThis.fetch = (url, options) => {
  if (String(url) === 'https://westeurope.tts.speech.microsoft.com/cognitiveservices/v1') {
    return Promise.resolve(new Response(mp3, { headers: { 'content-type': 'audio/mpeg' } }));
  }
  return realFetch(url, options);
};
