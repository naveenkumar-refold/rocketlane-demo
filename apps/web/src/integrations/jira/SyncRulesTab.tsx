import { useMemo, useState, type DragEvent, type KeyboardEvent, type ReactNode } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { AlertCircle, ArrowDown, ArrowUp, ChevronDown, ChevronRight, GripVertical, Trash2, X } from 'lucide-react';
import {
  checkRules, decide, describeGroup, isRuleGroup, newRuleId, operatorLabel, operatorValue, OPERATORS_BY_KIND,
  type RuleDirection, type RuleField, type RuleGroup, type RuleIssue, type RuleLeaf, type RuleNode, type RuleOperator, type SyncRule, type SyncRulesSetting,
} from '@rl/shared';
import { api } from '../../api';
import { Banner } from '../../ui/Banner';
import { JiraMark, RocketlaneMark } from '../../ui/BrandIcons';
import { Button } from '../../ui/Button';
import { RadioCard } from '../../ui/Radio';
import { Select } from '../../ui/Select';
import { Skeleton } from '../../ui/Skeleton';
import { Tabs } from '../../ui/Tabs';
import { TextInput } from '../../ui/TextInput';
import { Toggle } from '../../ui/Toggle';
import { useToast } from '../../ui/Toast';

/**
 * "Sync rules": which records the sync sends, one tab per direction. Each tab reads and writes one project-level JSON setting
 * ("Jira Sync Rules", "Jira to Rocketlane Sync Rules") through GET/PUT /app/refold/jira/sync-rules, as the Field mapping does.
 * The rule logic (checks, matching, the summary) is @rl/shared sync-rules.ts, the same code the server checks saves with.
 *
 * On the Jira page, the workspace rules. On a project's Jira tab (ProjectSyncRules): one space for all projects, "Use workspace rules"
 * or "Custom rules for this project" (the project's entry replaces the workspace rules); a project with its own Jira settings edits
 * its own rules.
 */
interface SettingView { available: boolean; value: SyncRulesSetting; unreadable: string | null }
export interface SyncRulesView {
  configId: string;
  settings: Record<RuleDirection, SettingView>;
  fields: Record<RuleDirection, RuleField[]>;
  notes: string[];
  projects: Array<{ id: string; name: string }>;
  preview: boolean;
  project: { id: string; mode: 'override' | 'own' } | null;
  missing: string[];
}
interface SaveResult { saved: boolean; issues: RuleIssue[]; setting?: SettingView }

export const SYNC_RULES_KEY = ['refold', 'jira-sync-rules'] as const;
const R = '/app/refold/jira/sync-rules';
/**
 * The rules come first (GET sync-rules, quick); the lists that fill the pickers follow (GET sync-rules/options: the Rocketlane custom
 * fields and the optional options workflow, which can take half a minute). Until they come, values are typed in.
 */
function useSyncRules() {
  const base = useQuery({ queryKey: SYNC_RULES_KEY, queryFn: () => api<SyncRulesView>(R), retry: false, refetchOnWindowFocus: false, staleTime: Infinity });
  const lists = useQuery({
    queryKey: [...SYNC_RULES_KEY, 'lists'], queryFn: () => api<SyncRulesView>(`${R}/options`), enabled: !!base.data,
    retry: false, refetchOnWindowFocus: false, staleTime: Infinity,
  });
  const data = useMemo<SyncRulesView | undefined>(() => {
    const b = base.data;
    if (!b) return undefined;
    if (lists.data) return { ...b, fields: lists.data.fields, notes: lists.data.notes, projects: lists.data.projects, preview: lists.data.preview };
    const note = lists.isError ? `The lists of fields and values could not be loaded: ${(lists.error as Error | null)?.message ?? 'unknown error'}` : 'Loading the lists of fields and values…';
    return { ...b, notes: [...b.notes, note] };
  }, [base.data, lists.data, lists.isError, lists.error]);
  return { data, isLoading: base.isLoading, isError: base.isError, error: base.error, isFetching: base.isFetching, refetch: base.refetch };
}

const DIRECTIONS: Array<{ key: RuleDirection; label: ReactNode; text: string }> = [
  { key: 'rl_to_jira', label: <span className="jr-dir-label"><RocketlaneMark size={14} /> Rocketlane → Jira <JiraMark size={14} /></span>, text: 'Rocketlane → Jira' },
  { key: 'jira_to_rl', label: <span className="jr-dir-label"><JiraMark size={14} /> Jira → Rocketlane <RocketlaneMark size={14} /></span>, text: 'Jira → Rocketlane' },
];
const RECORDS: Record<RuleDirection, string> = { rl_to_jira: 'Rocketlane tasks', jira_to_rl: 'Jira work items' };

