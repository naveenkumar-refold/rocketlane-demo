import { useState } from 'react';
import { Link } from 'react-router-dom';
import { KeyRound, Plug, Webhook, Zap } from 'lucide-react';
import { PageHeader } from '../../ui/PageHeader';
import { RefoldProjectTab } from '../../integrations/jira/RefoldProjectTab';
import { RefoldPanel } from './integrations/RefoldPanel';
import './integrations.css';

const MORE = [
  { to: '/settings/webhooks', icon: <Webhook size={18} />, title: 'Webhooks', text: 'Notify your app when tasks and projects change, and inspect every delivery.' },
  { to: '/settings/api', icon: <KeyRound size={18} />, title: 'API keys', text: 'Create keys to call the Rocketlane API from scripts and services.' },
  { to: '/settings/automations', icon: <Zap size={18} />, title: 'Automations', text: 'Choose which events send a webhook, with optional filters.' },
];

/** Settings → Integrations: Refold connection, then the Refold project itself (apps, config fields, workflows; Jira opens Advanced sync) and links to the developer surface. */
export function IntegrationsScreen() {
  const [configure, setConfigure] = useState(false);
  return (
    <>
      <PageHeader icon={<Plug size={18} />} title="Integrations" subtitle="Connect Rocketlane to Jira and other apps, and manage the developer surface." />
      <div className="scroll page-pad int-wrap">
        <RefoldPanel open={configure} onOpen={() => setConfigure(true)} onClose={() => setConfigure(false)} />
        <RefoldProjectTab part="project" />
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
