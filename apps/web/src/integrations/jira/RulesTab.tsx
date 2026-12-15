import { useMemo } from 'react';
import { X } from 'lucide-react';
import type { Condition, ConditionGroup, ConditionOp, Mapping } from '@rl/shared';
import { Banner } from '../../ui/Banner';
import { JiraMark, RocketlaneMark } from '../../ui/BrandIcons';
import { Select } from '../../ui/Select';
import { TextInput } from '../../ui/TextInput';
import { Toggle } from '../../ui/Toggle';
import { useGet, useLookups } from '../../data/hooks';
import { JrSection } from './common';
import { RefoldCaption } from './refold';
import { useJira } from './rpc';
import { typesOf } from './structure';

const isGroup = (x: Condition | ConditionGroup): x is ConditionGroup => (x as ConditionGroup).items !== undefined;
type Kind = 'text' | 'select' | 'date' | 'number' | 'labels';
interface Subject { id: string; label: string; kind: Kind; values?: string[]; note?: string }
const OPS: Record<Kind, ConditionOp[]> = {
  text: ['contains', 'does not contain', 'is', 'is not', 'is empty', 'is not empty'],
  select: ['is', 'is not', 'is empty', 'is not empty'],
  date: ['is', 'is before', 'is after', 'is empty', 'is not empty'],
  number: ['equals', 'is greater than', 'is less than', 'is empty'],
  labels: ['contains', 'does not contain', 'is empty', 'is not empty'],
};
const noValue = (op: string) => /empty/.test(op);

function Row({ c, subjects, first, logic, onLogic, onChange, onRemove }: {
  c: Condition; subjects: Subject[]; first: boolean; logic: 'and' | 'or'; onLogic?: (l: 'and' | 'or') => void; onChange: (c: Condition) => void; onRemove: () => void;
}) {
  const subj = subjects.find((s) => s.id === c.field) ?? subjects[0]!;
  const ops = OPS[subj.kind];
  return (
    <div className="jr-crow">
      {first ? <span className="jr-where">Where</span>
        : onLogic ? <Select value={logic} onChange={(v) => onLogic(v as 'and' | 'or')} options={[{ value: 'and', label: 'And' }, { value: 'or', label: 'Or' }]} aria-label="Match logic" />
        : <span className="jr-where">{logic === 'and' ? 'And' : 'Or'}</span>}
      <Select value={subj.id} aria-label="Field" onChange={(id) => { const n = subjects.find((s) => s.id === id)!; onChange({ field: id, op: OPS[n.kind][0]!, value: '' }); }}
        options={subjects.map((s) => ({ value: s.id, label: s.label, description: s.note }))} />
      <Select value={c.op} aria-label="Operator" onChange={(op) => onChange({ ...c, op: op as ConditionOp })} options={ops.map((o) => ({ value: o, label: o }))} />
      {noValue(c.op) ? <span /> : subj.values
        ? <Select value={String(c.value ?? '') || null} aria-label="Value" placeholder="Choose value" onChange={(v) => onChange({ ...c, value: v })} options={subj.values.map((v) => ({ value: v, label: v }))} />
        : <TextInput value={String(c.value ?? '')} aria-label="Value" type={subj.kind === 'date' ? 'date' : subj.kind === 'number' ? 'number' : 'text'} placeholder={subj.kind === 'number' ? 'Enter a number' : 'Enter text'} onChange={(e) => onChange({ ...c, value: e.target.value })} />}
      <button type="button" className="jr-x" aria-label="Remove condition" onClick={onRemove}><X size={14} /></button>
    </div>
  );
}

