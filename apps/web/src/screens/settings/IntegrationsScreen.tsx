import { useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, Plug, Settings2 } from 'lucide-react';
import { useQueryClient } from '@tanstack/react-query';
import { PageHeader } from '../../ui/PageHeader';
import { Button } from '../../ui/Button';
import { StatusPill } from '../../ui/StatusPill';
import { useToast } from '../../ui/Toast';
import { HubSpotMark, JiraMark, NetSuiteMark, SalesforceMark, SlackMark, WorkatoMark, ZapierMark } from '../../ui/BrandIcons';
import { ConfigureDrawer } from './integrations/ConfigureDrawer';
import { useRefoldSettings, type RefoldSettings } from './integrations/api';
import './integrations.css';

export const JIRA_PAGE = '/settings/integrations/jira';

interface Card { key: string; name: string; text: string; icon: ReactNode; to?: string }
/** The design's catalog. Only Jira is live (opens the Jira page); the others are placeholders with no behaviour. */
const CARDS: Card[] = [
  { key: 'zapier', name: 'Zapier', icon: <ZapierMark size={34} />, text: 'Automate your workflows by integrating Rocketlane with apps you use every day via Zapier.' },
  { key: 'jira', name: 'Jira', icon: <JiraMark size={34} />, to: JIRA_PAGE, text: 'Create Jira issues, get notified of status changes and talk to your Jira team, all from within Rocketlane.' },
  { key: 'salesforce', name: 'Salesforce', icon: <SalesforceMark size={34} />, text: 'Automatically create projects for your opportunities, accounts, etc. Keep your data in sync between the two systems.' },
  { key: 'slack', name: 'Slack', icon: <SlackMark size={34} />, text: 'Stay on top of project updates with Slack. Receive Slack notifications from Rocketlane on project activities, conversations and more.' },
  { key: 'workato', name: 'Workato', icon: <WorkatoMark size={34} />, text: 'Integrate Rocketlane with 1000+ apps to build custom automations and workflows using Workato recipes.' },
  { key: 'hubspot', name: 'HubSpot', icon: <HubSpotMark size={34} />, text: 'Automatically create projects when you win deals and keep the data in sync between the two systems.' },
  { key: 'netsuite', name: 'NetSuite', icon: <NetSuiteMark size={34} />, text: 'Connect your NetSuite account to sync accounts, projects, invoices, and revenue data between systems in real time.' },
];

function CardBody({ c }: { c: Card }) {
  return (
    <>
      <span className="int-card-ico">{c.icon}</span>
      <h3>{c.name}</h3>
      <p>{c.text}</p>
      <span className="int-card-arrow" aria-hidden><ArrowRight size={20} /></span>
    </>
  );
}

/** Settings → Integrations: the app cards from the design. Jira opens its page; the rest are dummies. Refold settings sit in the header. */
export function IntegrationsScreen() {
  const [configure, setConfigure] = useState(false);
  const s = useRefoldSettings().data;
  const qc = useQueryClient();
  const toast = useToast();
  const saved = async (next: RefoldSettings) => {
    setConfigure(false);
    await qc.invalidateQueries({ queryKey: ['refold'] });
    toast.show(`Refold settings saved (${next.mode === 'live' ? 'live' : 'mock'} mode)`, 'success');
  };
  return (
    <>
      <PageHeader icon={<Plug size={18} />} title="Integrations" subtitle="Connect Rocketlane with the tools your team already uses."
        actions={<Button variant="secondary" size="sm" leading={<Settings2 size={14} />} onClick={() => setConfigure(true)} disabled={!s} data-testid="refold-configure">
          Refold {s && <StatusPill kind={s.mode === 'live' ? 'done' : 'neutral'} dot label={s.mode === 'live' ? 'Live' : 'Mock'} />}
        </Button>} />
      <div className="scroll page-pad int-wrap">
        <div className="int-cards" data-testid="int-cards">
          {CARDS.map((c) => c.to
            ? <Link key={c.key} to={c.to} className="int-card is-live" data-testid={`int-card-${c.key}`} aria-label={`${c.name}: open`}><CardBody c={c} /></Link>
            : <div key={c.key} className="int-card" data-testid={`int-card-${c.key}`}><CardBody c={c} /></div>)}
        </div>
      </div>
      {s && <ConfigureDrawer open={configure} settings={s} onClose={() => setConfigure(false)} onSaved={saved} />}
    </>
  );
}
