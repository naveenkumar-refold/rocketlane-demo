import { CircleUser, Flag, ListChecks, Info, User, Users, Clock3, Columns2, Link2, MoreVertical, Paperclip, StickyNote, Sun } from 'lucide-react';
import { Link } from 'react-router-dom';
import { Accordion } from '../../ui/Accordion';
import { Avatar } from '../../ui/Avatar';
import { Breadcrumb } from '../../ui/Breadcrumb';
import { Button } from '../../ui/Button';
import { Mention } from '../../ui/Conversation';
import { DateInput } from '../../ui/DateInput';
import { IconButton } from '../../ui/IconButton';
import { Menu, type MenuEntry } from '../../ui/Menu';
import { SimpleSidebar } from '../../ui/SimpleSidebar';
import { SlideOverPane } from '../../ui/SlideOverPane';
import { StatusPill } from '../../ui/StatusPill';
import { Tabs } from '../../ui/Tabs';
import { ProjectHeader } from '../../layouts/ProjectLayout';
import { useState } from 'react';
import { AlertTriangle, ArrowRightFromLine, ClipboardSignature, Copy, Diamond, EyeOff, ListOrdered, Rss, Star, Trash2, Undo2 } from 'lucide-react';

export const TASK_MENU: MenuEntry[] = [
  { label: 'Convert to milestone', icon: <Diamond size={15} color="#0f62fe" /> },
  { label: "Mark as 'At risk'", icon: <AlertTriangle size={15} /> },
  { label: 'Mark task as private', icon: <EyeOff size={15} /> },
  { label: 'Move to a phase', icon: <ArrowRightFromLine size={15} />, children: [{ label: 'Pre-Kickoff' }, { label: 'Kickoff' }] },
  { label: 'Add task to sprint', icon: <Undo2 size={15} />, disabled: true },
  { label: 'Rearrange tasks', icon: <ListOrdered size={15} /> },
  { label: 'Request approval', icon: <ClipboardSignature size={15} /> },
  { label: 'Duplicate task', icon: <Copy size={15} /> },
  { label: 'Add spotlight', icon: <Star size={15} /> },
  { type: 'separator' },
  { label: 'Follow task', icon: <Rss size={15} /> },
  { label: 'Manage followers...', icon: <Rss size={15} /> },
  { type: 'separator' },
  { label: 'Delete', icon: <Trash2 size={15} />, danger: true },
];

/** Static reproduction of screenshots 07/08 (task pane over the project list). */
export function Demo07TaskPane() {
  const [tab, setTab] = useState('info');
  return (
    <div className="stack">
      <ProjectHeader projectId="1" name="[Sample] Acme 2 week onboarding" customer="Acme" activeTab="list" chatCount={5} basePath={null} />
      <div className="split">
        <SimpleSidebar
          sections={[
            { key: 'v', items: [
              { key: 'all', label: 'Everything', icon: <ListChecks size={16} /> },
              { key: 'me', label: 'Assigned to me', icon: <CircleUser size={16} /> },
              { key: 'ms', label: 'Milestones', icon: <Flag size={16} /> },
            ] },
            { key: 'my', heading: 'My saved views', collapsible: { icon: <User size={16} />, emptyText: 'No saved views' } },
            { key: 'sh', heading: 'Shared views', collapsible: { icon: <Users size={16} />, emptyText: 'No shared views' } },
          ]}
          activeKey="all"
        />
        <div className="split-content" />
      </div>
      <SlideOverPane
        inline
        onClose={() => {}}
        breadcrumb={<Breadcrumb items={[{ label: '[Sample] Acme 2 week onbo...', to: '/projects/1' }]} trailingSlash />}
        headerActions={
          <>
            <IconButton icon={<Sun size={16} />} label="Mark as at risk" />
            <IconButton icon={<Clock3 size={16} />} label="Activity" />
            <IconButton icon={<Link2 size={16} />} label="Copy link" />
            <Menu header="More actions" items={TASK_MENU} trigger={(p) => <IconButton icon={<MoreVertical size={16} />} label="More actions" {...p} />} />
            <IconButton icon={<Columns2 size={16} />} label="Layout" />
          </>
        }
        title="Account setup"
        summary={
          <div className="pane-fields">
            <div><span className="pane-field-label">Assign to</span><div className="assign-box"><Avatar name="Paul Dean" size={20} color="#c9922e" /><Avatar name="Richard Knox" size={20} color="#4b5563" /></div></div>
            <div><span className="pane-field-label">Due date</span><DateInput range start="2026-09-25" end="2026-10-02" aria-label="Due date" /></div>
            <div><span className="pane-field-label">Task status</span><StatusPill boxed kind="progress" label="In progress" /></div>
          </div>
        }
        tabs={<Tabs items={[{ key: 'info', label: 'Task Info' }, { key: 'extra', label: 'Additional Info' }]} activeKey={tab} onChange={setTab} />}
        conversation={{
          dateLabel: '24 Sep',
          messages: [
            { id: 1, author: 'Richard Knox', time: '5:00 PM', body: <><Mention>Rachel</Mention> We'd like to add customer data to the account. Can you delete all the sample data added?</> },
            { id: 2, author: 'Rachel', time: '5:05 PM', body: <><Mention>Richard</Mention> We have deleted the sample data. You can now add your customer records to your account.</> },
          ],
        }}
      >
        <Accordion title="Description" bare>
          <div className="desc-box">
            <p>Hope you have all the resources needed to start setting up your account.</p>
            <p>Please setup the needed workflows in your account. If you need any assistance you can reach out to us in the messages here.</p>
          </div>
        </Accordion>
        <div className="pane-links">
          <Button variant="link" leading={<StickyNote size={15} />}>Add a private note</Button>
          <Button variant="link" leading={<Paperclip size={15} />}>Add attachment</Button>
        </div>
        <Accordion title="Subtasks" defaultOpen={false} />
        <div style={{ height: 11 }} />
        <Accordion title="Dependencies" defaultOpen={false} info={<Info size={14} />} />
      </SlideOverPane>
      <Link to="/__gallery" className="sr-only">Back to gallery</Link>
    </div>
  );
}
