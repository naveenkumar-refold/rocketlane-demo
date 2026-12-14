import { useState } from 'react';
import { Plus, Webhook } from 'lucide-react';
import { Button } from '../../ui/Button';
import { Drawer } from '../../ui/Drawer';
import { EmptyState } from '../../ui/EmptyState';
import { Field } from '../../ui/Field';
import { PageHeader } from '../../ui/PageHeader';
import { SettingsSidebar } from '../../ui/SettingsSidebar';
import { TextArea } from '../../ui/TextArea';
import { TextInput } from '../../ui/TextInput';
import { Toggle } from '../../ui/Toggle';
import { SETTINGS_SECTIONS } from '../../layouts/settingsNav';

/** Static reproduction of screenshot 35 (Settings → Webhooks with the New webhook drawer open). */
export function Demo35Webhook() {
  const [open, setOpen] = useState(true);
  const [auth, setAuth] = useState(false);
  return (
    <div className="split">
      <SettingsSidebar sections={SETTINGS_SECTIONS} activeKey="webhooks" initialScroll="end" />
      <div className="split-content">
        <PageHeader title="Send webhooks" subtitle="Configure webhooks to send event notifications securely at a URL of your choice." />
        <div style={{ margin: 'auto', paddingBottom: 90, display: 'flex', alignItems: 'center', justifyContent: 'center', flex: 1 }}>
          <div style={{ marginLeft: -386 }}>
            <EmptyState align="left" icon={<Webhook size={56} strokeWidth={1.2} />} title="Webhooks" text="Use Rocketlane webhooks to notify your app or web application when events occur in Rocketlane." action={<Button trailing={<Plus size={15} />} onClick={() => setOpen(true)}>Add webhook</Button>} />
          </div>
        </div>
      </div>
      <Drawer open={open} onClose={() => setOpen(false)} title="New webhook" subtitle="Create a secure URL to notify your app or web application of your choice.">
        <div style={{ display: 'flex', flexDirection: 'column', gap: 36 }}>
          <Field label="Name" required>{(f) => <TextInput id={f.id} />}</Field>
          <Field label="URL" required>{(f) => <TextInput id={f.id} placeholder="https://api.example.com" />}</Field>
          <Field label="Description">{(f) => <TextArea id={f.id} rows={3} placeholder="Type something..." />}</Field>
          <div className="drawer-sep" />
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start' }}>
            <div>
              <div style={{ fontWeight: 600, fontSize: 14 }} id="auth-l">Protect webhook URL with basic authentication</div>
              <div style={{ color: 'var(--text-muted)', marginTop: 6 }}>Add a username and password to secure your webhook URL.</div>
            </div>
            <Toggle checked={auth} onChange={setAuth} label="Protect webhook URL with basic authentication" />
          </div>
        </div>
      </Drawer>
    </div>
  );
}
