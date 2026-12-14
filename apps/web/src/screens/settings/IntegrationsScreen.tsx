import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { ArrowRight, KeyRound, Plug, Webhook, Zap } from 'lucide-react';
import { Button } from '../../ui/Button';
import { PageHeader } from '../../ui/PageHeader';
import { Skeleton } from '../../ui/Skeleton';
import { StatusPill } from '../../ui/StatusPill';
import { JiraMark } from '../../ui/BrandIcons';
import { useJira } from '../../integrations/jira/rpc';
import { useToast } from '../../ui/Toast';
import { relTime } from './webhooks/api';
import { Catalog } from './integrations/Catalog';
import { RefoldPanel } from './integrations/RefoldPanel';
import { useRefoldApps } from './integrations/api';
import './integrations.css';

const MORE = [
  { to: '/settings/webhooks', icon: <Webhook size={18} />, title: 'Webhooks', text: 'Notify your app when tasks and projects change, and inspect every delivery.' },
  { to: '/settings/api', icon: <KeyRound size={18} />, title: 'API keys', text: 'Create keys to call the Rocketlane API from scripts and services.' },
  { to: '/settings/automations', icon: <Zap size={18} />, title: 'Automations', text: 'Choose which events send a webhook, with optional filters.' },
];

/** Settings → Integrations: Advanced Jira as the hero, with links to the developer surface. */
export function IntegrationsScreen() {
  const [params, setParams] = useSearchParams();
  const qc = useQueryClient();
  const toast = useToast();
  const [configure, setConfigure] = useState(false);
  // Back from Refold's hosted Connect page: ?connected=<slug>
  const returned = params.get('connected');
  const apps = useRefoldApps();
  useEffect(() => { if (returned) void qc.invalidateQueries({ queryKey: ['refold', 'apps'] }); }, [returned, qc]);
  useEffect(() => {
    if (!returned || apps.isFetching) return;
    const name = apps.data?.find((a) => a.slug === returned)?.name ?? returned;
    toast.show(`${name} connected`, 'success');
    setParams((p) => { p.delete('connected'); return p; }, { replace: true });
  }, [returned, apps.isFetching]); // eslint-disable-line react-hooks/exhaustive-deps
  const conn = useJira('getConnection', []);
  const c = conn.data;
  const status = !c ? { kind: 'neutral' as const, label: 'Not connected' }
    : c.status === 'connected' ? { kind: 'done' as const, label: 'Connected' }
    : c.status === 'token_error' ? { kind: 'blocked' as const, label: 'Needs reconnecting' }
    : { kind: 'neutral' as const, label: 'Disconnected' };
  const connected = c?.status === 'connected';
  return (
    <>
      <PageHeader icon={<Plug size={18} />} title="Integrations" subtitle="Connect Rocketlane to Jira and other apps, and manage the developer surface." />
      <div className="scroll page-pad int-wrap">
        <Link to="/settings/integrations/advanced-jira" className="card card-interactive int-hero" data-testid="int-jira-card">
          <JiraMark size={48} />
          <div className="int-hero-main">
            <div className="int-hero-title">
              Advanced Jira
              {conn.isLoading ? <Skeleton w={90} h={22} r={11} /> : <StatusPill kind={status.kind} dot label={status.label} />}
            </div>
            <p>Two-way sync between Rocketlane projects and Jira spaces. Map projects, phases, tasks and subtasks to work items and follow every sync in the logs.</p>
            {c && (
              <div className="int-meta">
                <span><b>Site</b> {c.site}</span>
                <span><b>Account</b> {c.accountEmail}</span>
                {c.setup && <span><b>Setup</b> {c.setup === 'single' ? 'One Jira space' : 'Space per project'}</span>}
                <span><b>Last sync</b> {relTime(c.lastSuccessAt)}</span>
              </div>
            )}
          </div>
          <Button variant={connected ? 'secondary' : 'primary'} trailing={<ArrowRight size={15} />} tabIndex={-1}>{connected ? 'Open' : 'Connect'}</Button>
        </Link>
        <RefoldPanel open={configure} onOpen={() => setConfigure(true)} onClose={() => setConfigure(false)} />
        <Catalog onConfigure={() => setConfigure(true)} />
        <div className="int-grid">
          {MORE.map((m) => (
            <Link key={m.to} to={m.to} className="card card-interactive int-mini">
              <span className="int-mini-ico">{m.icon}</span>
              <div><div className="card-title">{m.title}</div><p>{m.text}</p></div>
            </Link>
          ))}
        </div>
      </div>
    </>
  );
}
