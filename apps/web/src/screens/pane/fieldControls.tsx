import { useEffect, useState } from 'react';
import { Check, ChevronDown } from 'lucide-react';
import { DateInput } from '../../ui/DateInput';
import { Select } from '../../ui/Select';
import { TextArea } from '../../ui/TextArea';
import { TextInput } from '../../ui/TextInput';
import { Toggle } from '../../ui/Toggle';
import { Avatar } from '../../ui/Avatar';
import { useLookups } from '../../data/hooks';
import type { CustomField } from '../../data/types';
import { UserPicker } from '../shared/people';

/** One custom field's editor, chosen by its type. `onSave` receives the API fieldValue (null clears). */
export function FieldControl({ field, onSave }: { field: CustomField; onSave: (value: unknown) => void }) {
  const lk = useLookups();
  const v = field.value;
  const [text, setText] = useState(v == null ? '' : String(v));
  useEffect(() => setText(v == null ? '' : String(v)), [v]);
  const commit = (next: unknown) => { if (JSON.stringify(next) !== JSON.stringify(v ?? null)) onSave(next); };
  switch (field.type) {
    case 'TEXT':
      return <TextInput className="fc-input" value={text} placeholder="—" onChange={(e) => setText(e.target.value)} onBlur={() => commit(text === '' ? null : text)} onKeyDown={(e) => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur(); }} aria-label={field.label} />;
    case 'MULTI_LINE_TEXT':
      return <TextArea className="fc-input" rows={2} value={text} placeholder="—" onChange={(e) => setText(e.target.value)} onBlur={() => commit(text === '' ? null : text)} aria-label={field.label} />;
    case 'NUMBER':
      return <TextInput className="fc-input" type="number" value={text} placeholder="—" onChange={(e) => setText(e.target.value)} onBlur={() => commit(text === '' ? null : Number(text))} aria-label={field.label} />;
    case 'YES_OR_NO':
      return <Toggle checked={v === true} onChange={(n) => onSave(n)} label={field.label} />;
    case 'DATE':
      return <DateInput start={(v as string) ?? null} onChange={(d) => onSave(d.start)} placeholder="—" withYear aria-label={field.label} />;
    case 'SINGLE_CHOICE':
      return <Select className="fc-select" value={v == null ? null : String(v)} onChange={(x) => onSave(Number(x))} placeholder="—" options={field.options.map((o) => ({ value: String(o.value), label: o.label }))} aria-label={field.label} />;
    case 'MULTIPLE_CHOICE': {
      const sel = (v as number[] | null) ?? [];
      return <ChoiceMulti options={field.options} selected={sel} onChange={(n) => onSave(n.length ? n : null)} />;
    }
    case 'SINGLE_USER':
      return <Select className="fc-select" searchable value={v == null ? null : String(v)} onChange={(x) => onSave(Number(x))} placeholder="—" options={(lk.data?.users ?? []).map((u) => ({ value: String(u.userId), label: u.name }))} aria-label={field.label} />;
    case 'MULTIPLE_USER': {
      const sel = (v as number[] | null) ?? [];
      return (
        <UserPicker selected={sel} onChange={(n) => onSave(n.length ? n : null)} trigger={() => (
          <span className="fc-users">{sel.length ? sel.map((id) => <Avatar key={id} name={lk.data?.users.find((u) => u.userId === id)?.name ?? '?'} size={20} />) : <span className="muted">—</span>}<ChevronDown size={14} /></span>
        )} />
      );
    }
    default:
      return <span className="muted">{field.valueLabel ?? '—'}</span>;
  }
}

function ChoiceMulti({ options, selected, onChange }: { options: CustomField['options']; selected: number[]; onChange: (v: number[]) => void }) {
  return (
    <div className="fc-multi">
      {options.map((o) => {
        const on = selected.includes(o.value);
        return <button type="button" key={o.value} className={on ? 'fc-chip is-on' : 'fc-chip'} aria-pressed={on} onClick={() => onChange(on ? selected.filter((x) => x !== o.value) : [...selected, o.value])}>{on && <Check size={12} />}{o.label}</button>;
      })}
    </div>
  );
}
