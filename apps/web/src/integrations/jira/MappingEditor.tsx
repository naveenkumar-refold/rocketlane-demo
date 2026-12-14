import { useEffect, useMemo, useState } from 'react';
import type { Mapping, MappingValidation, SetupMode } from '@rl/shared';
import { SegmentedControl } from '../../ui/SegmentedControl';
import { useToast } from '../../ui/Toast';
import { FieldsTab } from './FieldsTab';
import { jira, useJira } from './rpc';
import { RulesTab } from './RulesTab';
import { StructureTab, type MapErrors } from './StructureTab';
import { fixStructure, syncFieldMaps, typesOf } from './structure';

/** Live validation of the draft against the fake Jira (same rules as Save). */
export function useMappingValidation(m: Mapping | null | undefined) {
  return useJira('validateMapping', [m as Mapping], { enabled: Boolean(m) });
}

export const errorsFor = (v: MappingValidation | undefined): MapErrors => ({
  forPath: (p) => (v?.errors ?? []).filter((e) => e.path === p || e.path.startsWith(`${p}.`)).map((e) => e.message),
});

type Sub = 'structure' | 'fields' | 'rules';

/** The mapping editor shared by workspace settings (setup 1) and project settings (setup 2). */
export function MappingEditor({ value, onChange, setup, locked, site, projectName }: {
  value: Mapping; onChange: (m: Mapping) => void; setup: SetupMode; locked?: boolean; site: string; projectName?: string;
}) {
  const toast = useToast();
  const [sub, setSub] = useState<Sub>('structure');
  const spaces = useJira('listSpaces', []);
  const hier = useJira('getHierarchy', [value.spaceKey ?? ''], { enabled: Boolean(value.spaceKey) });
  const val = useMappingValidation(value);
  const types = useMemo(() => typesOf(hier.data), [hier.data]);
  const errors = useMemo(() => errorsFor(val.data), [val.data]);
  const space = spaces.data?.find((s) => s.key === value.spaceKey);
  const noSpace = !value.spaceKey;
  const cur: Sub = noSpace ? 'structure' : sub;

  const pickSpace = async (key: string) => {
    try {
      const d = await jira('defaultMapping', value.scope, key);
      onChange({ ...d, id: value.id, projectId: value.projectId, direction: value.direction, rules: value.rules });
    } catch (e) { toast.show((e as Error).message, 'error'); }
  };
  // Keep structure and field rows consistent whenever the hierarchy arrives or changes.
  const change = (m: Mapping) => onChange(m);
  const fixed = useMemo(() => {
    if (!types.length) return value;
    const s = fixStructure(types, value.structure, setup);
    return JSON.stringify(s) === JSON.stringify(value.structure) ? value : syncFieldMaps({ ...value, structure: s }, setup);
  }, [types, value, setup]);
  useEffect(() => { if (fixed !== value) onChange(fixed); }, [fixed, value, onChange]);

  const taskType = value.structure.task || 'Story';
  return (
    <div className="jr-medit">
      <div className="jr-seg">
        <SegmentedControl<Sub> aria-label="Mapping sections" value={cur} onChange={setSub}
          options={([{ value: 'structure', label: 'Structure' }, { value: 'fields', label: 'Field mapping' }, { value: 'rules', label: 'Sync rules' }] as Array<{ value: Sub; label: string }>).map((o) => (noSpace && o.value !== 'structure' ? { ...o, label: <span title="Choose a Jira space first" style={{ opacity: 0.45 }}>{o.label}</span> } : o))} />
      </div>
      {cur === 'structure' && <StructureTab m={value} setup={setup} types={types} hierarchy={hier.data} spaces={spaces.data ?? []} onChange={change} onSpace={pickSpace} errors={errors} locked={locked} />}
      {cur === 'fields' && <FieldsTab m={value} space={space} site={site} onChange={change} errors={errors} projectName={projectName} />}
      {cur === 'rules' && <RulesTab m={value} onChange={change} spaceLabel={space?.label ?? value.spaceKey ?? ''} taskType={taskType} />}
    </div>
  );
}
