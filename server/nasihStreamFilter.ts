const HIDDEN_START_MARKERS = [
  '<<<DRAFTS_JSON>>>',
  '<<<DRAFT_JSON>>>',
  '[TRUSTED_SERVER_CONTEXT_START]',
  '[SYSTEM_AUTHORITY_LOCK]',
  '[LIVE_PLATFORM_DATA]',
  '[MATCH_ENGINE_RESULT',
  '<untrusted_external_search_data',
];

const INLINE_BLOCK_REGEX =
  /(<<<DRAFTS_JSON>>>[\s\S]*?(?:<<<END_DRAFTS>>>|$)|<<<DRAFT_JSON>>>[\s\S]*?(?:<<<END_DRAFT>>>|$))/g;

function findEarliestCompleteMarker(text: string): number {
  let earliest = -1;
  for (const marker of HIDDEN_START_MARKERS) {
    const idx = text.indexOf(marker);
    if (idx !== -1 && (earliest === -1 || idx < earliest)) {
      earliest = idx;
    }
  }
  return earliest;
}

/**
 * Computes the length of the longest suffix of `text` that is a strict non-empty prefix
 * of any hidden marker (so split chunks like "<<<DRA" + "FTS_JSON>>>" are held briefly until resolved).
 * Ordinary "<" or "<<< " (with a space or other char) resolves immediately and streams out normally.
 */
function trailingMarkerPrefixLength(text: string): number {
  let maxOverlap = 0;
  for (const marker of HIDDEN_START_MARKERS) {
    const maxCheck = Math.min(text.length, marker.length - 1);
    for (let len = 1; len <= maxCheck; len++) {
      if (text.endsWith(marker.slice(0, len)) && len > maxOverlap) {
        maxOverlap = len;
      }
    }
  }
  return maxOverlap;
}

/**
 * Strips any hidden draft/system blocks cleanly and enforces the exact adaptive word limit
 * (80 words standard/local_service, 180 words rich research/multi-image) identically for both
 * streaming and non-streaming responses so text never shrinks abruptly at stream end.
 */
export function stripHiddenBlocksAndCapWords(rawVisibleText: string, maxWords: number): string {
  const withoutBlocks = rawVisibleText.replace(INLINE_BLOCK_REGEX, '');
  let cleaned = withoutBlocks;
  const earliestMarker = findEarliestCompleteMarker(cleaned);
  if (earliestMarker !== -1) {
    cleaned = cleaned.slice(0, earliestMarker);
  }
  cleaned = cleaned.replace(/\r\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
  if (!cleaned) return '';

  const wordMatches = [...cleaned.matchAll(/\S+/g)];
  if (wordMatches.length <= maxWords) return cleaned;

  const cutoffMatch = wordMatches[maxWords - 1];
  const cutoffEnd = (cutoffMatch.index ?? 0) + cutoffMatch[0].length;
  return `${cleaned.slice(0, cutoffEnd).trim()}...`;
}

export class NasihStreamTextFilter {
  private readonly maxWords: number;
  private pending = '';
  private emittedText = '';
  private hiddenTriggered = false;
  private wordLimitReached = false;
  private emittedWordCount = 0;
  private endsInWord = false;

  constructor(options: { maxWords: number }) {
    this.maxWords = Math.max(1, options.maxWords);
  }

  pushChunk(chunk: string): string {
    if (!chunk || this.hiddenTriggered || this.wordLimitReached) {
      return '';
    }
    this.pending += chunk.replace(/\r\n/g, '\n');

    const markerIdx = findEarliestCompleteMarker(this.pending);
    if (markerIdx !== -1) {
      const safeBeforeMarker = this.pending.slice(0, markerIdx).replace(/\s+$/, '');
      this.pending = '';
      this.hiddenTriggered = true;
      return this.emitBoundedVisible(safeBeforeMarker, true);
    }

    const holdTagLen = trailingMarkerPrefixLength(this.pending);
    let readyEnd = this.pending.length - holdTagLen;
    while (readyEnd > 0 && /\s/.test(this.pending[readyEnd - 1])) {
      readyEnd -= 1;
    }
    if (readyEnd <= 0) {
      return '';
    }

    const ready = this.pending.slice(0, readyEnd);
    this.pending = this.pending.slice(readyEnd);
    return this.emitBoundedVisible(ready, false);
  }

  flush(): string {
    if (this.hiddenTriggered || this.wordLimitReached || !this.pending) {
      this.pending = '';
      return '';
    }
    const markerIdx = findEarliestCompleteMarker(this.pending);
    const tail = (markerIdx === -1 ? this.pending : this.pending.slice(0, markerIdx)).replace(/\s+$/, '');
    if (markerIdx !== -1) this.hiddenTriggered = true;
    this.pending = '';
    return this.emitBoundedVisible(tail, true);
  }

  getEmittedText(): string {
    return this.emittedText.trim();
  }

  private emitBoundedVisible(segment: string, isFinalFlush: boolean): string {
    if (!segment || this.wordLimitReached) return '';

    let out = '';
    let idx = 0;
    while (idx < segment.length) {
      const ch = segment[idx];
      const isWs = /\s/.test(ch);

      if (isWs) {
        if (!this.emittedText && !out) {
          idx++;
          continue;
        }
        this.endsInWord = false;
        out += ch;
        idx++;
      } else {
        let endIdx = idx + 1;
        while (endIdx < segment.length && !/\s/.test(segment[endIdx])) {
          endIdx++;
        }
        const token = segment.slice(idx, endIdx);

        if (!this.endsInWord) {
          if (this.emittedWordCount >= this.maxWords) {
            const trimmedCombined = (this.emittedText + out).trimEnd();
            const addedSuffix = trimmedCombined.endsWith('...') ? '' : '...';
            const deltaNeeded = trimmedCombined.slice(this.emittedText.length) + addedSuffix;
            this.emittedText = trimmedCombined + addedSuffix;
            this.wordLimitReached = true;
            return deltaNeeded;
          }
          this.emittedWordCount += 1;
          this.endsInWord = true;
        }

        out += token;
        idx = endIdx;
      }
    }

    if (!out) return '';
    if (isFinalFlush && !this.wordLimitReached) {
      const trimmedRight = out.replace(/\s+$/, '');
      if (!trimmedRight && !this.emittedText) return '';
      this.emittedText += trimmedRight;
      return trimmedRight;
    }
    this.emittedText += out;
    return out;
  }
}
