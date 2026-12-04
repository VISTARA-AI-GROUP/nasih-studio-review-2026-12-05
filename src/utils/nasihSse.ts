export interface ParsedSseEvent {
  event: string;
  data: unknown;
}

/**
 * Normalizes CRLF/CR line endings, ignores SSE comment keepalives (: ...),
 * and extracts complete event/data payloads from a buffered chunk.
 */
export function consumeSseBuffer(
  existingBuffer: string,
  incomingChunk: string,
  flushEnd = false
): { events: ParsedSseEvent[]; remainingBuffer: string } {
  const normalizedIncoming = incomingChunk.replace(/\r\n/g, '\n').replace(/\r/g, '\n');
  let buffer = `${existingBuffer}${normalizedIncoming}`;
  const parts = buffer.split('\n\n');

  let remainingBuffer = '';
  if (flushEnd) {
    remainingBuffer = '';
  } else {
    remainingBuffer = parts.pop() ?? '';
  }

  const events: ParsedSseEvent[] = [];
  for (const frame of parts) {
    const trimmed = frame.trim();
    if (!trimmed) continue;
    const lines = frame.split('\n');
    let evName = 'message';
    const dataLines: string[] = [];
    for (const line of lines) {
      if (!line || line.startsWith(':')) continue;
      if (line.startsWith('event:')) evName = line.slice(6).trim();
      else if (line.startsWith('data:')) dataLines.push(line.slice(5).trim());
    }
    if (dataLines.length === 0) continue;
    try {
      const parsed = JSON.parse(dataLines.join('\n')) as unknown;
      events.push({ event: evName, data: parsed });
    } catch {
      // Skip malformed partial frame
    }
  }

  return { events, remainingBuffer };
}
