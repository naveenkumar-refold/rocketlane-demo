import { ClipboardCheck, KeyRound, ListChecks, Plug, Webhook, Zap } from 'lucide-react';
import type { SimpleSection } from '../ui/SimpleSidebar';

const sz = 16;

/** Settings sidebar. Keys match `settingsActiveKey()`. */
export const SETTINGS_SECTIONS: SimpleSection[] = [
  { key: 'workspace', heading: 'Workspace', items: [
    { key: 'fields/project', label: 'Project fields', icon: <ClipboardCheck size={sz} />, to: '/settings/fields/project' },
    { key: 'fields/task', label: 'Task fields', icon: <ListChecks size={sz} />, to: '/settings/fields/task' },
  ] },
  { key: 'developers', heading: 'Developers', items: [
    { key: 'api', label: 'API keys', icon: <KeyRound size={sz} />, to: '/settings/api' },
    { key: 'webhooks', label: 'Webhooks', icon: <Webhook size={sz} />, to: '/settings/webhooks' },
    { key: 'automations', label: 'Automations', icon: <Zap size={sz} />, to: '/settings/automations' },
  ] },
  { key: 'integrations', heading: 'Integrations', items: [
    { key: 'integrations', label: 'Integrations', icon: <Plug size={sz} />, to: '/settings/integrations' },
  ] },
];