/** What the backend does with the rules (section 6 of the spec): shown above each tab's rules. */
function DirectionHelp({ direction }: { direction: RuleDirection }) {
  return direction === 'rl_to_jira' ? (
    <ul className="jr-rules-help" data-testid="jr-rules-help">
      <li>Rules only decide which tasks not yet linked to Jira get sent.</li>
      <li>Tasks already linked keep syncing, even if they stop matching.</li>
      <li>Subtasks follow their parent task. Projects and phases aren’t affected.</li>
      <li>Skipped tasks are recorded in the integration logs with the reason <code>no_rule_matched</code>.</li>
    </ul>
  ) : (
    <ul className="jr-rules-help" data-testid="jr-rules-help">
      <li>A Jira work item not yet linked to Rocketlane is brought in when it’s created, or when a later update makes it match.</li>
      <li>Linked work items keep syncing.</li>
      <li>Skipped work items are recorded in the integration logs with the reason <code>no_rule_matched</code>.</li>
    </ul>
  );
}

// ---------------------------------------------------------------- workspace page

/** Tab "Sync rules" of the Jira page: the workspace rules (`default`) of each direction. */
export function SyncRulesTab() {
  const q = useSyncRules();
  const [dir, setDir] = useState<RuleDirection>('rl_to_jira');
  if (q.isLoading) return <div className="jr-proto" data-testid="jr-rules-loading"><Skeleton h={22} w={220} /><Skeleton h={120} r={10} /></div>;
  if (q.isError || !q.data) return <LoadError error={q.error} retry={() => void q.refetch()} busy={q.isFetching} />;
  const v = q.data;
  return (
    <div className="jr-proto" data-testid="jr-sync-rules">
      <div>
        <h2 className="jr-h2">Sync rules</h2>
        <p className="jr-help jr-flush">Choose which records sync. Rules are checked from top to bottom and the first match wins. Projects can replace these rules with their own on their Jira tab.</p>
      </div>
      <Missing v={v} />
      <Tabs variant="compact" activeKey={dir} onChange={(k) => setDir(k as RuleDirection)} items={DIRECTIONS.map((d) => ({ key: d.key, label: d.label }))} aria-label="Sync direction" />
      {/* Both stay mounted, so each direction keeps its unsaved changes while the other is shown. */}
      {DIRECTIONS.map((d) => <div key={d.key} hidden={d.key !== dir}><DefaultRules v={v} direction={d.key} /></div>)}
    </div>
  );
}

function LoadError({ error, retry, busy }: { error: unknown; retry: () => void; busy: boolean }) {
  return (
    <div className="jr-proto" data-testid="jr-rules-error">
      <Banner tone="danger" icon={<AlertCircle size={16} />}>Could not load the sync rules from Refold. {(error as Error | null)?.message}</Banner>
      <div><Button variant="secondary" loading={busy} onClick={retry}>Try again</Button></div>
    </div>
  );
}
function Missing({ v }: { v: SyncRulesView }) {
  if (!v.missing.length) return null;
  return <Banner tone="danger" icon={<AlertCircle size={16} />}>The Refold project has no {v.missing.join(' or ')}. Add {v.missing.length > 1 ? 'them' : 'it'} as a JSON field in Refold to save rules.</Banner>;
}

/** Saving one part of one direction's setting; the cached view is updated with what the server wrote. */
function useSave(direction: RuleDirection) {
  const qc = useQueryClient();
  const toast = useToast();
  const [saving, setSaving] = useState(false);
  const [serverIssues, setServerIssues] = useState<RuleIssue[]>([]);
  const save = async (scope: 'default' | 'project', rules: SyncRule[] | null, done: string) => {
    setSaving(true);
    setServerIssues([]);
    try {
      const r = await api<SaveResult>(R, { method: 'PUT', json: { direction, scope, rules } });
      if (!r.saved) { setServerIssues(r.issues); toast.show(r.issues[0]?.message ?? 'The rules could not be saved.', 'error'); return false; }
      qc.setQueryData<SyncRulesView>(SYNC_RULES_KEY, (old) => (old && r.setting ? { ...old, settings: { ...old.settings, [direction]: r.setting } } : old));
      toast.show(done, 'success');
      return true;
    } catch (e) { toast.show((e as Error).message, 'error'); return false; } finally { setSaving(false); }
  };
  return { save, saving, serverIssues };
}

