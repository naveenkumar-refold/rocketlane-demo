import { Outlet, useLocation, useParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { ClipboardList, Eye, Settings2, Users, Wallet, Receipt, Tag, UsersRound } from 'lucide-react';
import { api } from '../api';
import { JiraMark, SlackMark } from '../ui/BrandIcons';
import { SimpleSidebar, type SimpleSection } from '../ui/SimpleSidebar';
import './shell.css';

export function projectSettingsSections(projectId: string): SimpleSection[] {
  const b = `/projects/${projectId}/settings`;
  return [
    { key: 'info', heading: 'Project information', items: [
      { key: 'general', label: 'General information', icon: <ClipboardList size={16} />, to: `${b}/general`, arrow: true },
      { key: 'visibility', label: 'Project visibility', icon: <Eye size={16} />, to: `${b}/visibility`, arrow: true },
      { key: 'team', label: 'Team members', icon: <Users size={16} />, to: `${b}/team`, arrow: true },
      { key: 'slack', label: 'Slack notifications', icon: <SlackMark size={15} />, to: `${b}/slack`, arrow: true },
      { key: 'jira', label: 'Jira', icon: <JiraMark size={15} />, to: `${b}/jira`, arrow: true },
    ] },
    { key: 'ops', heading: 'Operations and financials', divider: true, items: [
      { key: 'fin-config', label: 'Financial configuration', icon: <Settings2 size={16} /> },
      { key: 'budget', label: 'Budget management', icon: <Wallet size={16} /> },
      { key: 'expense', label: 'Expense budgets', icon: <Receipt size={16} /> },
      { key: 'rate-cards', label: 'Project rate cards', icon: <Tag size={16} /> },
      { key: 'resources', label: 'Resource management', icon: <UsersRound size={16} /> },
    ] },
  ];
}

/** Project settings: name link + "Project settings" sidebar, content via <Outlet/>. */
export function ProjectSettingsLayout() {
  const { projectId = '' } = useParams();
  const { pathname } = useLocation();
  const q = useQuery({ queryKey: ['project-header', projectId], queryFn: () => api<{ name?: string; projectName?: string }>(`/app/projects/${projectId}`), enabled: Boolean(projectId) });
  const name = q.data?.name ?? q.data?.projectName ?? `Project ${projectId}`;
  const active = pathname.split('/')[4] ?? 'general';
  return (
    <div className="split">
      <SimpleSidebar variant="full" backLink={{ label: name, to: `/projects/${projectId}/overview` }} title="Project settings" sections={projectSettingsSections(projectId)} activeKey={active} />
      <div className="split-content"><Outlet context={{ projectId }} /></div>
    </div>
  );
}
