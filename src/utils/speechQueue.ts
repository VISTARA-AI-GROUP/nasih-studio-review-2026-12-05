export interface SpeechAudio { audioBase64: string; mimeType: 'audio/wav' | 'audio/mpeg'; }
interface QueueOptions {
  fetchAudio: (text: string, lang: 'ar' | 'en', signal: AbortSignal) => Promise<SpeechAudio>;
  audio: () => HTMLAudioElement;
  loading: (id: string | null) => void;
  speaking: (id: string | null) => void;
  failure: (id: string, text: string) => void;
  complete: (id: string, chunks: SpeechAudio[]) => void;
}
/** Sequential, cancellable sentence playback. A cancelled generation can never resume. */
export class SpeechQueue {
  private epoch = 0;
  private id: string | null = null;
  private lang: 'ar' | 'en' = 'ar';
  private buffer = '';
  private fullText = '';
  private queue: string[] = [];
  private chunks: SpeechAudio[] = [];
  private pumping = false;
  private finished = false;
  private failed = false;
  private controller: AbortController | null = null;
  private stopPlayback: (() => void) | null = null;
  private options: QueueOptions;
  constructor(options: QueueOptions) { this.options = options; }
  isTurn(id: string) { return this.id === id; }
  cancel() {
    this.epoch++; this.controller?.abort(); this.stopPlayback?.();
    this.options.audio().pause(); this.queue = []; this.buffer = ''; this.id = null;
    this.pumping = false; this.options.loading(null); this.options.speaking(null);
  }
  begin(id: string, lang: 'ar' | 'en') {
    this.cancel(); this.id = id; this.lang = lang; this.finished = false; this.failed = false; this.fullText = ''; this.chunks = [];
  }
  append(text: string, final = false) {
    if (!this.id || this.failed) return;
    this.buffer += text; this.fullText += text;
    let match: RegExpMatchArray | null;
    while ((match = this.buffer.match(/^([\s\S]*?[.!?؟؛\n]+)(?:\s+|$)/))) {
      this.queue.push(match[1]); this.buffer = this.buffer.slice(match[0].length);
    }
    while (this.buffer.length > 400) {
      const space = this.buffer.lastIndexOf(' ', 400);
      const end = space > 0 ? space : 400;
      this.queue.push(this.buffer.slice(0, end)); this.buffer = this.buffer.slice(end).trimStart();
    }
    if (final) { if (this.buffer.trim()) this.queue.push(this.buffer); this.buffer = ''; this.finished = true; }
    void this.pump();
  }
  finish() { this.append('', true); }
  async replay(id: string, lang: 'ar' | 'en', chunks: SpeechAudio[]) {
    this.begin(id, lang); const epoch = this.epoch;
    try { for (const chunk of chunks) { if (epoch !== this.epoch) return; await this.play(chunk, epoch, id); } }
    catch { if (epoch === this.epoch) this.options.failure(id, ''); }
    finally { if (epoch === this.epoch) this.options.speaking(null); }
  }
  private async pump() {
    if (this.pumping || this.failed || !this.id) return;
    this.pumping = true;
    const epoch = this.epoch, id = this.id;
    try {
      while (this.queue.length && epoch === this.epoch) {
        const text = this.queue.shift()!.replace(/\[([^\]]+)\]\([^)]+\)/g, '$1').replace(/[#*_>`~|]/g, ' ').trim();
        if (!text) continue;
        const controller = new AbortController(); this.controller = controller;
        this.options.loading(id);
        // Provider budgets reach 20s (Azure); the latency target is not a cancellation deadline.
        const timeout = setTimeout(() => controller.abort(), 22_000);
        let chunk: SpeechAudio;
        try { chunk = await this.options.fetchAudio(text, this.lang, controller.signal); }
        finally { clearTimeout(timeout); }
        if (epoch !== this.epoch) return;
        this.options.loading(null); this.chunks.push(chunk);
        await this.play(chunk, epoch, id);
      }
      if (epoch === this.epoch && this.finished) { this.options.complete(id, this.chunks); this.options.speaking(null); }
    } catch {
      if (epoch === this.epoch) { this.failed = true; this.queue = []; this.options.loading(null); this.options.speaking(null); this.options.failure(id, this.fullText); }
    } finally { if (epoch === this.epoch) this.pumping = false; }
  }
  private play(chunk: SpeechAudio, epoch: number, id: string): Promise<void> {
    return new Promise((resolve, reject) => {
      const bytes = Uint8Array.from(atob(chunk.audioBase64), character => character.charCodeAt(0));
      const url = URL.createObjectURL(new Blob([bytes], { type: chunk.mimeType }));
      const audio = this.options.audio();
      let settled = false;
      const finish = (error?: unknown) => {
        if (settled) return; settled = true; clearTimeout(watchdog); URL.revokeObjectURL(url);
        audio.onended = null; audio.onerror = null; audio.onplaying = null; this.stopPlayback = null;
        error ? reject(error) : resolve();
      };
      const watchdog = setTimeout(() => finish(new Error('VOICE_PLAYBACK_TIMEOUT')), 60_000);
      this.stopPlayback = () => finish(new Error('VOICE_CANCELLED'));
      audio.src = url;
      audio.onplaying = () => { if (epoch === this.epoch) this.options.speaking(id); };
      audio.onended = () => finish(); audio.onerror = () => finish(new Error('VOICE_PLAYBACK_FAILED'));
      Promise.resolve(audio.play()).catch(finish);
    });
  }
}
