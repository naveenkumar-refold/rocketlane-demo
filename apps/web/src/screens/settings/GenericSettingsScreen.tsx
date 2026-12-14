import { useLocation } from 'react-router-dom';
import { Settings } from 'lucide-react';
import { FLAT_SETTINGS, } from '../../layouts/settingsNav';
import { PlaceholderScreen } from '../PlaceholderScreen';

/** Catch-all for settings pages that are in the sidebar but not part of the mock. */
export function GenericSettingsScreen() {
  const { pathname } = useLocation();
  const item = FLAT_SETTINGS.find((i) => 'to' in i && i.to === pathname);
  return <PlaceholderScreen title={item?.label ?? 'Settings'} icon={<Settings size={18} />} note="This settings page is not part of the mock." />;
}
