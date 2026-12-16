import { ArrowRight } from 'lucide-react';
import {
  rocketlaneValues, writesJira, writesRocketlane,
  type FieldValue, type FieldValueMap, type JiraFieldOption, type RocketlaneFieldOption, type RowDirection,
} from '@rl/shared';
import { Button } from '../../ui/Button';
import { Modal } from '../../ui/Modal';
import { Select, type SelectOption } from '../../ui/Select';

/** "Map values" for one field mapping row: a table per direction the row syncs in; each source value picks a target (or "Don’t change"). */
export function FieldValueMapDialog({ open, onClose, rl, jira, direction, value, onChange }: {
  open: boolean; onClose: () => void;
  rl: RocketlaneFieldOption; jira: JiraFieldOption; direction: RowDirection;
  value: FieldValueMap | undefined; onChange: (next: FieldValueMap) => void;
}) {
  const rlValues = rocketlaneValues(rl);
  const jiraValues = jira.values ?? [];
  const vm = value ?? {};
  const set = (dir: keyof FieldValueMap, from: string, to: string) => {
    const m = { ...(vm[dir] ?? {}) };
    if (to) m[from] = to; else delete m[from];
    onChange({ ...vm, [dir]: m });
  };
  return (
    <Modal open={open} onClose={onClose} title={`Map ${rl.name} values`} width={720} actions={<Button variant="primary" onClick={onClose}>Done</Button>}>
      <p className="jr-help jr-flush" data-testid="jira-fm-value-map">Values are read from Jira and Rocketlane, so there’s nothing to type. Several values can map to one.</p>
      {writesRocketlane(direction) && (
        <ValueTable title="Jira → Rocketlane" help={`When ${jira.name} changes in Jira, the Rocketlane ${rl.name} is set to:`}
          fromName={`Jira ${jira.name}`} toName={`Rocketlane ${rl.name}`} from={jiraValues} to={rlValues} map={vm.jira_to_rl ?? {}} onSet={(f, t) => set('jira_to_rl', f, t)} testid="jira-fm-vm-j2r" />
      )}
      {writesJira(direction) && (
        <ValueTable title="Rocketlane → Jira" help={`When ${rl.name} changes in Rocketlane, the Jira ${jira.name} is set to:`}
          fromName={`Rocketlane ${rl.name}`} toName={`Jira ${jira.name}`} from={rlValues} to={jiraValues} map={vm.rl_to_jira ?? {}} onSet={(f, t) => set('rl_to_jira', f, t)} testid="jira-fm-vm-r2j" />
      )}
    </Modal>
  );
}

function ValueTable({ title, help, fromName, toName, from, to, map, onSet, testid }: {
  title: string; help: string; fromName: string; toName: string; from: FieldValue[]; to: FieldValue[];
  map: Record<string, string>; onSet: (from: string, to: string) => void; testid: string;
}) {
  const options: SelectOption[] = [{ value: '', label: 'Don’t change' }, ...to.map((v) => ({ value: v.id, label: v.name }))];
  return (
    <section className="jr-fm-vm" data-testid={testid}>
      <h3 className="jr-h3">{title}</h3>
      <p className="jr-help jr-flush">{help}</p>
      <table className="jr-mp-table jr-fm-vm-table">
        <thead><tr><th>{fromName}</th><th aria-hidden /><th>{toName}</th></tr></thead>
        <tbody>
          {from.map((v) => (
            <tr key={v.id}>
              <td className="jr-fm-vm-src">{v.name}</td>
              <td className="jr-muted" aria-hidden><ArrowRight size={14} /></td>
              <td className="jr-fm-vm-dd">
                <Select aria-label={`${toName} for ${v.name}`} value={map[v.id] ?? ''} options={options} onChange={(t) => onSet(v.id, t)} searchable={options.length > 8} />
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}
