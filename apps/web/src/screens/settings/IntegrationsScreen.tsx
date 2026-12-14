import { Settings2 } from 'lucide-react';
import { IntegrationCard } from '../../ui/IntegrationCard';
import { PageHeader } from '../../ui/PageHeader';
import { INTEGRATIONS } from '../gallery/Demo20Integrations';

const ADVANCED_JIRA = {
  key: 'advanced-jira',
  name: 'Advanced Jira',
  description: 'Two-way sync between Rocketlane projects and Jira spaces: map projects, phases, tasks and subtasks to work items, sync fields both ways, and track every sync in one place.',
};
const LINKS: Record<string, string> = { jira: '/settings/integrations/jira', 'advanced-jira': '/settings/integrations/advanced-jira' };

/** Screen 20: integrations grid, with an "Advanced Jira" card right after Jira. */
export function IntegrationsScreen() {
  const jiraIdx = INTEGRATIONS.findIndex((i) => i.key === 'jira');
  const jira = INTEGRATIONS[jiraIdx]!;
  const cards = [...INTEGRATIONS.slice(0, jiraIdx + 1), { ...ADVANCED_JIRA, logo: jira.logo }, ...INTEGRATIONS.slice(jiraIdx + 1)];
  return (
    <>
      <PageHeader icon={<Settings2 size={18} />} title="Integrations" />
      <div className="int-grid">
        {cards.map((i) => <IntegrationCard key={i.key} name={i.name} logo={i.logo} description={i.description} to={LINKS[i.key]} />)}
      </div>
    </>
  );
}
