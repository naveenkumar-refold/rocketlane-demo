import { useMemo, type ReactNode } from 'react';
import { useQuery } from '@tanstack/react-query';
import { AlertCircle, ArrowRight, Info } from 'lucide-react';
import {
  STATUS_CATEGORY_NAME, statusDefaults, writesJira, writesRocketlane,
  type FieldLevel, type FieldValueMap, type RowDirection, type StatusValue, type StatusValues,
} from '@rl/shared';
import { api } from '../../api';
import { Banner } from '../../ui/Banner';
import { Button } from '../../ui/Button';
import { Modal } from '../../ui/Modal';
import { Select, type SelectOption } from '../../ui/Select';
import { Skeleton } from '../../ui/Skeleton';

/** Where the dialog's statuses come from: the level, and the Jira work type it maps to in the saved space. */
export interface StatusValuesQuery { level: FieldLevel; spaceId: string; workTypeId: string }

const useStatusValues = (q: StatusValuesQuery) => useQuery({
  queryKey: ['refold', 'jira-status-values', q.level, q.spaceId, q.workTypeId],
  queryFn: () => api<StatusValues>(`/app/refold/jira/field-mapping/status-values?${new URLSearchParams({ level: q.level, space_id: q.spaceId, work_type_id: q.workTypeId })}`),
  retry: false, refetchOnWindowFocus: false, staleTime: 10 * 60_000,
});

/**
 * "Map values" on the Status row (Rocketlane status ⇄ Jira status). Both lists come from the Refold workflow "Jira Status Values API":
 * the Rocketlane statuses (by number) and the Jira statuses of the mapped work type (by id). Each row starts on "Default (by category)",
 * which names the status the category gives; only rows set to a status go into the row's value_map (Rocketlane number → Jira status id,
 * and Jira status id → Rocketlane number). The tab's Save writes it, like any other edit of the field mapping.
 */
export function StatusValueMapDialog({ open, onClose, query, direction, value, onChange }: {
  open: boolean; onClose: () => void; query: StatusValuesQuery; direction: RowDirection;
  value: FieldValueMap | undefined; onChange: (next: FieldValueMap) => void;
}) {
  const q = useStatusValues(query);
  const vm = value ?? {};
  const set = (dir: keyof FieldValueMap, from: string, to: string) => {
    const m = { ...(vm[dir] ?? {}) };
    if (to) m[from] = to; else delete m[from];
    onChange({ ...vm, [dir]: m });
  };
  const defaults = useMemo(() => (q.data ? statusDefaults(q.data) : null), [q.data]);
  const oneWay = direction === 'rl_to_jira' ? 'This row only syncs Rocketlane → Jira.' : direction === 'jira_to_rl' ? 'This row only syncs Jira → Rocketlane.' : '';
  return (
    <Modal open={open} onClose={onClose} title="Map Status values" width={760} actions={<Button variant="primary" onClick={onClose}>Done</Button>}>
      <div data-testid="jira-fm-status-map">
        <p className="jr-help jr-flush">
          Statuses are read from Rocketlane and Jira. A status left on “Default (by category)” follows its category: To Do, In Progress or Done.
          Several statuses can map to one. {oneWay}
        </p>
        {q.isLoading && <div className="jr-fm-vm"><Skeleton h={22} w={200} /><Skeleton h={160} r={8} /></div>}
        {q.isError && (
          <div className="jr-fm-vm" data-testid="jira-fm-status-error">
            <Banner tone="danger" icon={<AlertCircle size={16} />}>The statuses could not be loaded. {(q.error as Error | null)?.message}</Banner>
            <div><Button variant="secondary" size="sm" loading={q.isFetching} onClick={() => void q.refetch()}>Try again</Button></div>
          </div>
        )}
        {q.data && defaults && (
          <>
            {writesJira(direction) && (
              <StatusTable title="Rocketlane → Jira" help="When a Rocketlane status changes, the Jira work item moves to:" testid="jira-fm-status-r2j"
                fromName="Rocketlane status" toName="Jira status" from={q.data.rocketlane} to={q.data.jira} fromId={(s) => `#${s.id}`}
                defaults={defaults.rl_to_jira} map={vm.rl_to_jira ?? {}} onSet={(f, t) => set('rl_to_jira', f, t)}
                note={(
                  <Banner tone="info" icon={<Info size={16} />}>
                    Jira moves a work item only along its workflow’s transitions. If there’s no path from the work item’s current status to the one
                    chosen here, the status change is skipped, and the skip isn’t written to the sync log yet.
                  </Banner>
                )} />
            )}
            {writesRocketlane(direction) && (
              <StatusTable title="Jira → Rocketlane" help="When a Jira work item’s status changes, the Rocketlane status is set to:" testid="jira-fm-status-j2r"
                fromName="Jira status" toName="Rocketlane status" from={q.data.jira} to={q.data.rocketlane} fromId={(s) => `ID ${s.id}`}
                defaults={defaults.jira_to_rl} map={vm.jira_to_rl ?? {}} onSet={(f, t) => set('jira_to_rl', f, t)} />
            )}
          </>
        )}
      </div>
    </Modal>
  );
}

function StatusTable({ title, help, note, fromName, toName, from, to, fromId, defaults, map, onSet, testid }: {
  title: string; help: string; note?: ReactNode; fromName: string; toName: string; from: StatusValue[]; to: StatusValue[];
  fromId: (s: StatusValue) => string; defaults: Record<string, string | null>; map: Record<string, string>; onSet: (from: string, to: string) => void; testid: string;
}) {
  const nameOf = (id: string | null) => (id ? to.find((s) => s.id === id)?.name ?? id : null);
  const targets: SelectOption[] = to.map((s) => ({ value: s.id, label: s.name, ...(s.category ? { description: STATUS_CATEGORY_NAME[s.category] } : {}) }));
  return (
    <section className="jr-fm-vm" data-testid={testid}>
      <h3 className="jr-h3">{title}</h3>
      <p className="jr-help jr-flush">{help}</p>
      {note}
      {from.length === 0 ? <p className="jr-muted">No statuses were returned.</p> : (
        <table className="jr-mp-table jr-fm-vm-table">
          <thead><tr><th>{fromName}</th><th aria-hidden /><th>{toName}</th></tr></thead>
          <tbody>
            {from.map((s) => {
              const def = nameOf(defaults[s.id] ?? null);
              const cur = map[s.id] ?? '';
              const options: SelectOption[] = [
                { value: '', label: def ? `Default (by category): ${def}` : 'Default (by category): no change' },
                ...(cur && !to.some((t) => t.id === cur) ? [{ value: cur, label: cur, description: 'Status no longer available' }] : []),
                ...targets,
              ];
              return (
                <tr key={s.id} data-testid={`${testid}-row`}>
                  <td className="jr-fm-vm-src">
                    {s.name} <span className="jr-muted">{fromId(s)}{s.category ? ` · ${STATUS_CATEGORY_NAME[s.category]}` : ''}</span>
                  </td>
                  <td className="jr-muted" aria-hidden><ArrowRight size={14} /></td>
                  <td className="jr-fm-vm-dd">
                    <Select aria-label={`${toName} for ${s.name}`} value={cur} options={options} onChange={(t) => onSet(s.id, t)} searchable={options.length > 8} />
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      )}
    </section>
  );
}
