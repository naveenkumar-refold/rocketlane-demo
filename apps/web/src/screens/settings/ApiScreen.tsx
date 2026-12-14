import { useState } from 'react';
import { Check, Copy, KeyRound, MoreVertical, Plus, Terminal, Trash2 } from 'lucide-react';
import { Avatar } from '../../ui/Avatar';
import { Banner } from '../../ui/Banner';
import { Button } from '../../ui/Button';
import { Card } from '../../ui/Card';
import { Drawer } from '../../ui/Drawer';
import { EmptyState } from '../../ui/EmptyState';
import { Field } from '../../ui/Field';
import { IconButton } from '../../ui/IconButton';
import { Menu } from '../../ui/Menu';
import { Modal } from '../../ui/Modal';
import { PageHeader } from '../../ui/PageHeader';
import { Skeleton } from '../../ui/Skeleton';
import { Table, type Column } from '../../ui/Table';
import { TextInput } from '../../ui/TextInput';
import { fmtDate, relTime } from './webhooks/api';
import { del, post, useGet, useRun } from '../../data/hooks';
import './webhooks/webhooks.css';
import './api.css';

interface Key { id: number; name: string; prefix: string; createdAt: number; createdBy: string }

const curl = (key: string) => `curl ${window.location.origin}/api/1.0/projects \\\n  -H "api-key: ${key}"`;

function CopyBox({ text, label, multiline }: { text: string; label: string; multiline?: boolean }) {
  const [copied, setCopied] = useState(false);
  return (
    <div className={multiline ? 'copybox is-code' : 'copybox'}>
      <code>{text}</code>
      <Button variant="secondary" size="sm" aria-label={`Copy ${label}`} leading={copied ? <Check size={14} /> : <Copy size={14} />}
        onClick={() => { void navigator.clipboard?.writeText(text); setCopied(true); setTimeout(() => setCopied(false), 1500); }}>{copied ? 'Copied' : 'Copy'}</Button>
    </div>
  );
}

/** Settings → API keys. The plaintext key is shown once, right after creation. */
export function ApiScreen() {
  const q = useGet<{ data: Key[] }>(['api-keys'], '/app/api-keys');
  const run = useRun();
  const [open, setOpen] = useState(false);
  const [name, setName] = useState('');
  const [created, setCreated] = useState<{ name: string; key: string } | null>(null);
  const [revoke, setRevoke] = useState<Key | null>(null);
  const close = () => { setOpen(false); setName(''); setCreated(null); };
  const create = async () => {
    if (!name.trim()) return;
    const r = await run(() => post<{ name: string; key: string }>('/app/api-keys', { name }), { success: 'API key created' });
    if (r) setCreated(r);
  };
  const cols: Column<Key>[] = [
    { key: 'name', header: 'Name', render: (k) => <span style={{ display: 'inline-flex', alignItems: 'center', gap: 10 }}><KeyRound size={15} color="var(--accent)" /><strong style={{ fontWeight: 500 }}>{k.name}</strong></span> },
    { key: 'prefix', header: 'Key', width: 150, render: (k) => <span className="wh-mono">{k.prefix}••••••••</span> },
    { key: 'by', header: 'Created by', width: 190, render: (k) => <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}><Avatar name={k.createdBy} size={22} />{k.createdBy}</span> },
    { key: 'on', header: 'Created', width: 130, render: (k) => <span title={fmtDate(k.createdAt)}>{relTime(k.createdAt)}</span> },
    { key: 'menu', header: '', width: 64, render: (k) => <Menu items={[{ label: 'Revoke', icon: <Trash2 size={14} />, danger: true, onSelect: () => setRevoke(k) }]} trigger={(p) => <IconButton icon={<MoreVertical size={16} />} label={`Actions for ${k.name}`} {...p} />} /> },
  ];
  const add = <Button leading={<Plus size={15} />} onClick={() => setOpen(true)}>Create API key</Button>;
  const rows = q.data?.data ?? [];
  return (
    <>
      <PageHeader icon={<KeyRound size={18} />} title="API keys" subtitle="Keys authenticate calls to the Rocketlane API. Send one in the api-key header." actions={rows.length > 0 ? add : undefined} />
      <div className="scroll page-pad api-stack">
        {q.isLoading ? <Skeleton h={140} r={12} /> : (
          <Table columns={cols} rows={rows} rowKey={(k) => k.id} aria-label="API keys"
            empty={<EmptyState icon={<KeyRound />} title="No API keys yet" text="Create a key to call the API from scripts and services." action={add} />} />
        )}
        <Card title={<span className="api-try"><Terminal size={15} />Try it</span>} titleSub="Replace the placeholder with one of your keys. The seeded dev key is rl-mock-dev-key.">
          <CopyBox text={curl('<your-api-key>')} label="curl example" multiline />
        </Card>
      </div>
      <Drawer open={open} onClose={close} title={created ? 'API key created' : 'Create API key'} width={560}
        onSave={create} saveLabel="Create" saveDisabled={!name.trim()} footer={created ? <Button onClick={close}>Done</Button> : undefined}>
        {created ? (
          <div className="wh-stack">
            <Banner tone="warning" icon={null}>Copy this key now. For security it won’t be shown again.</Banner>
            <Field label={created.name}>{() => <CopyBox text={created.key} label="API key" />}</Field>
            <div className="wh-sec"><h4>Try it</h4><CopyBox text={curl(created.key)} label="curl example" multiline /></div>
          </div>
        ) : (
          <Field label="API key name" required help="A label so you can recognise this key later.">{(f) => <TextInput id={f.id} value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Salesforce integration" autoFocus onKeyDown={(e) => { if (e.key === 'Enter') void create(); }} />}</Field>
        )}
      </Drawer>
      <Modal open={!!revoke} onClose={() => setRevoke(null)} title="Revoke API key?" actions={<><Button variant="secondary" onClick={() => setRevoke(null)}>Cancel</Button>
        <Button variant="danger" onClick={async () => { const k = revoke!; setRevoke(null); await run(() => del(`/app/api-keys/${k.id}`), { success: 'API key revoked' }); }}>Revoke</Button></>}>
        Requests using “{revoke?.name}” will stop working immediately.
      </Modal>
    </>
  );
}
