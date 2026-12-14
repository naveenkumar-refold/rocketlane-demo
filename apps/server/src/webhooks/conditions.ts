import { isGroup, type Condition, type ConditionGroup } from '@rl/shared';

const asList = (v: unknown): string[] => {
  if (v === undefined || v === null || v === '') return [];
  if (Array.isArray(v)) return v.flatMap(asList);
  if (typeof v === 'object') {
    const o = v as any;
    return [o.label, o.value, o.name].flatMap(asList);
  }
  return [String(v)];
};

/** Values a filter field resolves to on a task / project / phase object (API shape). */
export function resolveField(obj: Record<string, any>, field: string): string[] {
  const f = field.trim();
  if (f.startsWith('field:')) {
    const id = Number(f.slice(6));
    const entry = (obj.fields ?? []).find((x: any) => x.fieldId === id);
    return entry ? [...asList(entry.fieldValue), ...asList(entry.fieldValueLabel)] : [];
  }
  switch (f) {
    case 'phase': return asList(obj.phase?.phaseName);
    case 'status': return asList(obj.status?.label);
    case 'priority': return asList(obj.priority?.label);
    case 'project': return asList(obj.project?.projectName);
    case 'assignee': case 'assignees': return (obj.assignees?.members ?? []).flatMap((m: any) => [m.emailId, m.email]).filter(Boolean);
    case 'follower': case 'followers': return (obj.followers?.members ?? []).flatMap((m: any) => [m.emailId, m.email]).filter(Boolean);
    default: return asList(obj[f]);
  }
}

const norm = (s: string) => s.trim().toLowerCase();

export function evalCondition(obj: Record<string, any>, c: Condition): boolean {
  const vals = resolveField(obj, c.field).map(norm);
  const targets = asList(c.value).map(norm);
  const any = (fn: (v: string, t: string) => boolean) => vals.some((v) => targets.some((t) => fn(v, t)));
  switch (c.op) {
    case 'is': case 'equals': return any((v, t) => v === t);
    case 'is not': return !any((v, t) => v === t);
    case 'contains': return any((v, t) => v.includes(t));
    case 'does not contain': return !any((v, t) => v.includes(t));
    case 'is empty': return vals.length === 0;
    case 'is not empty': return vals.length > 0;
    case 'is before': return any((v, t) => v < t);
    case 'is after': return any((v, t) => v > t);
    case 'is greater than': return any((v, t) => Number(v) > Number(t));
    case 'is less than': return any((v, t) => Number(v) < Number(t));
    default: return false;
  }
}

/** Empty / missing filter always matches. */
export function matchesFilter(obj: Record<string, any>, filter: ConditionGroup | null | undefined): boolean {
  if (!filter || !filter.items?.length) return true;
  const results = filter.items.map((i) => (isGroup(i) ? matchesFilter(obj, i) : evalCondition(obj, i)));
  return filter.logic === 'or' ? results.some(Boolean) : results.every(Boolean);
}
