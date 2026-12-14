import { ArrowRight, Plug } from 'lucide-react';
import { Link } from 'react-router-dom';
import { JiraMark } from '../../ui/BrandIcons';
import { Skeleton } from '../../ui/Skeleton';
import { connTag } from './common';
import { useJira, useLinkedProjects } from './rpc';

const DAY = 24 * 60 * 60 * 1000;
const SETTINGS = '/settings/integrations/advanced-jira';

/** Home "Integration health" card: connection, linked projects, failed events in the last 24 h. Becomes a Connect CTA when Jira isn't connected. */
export function IntegrationHealthCard(): JSX.Element | null {
  const conn = useJira('getConnection', [], { staleTime: 10_000 });
  const connected = Boolean(conn.data);
  const { ready, linked } = useLinkedProjects(connected);
  const logs = useJira('listLogs', [{ filter: 'errors', limit: 100 }], { enabled: connected, staleTime: 15_000 });
  if (!conn.isSuccess) return <section className="card jr-health" data-testid="jira-health"><div className="jr-card-b"><Skeleton h={90} r={10} /></div></section>;
  if (!conn.data) {
    return (
      <section className="card jr-health jr-cta" data-testid="jira-health">
        <span className="jr-pstatus-ic"><JiraMark size={26} /></span>
        <div className="jr-cta-t"><strong>Connect Jira</strong><span>Sync tasks with Jira work items, both ways.</span></div>
        <Link to={SETTINGS} className="btn btn-primary btn-md" style={{ textDecoration: 'none' }}><span className="btn-icon"><Plug size={14} /></span>Connect Jira</Link>
      </section>
    );
  }
  const failed = (logs.data?.items ?? []).filter((x) => x.result === 'failed' && Date.now() - x.at < DAY).length;
  return (
    <section className="card jr-health" data-testid="jira-health">
      <div className="jr-health-h"><JiraMark size={20} />Integration health<span className="jr-grow" />{connTag(conn.data)}</div>
      <div className="jr-health-stats">
        <div className="jr-stat"><b>{ready ? linked.length : '–'}</b><span>Linked projects</span></div>
        <div className={`jr-stat${failed > 0 ? ' is-bad' : ''}`}><b>{logs.isSuccess ? failed : '–'}</b><span>Failed in last 24 h</span></div>
      </div>
      <div className="jr-health-f"><Link to={`${SETTINGS}/logs`} className="jr-link" style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>Open logs<ArrowRight size={13} /></Link></div>
    </section>
  );
}
