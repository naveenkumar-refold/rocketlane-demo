/** A user reference in Rocketlane API shape. */
export interface UserRef {
  emailId: string;
  userId: number;
  firstName: string;
  lastName: string;
}

/** Where a change came from. Used for echo prevention in two-way sync (DECISIONS D12). */
export type ChangeSource = 'ui' | 'api' | 'integration' | 'admin' | 'seed' | 'system';

export interface Actor {
  user: UserRef;
  source: ChangeSource;
}

export type ResourceType = 'TASK' | 'PROJECT' | 'PHASE';

export type EventType =
  | 'TASK_CREATED' | 'TASK_UPDATED' | 'TASK_DELETED'
  | 'PROJECT_CREATED' | 'PROJECT_UPDATED' | 'PROJECT_ARCHIVED' | 'PROJECT_DELETED'
  | 'PHASE_CREATED' | 'PHASE_UPDATED' | 'PHASE_DELETED';

export const TASK_EVENTS: EventType[] = ['TASK_CREATED', 'TASK_UPDATED', 'TASK_DELETED'];
export const PROJECT_EVENTS: EventType[] = ['PROJECT_CREATED', 'PROJECT_UPDATED', 'PROJECT_ARCHIVED', 'PROJECT_DELETED'];
export const PHASE_EVENTS: EventType[] = ['PHASE_CREATED', 'PHASE_UPDATED', 'PHASE_DELETED'];

/**
 * Emitted by domain services after every committed write.
 * `before`/`after` are full public-API-shaped objects (Task / Project / Phase entity).
 */
export interface DomainEvent<T = Record<string, unknown>> {
  eventId: string;            // UUID
  eventType: EventType;
  resourceType: ResourceType;
  resourceId: number;
  projectId: number | null;
  before: T | null;           // null on *_CREATED
  after: T | null;            // null on *_DELETED (we still send the last known object as data)
  changedFields: string[];    // only on *_UPDATED; API field names, e.g. ["taskName"]
  actor: Actor;
  occurredAt: number;         // epoch ms
}
