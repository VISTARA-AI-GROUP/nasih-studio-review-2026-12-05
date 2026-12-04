import { useEffect, useState } from 'react';
export interface RuntimeCapabilities {
  ttsConfigured: boolean; mapsConfigured: boolean; modelConfigured: boolean;
  placesConfigured: boolean; demoEnabled: boolean; browserMapsKey?: string;
}
export const EMPTY_CAPABILITIES: RuntimeCapabilities = { ttsConfigured: false, mapsConfigured: false, modelConfigured: false, placesConfigured: false, demoEnabled: false };
let cached: RuntimeCapabilities | null = null;
export function useCapabilities() {
  const [value, setValue] = useState(cached || EMPTY_CAPABILITIES);
  useEffect(() => {
    const controller = new AbortController();
    fetch('/api/health', { signal: controller.signal, credentials: 'same-origin' }).then(r => { if (!r.ok) throw new Error(); return r.json(); }).then(data => {
      const next = { ...EMPTY_CAPABILITIES };
      for (const key of ['ttsConfigured','mapsConfigured','modelConfigured','placesConfigured','demoEnabled'] as const) next[key] = data[key] === true;
      cached = next; setValue(next);
    }).catch(() => { /* uncertain capabilities remain off */ });
    return () => controller.abort();
  }, []);
  return value;
}
