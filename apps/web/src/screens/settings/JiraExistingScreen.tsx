import { ArrowRight } from 'lucide-react';
import { Link } from 'react-router-dom';
import { Button } from '../../ui/Button';
import { JiraMark } from '../../ui/BrandIcons';
import { PageHeader } from '../../ui/PageHeader';
import { useToast } from '../../ui/Toast';

/** Screen 21: the existing Jira integration page in its static "not connected" state. */
export function JiraExistingScreen() {
  const toast = useToast();
  return (
    <div className="stack">
      <PageHeader back={<Link to="/settings/integrations">Integrations</Link>} icon={<JiraMark size={20} />} title="Jira" subtitle="Create Jira issues, get notified of status changes and talk to your Jira team, all from within Rocketlane." />
      <div className="jira-connect">
        <h2>Connect to Jira</h2>
        <Button trailing={<ArrowRight size={15} />} onClick={() => toast.show('This is the classic Jira integration; use Advanced Jira to connect a site in the mock.', 'info')}>Log in to Jira</Button>
        <hr />
      </div>
    </div>
  );
}
