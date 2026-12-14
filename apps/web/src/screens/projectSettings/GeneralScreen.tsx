import { useEffect, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { Archive, ClipboardList, X } from 'lucide-react';
import { Avatar } from '../../ui/Avatar';
import { Button } from '../../ui/Button';
import { Card } from '../../ui/Card';
import { DateInput } from '../../ui/DateInput';
import { Field } from '../../ui/Field';
import { Modal } from '../../ui/Modal';
import { PageHeader } from '../../ui/PageHeader';
import { Skeleton, SkeletonBlock } from '../../ui/Skeleton';
import { TextInput } from '../../ui/TextInput';
import { patch, post, useGet, useRun } from '../../data/hooks';
import type { ProjectDetail } from '../../data/types';
import { StatusSelect } from '../shared/status';
import './settings-forms.css';

interface Form { companyName: string; companyUrl: string; projectName: string; statusValue: number; startDate: string | null; dueDate: string | null; domains: string[] }
const toForm = (d: ProjectDetail): Form => ({ companyName: d.customerName, companyUrl: d.customerUrl ?? '', projectName: d.name, statusValue: d.statusInfo.value, startDate: d.startDate ?? null, dueDate: d.dueDate ?? null, domains: d.customerDomains });

/** Project settings, General: customer and project details, domains, archive. */
export function GeneralScreen() {
  const { projectId = '' } = useParams();
  const nav = useNavigate();
  const run = useRun();
  const q = useGet<ProjectDetail>(['project', projectId], `/app/projects/${projectId}`);
  const d = q.data;
  const [form, setForm] = useState<Form | null>(null);
  const [domain, setDomain] = useState('');
  const [confirm, setConfirm] = useState(false);
  useEffect(() => { if (d) setForm(toForm(d)); }, [d]);
  if (!d || !form) return (
    <div className="stack">
      <PageHeader icon={<ClipboardList size={18} />} title="General" bordered />
      <div className="scroll sf-pad"><div className="sf-wrap"><Skeleton h={20} w={200} /><SkeletonBlock h={260} /></div></div>
    </div>
  );
  const set = <K extends keyof Form>(k: K, v: Form[K]) => setForm((f) => (f ? { ...f, [k]: v } : f));
  const dirty = JSON.stringify(form) !== JSON.stringify(toForm(d));
  const dateError = form.startDate && form.dueDate && form.dueDate < form.startDate ? 'Due date is before the start date' : undefined;
  const save = () => run(() => patch(`/app/projects/${projectId}`, {
    companyName: form.companyName, companyUrl: form.companyUrl, projectName: form.projectName, statusValue: form.statusValue, startDate: form.startDate, dueDate: form.dueDate, customerDomains: form.domains,
  }), { success: 'Project updated' });
  const addDomain = () => { const v = domain.trim().toLowerCase(); if (v && !form.domains.includes(v)) set('domains', [...form.domains, v]); setDomain(''); };
  return (
    <div className="stack">
      <PageHeader icon={<ClipboardList size={18} />} title="General" subtitle="Customer and project details." bordered
        actions={<>{dirty && <Button variant="secondary" onClick={() => setForm(toForm(d))}>Discard</Button>}<Button onClick={save} disabled={!dirty || !form.projectName.trim() || !form.companyName.trim() || Boolean(dateError)}>Save changes</Button></>} />
      <div className="scroll sf-pad">
        <div className="sf-wrap">
          <Card title="Customer" titleSub="Updates reflect on all projects with this customer.">
            <div className="sf-customer"><Avatar name={d.customerName || d.name} text={d.logo.text} color={d.logo.color} size={48} square />
              <div className="sf-grid">
                <Field label="Company name" required>{(f) => <TextInput id={f.id} value={form.companyName} onChange={(e) => set('companyName', e.target.value)} />}</Field>
                <Field label="Website">{(f) => <TextInput id={f.id} value={form.companyUrl} onChange={(e) => set('companyUrl', e.target.value)} placeholder="https://" />}</Field>
              </div>
            </div>
            <Field label="Customer domains" className="sf-gap" help="Customers can be invited to this project from these domains. Press Enter to add one.">{() => (
              <div className="domain-box">
                {form.domains.map((dm) => <span key={dm} className="domain-chip">{dm}<button type="button" aria-label={`Remove ${dm}`} onClick={() => set('domains', form.domains.filter((x) => x !== dm))}><X size={12} /></button></span>)}
                <input value={domain} onChange={(e) => setDomain(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ',') { e.preventDefault(); addDomain(); } }} onBlur={addDomain} aria-label="Add domain" placeholder={form.domains.length ? '' : 'example.com'} />
              </div>
            )}</Field>
          </Card>
          <Card title="Project">
            <div className="sf-grid">
              <Field label="Project name" required>{(f) => <TextInput id={f.id} value={form.projectName} onChange={(e) => set('projectName', e.target.value)} />}</Field>
              <Field label="Status">{() => <StatusSelect type="PROJECT" value={form.statusValue} onChange={(v) => set('statusValue', v)} />}</Field>
              <Field label="Start date">{() => <DateInput start={form.startDate} withYear iconSide="right" onChange={(v) => set('startDate', v.start)} aria-label="Start date" />}</Field>
              <Field label="Due date" error={dateError}>{() => <DateInput start={form.dueDate} withYear iconSide="right" onChange={(v) => set('dueDate', v.start)} aria-label="Due date" />}</Field>
              <Field label="Project template" help="The template used to create the plan." className="sf-wide">{() => <div className="tpl-box">{d.templateNames.length ? d.templateNames.map((n) => <span key={n} className="tpl-chip">{n}</span>) : <span className="muted">No template</span>}</div>}</Field>
            </div>
          </Card>
          <Card title="Archive project" titleSub="Archived projects are hidden from the projects list.">
            <Button variant="secondary" leading={<Archive size={15} />} onClick={() => setConfirm(true)}>Archive project</Button>
          </Card>
        </div>
      </div>
      <Modal open={confirm} onClose={() => setConfirm(false)} title="Archive project?" actions={<><Button variant="secondary" onClick={() => setConfirm(false)}>Cancel</Button>
        <Button onClick={async () => { setConfirm(false); if (await run(() => post(`/app/projects/${projectId}/archive`), { success: 'Project archived' })) nav('/projects'); }}>Archive</Button></>}>
        “{d.name}” will be archived and removed from the projects list.
      </Modal>
    </div>
  );
}
