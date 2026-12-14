import { Settings2 } from 'lucide-react';
import { HubSpotMark, JiraMark, NetSuiteMark, SalesforceMark, SlackMark, WorkatoMark, ZapierMark } from '../../ui/BrandIcons';
import { IntegrationCard } from '../../ui/IntegrationCard';
import { PageHeader } from '../../ui/PageHeader';
import { SettingsSidebar } from '../../ui/SettingsSidebar';
import { SETTINGS_SECTIONS } from '../../layouts/settingsNav';

export const INTEGRATIONS = [
  { key: 'zapier', name: 'Zapier', logo: <ZapierMark />, description: 'Automate your workflows by integrating Rocketlane with apps you use every day via Zapier.' },
  { key: 'jira', name: 'Jira', logo: <JiraMark />, description: 'Create Jira issues, get notified of status changes and talk to your Jira team, all from within Rocketlane.' },
  { key: 'salesforce', name: 'Salesforce', logo: <SalesforceMark />, description: 'Automatically create projects for your opportunities, accounts, etc. Keep your data in sync between the two systems.' },
  { key: 'slack', name: 'Slack', logo: <SlackMark />, description: 'Stay on top of project updates with Slack. Receive Slack notifications from Rocketlane on project activities, conversations and more.' },
  { key: 'workato', name: 'Workato', logo: <WorkatoMark />, description: 'Integrate Rocketlane with 1000+ apps to build custom automations and workflows using Workato recipes.' },
  { key: 'hubspot', name: 'HubSpot', logo: <HubSpotMark />, description: 'Automatically create projects when you win deals and keep the data in sync between the two systems.' },
  { key: 'netsuite', name: 'NetSuite', logo: <NetSuiteMark />, description: 'Connect your NetSuite account to sync accounts, projects, invoices, and revenue data between systems in real time.' },
];

/** Static reproduction of screenshot 20 (Settings → Integrations). */
export function Demo20Integrations() {
  return (
    <div className="split">
      <SettingsSidebar sections={SETTINGS_SECTIONS} activeKey="integrations" initialScroll="start" />
      <div className="split-content">
        <PageHeader icon={<Settings2 size={18} />} title="Integrations" />
        <div className="int-grid">
          {INTEGRATIONS.map((i) => <IntegrationCard key={i.key} name={i.name} logo={i.logo} description={i.description} />)}
        </div>
      </div>
    </div>
  );
}
