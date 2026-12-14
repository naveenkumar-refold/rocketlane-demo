/**
 * Condition tree shared by webhook automations (filters) and Jira sync rules
 * (Where / And / Or with nested groups, as in the prototype's rule builder).
 */
export type ConditionOp =
  | 'is' | 'is not' | 'contains' | 'does not contain' | 'is empty' | 'is not empty'
  | 'is before' | 'is after' | 'equals' | 'is greater than' | 'is less than';

export interface Condition {
  field: string;              // e.g. "phase", "status", "field:142", "labels"
  op: ConditionOp;
  value?: string | number | boolean | Array<string | number> | null;
}

export interface ConditionGroup {
  logic: 'and' | 'or';
  items: Array<Condition | ConditionGroup>;
}

export const isGroup = (x: Condition | ConditionGroup): x is ConditionGroup =>
  (x as ConditionGroup).items !== undefined;
