import { useMemo, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { AlertCircle } from 'lucide-react';
import { api } from '../../api';
import { Banner } from '../../ui/Banner';
import { Button } from '../../ui/Button';
import { Skeleton } from '../../ui/Skeleton';
import { useToast } from '../../ui/Toast';
import { ProjectFieldControl, same } from './ProjectFieldControl';
import { saveProjectConfig, type ProjectField, type RefoldProjectView } from './refoldProject';

/** GET /app/refold/jira/mapping-config: the Refold config used for "One space for all projects" (stored, existing or newly created). */
export interface MappingConfigView extends RefoldProjectView { resolvedBy: 'stored' | 'existing' | 'created' }
export const MAPPING_CONFIG_KEY = ['refold', 'jira-mapping-config'] as const;
export const useMappingConfig = () => useQuery({ queryKey: MAPPING_CONFIG_KEY, queryFn: () => api<MappingConfigView>('/app/refold/jira/mapping-config'), retry: false });

const RESOLVED: Record<MappingConfigView['resolvedBy'], string> = {
  created: 'Created in Refold for this workspace',
  existing: 'Existing config in Refold',
  stored: 'Config in Refold',
};

/**
 * Tab "Mappings" (One space for all projects): the config fields bundled in the workspace's Refold config. The server resolves the config
 * (the one stored earlier, else an existing one for the project, else a new one) and keeps using it; fields save straight to it.
 */
export function MappingsTab() {
  const q = useMappingConfig();
  const qc = useQueryClient();
  const toast = useToast();
  const [drafts, setDrafts] = useState<Record<string, unknown>>({});
  const [bad, setBad] = useState<Set<string>>(new Set());
  const [formKey, setFormKey] = useState(0);
  const [saving, setSaving] = useState(false);
  const v = q.data;

  const fields: ProjectField[] = useMemo(() => (v?.fields ?? []).filter((f) => !f.hidden).map((f) => ({ ...f, managedBy: undefined })), [v]);
  const changed = useMemo(() => {
    const out: Record<string, unknown> = {};
    for (const f of fields) if (f.id in drafts && !same(drafts[f.id], f.value)) out[f.id] = drafts[f.id];
    return out;
  }, [fields, drafts]);
  const dirty = Object.keys(changed).length > 0;
  const discard = () => { setDrafts({}); setBad(new Set()); setFormKey((k) => k + 1); };
  const setValid = (id: string, ok: boolean) => setBad((s) => { if (ok === !s.has(id)) return s; const n = new Set(s); if (ok) n.delete(id); else n.add(id); return n; });

  const save = async () => {
    if (!v) return;
    setSaving(true);
    try {
      const next = await saveProjectConfig({ configId: v.configId, fields: changed });
      qc.setQueryData(MAPPING_CONFIG_KEY, { ...next, resolvedBy: 'stored' });
      discard();
      toast.show('Mapping saved.', 'success');
    } catch (e) { toast.show((e as Error).message, 'error'); }
    setSaving(false);
  };

  if (q.isLoading) return <div className="jr-proto" data-testid="jira-mappings-loading"><Skeleton h={22} w={220} /><Skeleton h={64} r={10} /><Skeleton h={64} r={10} /></div>;
  if (q.isError || !v) {
    return (
      <div className="jr-proto" data-testid="jira-mappings-error">
        <Banner tone="danger" icon={<AlertCircle size={16} />}>Could not load the mapping config from Refold. {(q.error as Error | null)?.message}</Banner>
        <div><Button variant="secondary" loading={q.isFetching} onClick={() => void q.refetch()}>Try again</Button></div>
      </div>
    );
  }
  if (v.error || !v.found) {
    return (
      <div className="jr-proto" data-testid="jira-mappings-error">
        <Banner tone="warning" icon={<AlertCircle size={16} />}>{v.error?.message ?? `Refold has no project named "${v.lookup.projectName}".`}</Banner>
      </div>
    );
  }

  return (
    <div className="jr-proto" data-testid="jira-mappings">
      <div className="jr-sec">
        <h2>Mappings</h2>
        <p className="jr-lead">Every linked project uses this mapping. The fields come from the Refold project <b>{v.project?.name}</b>.</p>
        <p className="jr-cfg-line" data-testid="jira-mapping-config-id">
          <span className="jr-cfg-tag" data-resolved={v.resolvedBy}>{RESOLVED[v.resolvedBy]}</span>
          <span className="jr-muted">Config ID</span> <code>{v.configId}</code>
        </p>
      </div>
      <div className="jr-sec" key={formKey}>
        {fields.length === 0
          ? <p className="jr-muted" data-testid="jira-mappings-empty">This config has no fields yet. Fields added to the project in Refold show up here.</p>
          : <div className="jr-pf-list">{fields.map((f) => (
            <ProjectFieldControl key={f.id} field={f} scope="mapping" value={f.id in drafts ? drafts[f.id] : f.value}
              onChange={(val) => setDrafts((d) => ({ ...d, [f.id]: val }))} onValid={(ok) => setValid(f.id, ok)} />
          ))}</div>}
      </div>
      <div className="jr-proto-actions">
        <Button variant="primary" disabled={!dirty || bad.size > 0} loading={saving} onClick={() => void save()} data-testid="jira-mappings-save">Save changes</Button>
        {dirty && <Button variant="secondary" disabled={saving} onClick={discard}>Discard</Button>}
      </div>
    </div>
  );
}