function Box({ node, subjects, onChange, nested }: { node: ConditionGroup; subjects: Subject[]; onChange: (g: ConditionGroup) => void; nested?: boolean }) {
  const setItem = (i: number, it: Condition | ConditionGroup) => onChange({ ...node, items: node.items.map((x, k) => (k === i ? it : x)) });
  const rm = (i: number) => onChange({ ...node, items: node.items.filter((_, k) => k !== i) });
  const fresh = (): Condition => ({ field: subjects[0]!.id, op: OPS[subjects[0]!.kind][0]!, value: '' });
  return (
    <>
      {node.items.map((it, i) => isGroup(it) ? (
        <div className="jr-crow jr-grprow" key={i}>
          {i === 0 ? <span className="jr-where">Where</span> : i === 1 ? <Select value={node.logic} onChange={(v) => onChange({ ...node, logic: v as 'and' | 'or' })} options={[{ value: 'and', label: 'And' }, { value: 'or', label: 'Or' }]} aria-label="Match logic" /> : <span className="jr-where">{node.logic === 'and' ? 'And' : 'Or'}</span>}
          <div className="jr-grp"><Box node={it} subjects={subjects} nested onChange={(g) => setItem(i, g)} /></div>
          <button type="button" className="jr-x" aria-label="Remove group" onClick={() => rm(i)}><X size={14} /></button>
        </div>
      ) : (
        <Row key={i} c={it} subjects={subjects} first={i === 0} logic={node.logic} onLogic={i === 1 ? (l) => onChange({ ...node, logic: l }) : undefined} onChange={(c) => setItem(i, c)} onRemove={() => rm(i)} />
      ))}
      {!node.items.length && <div className="jr-help jr-flush jr-mb8">No conditions yet.</div>}
      <div className="jr-cadd">
        <button type="button" className="jr-link" onClick={() => onChange({ ...node, items: [...node.items, fresh()] })}>+ Add condition</button>
        {!nested && <button type="button" className="jr-link" onClick={() => onChange({ ...node, items: [...node.items, { logic: 'and', items: [fresh()] }] })}>+ Add group</button>}
      </div>
    </>
  );
}

