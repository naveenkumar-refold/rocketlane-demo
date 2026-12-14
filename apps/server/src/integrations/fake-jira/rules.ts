import { isGroup, type Condition, type ConditionGroup } from '@rl/shared';

/** Condition evaluation for sync rules (Where / And / Or with nested groups). `get` resolves a field to a scalar, array or null. */
export type Getter = (field: string) => unknown;

const norm = (v: unknown): string => String(v ?? '').trim().toLowerCase();
const asList = (v: unknown): unknown[] => (Array.isArray(v) ? v : v === null || v === undefined || v === '' ? [] : [v]);
const isEmpty = (v: unknown) => asList(v).length === 0;

function evalCondition(c: Condition, get: Getter): boolean {
  const actual = get(c.field);
  const want = c.value;
  const wants = asList(want).map(norm);
  const has = asList(actual).map(norm);
  switch (c.op) {
    case 'is': case 'equals': return wants.length > 0 && wants.some((w) => has.includes(w));
    case 'is not': return !wants.some((w) => has.includes(w));
    case 'contains': {
      if (Array.isArray(actual)) return wants.some((w) => has.includes(w));
      return wants.some((w) => norm(actual).includes(w));
    }
    case 'does not contain': {
      if (Array.isArray(actual)) return !wants.some((w) => has.includes(w));
      return !wants.some((w) => norm(actual).includes(w));
    }
    case 'is empty': return isEmpty(actual);
    case 'is not empty': return !isEmpty(actual);
    case 'is before': return !isEmpty(actual) && !isEmpty(want) && String(actual) < String(want);
    case 'is after': return !isEmpty(actual) && !isEmpty(want) && String(actual) > String(want);
    case 'is greater than': return !isEmpty(actual) && Number(actual) > Number(want);
    case 'is less than': return !isEmpty(actual) && Number(actual) < Number(want);
    default: return false;
  }
}

export function evalGroup(g: ConditionGroup | undefined | null, get: Getter): boolean {
  if (!g || !g.items?.length) return true;
  const results = g.items.map((it) => (isGroup(it) ? evalGroup(it, get) : evalCondition(it, get)));
  return g.logic === 'or' ? results.some(Boolean) : results.every(Boolean);
}
