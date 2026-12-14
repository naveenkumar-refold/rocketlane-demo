import { useState } from 'react';
import { Check, Copy, ExternalLink, MoreVertical, Network, Plus } from 'lucide-react';
import { Avatar } from '../../ui/Avatar';
import { Button } from '../../ui/Button';
import { Drawer } from '../../ui/Drawer';
import { Field } from '../../ui/Field';
import { IconButton } from '../../ui/IconButton';
import { Menu } from '../../ui/Menu';
import { Modal } from '../../ui/Modal';
import { PageHeader } from '../../ui/PageHeader';
import { Banner } from '../../ui/Banner';
import { TextInput } from '../../ui/TextInput';
import { formatShortDate } from '../../ui/DateInput';
import { del, post, useGet, useRun } from '../../data/hooks';

interface Key { id: number; name: string; prefix: string; createdAt: number; createdBy: string }

/** Screen 30: API keys. The plaintext key is shown once, right after creation. */
export function ApiScreen() {
  const q = useGet<{ data: Key[] }>(['api-keys'], '/app/api-keys');
  const run = useRun();
  const [open, setOpen] = useState(false);
  const [name, setName] = useState('');
  const [created, setCreated] = useState<{ name: string; key: string } | null>(null);
  const [copied, setCopied] = useState(false);
  const [revoke, setRevoke] = useState<Key | null>(null);
  const close = () => { setOpen(false); setName(''); setCreated(null); setCopied(false); };
  const create = async () => {
    const r = await run(() => post<{ name: string; key: string }>('/app/api-keys', { name }));
    if (r) setCreated(r);
  };
  return (
    <>
      <PageHeader icon={<Network size={18} />} title="API" subtitle={<>Build custom integrations and workflows with Rocketlane’s APIs. For the full API documentation, <a href="https://developer.rocketlane.com" target="_blank" rel="noreferrer">click here <ExternalLink size={12} /></a></>} />
      <div className="api-pad">
        <div className="api-top"><Button trailing={<Plus size={15} />} onClick={() => setOpen(true)}>Create API key</Button></div>
        <table className="api-table">
          <thead><tr><th>API key name</th><th>Key</th><th>Created by</th><th>Created on</th><th /><th /></tr></thead>
          <tbody>
            {(q.data?.data ?? []).map((k) => (
              <tr key={k.id}>
                <td>{k.name}</td><td>*******</td>
                <td><span className="cell-flex"><Avatar name={k.createdBy} size={22} />{k.createdBy}</span></td>
                <td>{formatShortDate(new Date(k.createdAt).toISOString())}</td><td />
                <td className="tm-actions"><Menu items={[{ label: 'Revoke', danger: true, onSelect: () => setRevoke(k) }]} trigger={(p) => <IconButton icon={<MoreVertical size={16} />} label={`Actions for ${k.name}`} {...p} />} /></td>
              </tr>
            ))}
            {q.data && q.data.data.length === 0 && <tr><td colSpan={6} className="muted" style={{ padding: 32, textAlign: 'center' }}>No API keys yet</td></tr>}
          </tbody>
        </table>
      </div>
      <Drawer open={open} onClose={close} title={created ? 'API key created' : 'Create API key'} width={560}
        onSave={create} saveLabel="Create" saveDisabled={!name.trim()} footer={created ? <Button onClick={close}>Done</Button> : undefined}>
        {created ? (
          <div className="form-stack">
            <Banner tone="info" icon={null}>Copy this key now. For security it won’t be shown again.</Banner>
            <Field label={created.name}>{() => (
              <div className="key-box"><code>{created.key}</code>
                <Button variant="secondary" size="sm" leading={copied ? <Check size={14} /> : <Copy size={14} />} onClick={() => { navigator.clipboard?.writeText(created.key); setCopied(true); }}>{copied ? 'Copied' : 'Copy'}</Button></div>
            )}</Field>
            <p className="muted">Send it in the <code>api-key</code> header of requests to <code>/api/1.0</code>.</p>
          </div>
        ) : (
          <Field label="API key name" required>{(f) => <TextInput id={f.id} value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Salesforce integration" autoFocus onKeyDown={(e) => { if (e.key === 'Enter' && name.trim()) create(); }} />}</Field>
        )}
      </Drawer>
      <Modal open={!!revoke} onClose={() => setRevoke(null)} title="Revoke API key?" actions={<><Button variant="secondary" onClick={() => setRevoke(null)}>Cancel</Button>
        <Button variant="danger" onClick={async () => { const k = revoke!; setRevoke(null); await run(() => del(`/app/api-keys/${k.id}`), { success: 'API key revoked' }); }}>Revoke</Button></>}>
        Requests using “{revoke?.name}” will stop working immediately.
      </Modal>
    </>
  );
}
