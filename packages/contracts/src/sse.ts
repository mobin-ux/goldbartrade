/** One `text/event-stream` frame (comments and `retry:` lines are dropped). */
export interface SseFrame {
  id: string | null;
  event: string;
  data: string;
}

/**
 * Incremental parser for server-sent events, for clients that read the stream with `fetch` (so
 * they can send the device and CSRF headers EventSource cannot). Feed it decoded text chunks.
 */
export function createSseParser(onFrame: (frame: SseFrame) => void): (chunk: string) => void {
  let buffer = '';
  return (chunk) => {
    buffer += chunk.replace(/\r\n?/g, '\n');
    let end: number;
    while ((end = buffer.indexOf('\n\n')) >= 0) {
      const block = buffer.slice(0, end);
      buffer = buffer.slice(end + 2);
      let id: string | null = null;
      let event = 'message';
      const data: string[] = [];
      for (const line of block.split('\n')) {
        if (line === '' || line.startsWith(':')) continue;
        const colon = line.indexOf(':');
        const field = colon < 0 ? line : line.slice(0, colon);
        const value = colon < 0 ? '' : line.slice(colon + 1).replace(/^ /, '');
        if (field === 'id') id = value;
        else if (field === 'event') event = value;
        else if (field === 'data') data.push(value);
      }
      if (data.length > 0) onFrame({ id, event, data: data.join('\n') });
    }
  };
}
