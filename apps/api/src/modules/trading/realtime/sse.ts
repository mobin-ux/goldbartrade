import type { FastifyReply, FastifyRequest } from 'fastify';
import type { EventBus, StreamEvent } from './event-bus.js';

const HEARTBEAT_MS = 15_000;
/** Streams close after this long so the client reconnects and the session guard runs again. */
const MAX_STREAM_MS = 15 * 60_000;

function frame(e: StreamEvent): string {
  return `id: ${e.id}\nevent: ${e.type}\ndata: ${JSON.stringify(e.data)}\n\n`;
}

/**
 * Opens a `text/event-stream` response fed by `bus`, filtered by `visible`. Resumes from the
 * `Last-Event-ID` header when the ring buffer still holds it; otherwise sends `resync` so the
 * client refetches (the 5 s polling fallback covers the gap either way).
 */
export function openEventStream(req: FastifyRequest, reply: FastifyReply, bus: EventBus, visible: (e: StreamEvent) => boolean): void {
  reply.hijack();
  const raw = reply.raw;
  const headers: Record<string, string | number | string[]> = {};
  for (const [k, v] of Object.entries(reply.getHeaders())) {
    if (v !== undefined) headers[k] = v;
  }
  raw.writeHead(200, {
    ...headers,
    'content-type': 'text/event-stream; charset=utf-8',
    'cache-control': 'no-store',
    connection: 'keep-alive',
    'x-accel-buffering': 'no',
  });
  raw.write('retry: 5000\n\n');

  const lastHeader = req.headers['last-event-id'];
  const lastEventId = typeof lastHeader === 'string' ? lastHeader : undefined;
  if (lastEventId) {
    const missed = bus.replay(lastEventId, visible);
    if (missed === null) raw.write(`event: resync\ndata: {}\n\n`);
    else for (const e of missed) raw.write(frame(e));
  } else {
    raw.write(': connected\n\n');
  }

  const unsubscribe = bus.subscribe((e) => {
    if (visible(e)) raw.write(frame(e));
  });
  const heartbeat = setInterval(() => raw.write(': ping\n\n'), HEARTBEAT_MS);
  const maxAge = setTimeout(() => raw.end(), MAX_STREAM_MS);
  heartbeat.unref();
  maxAge.unref();
  const untrack = bus.trackStream(() => raw.end());
  raw.on('close', () => {
    unsubscribe();
    untrack();
    clearInterval(heartbeat);
    clearTimeout(maxAge);
  });
}
