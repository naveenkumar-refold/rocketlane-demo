import { useEffect, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { ClipboardList, Upload, X } from 'lucide-react';
import { Accordion } from '../../ui/Accordion';
import { Avatar } from '../../ui/Avatar';
import { Button } from '../../ui/Button';
import { DateInput } from '../../ui/DateInput';
import { Field } from '../../ui/Field';
import { Modal } from '../../ui/Modal';
import { PageHeader } from '../../ui/PageHeader';
import { TextInput } from '../../ui/TextInput';
import { useToast } from '../../ui/Toast';
import { patch, post, useGet, useRun } from '../../data/hooks';
import type { ProjectDetail } from '../../data/types';
import { StatusSelect } from '../shared/status';

/** Screen 10: project settings, General information. */
export function GeneralScreen() {
  const { projectId = '' } = useParams();
  const nav = useNavigate();
  const run = useRun();
  const toast = useToast();
  const q = useGet<ProjectDetail>(['project', projectId], `/app/projects/${projectId}`);
  const d = q.data;
  const [form, setForm] = useState<{ companyName: string; companyUrl: string; projectName: string; statusValue: number; startDate: string | null; dueDate: string | null; domains: string[] } | null>(null);
  const [domain, setDomain] = useState('');
  const [confirm, setConfirm] = useState(false);
  useEffect(() => {
    if (d) setForm({ companyName: d.customerName, companyUrl: d.customerUrl ?? '', projectName: d.name, statusValue: d.statusInfo.value, startDate: d.startDate ?? null, dueDate: d.dueDate ?? null, domains: d.customerDomains });
  }, [d]);
  if (!d || !form) return <div className="page-pad muted">Loading…</div>;
  const set = <K extends keyof typeof form>(k: K, v: (typeof form)[K]) => setForm((f) => (f ? { ...f, [k]: v } : f));
  const dirty = form.companyName !== d.customerName || form.companyUrl !== (d.customerUrl ?? '') || form.projectName !== d.name || form.statusValue !== d.statusInfo.value
    || form.startDate !== (d.startDate ?? null) || form.dueDate !== (d.dueDate ?? null) || JSON.stringify(form.domains) !== JSON.stringify(d.customerDomains);
  const save = () => run(() => patch(`/app/projects/${projectId}`, {
    companyName: form.companyName, companyUrl: form.companyUrl, projectName: form.projectName, statusValue: form.statusValue, startDate: form.startDate, dueDate: form.dueDate, customerDomains: form.domains,
  }), { success: 'Project updated' });
  const addDomain = () => { const v = domain.trim().toLowerCase(); if (v && !form.domains.includes(v)) set('domains', [...form.domains, v]); setDomain(''); };
  const exportAudit = () => {
    const rows = [['Field', 'Value'], ['Project', d.name], ['Customer', d.customerName], ['Status', d.statusInfo.label], ['Start date', d.startDate ?? ''], ['Due date', d.dueDate ?? '']];
    const url = URL.createObjectURL(new Blob([rows.map((r) => r.map((c) => `"${c}"`).join(',')).join('\n')], { type: 'text/csv' }));
    const a = document.createElement('a'); a.href = url; a.download = `project-${projectId}-audit.csv`; a.click(); URL.revokeObjectURL(url);
    toast.show('Audit log exported', 'success');
  };
  return (
    <div className="stack">
      <PageHeader icon={<ClipboardList size={18} />} title="General information" actions={<Button onClick={save} disabled={!dirty || !form.projectName.trim() || !form.companyName.trim()}>Save changes</Button>} bordered />
      <div className="scroll gen-pad">
        <div className="gen-logo">
          <span className="gen-logo-tile" style={{ background: d.logo.color }}>{d.logo.text}</span>
          <div><Button variant="link" onClick={() => toast.show('Logo upload is not supported in the mock')}>Upload logo...</Button><div className="muted">Recommended: 250x250 px</div><div className="muted">Upload a square image(1:1) • Max 2MB &nbsp;·</div></div>
        </div>
        <div className="gen-grid">
          <Field label="Company name" required help="Updates will reflect on all projects with this customer.">{(f) => <TextInput id={f.id} value={form.companyName} onChange={(e) => set('companyName', e.target.value)} />}</Field>
          <Field label="Customer's Website" help="Updates will reflect on all projects with this customer.">{(f) => <TextInput id={f.id} value={form.companyUrl} onChange={(e) => set('companyUrl', e.target.value)} />}</Field>
          <Field label="Project name" required>{(f) => <TextInput id={f.id} value={form.projectName} onChange={(e) => set('projectName', e.target.value)} />}</Field>
          <Field label="Project status">{() => <StatusSelect type="PROJECT" value={form.statusValue} onChange={(v) => set('statusValue', v)} />}</Field>
          <Field label="Project template" help="Template used to create the project plan.">{() => <div className="tpl-box">{d.templateNames.length ? d.templateNames.map((n) => <span key={n} className="tpl-chip">{n}</span>) : <span className="muted">No template</span>}</div>}</Field>
          <div className="form-row">
            <Field label="Start date" className="grow">{() => <DateInput start={form.startDate} withYear iconSide="right" onChange={(v) => set('startDate', v.start)} aria-label="Start date" />}</Field>
            <Field label="Due date" className="grow">{() => <DateInput start={form.dueDate} withYear iconSide="right" onChange={(v) => set('dueDate', v.start)} aria-label="Due date" />}</Field>
          </div>
        </div>
        <Field label="Customer domains" className="gen-domains" help="These are customer domains from which you can invite customers to join this project.">{() => (
          <div className="domain-box">
            {form.domains.map((dm, i) => <span key={dm} className={i === 0 ? 'domain-chip is-first' : 'domain-chip'}>{dm}<button type="button" aria-label={`Remove ${dm}`} onClick={() => set('domains', form.domains.filter((x) => x !== dm))}><X size={12} /></button></span>)}
            <input value={domain} onChange={(e) => setDomain(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ',') { e.preventDefault(); addDomain(); } }} onBlur={addDomain} aria-label="Add domain" placeholder={form.domains.length ? '' : 'example.com'} />
          </div>
        )}</Field>
        <hr className="gen-hr" />
        <Accordion title="Workflow Management">
          <div className="wf">
            <h4>Project audit logs</h4>
            <Button trailing={<Upload size={15} />} onClick={exportAudit}>Export</Button>
            <h4>Archive project</h4>
            <p className="muted">Archived projects are hidden from the projects list. You can restore them from Archived projects.</p>
            <Button variant="secondary" onClick={() => setConfirm(true)}>Archive project</Button>
          </div>
        </Accordion>
      </div>
      <Modal open={confirm} onClose={() => setConfirm(false)} title="Archive project?" actions={<><Button variant="secondary" onClick={() => setConfirm(false)}>Cancel</Button>
        <Button onClick={async () => { setConfirm(false); if (await run(() => post(`/app/projects/${projectId}/archive`), { success: 'Project archived' })) nav('/projects'); }}>Archive</Button></>}>
        “{d.name}” will be archived and removed from the projects list.
      </Modal>
    </div>
  );
  void Avatar;
}
