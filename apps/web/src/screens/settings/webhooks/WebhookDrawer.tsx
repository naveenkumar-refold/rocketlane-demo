import { useEffect, useState } from 'react';
import { Drawer } from '../../../ui/Drawer';
import { Field } from '../../../ui/Field';
import { TextArea } from '../../../ui/TextArea';
import { TextInput } from '../../../ui/TextInput';
import { Toggle } from '../../../ui/Toggle';
import { useToast } from '../../../ui/Toast';
import { api } from '../../../api';
import { useInvalidate, type WebhookRow } from './api';
import './webhooks.css';

/** New webhook / Edit webhook drawer (screenshot 35). */
export function WebhookDrawer({ open, webhook, onClose }: { open: boolean; webhook: WebhookRow | null; onClose: () => void }) {
  const [name, setName] = useState('');
  const [url, setUrl] = useState('');
  const [description, setDescription] = useState('');
  const [auth, setAuth] = useState(false);
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [err, setErr] = useState<{ field?: string; message: string } | null>(null);
  const [saving, setSaving] = useState(false);
  const invalidate = useInvalidate();
  const toast = useToast();

  useEffect(() => {
    if (!open) return;
    setName(webhook?.name ?? ''); setUrl(webhook?.url ?? ''); setDescription(webhook?.description ?? '');
    setAuth(!!webhook?.basicAuth); setUsername(webhook?.basicAuth?.username ?? ''); setPassword(''); setErr(null);
  }, [open, webhook]);

  const save = async () => {
    setErr(null);
    if (!name.trim()) return setErr({ field: 'name', message: 'Name is required' });
    if (!url.trim()) return setErr({ field: 'url', message: 'URL is required' });
    if (auth && !username.trim()) return setErr({ field: 'username', message: 'Username is required' });
    setSaving(true);
    try {
      const json = { name, url, description: description || null, basicAuth: auth ? { username, password } : null };
      if (webhook) await api(`/app/webhooks/${webhook.id}`, { method: 'PUT', json });
      else await api('/app/webhooks', { method: 'POST', json });
      await invalidate('webhooks');
      toast.show(webhook ? 'Webhook updated' : 'Webhook created', 'success');
      onClose();
    } catch (e: any) {
      const msg = String(e.message).replace(/^Bad Request: /, '');
      setErr({ field: /url/i.test(msg) ? 'url' : undefined, message: msg });
    } finally { setSaving(false); }
  };

  const fe = (f: string) => (err?.field === f ? err.message : undefined);
  return (
    <Drawer open={open} onClose={onClose} title={webhook ? 'Edit webhook' : 'New webhook'} subtitle="Create a secure URL to notify your app or web application of your choice." onSave={save} saving={saving}>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 36 }}>
        <Field label="Name" required error={fe('name')}>{(f) => <TextInput id={f.id} value={name} onChange={(e) => setName(e.target.value)} invalid={f.invalid} />}</Field>
        <Field label="URL" required error={fe('url')}>{(f) => <TextInput id={f.id} value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://api.example.com" invalid={f.invalid} />}</Field>
        <Field label="Description">{(f) => <TextArea id={f.id} rows={3} value={description} onChange={(e) => setDescription(e.target.value)} placeholder="Type something..." />}</Field>
        <div className="drawer-sep" />
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start' }}>
          <div>
            <div style={{ fontWeight: 600, fontSize: 14 }}>Protect webhook URL with basic authentication</div>
            <div style={{ color: 'var(--text-muted)', marginTop: 6 }}>Add a username and password to secure your webhook URL.</div>
          </div>
          <Toggle checked={auth} onChange={setAuth} label="Protect webhook URL with basic authentication" />
        </div>
        {auth && (
          <>
            <Field label="Username" required error={fe('username')}>{(f) => <TextInput id={f.id} value={username} onChange={(e) => setUsername(e.target.value)} autoComplete="off" invalid={f.invalid} />}</Field>
            <Field label="Password" help={webhook?.basicAuth?.hasPassword ? 'Leave blank to keep the current password.' : undefined}>
              {(f) => <TextInput id={f.id} type="password" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="new-password" />}
            </Field>
          </>
        )}
        {err && !err.field && <div className="wh-err">{err.message}</div>}
      </div>
    </Drawer>
  );
}
