import { ArrowRight, Briefcase, Layers, ListChecks, ListTodo, Lock } from 'lucide-react';
import type { JiraSpace, Mapping, SetupMode, SpaceHierarchy, Structure, WhichEpicMode } from '@rl/shared';
import { Select } from '../../ui/Select';
import { Banner } from '../../ui/Banner';
import { WorkItemPicker } from './WorkItemPicker';
import { fixStructure, LEVEL_LABEL, structureOptions, syncFieldMaps, type TypeInfo } from './structure';

export interface MapErrors { forPath: (prefix: string) => string[] }

export function HierarchyCard({ space, hierarchy }: { space: JiraSpace | undefined; hierarchy: SpaceHierarchy | undefined }) {
  if (!hierarchy) return null;
  const keys = Object.keys(hierarchy.levels).map(Number).sort((a, b) => b - a);
  return (
    <div className="jr-card-b" style={{ paddingTop: 0 }}>
      <div className="jr-help jr-flush">Work types in {space?.key ?? hierarchy.spaceKey}, read live from Jira · {space ? `${space.kind === 'team-managed' ? 'Team-managed' : 'Company-managed'} · ${space.tier}` : hierarchy.kind}</div>
      <div className="jr-levels">
        {keys.map((k) => (
          <div className="jr-lev" key={k}><span className="jr-muted">Level {k}</span><span>{hierarchy.levels[String(k)]!.map((t) => <span className="jr-pill" key={t}>{t}</span>)}</span></div>
        ))}
      </div>
    </div>
  );
}

const LEVEL_ICON = [<Briefcase size={15} key="p" />, <Layers size={15} key="h" />, <ListTodo size={15} key="t" />, <ListChecks size={15} key="s" />];
function Lvl({ n, children }: { n: number; children: string }) {
  return <span className={`jr-lvl in${n}`}><span className={`jr-lvl-ic b${n}`}>{LEVEL_ICON[n]}</span>{children}</span>;
}
const Arr = () => <span className="jr-arr"><ArrowRight size={16} /></span>;

const rowNote = (m: Mapping, level: 'phase' | 'task') => level === 'phase'
  ? (m.structure.phase !== 'phase' ? `Renaming a phase renames its ${m.structure.phase}. Moving a task to another phase moves it to that ${m.structure.phase}.` : 'Tasks sit directly under the project')
  : '';

