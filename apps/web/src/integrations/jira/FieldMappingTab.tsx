import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { AlertCircle } from 'lucide-react';
import { Link } from 'react-router-dom';
import {
  SYNC_DIRECTIONS, initialMapping,
  type FieldLevel, type FieldMappingOptions, type FieldMappingPayload, type FieldMappingTab as FieldTab, type SyncDirection,
} from '@rl/shared';
import { api } from '../../api';
import { Banner } from '../../ui/Banner';
import { JiraMark, RocketlaneMark } from '../../ui/BrandIcons';
import { Button } from '../../ui/Button';
import { Select } from '../../ui/Select';
import { Skeleton } from '../../ui/Skeleton';
import { useToast } from '../../ui/Toast';
import { SPACES_KEY, useSpaces, type ScreenPart } from './MappingsTab';
import { FieldMappingPanel, pillState, type FieldMappingDraft, type FieldMappingView } from './FieldMappingPanel';
import { useJiraScope } from './scope';

/**
 * Tab "Field mapping" (One space for all projects): one pill per level whose Work Type is a real Jira work type. Each pill's options come
 * from the Refold "Field Mapping Options" workflow when it is first opened; the rules run live here (@rl/shared). Save config validates
 * every pill with something to save in Refold, and saves them all together or none (POST /app/refold/jira/field-mapping/batch).
 */
export const FIELD_MAPPING_KEY = ['refold', 'jira-field-mapping'] as const;
interface FieldMappingScreen {
  view: FieldMappingView;
  options: Array<{ level: FieldTab['level']; workTypeId: string; spaceId: string } & ScreenPart<FieldMappingOptions>>;
  spaces: ScreenPart<{ data: Array<{ name: string; value: string }> }>;
}
const optionsKey = (t: Pick<FieldTab, 'level' | 'workTypeId'>, spaceId: string) => ['refold', 'jira-field-options', t.level, spaceId, t.workTypeId] as const;
const tabKey = (t: FieldTab) => `${t.level}:${t.workTypeId}`;
const fetchOptions = (t: FieldTab, spaceId: string) =>
  api<FieldMappingOptions>(`/app/refold/jira/field-mapping/options?${new URLSearchParams({ level: t.level, space_id: spaceId, work_type_id: t.workTypeId })}`);

interface LevelValidation { level: FieldLevel; valid: boolean; errors: string[]; warnings: string[] }
interface SaveAllResult { saved: boolean; results: LevelValidation[]; view?: FieldMappingView }

const DIRECTION_HELP: Record<SyncDirection, string> = {
  both: 'Rocketlane creates work items in Jira, and changes on either side sync to the other.',
  rl_to_jira: 'Rocketlane creates and updates work items in Jira. Changes in Jira don’t come back.',
  jira_to_rl: 'Rocketlane reads updates from linked work items. Nothing is created or changed in Jira.',
};
const GLYPH: Record<SyncDirection, string> = { both: '⇄', rl_to_jira: '→', jira_to_rl: '←' };