function DefaultRules({ v, direction }: { v: SyncRulesView; direction: RuleDirection }) {
  const setting = v.settings[direction];
  const saved = setting.value.default.rules;
  const [draft, setDraft] = useState<SyncRule[] | null>(null);
  const rules = draft ?? saved;
  const { save, saving, serverIssues } = useSave(direction);
  const fields = v.fields[direction];
  const issues = useMemo(() => checkRules(rules, fields), [rules, fields]);
  const dirty = draft !== null;
  const scope = 'default' as const;
  const what = v.project ? 'This project’s rules' : 'The workspace rules';
  const [showAll, setShowAll] = useState(false);
  return (
    <div className="jr-rules-body" data-testid={`jr-rules-${direction}`}>
      <DirectionHelp direction={direction} />
      {setting.unreadable && <Unreadable why={setting.unreadable} />}
      <Notes notes={v.notes} />
      <RuleList rules={rules} fields={fields} issues={[...visibleIssues(issues, showAll), ...serverIssues]} onChange={setDraft} records={RECORDS[direction]} />
      {direction === 'rl_to_jira' && <Preview v={v} rules={rules} />}
      <SaveBar dirty={dirty} saving={saving} blocked={v.missing.length > 0 || !setting.available} issues={issues} shown={showAll} onShowIssues={() => setShowAll(true)}
        onDiscard={() => { setDraft(null); setShowAll(false); }}
        onSave={async () => { if (await save(scope, rules, `${what} for ${DIRECTIONS.find((d) => d.key === direction)!.text} are saved.`)) { setDraft(null); setShowAll(false); } }} />
    </div>
  );
}

function Unreadable({ why }: { why: string }) {
  return <Banner tone="warning" icon={<AlertCircle size={16} />}>The saved rules can’t be read ({why.replace(/\.$/, '')}), so right now everything syncs. Saving replaces them with the rules below.</Banner>;
}
function Notes({ notes }: { notes: string[] }) {
  if (!notes.length) return null;
  return <div className="jr-help jr-flush" data-testid="jr-rules-notes">{notes.map((n) => <div key={n}>{n}</div>)}</div>;
}

/**
 * Save is blocked while any rule has a problem. An empty group is marked at once; a missing field, operator or value only once Save is
 * pressed (`onShowIssues`), so a new condition isn't red before it's filled in.
 */
function SaveBar({ dirty, saving, blocked, issues, shown, onShowIssues, onSave, onDiscard }: {
  dirty: boolean; saving: boolean; blocked: boolean; issues: RuleIssue[]; shown: boolean; onShowIssues: () => void; onSave: () => void; onDiscard: () => void;
}) {
  const toast = useToast();
  const n = issues.length;
  return (
    <div className="jr-proto-actions jr-rules-save">
      <Button variant="primary" loading={saving} disabled={!dirty || blocked} data-testid="jr-rules-save"
        onClick={() => { if (n) { onShowIssues(); toast.show(`Fix ${n === 1 ? 'the problem' : `the ${n} problems`} marked in the rules to save.`, 'error'); } else onSave(); }}>Save rules</Button>
      {dirty && <Button variant="ghost" disabled={saving} onClick={onDiscard}>Discard changes</Button>}
      {dirty && n > 0 && shown && <span className="jr-rules-blocked" role="status">Fix {n === 1 ? 'the problem' : `the ${n} problems`} marked above to save.</span>}
    </div>
  );
}
/** The problems to mark: empty groups always, the rest once Save was pressed. */
const visibleIssues = (issues: RuleIssue[], all: boolean) => (all ? issues : issues.filter((i) => /never matches/.test(i.message)));

// ---------------------------------------------------------------- project tab

/**
 * A project's Jira tab. One space for all projects: per direction, "Use workspace rules" (the project has no entry; choosing it and
 * saving deletes the entry) or "Custom rules for this project" (they replace the workspace rules). A project with its own Jira
 * settings: its own rules, edited like the workspace's.
 */
