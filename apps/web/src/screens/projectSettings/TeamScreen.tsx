import { useState } from 'react';
import { useParams } from 'react-router-dom';
import { Crown, UserPlus, Users } from 'lucide-react';
import { Avatar } from '../../ui/Avatar';
import { Button } from '../../ui/Button';
import { Card } from '../../ui/Card';
import { EmptyState } from '../../ui/EmptyState';
import { IconButton } from '../../ui/IconButton';
import { Menu } from '../../ui/Menu';
import { Modal } from '../../ui/Modal';
import { PageHeader } from '../../ui/PageHeader';
import { Radio } from '../../ui/Radio';
import { Select } from '../../ui/Select';
import { SkeletonBlock } from '../../ui/Skeleton';
import { Table, type Column } from '../../ui/Table';
import { StatusPill } from '../../ui/StatusPill';
import { del, post, useGet, useLookups, useRun } from '../../data/hooks';
import type { ProjectDetail, TeamPerson } from '../../data/types';
import { MoreVertical } from 'lucide-react';
import './settings-forms.css';

/** Project settings, Team: internal and customer members, add and remove. */
export function TeamScreen() {
  const { projectId = '' } = useParams();
  const q = useGet<ProjectDetail>(['project', projectId], `/app/projects/${projectId}`);
  const lk = useLookups();
  const run = useRun();
  const [invite, setInvite] = useState(false);
  const [kind, setKind] = useState<'MEMBER' | 'CUSTOMER'>('MEMBER');
  const [userId, setUserId] = useState('');
  const d = q.data;
  const inProject = new Set([...(d?.team.internal ?? []), ...(d?.team.customers ?? [])].map((p) => p.userId));
  const candidates = (lk.data?.users ?? []).filter((u) => !inProject.has(u.userId) && (kind === 'MEMBER' ? u.type === 'TEAM_MEMBER' : u.type !== 'TEAM_MEMBER'));
  const remove = (p: TeamPerson) => run(() => del(`/app/projects/${projectId}/members/${p.userId}`), { success: `${p.name} removed` });
  const submit = async () => {
    const body = kind === 'MEMBER' ? { memberIds: [Number(userId)] } : { customerIds: [Number(userId)] };
    if (await run(() => post(`/app/projects/${projectId}/members`, body), { success: 'Member added' })) { setInvite(false); setUserId(''); }
  };
  const cols = (internal: boolean): Column<TeamPerson>[] => [
    { key: 'name', header: 'Member', width: 280, render: (p) => (
      <span className="tm-person"><Avatar name={p.name} size={30} /><span className="tm-who"><b>{p.name}{p.role === 'Owner' && <Crown size={13} color="#e6a700" style={{ marginLeft: 6, verticalAlign: '-1px' }} />}</b><small>{internal ? (p.role === 'Owner' ? 'Project owner' : lk.data?.users.find((u) => u.userId === p.userId)?.role ?? 'Team member') : p.role}</small></span></span>
    ) },
    { key: 'email', header: 'Email', width: 260, render: (p) => <span className="muted">{p.email}</span> },
    { key: 'status', header: 'Status', width: 120, render: (p) => <StatusPill kind={p.status === 'ACTIVE' ? 'done' : 'blocked'} label={p.status === 'ACTIVE' ? 'Joined' : 'Invited'} dot /> },
    { key: 'actions', header: '', width: 60, align: 'right', render: (p) => (p.role === 'Owner' ? null : <Menu items={[{ label: 'Remove from project', danger: true, onSelect: () => remove(p) }]} trigger={(t) => <IconButton icon={<MoreVertical size={16} />} label={`Actions for ${p.name}`} {...t} />} />) },
  ];
  return (
    <div className="stack">
      <PageHeader icon={<Users size={18} />} title="Team" subtitle="Who works on this project." bordered actions={<Button leading={<UserPlus size={15} />} onClick={() => setInvite(true)}>Add member</Button>} />
      <div className="scroll sf-pad">
        <div className="sf-wrap">
          {!d ? <SkeletonBlock h={240} /> : (
            <>
              <Card title="Internal team" titleSub={`${d.team.internal.length} members`}>
                <div className="sf-tbl"><Table columns={cols(true)} rows={d.team.internal} rowKey={(p) => p.userId} rowHeight={52} aria-label="Internal team" /></div>
              </Card>
              <Card title={`${d.customerName || 'Customer'} team`} titleSub={`${d.team.customers.length} members`}>
                {d.team.customers.length === 0
                  ? <EmptyState icon={<Users />} title="No customer team members yet" text="Add people from the customer so they can follow along." action={<Button variant="secondary" leading={<UserPlus size={15} />} onClick={() => { setKind('CUSTOMER'); setInvite(true); }}>Add customer member</Button>} />
                  : <div className="sf-tbl"><Table columns={cols(false)} rows={d.team.customers} rowKey={(p) => p.userId} rowHeight={52} aria-label="Customer team" /></div>}
              </Card>
            </>
          )}
        </div>
      </div>
      <Modal open={invite} onClose={() => setInvite(false)} title="Add to project" actions={<><Button variant="secondary" onClick={() => setInvite(false)}>Cancel</Button><Button onClick={submit} disabled={!userId}>Add to project</Button></>}>
        <div className="form-stack">
          <div className="form-row"><Radio name="kind" checked={kind === 'MEMBER'} onChange={() => { setKind('MEMBER'); setUserId(''); }} label="Internal team" /><Radio name="kind" checked={kind === 'CUSTOMER'} onChange={() => { setKind('CUSTOMER'); setUserId(''); }} label="Customer team" /></div>
          <Select searchable value={userId} onChange={setUserId} placeholder="Select a person" options={candidates.map((u) => ({ value: String(u.userId), label: u.name, description: u.email }))} />
        </div>
      </Modal>
    </div>
  );
}
