import { RefoldCaption } from './refold';
import { useEffect, useState } from 'react';
import type { Mapping } from '@rl/shared';
import { Banner } from '../../ui/Banner';
import { Button } from '../../ui/Button';
import { useToast } from '../../ui/Toast';
import { SkeletonBlock } from '../../ui/Skeleton';
import { MappingEditor, useMappingValidation } from './MappingEditor';
import { jira, useJira, useJiraRefresh } from './rpc';

/** Settings → Advanced Jira → Mapping (setup 1): the single workspace mapping. */
export function WorkspaceMapping({ site }: { site: string }) {
  const toast = useToast();
  const refresh = useJiraRefresh();
  const saved = useJira('getWorkspaceMapping', []);
  const [draft, setDraft] = useState<Mapping | null>(null);
  const [base, setBase] = useState('');
  const [saving, setSaving] = useState(false);
  const val = useMappingValidation(draft);

  useEffect(() => {
    if (!saved.isSuccess || draft) return;
    if (saved.data) { setDraft(structuredClone(saved.data)); setBase(JSON.stringify(saved.data)); }
    else jira('defaultMapping', 'workspace', null).then((d) => { setDraft(d); setBase(JSON.stringify(d)); });
  }, [saved.isSuccess, saved.data, draft]);

  if (!draft) return <SkeletonBlock h={160} />;
  const dirty = JSON.stringify(draft) !== base || !saved.data;
  const errors = val.data?.errors ?? [];
  const save = async () => {
    setSaving(true);
    try {
      const r = await jira('saveWorkspaceMapping', draft);
      setDraft(structuredClone(r.mapping)); setBase(JSON.stringify(r.mapping));
      await refresh();
      toast.show('Mapping saved.', 'success');
    } catch (e) { toast.show((e as Error).message, 'error'); }
    setSaving(false);
  };
  return (
    <div className="jr-mapwrap" style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      <div><h2 style={{ fontSize: 'var(--fs-section)', fontWeight: 600, margin: '0 0 4px' }}>Mapping</h2><p className="jr-lead" style={{ margin: 0 }}>How every project maps to Jira: the space, structure, field mapping and sync rules.</p><RefoldCaption where="workspace default config" /></div>
      <MappingEditor value={draft} onChange={setDraft} setup="single" site={site} />
      {errors.length > 0 && draft.spaceKey && <div className="jr-banner"><Banner tone="danger" icon={<span />}>{errors.length === 1 ? errors[0]!.message : `${errors.length} things need fixing before this can be saved. Start with: ${errors[0]!.message}`}</Banner></div>}
      <div className="jr-actions"><Button disabled={!dirty || !draft.spaceKey || errors.length > 0} loading={saving} onClick={save}>Save changes</Button></div>
    </div>
  );
}
