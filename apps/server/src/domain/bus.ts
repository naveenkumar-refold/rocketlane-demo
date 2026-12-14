import { randomUUID } from 'node:crypto';
import type { DomainEvent } from '@rl/shared';
import type { DB } from '../db/client.js';
import { schema } from '../db/client.js';

export type Subscriber = (evt: DomainEvent) => Promise<void> | void;

/**
 * In-process event bus. Domain services call `emit` after a write commits.
 * Events are persisted to `domain_events` (the outbox), then fanned out to subscribers
 * asynchronously so a slow webhook or sync never blocks or fails the write.
 * Tests can `await bus.drain()` to wait for all deliveries.
 */
export class EventBus {
  private subs: Array<{ name: string; fn: Subscriber }> = [];
  private pending = new Set<Promise<unknown>>();
  constructor(private db: DB, private log: (msg: string, err?: unknown) => void = () => {}) {}

  subscribe(name: string, fn: Subscriber) { this.subs.push({ name, fn }); }

  async emit(e: Omit<DomainEvent, 'eventId' | 'occurredAt'> & Partial<Pick<DomainEvent, 'eventId' | 'occurredAt'>>): Promise<DomainEvent> {
    const evt: DomainEvent = { eventId: e.eventId ?? randomUUID(), occurredAt: e.occurredAt ?? Date.now(), ...e } as DomainEvent;
    await this.db.insert(schema.domainEvents).values({
      eventId: evt.eventId, eventType: evt.eventType, resourceType: evt.resourceType, resourceId: evt.resourceId,
      projectId: evt.projectId, before: evt.before, after: evt.after, changedFields: evt.changedFields,
      actor: evt.actor, occurredAt: evt.occurredAt,
    });
    for (const s of this.subs) {
      const p = (async () => {
        await new Promise((r) => setImmediate(r));
        try { await s.fn(evt); } catch (err) { this.log(`subscriber ${s.name} failed for ${evt.eventType}`, err); }
      })();
      this.pending.add(p);
      p.finally(() => this.pending.delete(p));
    }
    return evt;
  }

  /** Re-deliver a stored event to subscribers (dev panel "replay"). */
  async replay(evt: DomainEvent) {
    await Promise.all(this.subs.map((s) => s.fn(evt)));
  }

  async drain() {
    while (this.pending.size) await Promise.allSettled([...this.pending]);
  }
}
