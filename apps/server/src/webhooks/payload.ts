import type { DomainEvent } from '@rl/shared';

const DATA_KEY = { TASK: 'task', PROJECT: 'project', PHASE: 'phase' } as const;

/** An empty assignee set is sent as {} (API ref Part 4). */
function fixAssignees<T extends Record<string, any>>(o: T): T {
  const a = o.assignees;
  if (a && !(a.members?.length) && !(a.placeholders?.length)) return { ...o, assignees: {} };
  return o;
}

export interface PayloadWebhook { id: number; name: string }

export function buildPayload(evt: DomainEvent, webhook: PayloadWebhook, eventTriggeredAt: number = Date.now()) {
  const raw = (evt.after ?? evt.before ?? {}) as Record<string, any>;
  const obj = evt.resourceType === 'TASK' ? fixAssignees(raw) : raw;
  const payload: Record<string, unknown> = {
    eventId: evt.eventId,
    resourceType: evt.resourceType,
    eventType: evt.eventType,
    version: '1.0',
    data: { [DATA_KEY[evt.resourceType]]: obj },
  };
  if (evt.eventType.endsWith('_UPDATED')) {
    const from: Record<string, unknown> = {}, to: Record<string, unknown> = {};
    const b = (evt.before ?? {}) as Record<string, any>, a = (evt.after ?? {}) as Record<string, any>;
    for (const k of evt.changedFields ?? []) {
      from[k] = k in b ? b[k] : null;
      to[k] = k in a ? a[k] : null;
    }
    const fix = (o: Record<string, any>) => (evt.resourceType === 'TASK' && 'assignees' in o ? fixAssignees(o) : o);
    payload.changeLog = { changedFields: evt.changedFields ?? [], from: fix(from), to: fix(to) };
  }
  const u = evt.actor.user;
  payload.source = {
    webhook: { webhookId: webhook.id, webhookName: webhook.name },
    actor: { emailId: u.emailId, userId: u.userId, firstName: u.firstName, lastName: u.lastName },
  };
  payload.eventOccurredAt = evt.occurredAt;
  payload.eventTriggeredAt = eventTriggeredAt;
  return payload;
}
