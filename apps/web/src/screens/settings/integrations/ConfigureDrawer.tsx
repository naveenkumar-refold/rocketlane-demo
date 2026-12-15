import { useEffect, useState } from 'react';
import { CheckCircle2, AlertCircle, PlugZap } from 'lucide-react';
import { Banner } from '../../../ui/Banner';
import { Button } from '../../../ui/Button';
import { Drawer } from '../../../ui/Drawer';
import { Field } from '../../../ui/Field';
import { Select } from '../../../ui/Select';
import { SegmentedControl } from '../../../ui/SegmentedControl';
import { TextInput } from '../../../ui/TextInput';
import { saveRefoldSettings, testRefold, useRefoldProjects, type RefoldDraft, type RefoldSettings, type TestResult } from './api';

const toDraft = (s: RefoldSettings): RefoldDraft => ({ mode: s.mode, baseUrl: s.baseUrl, apiKey: '', environment: s.environment, linkedAccountId: s.linkedAccountId, linkedAccountName: s.linkedAccountName, projectId: s.projectId ?? '', projectName: s.projectName ?? 'Rocketlane - Jira Integration' });

/** Configure the Refold connection: mode, base URL, Org API key (write-only), environment and linked account. */
export function ConfigureDrawer({ open, settings, onClose, onSaved }: { open: boolean; settings: RefoldSettings; onClose: () => void; onSaved: (s: RefoldSettings) => void }) {
  const [d, setD] = useState<RefoldDraft>(() => toDraft(settings));
  const [saving, setSaving] = useState(false);
  const [testing, setTesting] = useState(false);
  const [test, setTest] = useState<TestResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => { if (open) { setD(toDraft(settings)); setTest(null); setError(null); } }, [open, settings]);
  const set = <K extends keyof RefoldDraft>(k: K, v: RefoldDraft[K]) => { setD((x) => ({ ...x, [k]: v })); setTest(null); };
  const live = d.mode === 'live' && settings.apiKeySet;
  const projects = useRefoldProjects(open && live);
  const projectOpts = (projects.data ?? []).map((p) => ({ value: p.id, label: p.name, description: `${p.environment} · ${p.apps.length} apps` }));
  const pickProject = (id: string) => { const p = projects.data?.find((x) => x.id === id); setD((x) => ({ ...x, projectId: id, projectName: p?.name ?? x.projectName })); setTest(null); };
  const env = (k: 'baseUrl' | 'apiKey' | 'linkedAccountId') => settings.envOverrides.includes(k);
  const envHelp = (k: 'baseUrl' | 'apiKey' | 'linkedAccountId', help: string) => (env(k) ? 'Set by an environment variable (REFOLD_*) and cannot be changed here.' : help);

  const runTest = async () => {
    setTesting(true); setTest(null);
    try { setTest(await testRefold(d)); } catch (e) { setTest({ ok: false, mode: d.mode, error: { errorCode: 'ERROR', errorMessage: (e as Error).message } }); }
    setTesting(false);
  };
  const save = async () => {
    setSaving(true); setError(null);
    try { const r = await saveRefoldSettings(d); onSaved(r.settings); }
    catch (e) { setError((e as Error).message); }
    setSaving(false);
  };

  return (
    <Drawer open={open} onClose={onClose} width={520} title="Configure Refold" subtitle="How Rocketlane talks to Refold to connect apps." onSave={save} saving={saving} saveLabel="Save">
      <div className="rf-form">
        <Field label="Mode" help={d.mode === 'mock' ? 'Mock runs entirely inside this server: no network, no real accounts.' : 'Live calls the Refold API with your Org API key.'}>
          {() => <SegmentedControl aria-label="Mode" value={d.mode} onChange={(v) => set('mode', v)} options={[{ value: 'mock', label: 'Mock' }, { value: 'live', label: 'Live' }]} />}
        </Field>
        <Field label="Base URL" help={envHelp('baseUrl', 'Used in live mode.')}>
          {(f) => <TextInput id={f.id} aria-describedby={f.describedBy} value={d.baseUrl} disabled={env('baseUrl')} onChange={(e) => set('baseUrl', e.target.value)} placeholder="https://rocketlane.refold.ai" />}
        </Field>
        <Field label="Org API key" help={envHelp('apiKey', 'Write-only. Production keys start with pk, test keys with tk. Leave blank to keep the current key.')}>
          {(f) => <TextInput id={f.id} aria-describedby={f.describedBy} type="password" autoComplete="off" value={d.apiKey} disabled={env('apiKey')} onChange={(e) => set('apiKey', e.target.value)}
            placeholder={settings.apiKeySet ? `•••• ${settings.apiKeyLast4} (saved)` : 'pk… or tk…'} />}
        </Field>
        <Field label="Environment">
          {(f) => <Select id={f.id} aria-label="Environment" value={d.environment} onChange={(v) => set('environment', v)} options={[{ value: 'test', label: 'Test', description: 'Test keys (tk…)' }, { value: 'production', label: 'Production', description: 'Production keys (pk…)' }]} />}
        </Field>
        <div className="rf-form-row">
          <Field label="Linked account ID" help={envHelp('linkedAccountId', 'Identifies this workspace in Refold.')}>
            {(f) => <TextInput id={f.id} aria-describedby={f.describedBy} value={d.linkedAccountId} disabled={env('linkedAccountId')} onChange={(e) => set('linkedAccountId', e.target.value)} />}
          </Field>
          <Field label="Linked account name">
            {(f) => <TextInput id={f.id} value={d.linkedAccountName} onChange={(e) => set('linkedAccountName', e.target.value)} />}
          </Field>
        </div>

        <Field label="Refold project" help="The Refold project whose apps, config fields and workflows the Jira block uses. Looked up by name when no project is picked.">
          {(f) => (
            <div className="rf-form">
              {live && projects.data && projects.data.length > 0 && (
                <Select id={f.id} aria-label="Refold project" searchable value={d.projectId || null} onChange={pickProject} placeholder="Pick a project…" options={projectOpts} />
              )}
              <TextInput id={live && projects.data?.length ? undefined : f.id} aria-label="Refold project name" aria-describedby={f.describedBy} value={d.projectName} placeholder="Rocketlane - Jira Integration"
                onChange={(e) => setD((x) => ({ ...x, projectName: e.target.value, projectId: '' }))} />
              {live && projects.isError && <span className="field-help">Could not list projects: {(projects.error as Error).message}. Type the project name instead.</span>}
            </div>
          )}
        </Field>

        <div className="rf-test">
          <Button variant={test?.ok ? 'success' : 'secondary'} leading={<PlugZap size={15} />} loading={testing} onClick={runTest}>Test connection</Button>
          {test && (
            <div className={`rf-test-result ${test.ok ? 'is-ok' : 'is-bad'}`} role="status" data-testid="rf-test-result">
              {test.ok ? <CheckCircle2 size={16} /> : <AlertCircle size={16} />}
              <span>{test.ok ? `Connected (${test.mode}). ${test.applicationCount} apps available, ${test.connectedCount} connected.` : test.error?.errorMessage}</span>
            </div>
          )}
        </div>
        {error && <Banner tone="danger" icon={<AlertCircle size={16} />}>{error}</Banner>}
      </div>
    </Drawer>
  );
}
