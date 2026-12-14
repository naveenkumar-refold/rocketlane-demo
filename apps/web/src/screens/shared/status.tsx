import { ChevronDown } from 'lucide-react';
import { Select, type SelectOption } from '../../ui/Select';
import { StatusIcon } from '../../ui/StatusIcon';
import { statusKind, useLookups } from '../../data/hooks';

/** Select of task / phase / project statuses with their icons. */
export function StatusSelect({ type, value, onChange, milestone, boxed = true }: { type: 'PROJECT' | 'PHASE' | 'TASK'; value: number; onChange: (v: number) => void; milestone?: boolean; boxed?: boolean }) {
  const lk = useLookups();
  const list = lk.data?.statuses[type] ?? [];
  const options: SelectOption[] = list.map((s) => ({ value: String(s.value), label: s.label, icon: <StatusIcon kind={statusKind(s, type === 'PROJECT')} milestone={milestone} size={16} /> }));
  return <Select className={boxed ? 'status-select' : undefined} value={String(value)} onChange={(v) => onChange(Number(v))} options={options} aria-label="Status" />;
}
void ChevronDown;