export function StructureTab({ m, setup, types, hierarchy, spaces, onChange, onSpace, errors, locked }: {
  m: Mapping; setup: SetupMode; types: TypeInfo[]; hierarchy: SpaceHierarchy | undefined; spaces: JiraSpace[];
  onChange: (m: Mapping) => void; onSpace: (key: string) => void; errors: MapErrors; locked?: boolean;
}) {
  const space = spaces.find((s) => s.key === m.spaceKey);
  const s = m.structure;
  const o = structureOptions(types, s, setup);
  const set = (patch: Partial<Structure>) => onChange(syncFieldMaps({ ...m, structure: fixStructure(types, { ...s, ...patch }, setup) }, setup));
  const projType = s.project !== 'none' && s.project !== 'space' ? s.project : null;
  const err = (p: string) => errors.forPath(p).map((e, i) => <div className="jr-err" key={i}>{e}</div>);
  const label = (v: string, opts: Array<{ value: string; label: string }>) => opts.find((x) => x.value === v)?.label ?? v;

  if (locked) {
    const rows: Array<[string, string]> = [
      ['Project', setup === 'per_project' ? 'The space itself' : label(s.project, o.projectOpts)],
      ['Phase', s.phase === 'phase' ? 'Stays a phase' : s.phase],
      ['Task', s.task || '—'],
      ['Subtask', s.subtask === 'skip' ? 'Not synced' : s.subtask],
    ];
    return (
      <>
        <section className="card" style={{ maxWidth: 940 }}>
          <div className="jr-card-h"><h2>Jira space</h2><span className="jr-grow" /><span className="jr-fixed" style={{ minHeight: 0, padding: '3px 10px' }}><Lock size={13} />{space?.label ?? m.spaceKey}</span></div>
          <div className="jr-map">
            {rows.map(([a, b], i) => <div className="jr-maprow" key={a} style={{ gridTemplateColumns: '180px 36px 1fr' }}><Lvl n={i}>{a}</Lvl><Arr /><span>{b}</span></div>)}
          </div>
        </section>
        <div className="jr-help jr-flush">The space and structure can’t be changed while the project is linked. To change them, unlink and set up again.</div>
      </>
    );
  }

  const whichModes: Array<{ value: WhichEpicMode; label: string; description: string }> = projType ? [
    { value: 'create', label: `Create a new ${projType} for each project`, description: 'Automatic, named after the project' },
    { value: 'link', label: `Project owner links an existing ${projType}`, description: 'Nothing is created in Jira' },
    { value: 'decide', label: 'Project owner decides', description: `Create a new ${projType} or link an existing one` },
    { value: 'fixed', label: `One ${projType} for all projects`, description: 'Every project’s work goes under it' },
  ] : [];
  const whichNote: Record<WhichEpicMode, string> = {
    create: `Project owners just click Link to Jira. A new ${projType} is created, named after the project.`,
    link: `Project owners must pick an existing ${projType} when they link. Nothing is created.`,
    decide: `Project owners choose when they link. Creating a new ${projType} is the default.`,
    fixed: `All projects share this ${projType}. Project owners just click Link to Jira.`,
  };

  return (
    <>
      <section className="card" style={{ maxWidth: 940 }}>
        <div className="jr-card-h"><h2>Jira space</h2><span className="jr-ex">{setup === 'per_project' ? 'This project’s work is created and synced in this space.' : 'Every linked project writes to this space.'} Only spaces the connected account can access are listed.</span></div>
        <div className="jr-spacepick">
          <div className="jr-w460">
            <Select value={m.spaceKey} onChange={onSpace} placeholder="Choose a Jira space" aria-label="Jira space"
              options={spaces.map((sp) => ({ value: sp.key, label: sp.label, description: `${sp.kind === 'team-managed' ? 'Team-managed' : 'Company-managed'} · ${sp.tier}` }))} />
          </div>
          {err('spaceKey')}
        </div>
        {m.spaceKey && <HierarchyCard space={space} hierarchy={hierarchy} />}
      </section>
      {!m.spaceKey && <div className="jr-help jr-flush">Choose a space to set up the rest. Field mapping and sync rules open once a space is chosen.</div>}
      {m.spaceKey && hierarchy && (
        <section className="card" style={{ maxWidth: 940 }} id="jr-structure">
          <div className="jr-card-h"><h2>Project, phase, task and subtask</h2><span className="jr-ex">What each Rocketlane level becomes in Jira</span></div>
          <div className="jr-map">
            <div className="jr-map-h"><span>Rocketlane</span><span /><span>Jira</span><span /></div>
            <div className="jr-maprow">
              <Lvl n={0}>Project</Lvl><Arr />
              <div>
                {setup === 'per_project'
                  ? <div className="jr-fixed"><Lock size={14} /><span>The space itself <span className="jr-ex">· {m.spaceKey}</span></span></div>
                  : <Select value={s.project} onChange={(v) => set({ project: v })} options={o.projectOpts} aria-label="Project work type" />}
              </div>
              <div className="jr-nt">{setup === 'per_project' ? 'This project has its own space, so the space stands for the project. Map phases, tasks and subtasks below.' : s.project === 'none' ? 'Nothing in Jira stands for the project. Its work goes straight into the space.' : `One ${s.project} per project.`}</div>
            </div>
            {setup === 'single' && projType && (
              <div className="jr-maprow is-sub">
                <span className="jr-lvl in1 jr-muted"><span className="jr-lvl-ic" />Which {projType}</span><span />
                <div>
                  <Select value={s.whichEpic ?? 'create'} onChange={(v) => set({ whichEpic: v as WhichEpicMode })} options={whichModes} aria-label={`Which ${projType}`} />
                  {s.whichEpic === 'fixed' && (
                    <div className="jr-mt8">
                      {s.fixedEpicKey && <div className="jr-chosen">Chosen: <b>{s.fixedEpicKey}</b></div>}
                      <WorkItemPicker spaceKey={m.spaceKey} types={[projType]} value={s.fixedEpicKey ?? null} onChange={(k) => set({ fixedEpicKey: k })} placeholder={`Search for the ${projType}`} />
                    </div>
                  )}
                </div>
                <div className="jr-nt">{whichNote[s.whichEpic ?? 'create']}</div>
              </div>
            )}
            {setup === 'single' && (err('structure.project').length > 0 || err('structure.whichEpic').length > 0 || err('structure.fixedEpicKey').length > 0) && (
              <div className="jr-maperr">{err('structure.project')}{err('structure.whichEpic')}{err('structure.fixedEpicKey')}</div>
            )}
            <div className="jr-maprow">
              <Lvl n={1}>Phase</Lvl><Arr />
              <div><Select value={s.phase} onChange={(v) => set({ phase: v })} options={o.phaseOpts} aria-label="Phase work type" /></div>
              <div className="jr-nt">{rowNote(m, 'phase')}</div>
            </div>
            {err('structure.phase').length > 0 && <div className="jr-maperr">{err('structure.phase')}</div>}
            <div className="jr-maprow">
              <Lvl n={2}>Task</Lvl><Arr />
              <div><Select value={s.task} onChange={(v) => set({ task: v })} options={o.taskOpts} aria-label="Task work type" /></div>
              <div className="jr-nt" />
            </div>
            {err('structure.task').length > 0 && <div className="jr-maperr">{err('structure.task')}</div>}
            <div className="jr-maprow">
              <Lvl n={3}>Subtask</Lvl><Arr />
              <div><Select value={s.subtask} onChange={(v) => set({ subtask: v })} options={o.subOpts} aria-label="Subtask work type" /></div>
              <div className="jr-nt" />
            </div>
            {err('structure.subtask').length > 0 && <div className="jr-maperr">{err('structure.subtask')}</div>}
          </div>
          <div className="jr-card-b" style={{ paddingTop: 0 }}>
            <div className="jr-help jr-flush">Only Jira types that can sit directly under the level above are listed. A Sub-task always needs a Story or Task above it.</div>
            {setup === 'single' && <div className="jr-mt12"><Banner tone="info" icon={<span />}>Recommended: use company-managed spaces with a shared setup, and don’t give project owners Jira admin rights. Then project owners can’t change the work types Rocketlane relies on.</Banner></div>}
          </div>
        </section>
      )}
    </>
  );
}
export { LEVEL_LABEL };