export function FieldMappingTab() {
  const scope = useJiraScope();
  const qc = useQueryClient();
  const toast = useToast();
  const [saving, setSaving] = useState(false);
  // One request for the tab: the view, plus every pill's options and the spaces, which go straight into their own caches.
  const vq = useQuery({
    queryKey: FIELD_MAPPING_KEY, retry: false, refetchOnWindowFocus: false, staleTime: Infinity,
    queryFn: async () => {
      const s = await api<FieldMappingScreen>('/app/refold/jira/field-mapping/screen');
      for (const o of s.options) if (o.value) qc.setQueryData(optionsKey(o, o.spaceId), o.value);
      if (s.spaces.value) qc.setQueryData(SPACES_KEY, s.spaces.value.data);
      return s.view;
    },
  });
  const v = vq.data;
  const spacesQ = useSpaces(!vq.isPending);
  // The whole mapping's direction: the saved one until changed here. Saved with each pill's Save.
  const [dirOverride, setDirOverride] = useState<SyncDirection | null>(null);
  const direction = dirOverride ?? v?.mappingDirection ?? 'both';
  const [activeKey, setActiveKey] = useState<string | null>(null);
  const [drafts, setDrafts] = useState<Record<string, FieldMappingDraft>>({});

  // A level whose options say mapped:false has nothing to map: its pill is dropped once its options are known.
  const visible = (v?.tabs ?? []).filter((t) => qc.getQueryData<FieldMappingOptions>(optionsKey(t, v!.spaceId))?.mapped !== false);
  const active = visible.find((t) => tabKey(t) === activeKey) ?? visible[0] ?? null;
  const oq = useQuery({
    queryKey: active && v ? optionsKey(active, v.spaceId) : ['refold', 'jira-field-options', 'none'],
    enabled: !!active && !!v, staleTime: Infinity, retry: false, refetchOnWindowFocus: false,
    queryFn: () => fetchOptions(active!, v!.spaceId),
  });

  if (vq.isLoading) return <div className="jr-proto" data-testid="jira-fm-view-loading"><Skeleton h={22} w={220} /><Skeleton h={64} r={10} /><Skeleton h={160} r={10} /></div>;
  if (vq.isError || !v) {
    return (
      <div className="jr-proto" data-testid="jira-fm-view-error">
        <Banner tone="danger" icon={<AlertCircle size={16} />}>Could not load the field mapping from Refold. {(vq.error as Error | null)?.message}</Banner>
        <div><Button variant="secondary" loading={vq.isFetching} onClick={() => void vq.refetch()}>Try again</Button></div>
      </div>
    );
  }

  const spaceName = spacesQ.data?.find((s) => s.value === v.spaceId)?.name ?? (v.spaceId ? `Space ${v.spaceId}` : 'Not chosen');
  const setDraft = (key: string) => (fn: (d: FieldMappingDraft | undefined) => FieldMappingDraft) => setDrafts((all) => ({ ...all, [key]: fn(all[key]) }));
  const dropDraft = (key: string) => setDrafts((all) => { const { [key]: _gone, ...rest } = all; return rest; });
  const cachedOptions = (t: FieldTab) => qc.getQueryData<FieldMappingOptions>(optionsKey(t, v.spaceId));
  /** Something to save on a pill: known exactly once its options are loaded; before that, from the saved view. */
  const pendingOf = (t: FieldTab) => {
    const o = cachedOptions(t);
    if (o) return o.mapped && pillState(o, t, v, direction, drafts[tabKey(t)]).pending;
    const saved = v.saved[t.level];
    return !!drafts[tabKey(t)] || !saved || saved.work_type_id !== t.workTypeId || saved.mapping_direction !== direction || direction !== v.mappingDirection;
  };
  const pending = visible.filter(pendingOf);
  const blocked = visible.map((t) => { const o = cachedOptions(t); return o?.mapped ? { t, why: pillState(o, t, v, direction, drafts[tabKey(t)]).blockers[0] } : null; })
    .find((x) => x?.why) ?? null;
  const canSave = !saving && v.missing.length === 0 && pending.length > 0 && !blocked;

  /** Save config: every pill with something to save, validated together; all are saved, or none. */
  const saveAll = async (force: boolean) => {
    setSaving(true);
    try {
      const items: Array<{ t: FieldTab; payload: FieldMappingPayload; state: ReturnType<typeof pillState> }> = [];
      for (const t of pending) {
        const o = await qc.fetchQuery({ queryKey: optionsKey(t, v.spaceId), queryFn: () => fetchOptions(t, v.spaceId), staleTime: Infinity });
        if (!o.mapped) continue;
        const state = pillState(o, t, v, direction, drafts[tabKey(t)]);
        if (!state.pending) continue;
        if (state.blockers.length) { setActiveKey(tabKey(t)); toast.show(`${t.label}: ${state.blockers[0]}.`, 'error'); return; }
        items.push({ t, payload: state.payload(), state });
      }
      if (!items.length) { toast.show('There is nothing to save.', 'info'); return; }
      const r = await api<SaveAllResult>('/app/refold/jira/field-mapping/batch', { method: 'POST', json: { mappings: items.map((x) => x.payload), ...(force ? { force: true } : {}) } });
      const resultOf = (t: FieldTab) => r.results.find((x) => x.level === t.level);
      // Each pill shows its own errors and warnings (from this Save), on top of its edits.
      setDrafts((all) => {
        const next = { ...all };
        for (const { t, state } of items) {
          const res = resultOf(t);
          if (r.saved || !res) { delete next[tabKey(t)]; continue; }   // a saved pill restarts from what was just saved
          next[tabKey(t)] = { ...(all[tabKey(t)] ?? { rows: state.d.rows, defaults: state.d.defaults }), errors: res.errors, warnings: res.warnings };
        }
        return next;
      });
      if (r.saved) {
        if (r.view) qc.setQueryData(FIELD_MAPPING_KEY, r.view);
        else void qc.invalidateQueries({ queryKey: FIELD_MAPPING_KEY });
        setDirOverride(null);
        toast.show(`Field mapping saved for ${items.map((x) => x.t.label).join(', ')}.`, 'success');
        return;
      }
      const rejected = items.filter(({ t }) => resultOf(t)?.valid === false);
      const warned = items.filter(({ t }) => resultOf(t)?.warnings.length);
      const first = rejected[0] ?? warned[0];
      if (first) setActiveKey(tabKey(first.t));
      toast.show(rejected.length
        ? `Nothing was saved: Refold rejected the field mapping for ${rejected.map((x) => x.t.label).join(', ')}.`
        : `Nothing was saved yet: Refold warned about ${warned.map((x) => x.t.label).join(', ')}. Check and use Save anyway.`, rejected.length ? 'error' : 'info');
    } catch (e) { toast.show((e as Error).message, 'error'); }
    finally { setSaving(false); }
  };
  const discard = (key: string) => { dropDraft(key); setDirOverride(null); };

  return (
    <div className="jr-proto jr-fm" data-testid="jira-field-mapping">
      {v.missing.length > 0 && (
        <Banner tone="warning" icon={<AlertCircle size={16} />}>
          The Refold project is missing {v.missing.join(', ')}. Add {v.missing.length === 1 ? 'it' : 'them'} in Refold to save the field mapping.
        </Banner>
      )}
      <div className="jr-sec" data-testid="jira-fm-direction">
        <h2>Sync direction</h2>
        <div className="jr-fm-bridge">
          <div className="jr-fm-end"><span className="jr-fm-logo"><RocketlaneMark size={20} /></span><span><small>Rocketlane</small><strong>{scope.projectName ?? 'Every project'}</strong></span></div>
          <div className="jr-fm-mid">
            <span className="jr-fm-dash" />
            <Select aria-label="Sync direction" className="jr-fm-dirdd" value={direction} onChange={setDirOverride}
              options={SYNC_DIRECTIONS.map((d) => ({ value: d.value, label: d.label, icon: <span className="jr-fm-glyph" aria-hidden>{GLYPH[d.value]}</span> }))} />
            <span className="jr-fm-dash" />
          </div>
          <div className="jr-fm-end"><span className="jr-fm-logo"><JiraMark size={20} /></span><span><small>Jira space</small><strong>{spaceName}</strong></span></div>
        </div>
        <p className="jr-help">{SYNC_DIRECTIONS.find((d) => d.value === direction)?.label}: {DIRECTION_HELP[direction]}</p>
      </div>

      <div className="jr-divider" role="separator" />

      <div className="jr-sec" data-testid="jira-fm-section">
        <div className="jr-fm-head">
          <h2>Field mapping</h2>
          <div className="jr-fm-head-actions">
            {blocked && <span className="jr-muted jr-mp-why" data-testid="jira-fm-save-blocked">{blocked.t.label}: {blocked.why}.</span>}
            <Button variant="primary" disabled={!canSave} loading={saving} onClick={() => void saveAll(false)} data-testid="jira-fm-save">Save config</Button>
          </div>
        </div>
        {v.workTypesError && (
          <div className="jr-fm-small" data-testid="jira-fm-work-types-error">
            <Banner tone="warning" icon={<AlertCircle size={16} />}>Could not read the work type names from Jira, so some tabs show ids. {v.workTypesError}</Banner>
          </div>
        )}
        {visible.length === 0 ? (
          <div className="jr-fm-empty" data-testid="jira-fm-empty">
            {v.tabs.length === 0
              ? <>Set up the Jira space and structure first: no Rocketlane level is mapped to a Jira work type yet. <Link to={scope.mappingsPath}>Go to Mappings</Link></>
              : <>None of the mapped levels has fields to map. <Link to={scope.mappingsPath}>Check the structure on Mappings</Link></>}
          </div>
        ) : (
          <>
            <div className="jr-fm-pills" role="tablist" aria-label="Levels" data-testid="jira-fm-tabs">
              {visible.map((t) => {
                const on = active === t;
                const remap = initialMapping({ defaults: [] }, v.saved[t.level], t.workTypeId).needsRemap;
                return (
                  <button key={tabKey(t)} type="button" role="tab" aria-selected={on} className={`jr-fm-pill${on ? ' is-on' : ''}`}
                    onClick={() => setActiveKey(tabKey(t))} data-testid={`jira-fm-tab-${t.level}`}>
                    {t.label}{remap && <span className="jr-fm-badge is-warn">Needs re-mapping</span>}
                    {!remap && drafts[tabKey(t)] && pendingOf(t) && <span className="jr-fm-dot" title="Unsaved changes" aria-label="Unsaved changes" />}
                  </button>
                );
              })}
            </div>
            {active && <ActivePill key={tabKey(active)} tab={active} q={oq} view={v} direction={direction} draft={drafts[tabKey(active)]}
              setDraft={setDraft(tabKey(active))} saving={saving} onSaveAnyway={() => void saveAll(true)} onDiscard={() => discard(tabKey(active))} />}
          </>
        )}
      </div>
    </div>
  );
}

function ActivePill({ tab, q, ...rest }: {
  tab: FieldTab; q: { data?: FieldMappingOptions; isLoading: boolean; isError: boolean; error: unknown; isFetching: boolean; refetch: () => unknown };
} & Omit<Parameters<typeof FieldMappingPanel>[0], 'tab' | 'options'>) {
  if (q.isError) {
    return (
      <div className="jr-fm-panel" data-testid="jira-fm-error">
        <Banner tone="danger" icon={<AlertCircle size={16} />}>Could not load the fields for {tab.label}. {(q.error as Error | null)?.message}</Banner>
        <div><Button variant="secondary" size="sm" loading={q.isFetching} onClick={() => void q.refetch()}>Try again</Button></div>
      </div>
    );
  }
  if (q.isLoading || !q.data) {
    return <div className="jr-fm-panel" data-testid="jira-fm-loading"><Skeleton h={14} w={300} /><Skeleton h={40} r={8} /><Skeleton h={40} r={8} /><Skeleton h={40} r={8} /></div>;
  }
  if (!q.data.mapped) return null;
  return <FieldMappingPanel tab={tab} options={q.data} {...rest} />;
}
