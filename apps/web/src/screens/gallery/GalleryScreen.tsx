import { useState, type ReactNode } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { Bell, Copy, Inbox, MessagesSquare, MoreVertical, Pencil, Plus, Settings, Trash2 } from 'lucide-react';
import { Accordion } from '../../ui/Accordion';
import { Avatar, AvatarGroup } from '../../ui/Avatar';
import { Banner } from '../../ui/Banner';
import { Breadcrumb } from '../../ui/Breadcrumb';
import { HubSpotMark, JiraMark, NetSuiteMark, SalesforceMark, SlackMark, WorkatoMark, ZapierMark } from '../../ui/BrandIcons';
import { Button } from '../../ui/Button';
import { Card, KpiCard } from '../../ui/Card';
import { Checkbox } from '../../ui/Checkbox';
import { DateInput } from '../../ui/DateInput';
import { Drawer } from '../../ui/Drawer';
import { EmptyState } from '../../ui/EmptyState';
import { Field } from '../../ui/Field';
import { IconButton } from '../../ui/IconButton';
import { KeyValueList } from '../../ui/KeyValueList';
import { Menu, MenuList, type MenuEntry } from '../../ui/Menu';
import { Modal } from '../../ui/Modal';
import { PageHeader } from '../../ui/PageHeader';
import { PhaseChevrons } from '../../ui/PhaseChevrons';
import { PhaseChip } from '../../ui/PhaseChip';
import { ProgressBar } from '../../ui/ProgressBar';
import { Radio, RadioCard } from '../../ui/Radio';
import { SegmentedControl } from '../../ui/SegmentedControl';
import { Select } from '../../ui/Select';
import { StatusIcon, type StatusKind } from '../../ui/StatusIcon';
import { StatusPill } from '../../ui/StatusPill';
import { Table, type Column } from '../../ui/Table';
import { Tabs } from '../../ui/Tabs';
import { TextArea } from '../../ui/TextArea';
import { TextInput } from '../../ui/TextInput';
import { ToastView, useToast } from '../../ui/Toast';
import { Toggle } from '../../ui/Toggle';
import { Tooltip } from '../../ui/Tooltip';
import { UserChip } from '../../ui/UserChip';
import { SimpleSidebar } from '../../ui/SimpleSidebar';
import { Demo02Projects } from './Demo02Projects';
import { Demo07TaskPane, TASK_MENU } from './Demo07TaskPane';
import { Demo20Integrations } from './Demo20Integrations';
import { Demo35Webhook } from './Demo35Webhook';
import { User } from 'lucide-react';
import './gallery.css';

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="gal-section">
      <h2>{title}</h2>
      <div className="gal-row">{children}</div>
    </section>
  );
}

interface Task { id: number; name: string; status: StatusKind; phase: string; private?: boolean }
const TASKS: Task[] = [
  { id: 1, name: 'Sales to onboarding handoff', status: 'done', phase: 'Pre-Kickoff', private: true },
  { id: 2, name: 'Account setup', status: 'progress', phase: 'Setup and Launch' },
  { id: 3, name: 'Go-live', status: 'todo', phase: 'Post Launch' },
];
const taskCols: Column<Task>[] = [
  { key: 'name', header: 'Task', width: 280, sortable: true, render: (t) => <span style={{ display: 'inline-flex', gap: 10, alignItems: 'center' }}><StatusIcon kind={t.status} />{t.name}</span> },
  { key: 'status', header: 'Status', width: 160, render: (t) => <StatusPill kind={t.status} label={t.status === 'done' ? 'Completed' : t.status === 'progress' ? 'In progress' : 'To do'} /> },
  { key: 'phase', header: 'Project phase', width: 180, render: (t) => <PhaseChip variant="blue">{t.phase}</PhaseChip> },
];

