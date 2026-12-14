import { Outlet, useLocation, useParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { ClipboardList, Users } from 'lucide-react';
import { api } from '../api';
import { JiraMark } from '../ui/BrandIcons';
import { SimpleSidebar, type SimpleSection } from '../ui/SimpleSidebar';
import './shell.css';

export function projectSettingsSections(projectId: string): SimpleSection[] {
  const b = `/projects/${projectId}/settings`;
  return [
    { key: 'info', items: [
      { key: 'general', label: 'General', icon: <ClipboardList size={16} />, to: `${b}/general` },
      { key: 'team', label: 'Team', icon: <Users size={16} />, to: `${b}/team` },
      { key: 'jira', label: 'Jira', icon: <JiraMark size={16} />, to: `${b}/jira` },
    ] },
  ];
}

/** Project settings: back link to the project + sidebar (General, Team, Jira), content via <Outlet/>. */
export function ProjectSettingsLayout() {
  const { projectId = '' } = useParams();
  const { pathname } = useLocation();
  const q = useQuery({ queryKey: ['project', projectId], queryFn: () => api<{ name?: string; projectName?: string }>(`/app/projects/${projectId}`), enabled: Boolean(projectId) });
  const name = q.data?.name ?? q.data?.projectName ?? `Project ${projectId}`;
  const active = pathname.split('/')[4] ?? 'general';
  return (
    <div className="split">
      <div className="settings-nav">
        <SimpleSidebar variant="full" backLink={{ label: `← ${name}`, to: `/projects/${projectId}/overview` }} title="Project settings" sections={projectSettingsSections(projectId)} activeKey={active} />
      </div>
      <div className="split-content"><Outlet context={{ projectId }} /></div>
    </div>
  );
}
