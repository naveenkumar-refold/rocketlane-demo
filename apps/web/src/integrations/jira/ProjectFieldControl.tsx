import { useState } from 'react';
import { Field } from '../../ui/Field';
import { Select } from '../../ui/Select';
import { TextArea } from '../../ui/TextArea';
import { TextInput } from '../../ui/TextInput';
import { Toggle } from '../../ui/Toggle';
import { cx } from '../../ui/cx';
import type { ProjectField } from './refoldProject';

const TEXT = new Set(['text', 'string', 'input', 'url', 'email']);
const AREA = new Set(['textarea', 'long_text', 'longtext']);
const NUM = new Set(['number', 'integer', 'float', 'numeric']);
const BOOL = new Set(['boolean', 'bool', 'checkbox', 'toggle', 'switch']);
const SELECT = new Set(['select', 'dropdown', 'single_select', 'multiselect', 'multi_select', 'multiple']);

export type FieldKind = 'text' | 'textarea' | 'number' | 'boolean' | 'select' | 'multi' | 'json';
export function fieldKind(f: Pick<ProjectField, 'type' | 'multiple' | 'options'>): FieldKind {
  const t = f.type.toLowerCase();
  const picks = SELECT.has(t) || (f.options.length > 0 && !TEXT.has(t) && !AREA.has(t));
  if (picks && (f.multiple || t === 'multiselect' || t === 'multi_select' || t === 'multiple')) return 'multi';
  if (picks) return 'select';
  if (BOOL.has(t)) return 'boolean';
  if (NUM.has(t)) return 'number';
  if (AREA.has(t)) return 'textarea';
  if (TEXT.has(t)) return 'text';
  return 'json';
}

export const same = (a: unknown, b: unknown) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
export const compact = (v: unknown) => { try { return typeof v === 'string' ? v : JSON.stringify(v ?? null, null, 1); } catch { return String(v); } };
const asText = (v: unknown) => (v == null ? '' : typeof v === 'string' ? v : JSON.stringify(v));

function JsonControl({ id, value, onChange, onValid, invalid }: { id: string; value: unknown; onChange: (v: unknown) => void; onValid: (ok: boolean) => void; invalid?: boolean }) {
  const [text, setText] = useState(() => (value === undefined ? '' : JSON.stringify(value, null, 2)));
  const [bad, setBad] = useState(false);
  const edit = (t: string) => {
    setText(t);
    if (!t.trim()) { setBad(false); onValid(true); onChange(null); return; }
    try { const v = JSON.parse(t); setBad(false); onValid(true); onChange(v); } catch { setBad(true); onValid(false); }
  };
  return (
    <>
      <TextArea id={id} rows={4} spellCheck={false} className="jr-mono" invalid={invalid || bad} value={text} onChange={(e) => edit(e.target.value)} />
      {bad && <span className="field-help is-error">Not valid JSON yet. Fix it before saving.</span>}
    </>
  );
}

/** One Refold project field rendered by its type. `testid` names the row; read-only when managed by the Jira mapping. */
export function ProjectFieldControl({ field, value, onChange, onValid, scope }: {
  field: ProjectField; value: unknown; onChange: (v: unknown) => void; onValid: (ok: boolean) => void; scope?: string;
}) {
  const kind = fieldKind(field);
  const managed = Boolean(field.managedBy);
  const opts = field.options.map((o) => ({ value: o.value, label: o.label }));
  const label = <>{field.name}{managed && <span className="jr-managed" data-testid="rf-managed-badge">Managed by Jira mapping</span>}</>;
  const help = field.helpText || undefined;
  return (
    <div className={cx('jr-pf', managed && 'is-managed')} data-testid="rf-project-field" data-field={field.name} data-kind={kind} data-scope={scope}>
      <Field label={label} required={field.required} help={help}>
        {(f) => {
          if (managed) {
            return <pre className="jr-pf-json" id={f.id} data-testid="rf-managed-preview" aria-label={`${field.name} value (read only)`}>{field.value === undefined || field.value === null || field.value === '' ? 'Not written yet' : compact(field.value)}</pre>;
          }
          switch (kind) {
            case 'boolean':
              return <div><Toggle id={f.id} aria-describedby={f.describedBy} label={field.name} checked={value === true || value === 'true'} onChange={onChange} /></div>;
            case 'number':
              return <TextInput id={f.id} aria-describedby={f.describedBy} type="number" value={value == null ? '' : String(value)} onChange={(e) => onChange(e.target.value === '' ? null : Number(e.target.value))} />;
            case 'textarea':
              return <TextArea id={f.id} aria-describedby={f.describedBy} rows={3} value={asText(value)} onChange={(e) => onChange(e.target.value)} />;
            case 'select':
              return <Select id={f.id} aria-label={field.name} aria-describedby={f.describedBy} value={value == null ? null : String(value)} onChange={onChange} options={opts} placeholder="Select…" />;
            case 'multi': {
              const cur = Array.isArray(value) ? (value as unknown[]).map(String) : [];
              const toggle = (v: string) => onChange(cur.includes(v) ? cur.filter((x) => x !== v) : [...cur, v]);
              return opts.length === 0
                ? <span className="jr-muted">This field has no options.</span>
                : <div className="jr-opts" role="group" aria-label={field.name}>{opts.map((o) => <button key={o.value} type="button" className={cx('jr-opt', cur.includes(o.value) && 'is-on')} aria-pressed={cur.includes(o.value)} onClick={() => toggle(o.value)}>{o.label}</button>)}</div>;
            }
            case 'json':
              return <JsonControl id={f.id} value={value} onChange={onChange} onValid={onValid} invalid={f.invalid} />;
            default:
              return <TextInput id={f.id} aria-describedby={f.describedBy} value={asText(value)} onChange={(e) => onChange(e.target.value)} />;
          }
        }}
      </Field>
    </div>
  );
}
