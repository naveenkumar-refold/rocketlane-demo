import { useState } from 'react';
import { useParams } from 'react-router-dom';
import { Crown, MoreVertical, Users, UsersRound } from 'lucide-react';
import { Avatar } from '../../ui/Avatar';
import { Button } from '../../ui/Button';
import { IconButton } from '../../ui/IconButton';
import { Menu } from '../../ui/Menu';
import { Modal } from '../../ui/Modal';
import { PageHeader } from '../../ui/PageHeader';
import { Radio } from '../../ui/Radio';
import { Select } from '../../ui/Select';
import { del, post, useGet, useLookups, useRun } from '../../data/hooks';
import type { ProjectDetail, TeamPerson } from '../../data/types';

/** Screen 11: internal and customer team tables, invite / remove. */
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
  const row = (p: TeamPerson, internal: boolean) => (
    <tr key={p.userId}>
      <td><span className="tm-person"><Avatar name={p.name} size={26} /><span><b>{p.name}</b>{p.role === 'Owner' && <Crown size={13} color="#e6a700" />}<small>{internal ? (p.role === 'Owner' ? 'Project owner' : lk.data?.users.find((u) => u.userId === p.userId)?.role ?? 'Team member') : p.role}</small></span></span></td>
      <td>{p.email}</td>
      <td>{p.status === 'ACTIVE' ? 'Joined' : 'Invited'}</td>
      <td className="tm-actions">{p.role === 'Owner' ? null : <Menu items={[{ label: 'Remove from project', danger: true, onSelect: () => remove(p) }]} trigger={(t) => <IconButton icon={<MoreVertical size={16} />} label={`Actions for ${p.name}`} {...t} />} />}</td>
    </tr>
  );
  return (
    <div className="stack">
      <PageHeader icon={<Users size={18} />} title="Team members" bordered />
      <div className="scroll tm-pad">
        <div className="tm-invite"><Button trailing={<UsersRound size={16} />} onClick={() => setInvite(true)}>Invite</Button></div>
        <section className="tm-card">
          <h3><span className="tm-logo ghost" />refold team</h3>
          <table><thead><tr><th>Team Members</th><th>Email</th><th>Status</th><th /></tr></thead><tbody>{d?.team.internal.map((p) => row(p, true))}</tbody></table>
        </section>
        <section className="tm-card">
          <h3><span className="tm-logo" style={{ background: d?.logo.color }}>{d?.logo.text}</span>{d?.customerName} team</h3>
          <table><thead><tr><th>Team members</th><th>Email</th><th>Status</th><th /></tr></thead><tbody>{d?.team.customers.map((p) => row(p, false))}</tbody></table>
          {d && d.team.customers.length === 0 && <p className="muted tm-empty">No customer team members yet.</p>}
        </section>
      </div>
      <Modal open={invite} onClose={() => setInvite(false)} title="Invite to project" actions={<><Button variant="secondary" onClick={() => setInvite(false)}>Cancel</Button><Button onClick={submit} disabled={!userId}>Add to project</Button></>}>
        <div className="form-stack">
          <div className="form-row"><Radio name="kind" checked={kind === 'MEMBER'} onChange={() => { setKind('MEMBER'); setUserId(''); }} label="Internal team" /><Radio name="kind" checked={kind === 'CUSTOMER'} onChange={() => { setKind('CUSTOMER'); setUserId(''); }} label="Customer team" /></div>
          <Select searchable value={userId} onChange={setUserId} placeholder="Select a person" options={candidates.map((u) => ({ value: String(u.userId), label: u.name, description: u.email }))} />
        </div>
      </Modal>
    </div>
  );
}