function Components() {
  const toast = useToast();
  const [seg, setSeg] = useState('structure');
  const [tab, setTab] = useState('list');
  const [sel, setSel] = useState<string | null>('jira');
  const [tog, setTog] = useState(true);
  const [radio, setRadio] = useState('a');
  const [modal, setModal] = useState(false);
  const [drawer, setDrawer] = useState(false);
  const [sort, setSort] = useState<{ key: string; dir: 'asc' | 'desc' } | null>({ key: 'name', dir: 'asc' });
  const menu: MenuEntry[] = [
    { label: 'Edit', icon: <Pencil size={15} /> },
    { label: 'Duplicate', icon: <Copy size={15} />, description: 'Creates a copy in this phase' },
    { label: 'Add to sprint', icon: <Plus size={15} />, disabled: true },
    { label: 'Move to a phase', children: [{ label: 'Kickoff' }, { label: 'Launch' }] },
    { type: 'separator' },
    { label: 'Delete', icon: <Trash2 size={15} />, danger: true },
  ];
  return (
    <div className="gal">
      <PageHeader icon={<Settings size={18} />} title="Component gallery" subtitle="Every shared component in its states. Static demos of screenshots 02, 07, 20 and 35:" actions={
        <span className="gal-demos">
          {['02', '07', '20', '35'].map((d) => <Link key={d} to={`/__gallery?demo=${d}`}>Demo {d}</Link>)}
        </span>
      } />
      <div className="gal-body">
        <Section title="Button">
          <Button>Primary</Button><Button trailing={<Plus size={15} />}>New project</Button><Button variant="secondary">Secondary</Button><Button variant="ghost">Ghost</Button><Button variant="danger">Delete</Button><Button variant="link">Link</Button>
          <Button size="sm">Small</Button><Button size="lg">Large</Button><Button disabled>Disabled</Button><Button loading>Loading</Button>
        </Section>
        <Section title="IconButton + Tooltip">
          <IconButton icon={<MoreVertical size={16} />} label="More actions" />
          <IconButton icon={<Bell size={16} />} label="Notifications" active />
          <Tooltip label="Home (H)" side="right"><Button variant="secondary">Hover me</Button></Tooltip>
        </Section>
        <Section title="PageHeader">
          <div className="gal-box"><PageHeader icon={<Inbox size={18} />} title="Webhooks" subtitle="Configure webhooks to send event notifications." actions={<Button trailing={<Plus size={15} />}>Add webhook</Button>} /></div>
        </Section>
        <Section title="Tabs (page / compact / plain) and SegmentedControl">
          <div className="gal-box"><Tabs variant="page" activeKey={tab} onChange={setTab} items={[{ key: 'overview', label: 'Overview' }, { key: 'chat', label: 'Chat', badge: 5 }, { key: 'list', label: 'List' }, { key: 'board', label: 'Board' }]} /></div>
          <div className="gal-box"><Tabs activeKey="info" items={[{ key: 'info', label: 'Task Info' }, { key: 'extra', label: 'Additional Info' }]} /></div>
          <div className="gal-box"><Tabs variant="plain" activeKey="settings" items={[{ key: 'a', label: 'Automations' }, { key: 'f', label: 'Field mapping' }, { key: 'settings', label: 'Settings' }, { key: 'e', label: 'Error logs' }]} /></div>
          <SegmentedControl value={seg} onChange={setSeg} options={[{ value: 'structure', label: 'Structure' }, { value: 'mapping', label: 'Field mapping' }, { value: 'rules', label: 'Sync rules' }]} />
        </Section>
        <Section title="Table (sortable, highlighted row, add row, footer)">
          <div className="gal-box" style={{ height: 230, display: 'flex' }}>
            <Table columns={taskCols} rows={TASKS} rowKey={(t) => t.id} highlight={(t) => Boolean(t.private)} sort={sort} onSortChange={setSort} addRow={{ label: 'Add new task', onClick: () => toast.show('Add task clicked') }} footer="3 tasks" gutter={38} />
          </div>
          <div className="gal-box" style={{ height: 150, display: 'flex' }}><Table columns={taskCols} rows={[]} rowKey={(t: Task) => t.id} empty="No tasks yet" footer="0 tasks" /></div>
        </Section>
        <Section title="Sidebars (Simple)">
          <div className="gal-box" style={{ width: 280 }}>
            <SimpleSidebar backLink={{ label: '[Sample] Acme', to: '#' }} title="Project settings" activeKey="general" variant="full" sections={[
              { key: 'a', heading: 'Project information', items: [{ key: 'general', label: 'General information', icon: <User size={16} />, arrow: true }, { key: 'v', label: 'Project visibility', icon: <User size={16} /> }] },
              { key: 'b', heading: 'My saved views', collapsible: { icon: <User size={16} />, emptyText: 'No saved views' }, divider: true },
            ]} />
          </div>
          <span className="gal-note">SettingsSidebar is shown in demos 20 and 35.</span>
        </Section>
        <Section title="Menu / MenuList">
          <Menu header="More actions" items={TASK_MENU} trigger={(p) => <IconButton icon={<MoreVertical size={16} />} label="More actions" {...p} />} />
          <div style={{ width: 250, position: 'relative' }}><MenuList header="Row actions" items={menu} /></div>
        </Section>
        <Section title="Modal / Drawer / Toast">
          <Button variant="secondary" onClick={() => setModal(true)}>Open modal</Button>
          <Button variant="secondary" onClick={() => setDrawer(true)}>Open drawer</Button>
          <Button variant="secondary" onClick={() => toast.show('Saved', 'success')}>Show toast</Button>
          <ToastView kind="success">Webhook created</ToastView><ToastView kind="error">Could not save</ToastView>
          <Modal open={modal} onClose={() => setModal(false)} title="Delete webhook?" actions={<><Button variant="secondary" onClick={() => setModal(false)}>Cancel</Button><Button variant="danger" onClick={() => setModal(false)}>Delete</Button></>}>This cannot be undone.</Modal>
          <Drawer open={drawer} onClose={() => setDrawer(false)} title="New task field" onSave={() => setDrawer(false)} saveLabel="Save">
            <Field label="Field name" required>{(f) => <TextInput id={f.id} placeholder="eg. Customer info" />}</Field>
          </Drawer>
        </Section>
        <Section title="Select, DateInput, inputs">
          <div className="gal-col">
            <Field label="Field type" required help="Shown with a divider before the chevron.">
              {(f) => <Select id={f.id} value={sel} onChange={setSel} searchable options={[
                { value: 'text', label: 'Text' },
                { value: 'jira', label: 'Jira work type', description: 'Maps to a Jira issue type' },
                { value: 'epic', label: 'Epic', disabled: true, disabledReason: 'Already mapped' },
              ]} />}
            </Field>
            <Field label="Name" required error="Name is required">{(f) => <TextInput id={f.id} invalid placeholder="eg. Customer info" />}</Field>
            <Field label="Description" help="Description will show as a tooltip to the team">{(f) => <TextArea id={f.id} />}</Field>
          </div>
          <div className="gal-col">
            <DateInput range start="2026-09-25" end="2026-10-02" />
            <DateInput start="2026-09-19" withYear iconSide="right" />
            <DateInput />
          </div>
          <div className="gal-col">
            <Checkbox label="Unchecked" /><Checkbox label="Checked" defaultChecked /><Checkbox label="Disabled" disabled />
            <Radio name="r" label="Radio A" checked={radio === 'a'} onChange={() => setRadio('a')} /><Radio name="r" label="Radio B" checked={radio === 'b'} onChange={() => setRadio('b')} />
            <span style={{ display: 'flex', gap: 10, alignItems: 'center' }}><Toggle checked={tog} onChange={setTog} label="Enabled" /><Toggle checked={false} onChange={() => {}} label="Off" /><Toggle checked disabled onChange={() => {}} label="Disabled on" /></span>
          </div>
          <div className="gal-col" style={{ width: 300 }}>
            <RadioCard name="c" title="Sync both ways" description="Changes flow in both directions" checked={radio === 'a'} onChange={() => setRadio('a')} />
            <RadioCard name="c" title="One way" description="Rocketlane to Jira only" checked={radio === 'b'} onChange={() => setRadio('b')} />
          </div>
        </Section>
        <Section title="Status icons and pills">
          {(['todo', 'progress', 'done', 'blocked', 'neutral'] as StatusKind[]).map((k) => <span key={k} className="gal-pair"><StatusIcon kind={k} /><StatusIcon kind={k} milestone />{k}</span>)}
          <StatusPill kind="progress" label="In progress" /><div style={{ width: 200 }}><StatusPill boxed kind="done" label="Completed" /></div>
        </Section>
        <Section title="PhaseChip, Avatar, UserChip, ProgressBar, PhaseChevrons">
          <PhaseChip variant="blue">Pre-Kickoff</PhaseChip><PhaseChip variant="grey">Setup and Launch</PhaseChip><PhaseChip variant="dark">Post Launch</PhaseChip><PhaseChip variant="purple">[Sample] Acme</PhaseChip>
          <Avatar name="Karthik Ramaiah" /><Avatar name="Rachel" size={32} /><AvatarGroup people={[{ name: 'Paul' }, { name: 'Richard Knox' }, { name: 'Sam K' }, { name: 'Priya Raman' }]} />
          <UserChip name="Karthik Ramaiah" /><UserChip name="Rachel" />
          <div style={{ width: 180 }}><ProgressBar completed={33} inProgress={14} /></div>
          <PhaseChevrons phases={['done', 'done', 'progress', 'todo']} />
        </Section>
        <Section title="Card / KpiCard / KeyValueList">
          <div style={{ width: 150 }}><KpiCard label="Overdue tasks" value="10" tone="bad" /></div>
          <div style={{ width: 150 }}><KpiCard label="Completed tasks" value="5" tone="good" /></div>
          <div style={{ width: 150 }}><KpiCard label="Blocked tasks" value="0" tone="muted" /></div>
          <div style={{ width: 280 }}><Card title="Project Info" titleSub="Only visible to refold" tint>Body</Card></div>
          <div style={{ width: 420 }}><KeyValueList labelWidth={140} items={[{ label: 'Created by', value: <UserChip name="Karthik Ramaiah" /> }, { label: 'Created on', value: '25 Sep' }, { label: 'Started on', value: '—' }]} /></div>
        </Section>
        <Section title="Accordion, Banner, Breadcrumb, EmptyState">
          <div style={{ width: 420 }}><Accordion title="Description"><p style={{ margin: 0 }}>Hope you have all the resources.</p></Accordion><div style={{ height: 8 }} /><Accordion title="Subtasks" defaultOpen={false} /></div>
          <div style={{ width: 420 }}><Banner>This task is private to <b>refold</b></Banner><div style={{ height: 8 }} /><Breadcrumb items={[{ label: '[Sample] Acme 2 week onbo...', to: '#' }, { label: 'Kickoff', to: '#' }]} /></div>
          <div style={{ width: 360 }}><EmptyState icon={<MessagesSquare size={56} strokeWidth={1.3} />} title="Initiate a conversation" text="Have relevant conversations with your project team" action={<Button variant="link">Start one</Button>} /></div>
        </Section>
      </div>
    </div>
  );
}

const DEMOS: Record<string, () => JSX.Element> = { '02': Demo02Projects, '07': Demo07TaskPane, '20': Demo20Integrations, '35': Demo35Webhook };

/** `/__gallery` shows every component; `/__gallery?demo=02|07|20|35` shows a static reproduction of that screenshot. */
export function GalleryScreen() {
  const [params] = useSearchParams();
  const Demo = DEMOS[params.get('demo') ?? ''];
  return Demo ? <Demo /> : <Components />;
}
