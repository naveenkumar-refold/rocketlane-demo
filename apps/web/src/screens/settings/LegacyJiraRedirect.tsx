import { Navigate, useLocation, useParams } from 'react-router-dom';

/** Old /settings/integrations/advanced-jira/:tab URLs now live under /settings/integrations/jira (tab and query kept). */
export function LegacyJiraRedirect() {
  const { tab } = useParams();
  const { search } = useLocation();
  return <Navigate to={`/settings/integrations/jira${tab ? `/${tab}` : ''}${search}`} replace />;
}
