import { Link } from 'react-router-dom';
import { ArrowRight, Code2, KeyRound, Plug, Webhook } from 'lucide-react';
import { Card } from '../../ui/Card';
import { PageHeader } from '../../ui/PageHeader';
import { JiraMark } from '../../ui/BrandIcons';

/** Settings → Integrations: Advanced Jira as the hero, with links to the developer surface. */
export function IntegrationsScreen() {
  return (
    <>
      <PageHeader icon={<Plug size={18} />} title="Integrations" subtitle="Connect Rocketlane to the tools your team already uses." />
      <div className="scroll page-pad" style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
        <Link to="/settings/integrations/advanced-jira" className="card card-interactive" style={{ display: 'flex', alignItems: 'center', gap: 20, padding: 24, color: 'inherit' }}>
          <JiraMark size={44} />
          <div style={{ flex: 1 }}>
            <div className="card-title">Advanced Jira</div>
            <p style={{ margin: '4px 0 0', color: 'var(--text-muted)', maxWidth: 640 }}>Two-way sync between Rocketlane projects and Jira spaces: map projects, phases, tasks and subtasks to work items, sync fields both ways, and track every sync in one place.</p>
          </div>
          <ArrowRight size={18} />
        </Link>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(280px, 1fr))', gap: 16 }}>
          <Link to="/settings/webhooks" style={{ color: 'inherit' }}><Card title={<span style={{ display: 'inline-flex', gap: 8, alignItems: 'center' }}><Webhook size={16} />Webhooks</span>}>Notify your app when tasks and projects change.</Card></Link>
          <Link to="/settings/api" style={{ color: 'inherit' }}><Card title={<span style={{ display: 'inline-flex', gap: 8, alignItems: 'center' }}><KeyRound size={16} />API keys</span>}>Create keys to call the Rocketlane API.</Card></Link>
          <Link to="/settings/automations" style={{ color: 'inherit' }}><Card title={<span style={{ display: 'inline-flex', gap: 8, alignItems: 'center' }}><Code2 size={16} />Automations</span>}>Send a webhook when a task is created, updated or deleted.</Card></Link>
        </div>
      </div>
    </>
  );
}
