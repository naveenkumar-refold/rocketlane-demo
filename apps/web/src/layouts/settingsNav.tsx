import { Activity, AlarmClock, Archive, Bell, Building, CalendarDays, CircleUser, Clock, Code2, FileText, Gauge, Globe, Key, Languages, LayoutGrid, Layers, ListChecks, Lock, Mail, MapPin, Network, Palette, Plug, Receipt, ClipboardCheck, ScanLine, Settings2, Shield, ShieldCheck, Sparkles, Tag, UserCog, Users, Wallet, Webhook, Zap, Briefcase, CircleDollarSign, Timer, BarChart3, Sprout } from 'lucide-react';
import type { SettingsSection } from '../ui/SettingsSidebar';

const sz = 12;
const g = (a: string, b: string) => `linear-gradient(135deg, ${a}, ${b})`;
const PINK = g('#f472b6', '#db2777');
const BLUE = g('#60a5fa', '#2563eb');
const SKY = g('#38bdf8', '#0284c7');
const GREEN = g('#4ade80', '#16a34a');
const PURPLE = g('#a78bfa', '#7c3aed');
const RED = g('#fb7185', '#e11d48');
const TEAL = g('#2dd4bf', '#0d9488');
const YELLOW = g('#fde047', '#f59e0b');

/** Settings sidebar content (screenshots 20, 30-35). `to` is relative to /settings. */
export const SETTINGS_SECTIONS: SettingsSection[] = [
  { key: 'personal', heading: 'Personal', items: [
    { key: 'profile', label: 'Profile', color: PINK, icon: <CircleUser size={sz} />, to: '/settings/profile' },
    { key: 'notifications', label: 'Notifications', color: BLUE, icon: <Bell size={sz} />, to: '/settings/notifications' },
  ] },
  { key: 'portal', heading: 'Customer portal', items: [
    { key: 'portal-notification', label: 'Customer portal notification', color: SKY, icon: <Bell size={sz} />, to: '/settings/portal-notification' },
    { key: 'portal-invite', label: 'Customer portal invite configuration', color: SKY, icon: <Users size={sz} />, to: '/settings/portal-invite' },
    { key: 'portal-theme', label: 'Customer portal theme', color: SKY, icon: <Palette size={sz} />, to: '/settings/portal-theme' },
    { key: 'portal-embed', label: 'Embed customer portal', color: BLUE, icon: <Users size={sz} />, to: '/settings/portal-embed' },
  ] },
  { key: 'account', heading: 'Account', items: [
    { key: 'preferences', label: 'Preferences', color: PINK, icon: <Palette size={sz} />, to: '/settings/preferences' },
    { key: 'addresses', label: 'Account addresses', color: PINK, icon: <MapPin size={sz} />, to: '/settings/addresses' },
    { key: 'holidays', label: 'Holiday calendar', color: GREEN, icon: <CalendarDays size={sz} />, to: '/settings/holidays' },
    { key: 'out-of-office', label: 'Out of office', color: BLUE, icon: <AlarmClock size={sz} />, to: '/settings/out-of-office' },
    { key: 'billing', label: 'Plans & Billing', color: BLUE, icon: <Wallet size={sz} />, to: '/settings/billing' },
    { key: 'team-members', label: 'Team members', color: PURPLE, icon: <Users size={sz} />, to: '/settings/team-members' },
    { key: 'skills-matrix', label: 'Skills matrix', color: PURPLE, icon: <Sparkles size={sz} />, to: '/settings/skills-matrix' },
    { key: 'groups', label: 'Groups', color: PURPLE, icon: <Users size={sz} />, to: '/settings/groups' },
    { key: 'roles', label: 'Roles & Placeholders', color: RED, icon: <Briefcase size={sz} />, to: '/settings/roles' },
    { key: 'permissions', label: 'Permissions', color: RED, icon: <Shield size={sz} />, to: '/settings/permissions' },
  ] },
  { key: 'workspace', heading: 'Workspace', items: [
    { key: 'integrations', label: 'Integrations', color: g('#818cf8', '#4f46e5'), icon: <Plug size={sz} />, to: '/settings/integrations' },
    { key: 'rate-cards', label: 'Rate cards', color: GREEN, icon: <Tag size={sz} />, to: '/settings/rate-cards' },
    { key: 'invoicing', label: 'Invoicing', color: TEAL, icon: <Receipt size={sz} />, children: [
      { key: 'invoice-templates', label: 'Invoice templates', to: '/settings/invoice-templates' },
      { key: 'invoice-numbering', label: 'Invoice numbering', to: '/settings/invoice-numbering' },
    ] },
    { key: 'expenses', label: 'Expenses', color: GREEN, icon: <CircleDollarSign size={sz} />, children: [
      { key: 'expense-categories', label: 'Expense categories', to: '/settings/expense-categories' },
    ] },
  ] },
  { key: 'sprints', heading: 'Sprints', items: [
    { key: 'sprint-settings', label: 'Sprint settings', color: BLUE, icon: <Timer size={sz} />, to: '/settings/sprint-settings' },
    { key: 'sprint-fields', label: 'Sprint fields', color: TEAL, icon: <Sprout size={sz} />, to: '/settings/sprint-fields' },
    { key: 'epic-fields', label: 'Epic fields', color: GREEN, icon: <Sprout size={sz} />, to: '/settings/epic-fields' },
  ] },
  { key: 'fields', heading: 'Fields', items: [
    { key: 'fields/project', label: 'Project fields', color: PINK, icon: <ClipboardCheck size={sz} />, to: '/settings/fields/project' },
    { key: 'fields/task', label: 'Task fields', color: YELLOW, icon: <ListChecks size={sz} />, to: '/settings/fields/task' },
    { key: 'fields/team-member', label: 'Team member fields', color: PURPLE, icon: <UserCog size={sz} />, to: '/settings/fields/team-member' },
    { key: 'fields/time-entry', label: 'Time entry fields', color: TEAL, icon: <Clock size={sz} />, to: '/settings/fields/time-entry' },
    { key: 'fields/allocation', label: 'Allocation fields', color: BLUE, icon: <BarChart3 size={sz} />, to: '/settings/fields/allocation' },
    { key: 'fields/expense', label: 'Expense fields', color: GREEN, icon: <Wallet size={sz} />, to: '/settings/fields/expense' },
    { key: 'fields/invoice', label: 'Invoice custom fields', color: PINK, icon: <FileText size={sz} />, to: '/settings/fields/invoice' },
    { key: 'fields/account', label: 'Account fields', color: BLUE, icon: <Building size={sz} />, to: '/settings/fields/account' },
    { key: 'fields/budget', label: 'Budget fields', color: BLUE, icon: <Gauge size={sz} />, to: '/settings/fields/budget' },
    { key: 'fields/customer-team-member', label: 'Customer team member fields', color: PURPLE, icon: <UserCog size={sz} />, to: '/settings/fields/customer-team-member' },
    { key: 'fields/skills', label: 'Skills', color: TEAL, icon: <Sparkles size={sz} />, to: '/settings/fields/skills' },
  ] },
  { key: 'advanced', heading: 'Advanced', items: [
    { key: 'email', label: 'Email configuration', color: BLUE, icon: <Mail size={sz} />, to: '/settings/email' },
    { key: 'security', label: 'Security', color: TEAL, icon: <ShieldCheck size={sz} />, to: '/settings/security' },
    { key: 'audit-logs', label: 'Audit logs', color: PURPLE, icon: <Activity size={sz} />, to: '/settings/audit-logs' },
    { key: 'scim', label: 'SCIM', color: TEAL, icon: <Lock size={sz} />, to: '/settings/scim' },
    { key: 'api', label: 'API', color: BLUE, icon: <Code2 size={sz} />, to: '/settings/api' },
    { key: 'webhooks', label: 'Webhooks', color: SKY, icon: <Webhook size={sz} />, to: '/settings/webhooks' },
    { key: 'key-events', label: 'Key events & Intervals', color: YELLOW, icon: <ScanLine size={sz} />, to: '/settings/key-events' },
    { key: 'languages', label: 'Language Configurations', color: TEAL, icon: <Languages size={sz} />, to: '/settings/languages' },
    { key: 'custom-apps', label: 'Custom apps', color: RED, icon: <LayoutGrid size={sz} />, to: '/settings/custom-apps' },
    { key: 'automations', label: 'Automations', color: BLUE, icon: <Zap size={sz} />, to: '/settings/automations', children: [
      { key: 'automations-list', label: 'All automations', to: '/settings/automations' },
    ] },
  ] },
];

// silence unused icon imports kept for future items
void [Archive, Globe, Key, Layers, Network, Settings2];

export const FLAT_SETTINGS = SETTINGS_SECTIONS.flatMap((s) => s.items.flatMap((i) => [i, ...(i.children ?? [])]));
