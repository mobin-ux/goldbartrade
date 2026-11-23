import { randomBytes } from 'node:crypto';
import { Injectable, type OnModuleDestroy } from '@nestjs/common';
import type { StreamEventType } from '@sharghi/contracts';
import type { JsonValue } from '../../../db/types.js';

export type StreamAudience = { kind: 'all' } | { kind: 'staff' } | { kind: 'customer'; customerId: string };

export interface StreamEvent {
  /** `<boot id>.<sequence>`: a Last-Event-ID from another process boot cannot be replayed. */
  id: string;
  seq: number;
  type: StreamEventType;
  audience: StreamAudience;
  data: JsonValue;
}

export type StreamListener = (event: StreamEvent) => void;

/** Ring buffer size for `Last-Event-ID` resume (P3-11). */
export const STREAM_BUFFER_SIZE = 256;

/**
 * In-process fan-out for server-sent events (ADR 0008). Single API instance in Phase 3: each
 * instance has its own bus fed by its own `StreamRelay`, so a client resumes on the instance it
 * reconnects to or resyncs. Events carry ids and customer-safe states only; clients refetch the
 * authoritative figures over the normal API.
 */
@Injectable()
export class EventBus implements OnModuleDestroy {
  readonly bootId = randomBytes(4).toString('hex');
  private seq = 0;
  private readonly ring: StreamEvent[] = [];
  private readonly listeners = new Set<StreamListener>();
  private readonly capacity = STREAM_BUFFER_SIZE;
  private readonly openStreams = new Set<() => void>();

  /** Registers an open stream's `end`; shutdown ends every stream so the HTTP server can close. */
  trackStream(end: () => void): () => void {
    this.openStreams.add(end);
    return () => this.openStreams.delete(end);
  }

  onModuleDestroy(): void {
    for (const end of [...this.openStreams]) end();
    this.openStreams.clear();
  }

  publish(type: StreamEventType, audience: StreamAudience, data: JsonValue): StreamEvent {
    this.seq += 1;
    const event: StreamEvent = { id: `${this.bootId}.${this.seq}`, seq: this.seq, type, audience, data };
    this.ring.push(event);
    if (this.ring.length > this.capacity) this.ring.shift();
    for (const listener of this.listeners) {
      try {
        listener(event);
      } catch {
        // one broken connection must not stop the fan-out
      }
    }
    return event;
  }

  subscribe(listener: StreamListener): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  get subscriberCount(): number {
    return this.listeners.size;
  }

  /**
   * Events after `lastEventId` that `visible` lets through, oldest first. `null` means the id
   * cannot be resumed (another boot, malformed, or older than the buffer): the client must resync.
   */
  replay(lastEventId: string, visible: (e: StreamEvent) => boolean): StreamEvent[] | null {
    const match = /^([0-9a-f]{8})\.([0-9]{1,15})$/.exec(lastEventId.trim());
    if (!match || match[1] !== this.bootId) return null;
    const last = Number(match[2]);
    if (last > this.seq) return null;
    const oldest = this.ring[0]?.seq ?? this.seq + 1;
    if (last < oldest - 1) return null;
    return this.ring.filter((e) => e.seq > last && visible(e));
  }
}
