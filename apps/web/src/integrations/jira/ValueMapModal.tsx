import type { FieldDirection, JiraStatus, ValueMap } from '@rl/shared';
import { Button } from '../../ui/Button';
import { Field } from '../../ui/Field';
import { Modal } from '../../ui/Modal';
import { Select } from '../../ui/Select';
import { useLookups } from '../../data/hooks';
import { useJira } from './rpc';
import { defaultPriorityMap } from './structure';

/** Values on either side that have no mapping, for the "has no match" warning next to "Map values". */
export function missingValues(vm: ValueMap | undefined, direction: FieldDirection, jiraValues: string[], rlValues: string[]): number {
  if (!vm) return 0;
  const j = direction === 'both' || direction === 'j2rl' ? jiraValues.filter((v) => !vm.j2r[v]).length : 0;
  const r = direction === 'both' || direction === 'rl2j' ? rlValues.filter((v) => !vm.r2j[v]).length : 0;
  return j + r;
}

export const vmapCount = (v: ValueMap | undefined) => v ? Object.values(v.j2r).filter(Boolean).length + Object.values(v.r2j).filter(Boolean).length : 0;

/** Status defaults follow each Jira status's category; Blocked has its own Rocketlane value (same as the server). */
export function defaultStatusMap(jira: JiraStatus[], rl: string[]): ValueMap {
  const has = (n: string) => rl.includes(n);
  const j2r: Record<string, string> = {};
  for (const j of jira) j2r[j.name] = j.name === 'Blocked' && has('Blocked') ? 'Blocked' : j.category === 'Done' ? 'Completed' : j.category === 'In Progress' ? 'In progress' : 'To do';
  const names = new Set(jira.map((j) => j.name));
  const pick = (want: string) => (names.has(want) || !jira.length ? want : '');
  return { j2r, r2j: { 'To do': pick('To Do'), 'In progress': pick('In Progress'), Blocked: names.has('Blocked') ? 'Blocked' : pick('In Progress'), Completed: pick('Done') }, miss: 'skip' };
}

export function ValueMapModal({ field, spaceKey, direction, value, onChange, onClose }: {
  field: 'status' | 'priority'; spaceKey: string; direction: FieldDirection; value: ValueMap | undefined; onChange: (v: ValueMap) => void; onClose: () => void;
}) {
  const lk = useLookups();
  const statuses = useJira('listStatuses', [spaceKey]);
  const priorities = useJira('listPriorities', []);
  const isStatus = field === 'status';
  const word = isStatus ? 'status' : 'priority';
  const rlValues = (isStatus ? lk.data?.statuses.TASK.map((s) => s.label) : lk.data?.priorities.map((p) => p.label)) ?? [];
  const jiraValues: Array<{ name: string; category?: string }> = isStatus ? (statuses.data ?? []).map((s) => ({ name: s.name, category: s.category })) : (priorities.data ?? []).map((n) => ({ name: n }));
  const vm: ValueMap = value ?? (isStatus ? defaultStatusMap(statuses.data ?? [], rlValues) : defaultPriorityMap());
  const showJ = direction === 'both' || direction === 'j2rl', showR = direction === 'both' || direction === 'rl2j';
  const upd = (patch: Partial<ValueMap>) => onChange({ ...vm, ...patch });
  const dont = { value: '', label: 'Don’t change' };
  const W = word;
  return (
    <Modal open onClose={onClose} width={720} title={`Map ${W} values`} actions={<Button onClick={onClose}>Done</Button>}>
      <div className="jr-vm">
        <p className="jr-help jr-flush">Values are read from Jira and Rocketlane, so there’s nothing to type. Several values can map to one.{isStatus ? ' Defaults follow each Jira status’s category.' : ''}</p>
        {showJ && (
          <>
            <h3>Jira → Rocketlane</h3>
            <div className="jr-help jr-flush">When a Jira {W} changes, the Rocketlane {W} is set to:</div>
            <table className="jr-tbl jr-vmtbl"><thead><tr><th>Jira {W}</th><th /><th>Rocketlane {W}</th></tr></thead><tbody>
              {jiraValues.map((j) => (
                <tr key={j.name}>
                  <td>{j.name}{j.category && <span className="jr-pill jr-pill-sm">{j.category}</span>}</td><td className="jr-muted">→</td>
                  <td className="jr-w260"><Select value={vm.j2r[j.name] ?? ''} onChange={(v) => upd({ j2r: { ...vm.j2r, [j.name]: v } })} options={[dont, ...rlValues.map((r) => ({ value: r, label: r }))]} aria-label={`Rocketlane ${W} for Jira ${j.name}`} />{!vm.j2r[j.name] && <div className="jr-warn">“{j.name}” has no match in Rocketlane</div>}</td>
                </tr>
              ))}
            </tbody></table>
          </>
        )}
        {showR && (
          <>
            <h3>Rocketlane → Jira</h3>
            <div className="jr-help jr-flush">When a Rocketlane {W} changes, the Jira {W} is set to:</div>
            <table className="jr-tbl jr-vmtbl"><thead><tr><th>Rocketlane {W}</th><th /><th>Jira {W}</th></tr></thead><tbody>
              {rlValues.map((r) => (
                <tr key={r}>
                  <td>{r}</td><td className="jr-muted">→</td>
                  <td className="jr-w260"><Select value={vm.r2j[r] ?? ''} onChange={(v) => upd({ r2j: { ...vm.r2j, [r]: v } })} options={[dont, ...jiraValues.map((j) => ({ value: j.name, label: j.name, description: j.category ? `${j.category} category` : undefined }))]} aria-label={`Jira ${W} for Rocketlane ${r}`} />{!vm.r2j[r] && <div className="jr-warn">“{r}” has no match in Jira</div>}</td>
                </tr>
              ))}
            </tbody></table>
            {isStatus && <div className="jr-help">Rocketlane moves the work item through the Jira workflow. If the workflow has no path to that status, the change is skipped and shown in Logs.</div>}
          </>
        )}
        <Field label="If a value has no match">
          {(f) => <Select id={f.id} value={vm.miss} onChange={(v) => upd({ miss: v as ValueMap['miss'] })} options={[{ value: 'skip', label: 'Leave the field unchanged and log it' }, { value: 'default', label: 'Set a default value' }]} />}
        </Field>
        {vm.miss === 'default' && (
          <div className="jr-two">
            {showJ && <Field label={`Default Rocketlane ${W}`}>{(f) => <Select id={f.id} value={vm.defaultJ2r ?? ''} onChange={(v) => upd({ defaultJ2r: v })} options={rlValues.map((r) => ({ value: r, label: r }))} placeholder="Choose" />}</Field>}
            {showR && <Field label={`Default Jira ${W}`}>{(f) => <Select id={f.id} value={vm.defaultR2j ?? ''} onChange={(v) => upd({ defaultR2j: v })} options={jiraValues.map((j) => ({ value: j.name, label: j.name }))} placeholder="Choose" />}</Field>}
          </div>
        )}
        <div><button type="button" className="jr-link" onClick={() => onChange(isStatus ? defaultStatusMap(statuses.data ?? [], rlValues) : defaultPriorityMap())}>Reset to defaults</button></div>
      </div>
    </Modal>
  );
}