export function ProjectSyncRules({ projectName }: { projectName: string }) {
  const q = useSyncRules();
  const [dir, setDir] = useState<RuleDirection>('rl_to_jira');
  if (q.isLoading) return <Skeleton h={160} r={12} />;
  if (q.isError || !q.data) return <LoadError error={q.error} retry={() => void q.refetch()} busy={q.isFetching} />;
  const v = q.data;
  if (!v.project) return null;
  return (
    <div className="jr-kv-card jr-rules-project" data-testid="rl-project-sync-rules">
      <h3 className="jr-h3">Sync rules for {projectName}</h3>
      <p className="jr-help jr-flush">{v.project.mode === 'own' ? 'Which of this project’s records sync.' : 'Use the workspace rules, or give this project its own. Its own rules replace the workspace rules; they aren’t combined.'}</p>
      <Missing v={v} />
      <Tabs variant="compact" activeKey={dir} onChange={(k) => setDir(k as RuleDirection)} items={DIRECTIONS.map((d) => ({ key: d.key, label: d.label }))} aria-label="Sync direction" />
      {DIRECTIONS.map((d) => (
        <div key={d.key} hidden={d.key !== dir}>
          {v.project!.mode === 'own' ? <DefaultRules v={v} direction={d.key} /> : <OverrideRules v={v} direction={d.key} projectId={v.project!.id} />}
        </div>
      ))}
    </div>
  );
}

/** A copy of rules with new ids (a project's own rules never share ids with the workspace's). */
const copyRules = (rules: SyncRule[]): SyncRule[] => rules.map((r) => ({ ...structuredClone(r), id: newRuleId() }));

function OverrideRules({ v, direction, projectId }: { v: SyncRulesView; direction: RuleDirection; projectId: string }) {
  const setting = v.settings[direction];
  const own = setting.value.projects[projectId]?.rules ?? null;
  const workspace = setting.value.default.rules;
  const [mode, setMode] = useState<'workspace' | 'custom' | null>(null);
  const [draft, setDraft] = useState<SyncRule[] | null>(null);
  const cur = mode ?? (own ? 'custom' : 'workspace');
  const rules = draft ?? own ?? [];
  const { save, saving, serverIssues } = useSave(direction);
  const fields = v.fields[direction];
  const issues = useMemo(() => (cur === 'custom' ? checkRules(rules, fields) : []), [cur, rules, fields]);
  const dirty = (mode !== null && mode !== (own ? 'custom' : 'workspace')) || draft !== null;
  const [showAll, setShowAll] = useState(false);
  const reset = () => { setMode(null); setDraft(null); setShowAll(false); };
  const choose = (m: 'workspace' | 'custom') => {
    setMode(m);
    if (m === 'custom' && !own && !draft) setDraft(copyRules(workspace));   // start from the workspace rules
  };
  return (
    <div className="jr-rules-body" data-testid={`jr-rules-${direction}`}>
      <DirectionHelp direction={direction} />
      {setting.unreadable && <Unreadable why={setting.unreadable} />}
      <div className="jr-rules-choice" role="radiogroup" aria-label="Which rules this project uses">
        <RadioCard name={`rules-${direction}`} checked={cur === 'workspace'} onChange={() => choose('workspace')} title="Use workspace rules"
          description={workspace.length ? `${workspace.filter((r) => r.enabled).length} of ${workspace.length} workspace rules on` : 'The workspace has no rules: all items sync.'} />
        <RadioCard name={`rules-${direction}`} checked={cur === 'custom'} onChange={() => choose('custom')} title="Custom rules for this project"
          description="These rules replace the workspace rules for this project." />
      </div>
      {cur === 'workspace' ? (
        <div className="jr-rules-readonly" data-testid="jr-rules-workspace">
          {workspace.length ? workspace.map((r, i) => (
            <div key={r.id} className={`jr-rule-ro${r.enabled ? '' : ' is-off'}`}>
              <b>{i + 1}. {r.name || 'Untitled rule'}</b>{!r.enabled && <span className="jr-rule-off">Off</span>}
              <div className="jr-rule-summary">{describeGroup(r.condition, fields)}</div>
            </div>
          )) : <NoRules records={RECORDS[direction]} />}
        </div>
      ) : (
        <>
          <Notes notes={v.notes} />
          <RuleList rules={rules} fields={fields} issues={[...visibleIssues(issues, showAll), ...serverIssues]} onChange={setDraft} records={RECORDS[direction]} />
        </>
      )}
      {direction === 'rl_to_jira' && <Preview v={v} rules={cur === 'custom' ? rules : workspace} projectId={projectId} />}
      <SaveBar dirty={dirty} saving={saving} blocked={v.missing.length > 0 || !setting.available} issues={issues} shown={showAll} onShowIssues={() => setShowAll(true)} onDiscard={reset}
        onSave={async () => {
          const ok = cur === 'workspace'
            ? await save('project', null, 'This project now uses the workspace rules.')
            : await save('project', rules, 'This project’s rules are saved.');
          if (ok) reset();
        }} />
    </div>
  );
}

// ---------------------------------------------------------------- the rule list

function NoRules({ records }: { records: string }) {
  return <div className="jr-rules-none" data-testid="jr-rules-none">No rules: all items sync. <span className="jr-help jr-flush">Every {records.replace(/s$/, '').toLowerCase()} is sent.</span></div>;
}

