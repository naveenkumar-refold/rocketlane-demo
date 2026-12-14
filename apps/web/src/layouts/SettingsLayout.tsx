import { Outlet, useLocation } from 'react-router-dom';
import { SettingsSidebar } from '../ui/SettingsSidebar';
import { SETTINGS_SECTIONS } from './settingsNav';
import './shell.css';

/** Active key = the /settings/<key> path segment(s), e.g. "api" or "fields/task". */
export function settingsActiveKey(pathname: string): string {
  const rest = pathname.replace(/^\/settings\/?/, '');
  if (rest.startsWith('integrations')) return 'integrations';
  if (rest.startsWith('fields/')) return rest.split('/').slice(0, 2).join('/');
  return rest.split('/')[0] ?? '';
}

/** Settings sidebar + content column. Each screen renders its own PageHeader. */
export function SettingsLayout() {
  const { pathname } = useLocation();
  return (
    <div className="split">
      <SettingsSidebar sections={SETTINGS_SECTIONS} activeKey={settingsActiveKey(pathname)} />
      <div className="split-content">
        <Outlet />
      </div>
    </div>
  );
}