export function RulesTab({ m, onChange, spaceLabel, taskType }: { m: Mapping; onChange: (m: Mapping) => void; spaceLabel: string; taskType: string }) {
  const lk = useLookups();
  const custom = useGet<{ data: Array<{ fieldId: number; label: string; native: boolean; type: string }> }>(['fields', 'TASK'], '/app/fields?objectType=TASK');
  const statuses = useJira('listStatuses', [m.spaceKey ?? ''], { enabled: Boolean(m.spaceKey) });
  const prios = useJira('listPriorities', []);
  const hier = useJira('getHierarchy', [m.spaceKey ?? ''], { enabled: Boolean(m.spaceKey) });
  const out: Subject[] = useMemo(() => [
    { id: 'taskName', label: 'Task name', kind: 'text', note: 'Text' },
    { id: 'phase', label: 'Phase', kind: 'text', note: 'Phase' },
    { id: 'status', label: 'Status', kind: 'select', values: lk.data?.statuses.TASK.map((s) => s.label) ?? [], note: 'Status' },
    { id: 'priority', label: 'Priority', kind: 'select', values: lk.data?.priorities.map((p) => p.label) ?? [], note: 'Select' },
    { id: 'assignee', label: 'Assignee', kind: 'text', note: 'People · email or name' },
    { id: 'dueDate', label: 'Due date', kind: 'date', note: 'Date' },
    ...(custom.data?.data ?? []).filter((f) => !f.native).map((f): Subject => ({ id: `field:${f.fieldId}`, label: f.label, kind: 'text', note: 'Custom field' })),
  ], [lk.data, custom.data]);
  const inn: Subject[] = useMemo(() => [
    { id: 'summary', label: 'Summary', kind: 'text', note: 'Text' },
    { id: 'status', label: 'Status', kind: 'select', values: (statuses.data ?? []).map((s) => s.name), note: 'Status' },
    { id: 'priority', label: 'Priority', kind: 'select', values: prios.data ?? [], note: 'Select' },
    { id: 'labels', label: 'Labels', kind: 'labels', note: 'Labels' },
    { id: 'assignee', label: 'Assignee (Email)', kind: 'text', note: 'Text' },
    { id: 'type', label: 'Work type', kind: 'select', values: typesOf(hier.data).map((t) => t.name), note: 'Work type' },
    { id: 'duedate', label: 'Due date', kind: 'date', note: 'Date' },
  ], [statuses.data, prios.data, hier.data]);
  const r = m.rules;
  const setOut = (p: Partial<Mapping['rules']['out']>) => onChange({ ...m, rules: { ...r, out: { ...r.out, ...p } } });
  const setIn = (p: Partial<Mapping['rules']['in']>) => onChange({ ...m, rules: { ...r, in: { ...r.in, ...p } } });
  const rlOnly = m.direction === 'rl2j', jOnly = m.direction === 'j2rl';
  const rl = <span className="jr-ent"><RocketlaneMark size={16} />Rocketlane</span>;
  const jr = <span className="jr-ent"><JiraMark size={16} />{spaceLabel}</span>;
  const unavailable = (why: string) => <Banner tone="warning" icon={<span />}>Not available, because {why}</Banner>;
  return (
    <>
      <JrSection title="Rocketlane → Jira" lead={`Which tasks get a ${taskType} in Jira. Conditions use Rocketlane task fields, including custom fields.`}>
        <RefoldCaption where="workflow rocketlane_to_jira · rules" />
        {jOnly ? unavailable('this mapping syncs Jira → Rocketlane only.') : (
          <>
            <div className="jr-rule">
              <div className="jr-sent">When
                <Select className="jr-inl" value={r.out.mode} onChange={(v) => setOut({ mode: v as 'all' | 'cond' | 'none' })} aria-label="Outbound rule"
                  options={[{ value: 'cond', label: 'a task that meets conditions' }, { value: 'all', label: 'any task' }, { value: 'none', label: 'no task automatically' }]} />
                is created or updated in {rl}</div>
              {r.out.mode === 'none' ? <div className="jr-help">Tasks go to Jira only when someone uses “Create Jira work item” on the task.</div> : (
                <>
                  {r.out.mode === 'cond' && <div className="jr-cbox"><Box node={r.out.root} subjects={out} onChange={(g) => setOut({ root: g })} /></div>}
                  <div className="jr-arrow" aria-hidden>↓</div>
                  <div className="jr-sent">create a <b>{taskType}</b> in {jr} and keep them in sync</div>
                </>
              )}
            </div>
            <div className="jr-help">Subtasks follow their task. Tasks that stop matching keep their {taskType} and keep syncing; nothing is deleted in Jira.</div>
          </>
        )}
      </JrSection>
      <JrSection title="Jira → Rocketlane" lead="Which new or updated Jira work items become Rocketlane tasks. Conditions use Jira fields, including custom fields." id="jr-inbound">
        <RefoldCaption where="workflow jira_to_rocketlane · rules" />
        {rlOnly ? unavailable('this mapping syncs Rocketlane → Jira only.') : (
          <>
            <label className="jr-switch"><Toggle checked={r.in.enabled} onChange={(v) => setIn({ enabled: v })} label="Create Rocketlane tasks from Jira work items" />Create Rocketlane tasks from Jira work items</label>
            {r.in.enabled && (
              <>
                <div className="jr-rule jr-mt12">
                  <div className="jr-sent">When
                    <Select className="jr-inl" value={r.in.mode} onChange={(v) => setIn({ mode: v as 'all' | 'cond' })} aria-label="Inbound rule"
                      options={[{ value: 'cond', label: 'a work item that meets conditions' }, { value: 'all', label: `any ${taskType}` }]} />
                    is created or updated in {jr}</div>
                  {r.in.mode === 'cond' && <div className="jr-cbox"><Box node={r.in.root} subjects={inn} onChange={(g) => setIn({ root: g })} /></div>}
                  <div className="jr-arrow" aria-hidden>↓</div>
                  <div className="jr-sent">create a task in {rl} in phase
                    <TextInput className="jr-inl-in" value={r.in.targetPhase ?? ''} aria-label="Target phase" onChange={(e) => setIn({ targetPhase: e.target.value })} placeholder="Phase name" />
                    , visible to the internal team only, and keep them in sync</div>
                </div>
                <div className="jr-note-grey">Existing Jira work items are added only when they’re next updated in Jira.</div>
              </>
            )}
          </>
        )}
      </JrSection>
    </>
  );
}
