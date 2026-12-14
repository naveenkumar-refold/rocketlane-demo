import { useParams } from 'react-router-dom';
import { JiraMark } from '../../ui/BrandIcons';
import { PageHeader } from '../../ui/PageHeader';
import { useGet } from '../../data/hooks';
import { ProjectJira } from '../../integrations/jira/ProjectJira';

/** Project settings → Jira. */
export function JiraScreen() {
  const { projectId = '' } = useParams();
  const q = useGet<{ name?: string; projectName?: string }>(['project', projectId], `/app/projects/${projectId}`);
  const name = q.data?.name ?? q.data?.projectName ?? `Project ${projectId}`;
  return (
    <div className="stack">
      <PageHeader icon={<JiraMark size={20} />} title="Jira" bordered={false} />
      <div className="scroll jr-page"><div className="jr-body"><ProjectJira projectId={Number(projectId)} projectName={name} /></div></div>
    </div>
  );
}
