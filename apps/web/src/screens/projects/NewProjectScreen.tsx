import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { FolderPlus, Plus, X } from 'lucide-react';
import { Avatar } from '../../ui/Avatar';
import { Button } from '../../ui/Button';
import { DateInput } from '../../ui/DateInput';
import { Field } from '../../ui/Field';
import { PageHeader } from '../../ui/PageHeader';
import { Radio } from '../../ui/Radio';
import { Select } from '../../ui/Select';
import { TextInput } from '../../ui/TextInput';
import { post, useLookups, useRun } from '../../data/hooks';
import type { ProjectDetail } from '../../data/types';
import { UserPicker } from '../shared/people';
import { StatusSelect } from '../shared/status';
import './newproject.css';

/** New project: one form. Creates the project and applies the chosen template. */
export function NewProjectScreen() {
  const nav = useNavigate();
  const run = useRun();
  const lk = useLookups();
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
  const valid = customer.trim() !== '' && name.trim() !== '' && !(start && due && due < start);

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
    <div className="stack">
      <PageHeader icon={<FolderPlus size={18} />} back={<Link to="/projects">Projects</Link>} title="New project" subtitle="Set up the basics. You can change everything later in project settings." />
      <div className="scroll np-scroll">
        <form className="np-form" onSubmit={(e) => { e.preventDefault(); if (valid) create(); }}>
          <section className="card np-card">
            <h2>Basics</h2>
            <div className="np-grid">
              <Field label="Customer name" required>{(f) => (
                <>
                  <TextInput id={f.id} value={customer} onChange={(e) => setCustomer(e.target.value)} placeholder="Acme Inc." list="customers-list" autoFocus />
                  <datalist id="customers-list">{lk.data?.companies.map((c) => <option key={c.companyId} value={c.name} />)}</datalist>
                </>
              )}</Field>
              <Field label="Project name" required>{(f) => <TextInput id={f.id} value={name} onChange={(e) => setName(e.target.value)} placeholder="Acme 2 week onboarding" />}</Field>
              <Field label="Status">{() => <StatusSelect type="PROJECT" value={status} onChange={setStatus} />}</Field>
              <Field label="Project template" help={<>Or <Link to="/templates/project">create a template</Link></>}>{(f) => (
                <Select id={f.id} value={templateId} onChange={setTemplateId} placeholder="No template" options={(lk.data?.templates ?? []).map((t) => ({ value: String(t.templateId), label: t.name }))} />
              )}</Field>
              <Field label="Start date">{() => <DateInput start={start} onChange={(v) => setStart(v.start)} placeholder="Select date" withYear iconSide="right" aria-label="Start date" />}</Field>
              <Field label="Due date" help={start && due && due < start ? 'Due date is before the start date' : undefined}>{() => <DateInput start={due} onChange={(v) => setDue(v.start)} placeholder="Select date" withYear iconSide="right" aria-label="Due date" />}</Field>
            </div>
          </section>

          <section className="card np-card">
            <h2>Team</h2>
            <div className="np-grid">
              <TeamPick title="Internal team" ids={members} setIds={setMembers} types={['TEAM_MEMBER']} />
              <TeamPick title="Customer team" ids={customers} setIds={setCustomers} types={['CUSTOMER', 'PARTNER']} />
            </div>
          </section>

          <section className="card np-card">
            <h2>Financials <span className="np-opt">optional</span></h2>
            <div className="np-grid">
              <Field label="Annualized recurring revenue (USD)">{(f) => <TextInput id={f.id} type="number" min={0} value={arr} onChange={(e) => setArr(e.target.value)} placeholder="0" />}</Field>
              <Field label="Project fee (USD)">{(f) => <TextInput id={f.id} type="number" min={0} value={fee} onChange={(e) => setFee(e.target.value)} placeholder="0" />}</Field>
            </div>
          </section>

          <section className="card np-card">
            <h2>Visibility</h2>
            <div className="np-radios">
              <Radio name="vis" checked={visibility === 'EVERYONE'} onChange={() => setVisibility('EVERYONE')} label={<><b>Everyone</b><span className="np-desc">Everyone on your team can view the project and join it.</span></>} />
              <Radio name="vis" checked={visibility === 'MEMBERS'} onChange={() => setVisibility('MEMBERS')} label={<><b>Restricted</b><span className="np-desc">Only people added to the project can see it.</span></>} />
            </div>
          </section>

          <footer className="np-foot">
            <Button variant="secondary" onClick={() => nav('/projects')}>Cancel</Button>
            <Button type="submit" disabled={!valid} loading={saving}>Create project</Button>
          </footer>
        </form>
      </div>
    </div>
  );
}

function TeamPick({ title, ids, setIds, types }: { title: string; ids: number[]; setIds: (v: number[]) => void; types: string[] }) {
  const lk = useLookups();
  return (
    <div className="np-team">
      <div className="field-label">{title}</div>
      <div className="np-people">
        {ids.map((id) => { const u = lk.data?.users.find((x) => x.userId === id); return u ? (
          <span key={id} className="np-person"><Avatar name={u.name} size={20} />{u.name}<button type="button" aria-label={`Remove ${u.name}`} onClick={() => setIds(ids.filter((x) => x !== id))}><X size={12} /></button></span>
        ) : null; })}
        <UserPicker selected={ids} onChange={setIds} types={types} trigger={() => <span className="np-add"><Plus size={14} />Add people</span>} />
      </div>
    </div>
  );
}