const freshLeaf = (fields: RuleField[]): RuleLeaf => {
  const f = fields[0]!;
  return { field: f.path, operator: OPERATORS_BY_KIND[f.kind][0]!, value: '' };
};

function RuleList({ rules, fields, issues, onChange, records }: { rules: SyncRule[]; fields: RuleField[]; issues: RuleIssue[]; onChange: (r: SyncRule[]) => void; records: string }) {
  const [open, setOpen] = useState<Record<string, boolean>>({});
  const [dragFrom, setDragFrom] = useState<number | null>(null);
  const [dragOver, setDragOver] = useState<number | null>(null);
  const set = (i: number, r: SyncRule) => onChange(rules.map((x, k) => (k === i ? r : x)));
  const move = (from: number, to: number) => {
    if (from === to || to < 0 || to >= rules.length) return;
    const next = [...rules];
    const [it] = next.splice(from, 1);
    next.splice(to, 0, it!);
    onChange(next);
  };
  const add = () => {
    const r: SyncRule = { id: newRuleId(), name: `Rule ${rules.length + 1}`, enabled: true, condition: { op: 'AND', children: [freshLeaf(fields)] } };
    setOpen((o) => ({ ...o, [r.id]: true }));
    onChange([...rules, r]);
  };
  const enabled = rules.filter((r) => r.enabled).length;
  return (
    <div className="jr-rules" data-testid="jr-rule-list">
      {rules.length === 0 ? <NoRules records={records} />
        : enabled === 0 ? <div className="jr-rules-none" role="status">Every rule is off, so all items sync.</div>
        : null}
      {rules.map((r, i) => {
        const mine = issues.filter((x) => x.path === `rules.${i}` || x.path.startsWith(`rules.${i}.`));
        const isOpen = open[r.id] ?? mine.length > 0;
        const onDragStart = (e: DragEvent) => { setDragFrom(i); e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', r.id); };
        return (
          <div key={r.id} className={`jr-rule-card${r.enabled ? '' : ' is-off'}${dragOver === i && dragFrom !== null && dragFrom !== i ? ' is-drop' : ''}${mine.length ? ' has-issue' : ''}`}
            data-testid="jr-rule" data-rule-id={r.id}
            onDragOver={(e) => { if (dragFrom !== null) { e.preventDefault(); setDragOver(i); } }}
            onDragLeave={() => setDragOver((o) => (o === i ? null : o))}
            onDrop={(e) => { e.preventDefault(); if (dragFrom !== null) move(dragFrom, i); setDragFrom(null); setDragOver(null); }}>
            <div className="jr-rule-head">
              <span className="jr-drag" draggable onDragStart={onDragStart} onDragEnd={() => { setDragFrom(null); setDragOver(null); }} title="Drag to reorder" aria-hidden><GripVertical size={16} /></span>
              <span className="jr-rule-no">{i + 1}</span>
              <button type="button" className="jr-rule-open" aria-expanded={isOpen} aria-label={isOpen ? 'Hide conditions' : 'Show conditions'} onClick={() => setOpen((o) => ({ ...o, [r.id]: !isOpen }))}>
                {isOpen ? <ChevronDown size={16} /> : <ChevronRight size={16} />}
              </button>
              <TextInput className="jr-rule-name" value={r.name} aria-label={`Rule ${i + 1} name`} placeholder="Rule name" onChange={(e) => set(i, { ...r, name: e.target.value })} />
              <Toggle checked={r.enabled} onChange={(on) => set(i, { ...r, enabled: on })} label={`Rule ${r.name || i + 1} is ${r.enabled ? 'on' : 'off'}`} />
              <span className="jr-rule-tools">
                <button type="button" className="jr-x" aria-label={`Move rule ${i + 1} up`} disabled={i === 0} onClick={() => move(i, i - 1)}><ArrowUp size={14} /></button>
                <button type="button" className="jr-x" aria-label={`Move rule ${i + 1} down`} disabled={i === rules.length - 1} onClick={() => move(i, i + 1)}><ArrowDown size={14} /></button>
                <button type="button" className="jr-x" aria-label={`Delete rule ${i + 1}`} onClick={() => onChange(rules.filter((_, k) => k !== i))}><Trash2 size={14} /></button>
              </span>
            </div>
            <div className="jr-rule-summary" data-testid="jr-rule-summary">{describeGroup(r.condition, fields)}</div>
            {mine.length > 0 && !isOpen && <div className="jr-issue" role="alert">{mine[0]!.message}</div>}
            {isOpen && (
              <div className="jr-cbox">
                <GroupBox node={r.condition} path={`rules.${i}.condition`} depth={0} fields={fields} issues={issues} onChange={(g) => set(i, { ...r, condition: g })} />
                {mine.filter((x) => x.path === `rules.${i}.condition` || !x.path.includes('.condition')).map((x) => <div key={x.path + x.message} className="jr-issue" role="alert">{x.message}</div>)}
              </div>
            )}
          </div>
        );
      })}
      <div><Button variant="secondary" onClick={add} data-testid="jr-rule-add" disabled={!fields.length}>+ Add rule</Button></div>
    </div>
  );
}

/** Nesting: the rule's group (depth 0) and up to two levels of groups inside it. */
const MAX_DEPTH = 2;

function GroupBox({ node, path, depth, fields, issues, onChange }: { node: RuleGroup; path: string; depth: number; fields: RuleField[]; issues: RuleIssue[]; onChange: (g: RuleGroup) => void }) {
  const setChild = (i: number, c: RuleNode) => onChange({ ...node, children: node.children.map((x, k) => (k === i ? c : x)) });
  const rm = (i: number) => onChange({ ...node, children: node.children.filter((_, k) => k !== i) });
  const label = (i: number) => (i === 0 ? <span className="jr-where">Where</span>
    : i === 1 ? <Select value={node.op} onChange={(op) => onChange({ ...node, op: op as 'AND' | 'OR' })} options={[{ value: 'AND', label: 'And' }, { value: 'OR', label: 'Or' }]} aria-label="And or Or, for this whole group" />
    : <span className="jr-where">{node.op === 'AND' ? 'And' : 'Or'}</span>);
  const groupIssue = depth > 0 ? issues.find((x) => x.path === path) : undefined;
  return (
    <>
      {node.children.map((c, i) => {
        const p = `${path}.children.${i}`;
        if (isRuleGroup(c)) {
          return (
            <div className="jr-crow jr-grprow" key={i}>
              {label(i)}
              <div className={`jr-grp${issues.some((x) => x.path === p) ? ' has-issue' : ''}`} data-testid="jr-rule-group">
                <GroupBox node={c} path={p} depth={depth + 1} fields={fields} issues={issues} onChange={(g) => setChild(i, g)} />
              </div>
              <button type="button" className="jr-x" aria-label="Remove condition group" onClick={() => rm(i)}><X size={14} /></button>
            </div>
          );
        }
        const issue = issues.find((x) => x.path === p);
        return <LeafRow key={i} leaf={c} label={label(i)} fields={fields} issue={issue?.message} onChange={(l) => setChild(i, l)} onRemove={() => rm(i)} />;
      })}
      {!node.children.length && <div className="jr-help jr-flush jr-mb8">No conditions yet.</div>}
      {groupIssue && <div className="jr-issue" role="alert">{groupIssue.message}</div>}
      <div className="jr-cadd">
        <button type="button" className="jr-link" onClick={() => onChange({ ...node, children: [...node.children, freshLeaf(fields)] })}>+ Add condition</button>
        {depth < MAX_DEPTH && <button type="button" className="jr-link" onClick={() => onChange({ ...node, children: [...node.children, { op: node.op === 'AND' ? 'OR' : 'AND', children: [freshLeaf(fields)] }] })}>+ Add condition group</button>}
      </div>
    </>
  );
}

const KIND_NAMES: Record<RuleField['kind'], string> = { text: 'Text', choice: 'Choice', user: 'Person', date: 'Date', number: 'Number', labels: 'List', yes_no: 'Yes/No' };

function LeafRow({ leaf, label, fields, issue, onChange, onRemove }: { leaf: RuleLeaf; label: ReactNode; fields: RuleField[]; issue?: string; onChange: (l: RuleLeaf) => void; onRemove: () => void }) {
  // A saved field the picker doesn't know (e.g. a custom field not loaded) is kept and shown by its path.
  const known = fields.find((f) => f.path === leaf.field);
  const field: RuleField = known ?? { path: leaf.field, label: leaf.field || 'Choose a field', kind: 'text' };
  const ops = known ? OPERATORS_BY_KIND[field.kind] : (OPERATORS_BY_KIND.text.includes(leaf.operator) ? OPERATORS_BY_KIND.text : [...OPERATORS_BY_KIND.text, leaf.operator]);
  const fieldOptions = [...fields, ...(known || !leaf.field ? [] : [field])].map((f) => ({
    value: f.path, label: f.label, description: `${KIND_NAMES[f.kind]}${f.custom ? ' · custom field' : ''}`, group: f.custom ? 'Custom fields' : 'Fields',
  }));
  const changeField = (path: string) => {
    const f = fields.find((x) => x.path === path)!;
    const op = OPERATORS_BY_KIND[f.kind].includes(leaf.operator) ? leaf.operator : OPERATORS_BY_KIND[f.kind][0]!;
    onChange({ field: path, operator: op, value: operatorValue(op) === 'list' ? [] : '' });
  };
  const changeOp = (op: RuleOperator) => {
    const was = operatorValue(leaf.operator), now = operatorValue(op);
    let value: unknown = leaf.value;
    if (now === 'none') value = undefined;
    else if (now === 'list' && was !== 'list') value = present(leaf.value) ? [leaf.value] : [];
    else if (now !== 'list' && was === 'list') value = Array.isArray(leaf.value) ? leaf.value[0] ?? '' : '';
    const next: RuleLeaf = { field: leaf.field, operator: op };
    if (value !== undefined) next.value = value;
    onChange(next);
  };
  return (
    <div className={`jr-crow${issue ? ' has-issue' : ''}`} data-testid="jr-rule-leaf">
      {label}
      <Select value={leaf.field || null} onChange={changeField} options={fieldOptions} searchable placeholder="Choose a field" aria-label="Field" invalid={!leaf.field} />
      <Select value={leaf.operator} onChange={(op) => changeOp(op as RuleOperator)} options={ops.map((o) => ({ value: o, label: operatorLabel(o, field.kind) }))} aria-label="Operator" />
      <ValueInput leaf={leaf} field={field} invalid={!!issue} onChange={(value) => onChange({ ...leaf, value })} />
      <button type="button" className="jr-x" aria-label="Remove condition" onClick={onRemove}><X size={14} /></button>
      {issue && <div className="jr-issue jr-crow-issue" role="alert">{issue}</div>}
    </div>
  );
}
const present = (v: unknown) => v !== undefined && v !== null && !(typeof v === 'string' && v.trim() === '');

function ValueInput({ leaf, field, invalid, onChange }: { leaf: RuleLeaf; field: RuleField; invalid: boolean; onChange: (v: unknown) => void }) {
  const kind = operatorValue(leaf.operator);
  if (kind === 'none') return <span />;
  if (kind === 'list') return <TagInput values={Array.isArray(leaf.value) ? leaf.value.map(String) : []} suggestions={field.values ?? []} invalid={invalid} onChange={onChange} placeholder={field.kind === 'user' ? 'Add emails' : 'Add values'} />;
  const v = leaf.value == null ? '' : String(leaf.value);
  if (field.kind === 'yes_no') {
    return <Select value={v === 'true' ? 'true' : v === 'false' ? 'false' : null} onChange={(x) => onChange(x === 'true')} options={[{ value: 'true', label: 'Yes' }, { value: 'false', label: 'No' }]} placeholder="Choose" aria-label="Value" invalid={invalid} />;
  }
  // A list to pick from for is / is not; contains and starts with take typed text (e.g. "rachel@").
  if ((leaf.operator === 'eq' || leaf.operator === 'neq') && field.values?.length && (field.kind === 'choice' || field.kind === 'user')) {
    const opts = [...field.values, ...(v && !field.values.includes(v) ? [v] : [])].map((x) => ({ value: x, label: x }));
    return <Select value={v || null} onChange={onChange} options={opts} searchable placeholder={field.kind === 'user' ? 'Choose a person' : 'Choose a value'} aria-label="Value" invalid={invalid} />;
  }
  const type = field.kind === 'date' ? 'date' : field.kind === 'number' ? 'number' : 'text';
  return (
    <TextInput value={v} type={type} aria-label="Value" invalid={invalid}
      placeholder={kind === 'ordered' && field.kind !== 'date' && field.kind !== 'number' ? 'A number or YYYY-MM-DD' : field.kind === 'number' ? 'Enter a number' : field.kind === 'user' ? 'name@company.com' : 'Enter a value'}
      onChange={(e) => onChange(field.kind === 'number' && e.target.value !== '' && Number.isFinite(Number(e.target.value)) ? Number(e.target.value) : e.target.value)} />
  );
}

/** Values as chips: Enter or comma adds what's typed; suggestions come from the field's values. */
function TagInput({ values, suggestions, invalid, onChange, placeholder }: { values: string[]; suggestions: string[]; invalid: boolean; onChange: (v: string[]) => void; placeholder: string }) {
  const [text, setText] = useState('');
  const [listId] = useState(() => `jr-tags-${Math.random().toString(36).slice(2, 8)}`);
  const add = (raw: string) => {
    const t = raw.trim();
    if (!t || values.some((x) => x.toLowerCase() === t.toLowerCase())) { setText(''); return; }
    onChange([...values, t]);
    setText('');
  };
  const onKey = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter' || e.key === ',') { e.preventDefault(); add(text); }
    else if (e.key === 'Backspace' && !text && values.length) onChange(values.slice(0, -1));
  };
  const left = suggestions.filter((s) => !values.some((x) => x.toLowerCase() === s.toLowerCase()));
  return (
    <div className={`jr-tags${invalid ? ' is-invalid' : ''}`} data-testid="jr-tag-input">
      {values.map((v) => (
        <span key={v} className="jr-tag-chip">{v}<button type="button" aria-label={`Remove ${v}`} onClick={() => onChange(values.filter((x) => x !== v))}><X size={12} /></button></span>
      ))}
      <input value={text} list={left.length ? listId : undefined} onChange={(e) => {
        // Picking a suggestion from the list adds it at once.
        if (left.includes(e.target.value)) { add(e.target.value); return; }
        setText(e.target.value);
      }} onKeyDown={onKey} onBlur={() => add(text)} placeholder={values.length ? '' : placeholder} aria-label="Values" />
      {left.length > 0 && <datalist id={listId}>{left.map((s) => <option key={s} value={s} />)}</datalist>}
    </div>
  );
}

