import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ArrowLeftRight, Building2, ArrowRight, ClipboardList, Coins, UserRound, UsersRound, Handshake } from 'lucide-react';
import { Avatar } from '../../ui/Avatar';
import { Button } from '../../ui/Button';
import { DateInput } from '../../ui/DateInput';
import { Field } from '../../ui/Field';
import { Radio } from '../../ui/Radio';
import { Select } from '../../ui/Select';
import { Tabs } from '../../ui/Tabs';
import { TextInput } from '../../ui/TextInput';
import { RocketlaneMark } from '../../ui/BrandIcons';
import { post, useLookups, useMe, useRun } from '../../data/hooks';
import type { ProjectDetail } from '../../data/types';
import { UserPicker } from '../shared/people';
import { StatusSelect } from '../shared/status';

const TABS = [
  { key: 'basic', label: 'Basic info', icon: <ClipboardList size={15} /> },
  { key: 'fin', label: 'Financials', icon: <Coins size={15} /> },
  { key: 'team', label: 'Project team', icon: <UsersRound size={15} /> },
  { key: 'cust', label: 'Customer team', icon: <Handshake size={15} /> },
  { key: 'fields', label: 'Project fields', icon: <ClipboardList size={15} /> },
];

/** Screen 03: full-page New project form. Basic info creates the project (and applies the chosen template). */
export function NewProjectScreen() {
  const nav = useNavigate();
  const run = useRun();
  const lk = useLookups();
  const me = useMe();
  const [tab, setTab] = useState('basic');
  const [customer, setCustomer] = useState('');
  const [name, setName] = useState('');
  const [status, setStatus] = useState(1);
  const [templateId, setTemplateId] = useState('');
  const [start, setStart] = useState<string | null>(null);
  const [due, setDue] = useState<string | null>(null);
  const [visibility, setVisibility] = useState<'EVERYONE' | 'MEMBERS'>('EVERYONE');
  const [arr, setArr] = useState('');
  const [fee, setFee] = useState('');
  const [members, setMembers] = useState<number[]>([]);
  const [customers, setCustomers] = useState<number[]>([]);
  const [saving, setSaving] = useState(false);
  const users = lk.data?.users ?? [];
  const ownerName = me.data ? `${me.data.firstName} ${me.data.lastName}` : 'Shrey Jariwala';
  const valid = customer.trim() !== '' && name.trim() !== '';
  const idx = TABS.findIndex((t) => t.key === tab);
  const next = TABS[idx + 1];

  const create = async () => {
    setSaving(true);
    const existing = lk.data?.companies.find((c) => c.name.toLowerCase() === customer.trim().toLowerCase());
    const p = await run(() => post<ProjectDetail>('/app/projects', {
      projectName: name.trim(), customer: existing ? { companyId: existing.companyId } : { companyName: customer.trim() }, statusValue: status,
      templateId: templateId ? Number(templateId) : undefined, startDate: start, dueDate: due, visibility,
      annualizedRecurringRevenue: arr ? Number(arr) : undefined, projectFee: fee ? Number(fee) : undefined, memberIds: members, customerIds: customers,
    }), { success: 'Project created' });
    setSaving(false);
    if (p) nav(`/projects/${p.projectId}/overview`);
  };

  return (
    <div className="newproj">
      <aside className="newproj-side">
        <div className="newproj-logos">
          <span className="logo-tile"><Building2 size={36} strokeWidth={1.4} /></span>
          <ArrowLeftRight size={26} strokeWidth={1.6} />
          <span className="logo-tile"><RocketlaneMark size={26} /></span>
        </div>
        <div className="skeleton-lines"><span /><span /><span style={{ width: '60%' }} /></div>
        <h4>Project owner</h4>
        <div className="side-owner"><Avatar name={ownerName} size={24} color="#f0606d" />{ownerName}</div>
        <h4>refold team</h4>
        <div className="side-team">{members.length ? members.slice(0, 5).map((id) => <Avatar key={id} name={users.find((u) => u.userId === id)?.name ?? '?'} size={28} />) : [0, 1, 2].map((i) => <span key={i} className="ghost-avatar" />)}</div>
        <h4>Customer team</h4>
        <div className="side-team">{customers.length ? customers.slice(0, 5).map((id) => <Avatar key={id} name={users.find((u) => u.userId === id)?.name ?? '?'} size={28} />) : [0, 1, 2].map((i) => <span key={i} className="ghost-avatar" />)}</div>
      </aside>
      <div className="newproj-main">
        <h1 className="newproj-title">New project</h1>
        <Tabs items={TABS} activeKey={tab} onChange={setTab} variant="page" className="newproj-tabs" />
        <div className="newproj-body">
          {tab === 'basic' && (
            <div className="newproj-form">
              <Field label="Customer name" required>{(f) => (
                <>
                  <TextInput id={f.id} value={customer} onChange={(e) => setCustomer(e.target.value)} placeholder="Acme Inc." list="customers-list" autoFocus />
                  <datalist id="customers-list">{lk.data?.companies.map((c) => <option key={c.companyId} value={c.name} />)}</datalist>
                </>
              )}</Field>
              <div className="form-row">
                <Field label="Project name" required className="grow">{(f) => <TextInput id={f.id} value={name} onChange={(e) => setName(e.target.value)} placeholder="Acme 2w project" />}</Field>
                <Field label="Project status" className="grow">{() => <StatusSelect type="PROJECT" value={status} onChange={setStatus} />}</Field>
              </div>
              <Field label="Customer portal template">{(f) => <Select id={f.id} value={null} onChange={() => undefined} options={[]} placeholder="Select..." />}</Field>
              <div className="form-row">
                <Field label="Choose a project template" className="grow2" help={<>Create a new template <a href="/templates/project">here</a></>}>{(f) => (
                  <Select id={f.id} value={templateId} onChange={setTemplateId} placeholder="Select a template" options={(lk.data?.templates ?? []).map((t) => ({ value: String(t.templateId), label: t.name }))} />
                )}</Field>
                <Field label="Start date" className="grow">{() => <DateInput start={start} onChange={(v) => setStart(v.start)} placeholder="Select date" iconSide="right" aria-label="Start date" />}</Field>
                <Field label="Due date" className="grow">{() => <DateInput start={due} onChange={(v) => setDue(v.start)} placeholder="Select date" iconSide="right" aria-label="Due date" />}</Field>
              </div>
              <div className="vis-block">
                <h3>Project visibility</h3>
                <Radio name="vis" checked={visibility === 'EVERYONE'} onChange={() => setVisibility('EVERYONE')} label={<><b>Everyone</b><span className="radio-desc">Everyone from your team would be able to view the project. They can join the project by themselves.</span></>} />
                <Radio name="vis" checked={visibility === 'MEMBERS'} onChange={() => setVisibility('MEMBERS')} label={<b>Restricted</b>} />
              </div>
            </div>
          )}
          {tab === 'fin' && (
            <div className="newproj-form">
              <div className="form-row">
                <Field label="Annualized recurring revenue (USD)" className="grow">{(f) => <TextInput id={f.id} type="number" min={0} value={arr} onChange={(e) => setArr(e.target.value)} placeholder="0" />}</Field>
                <Field label="Project fee (USD)" className="grow">{(f) => <TextInput id={f.id} type="number" min={0} value={fee} onChange={(e) => setFee(e.target.value)} placeholder="0" />}</Field>
              </div>
              <p className="muted">Contract type, rate cards and budgets are configured in project settings after the project is created.</p>
            </div>
          )}
          {tab === 'team' && <TeamPick title="Add internal team members" ids={members} setIds={setMembers} types={['TEAM_MEMBER']} />}
          {tab === 'cust' && <TeamPick title="Add customer team members" ids={customers} setIds={setCustomers} types={['CUSTOMER', 'PARTNER']} />}
          {tab === 'fields' && <p className="muted">Custom project fields are filled in on the project Overview after creation.</p>}
        </div>
        <footer className="newproj-foot">
          <Button variant="secondary" onClick={() => nav('/projects')}>Cancel</Button>
          {next ? <Button leading={<ArrowRight size={16} />} onClick={() => setTab(next.key)}>Next: {next.label}</Button>
            : <Button leading={<ArrowRight size={16} />} onClick={create} disabled={!valid} loading={saving}>Create project</Button>}
          {next && valid && <Button variant="secondary" onClick={create} loading={saving} className="foot-create">Create project</Button>}
        </footer>
      </div>
    </div>
  );
}

function TeamPick({ title, ids, setIds, types }: { title: string; ids: number[]; setIds: (v: number[]) => void; types: string[] }) {
  const lk = useLookups();
  return (
    <div className="newproj-form">
      <h3 className="vis-title">{title}</h3>
      <UserPicker selected={ids} onChange={setIds} types={types} trigger={() => <span className="assign-box wide">{ids.length ? `${ids.length} selected` : <span className="muted">Select people…</span>}</span>} />
      <ul className="people-list">
        {ids.map((id) => { const u = lk.data?.users.find((x) => x.userId === id); return u ? <li key={id}><Avatar name={u.name} size={24} />{u.name}<span className="muted">{u.email}</span></li> : null; })}
      </ul>
    </div>
  );
}
void UserRound;
