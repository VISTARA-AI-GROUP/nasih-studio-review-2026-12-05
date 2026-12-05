// Test-only preload: synthetic provider; no billable request or real key is used.
import { setTimeout as delay } from 'node:timers/promises';
const realFetch = globalThis.fetch;
globalThis.fetch = async (url, options) => {
  const address = String(url);
  if (!address.startsWith('https://api.5abeer.ai/')) return realFetch(url, options);
  if (address.endsWith('/models')) return Response.json({ models: [{
    name: 'models/gemini-2.5-pro', displayName: 'Synthetic chat fixture',
    supportedGenerationMethods: ['generateContent'],
  }] });
  await delay(23_000, undefined, { signal: options?.signal });
  return Response.json({ candidates: [{ content: { role: 'model', parts: [{
    text: 'I can help describe the wheelchair you need and the delivery location.',
  }] }, finishReason: 'STOP' }] });
};
