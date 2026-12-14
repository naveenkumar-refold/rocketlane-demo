import { schema, nextId, type DB } from '../client.js';

/** Fixed clock for deterministic seeds: the "today" of the sandbox timeline. */
export const T_NOW = Date.UTC(2026, 11, 14, 9, 0, 0);
export const ts = (y: number, m: number, d: number, h = 9, min = 0) => Date.UTC(y, m - 1, d, h, min, 0);

/** Short keys for seeded users, filled by seedPeople and read by the project seeds. */
export interface SeedRefs {
  users: Record<string, number>;
  companies: Record<string, number>;
  roles: Record<string, number>;
  placeholders: Record<string, number>;
  fields: Record<string, number>;
  options: Record<string, Record<string, number>>;
  templates: Record<string, number>;
}
export const newRefs = (): SeedRefs => ({ users: {}, companies: {}, roles: {}, placeholders: {}, fields: {}, options: {}, templates: {} });

export const TASK_STATUS: Record<string, number> = { 'To do': 1, 'In progress': 2, Completed: 3, Blocked: 4, 'Ready for engineering': 5 };
export const PHASE_STATUS: Record<string, number> = { 'To do': 1, 'In progress': 2, Completed: 3 };
export const PROJECT_STATUS: Record<string, number> = { Proposed: 1, 'In progress': 2, 'On hold': 3, Completed: 4 };
export const PRIORITY: Record<string, number> = { High: 1, Medium: 2, Low: 3, Critical: 4 };

export { schema, nextId };
export type { DB };