// ---------------------------------------------------------------- preview

interface PreviewTask { taskId?: unknown; taskName?: unknown; phase?: { phaseName?: unknown }; status?: { label?: unknown } }

/** Runs the rules (as drafted) against a project's tasks in the browser; nothing is changed or sent. */
function Preview({ v, rules, projectId }: { v: SyncRulesView; rules: SyncRule[]; projectId?: string }) {
  // The project list arrives with the pick-lists, after the first render: until one is picked, the first is used.
  const [picked, setPick] = useState<string | null>(null);
  const pick = picked ?? v.projects[0]?.id ?? null;
  const [shown, setShown] = useState(false);
  const pid = projectId ?? pick;
  const q = useQuery({
    queryKey: ['refold', 'jira-sync-rules-preview', pid], enabled: shown && !!pid, retry: false, refetchOnWindowFocus: false, staleTime: 60_000,
    queryFn: () => api<{ projectId: string; tasks: PreviewTask[] }>(`${R}/preview?${new URLSearchParams(projectId ? {} : { project_id: pid! })}`),
  });
  if (!v.preview) return null;
  const results = (q.data?.tasks ?? []).map((t) => ({ t, d: decide(rules, t) }));
  const n = results.filter((x) => x.d.syncs).length;
  return (
    <div className="jr-preview" data-testid="jr-rules-preview">
      <div className="jr-preview-head">
        {!projectId && v.projects.length > 0 && (
          <Select value={pick} onChange={(x) => setPick(x)} options={v.projects.map((p) => ({ value: p.id, label: p.name }))} aria-label="Project to preview" />
        )}
        <Button variant="secondary" onClick={() => { setShown(true); if (shown) void q.refetch(); }} disabled={!pid} loading={q.isFetching} data-testid="jr-rules-preview-run">Preview</Button>
        <span className="jr-help jr-flush">Read-only: shows which of the project’s tasks these rules would send. Tasks already linked to Jira keep syncing anyway.</span>
      </div>
      {shown && q.isError && <Banner tone="danger" icon={<AlertCircle size={16} />}>{(q.error as Error).message}</Banner>}
      {shown && q.data && (
        <>
          <p className="jr-preview-count" role="status"><b>{n} of {results.length}</b> tasks would sync{rules.some((r) => r.enabled) ? '' : ' (no rules are on, so everything syncs)'}.</p>
          <table className="jr-preview-table">
            <thead><tr><th>Task</th><th>Phase</th><th>Status</th><th>Result</th></tr></thead>
            <tbody>
              {results.map(({ t, d }, i) => (
                <tr key={String(t.taskId ?? i)} className={d.syncs ? 'is-sync' : 'is-skip'}>
                  <td>{String(t.taskName ?? t.taskId ?? '')}</td><td>{String(t.phase?.phaseName ?? '')}</td><td>{String(t.status?.label ?? '')}</td>
                  <td>{d.syncs ? (d.rule ? <>Syncs · <b>{d.rule.name || 'Untitled rule'}</b></> : 'Syncs (no rules)') : <span className="jr-skip">Skipped: no_rule_matched</span>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </>
      )}
    </div>
  );
}
