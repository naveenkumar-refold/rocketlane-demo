import { useEffect, useId, useRef, useState, type FormEvent } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { AlertCircle, Loader2, Plug, RefreshCw } from 'lucide-react';
import { Banner } from '../../../ui/Banner';
import { Button } from '../../../ui/Button';
import { Field } from '../../../ui/Field';
import { Modal } from '../../../ui/Modal';
import { Select } from '../../../ui/Select';
import { SkeletonBlock } from '../../../ui/Skeleton';
import { TextInput } from '../../../ui/TextInput';
import { useToast } from '../../../ui/Toast';
import { AppIcon } from './AppIcon';
// The dialog's own styles (icon size, title, form), so it looks right wherever it is used, e.g. in the Rocketlane app.
import '../integrations.css';
import { fetchApp, submitConnect, useConnectForm, type ConnectedAccount, type RefoldApp } from './api';

const POLL_MS = 3000;
const GIVE_UP_MS = 180_000;
const CLOSED_GRACE_MS = 6000;
const POPUP_NAME = 'refold-oauth';
const BLOCKED = 'Your browser blocked the popup. Allow popups for this site and try again.';

/** `${connection_id}|${connectedAt}` of every active OAuth connection: what "new" is measured against. */
const snapshot = (a: RefoldApp) => new Set(a.connected_accounts.filter((c) => c.status === 'active' && c.auth_type === 'oauth2').map((c) => `${c.connection_id}|${c.connectedAt}`));
const active = (a: RefoldApp) => a.connected_accounts.filter((c) => c.status === 'active');

/** Refold SDK's rule: a new active connection (the same one when reconnecting); a single-auth app with none before just needs one. */
function succeeded(a: RefoldApp, before: Set<string>, hadActive: boolean, connectionId?: string) {
  const fresh = active(a).filter((c) => !before.has(`${c.connection_id}|${c.connectedAt}`));
  if (connectionId) return fresh.some((c) => c.connection_id === connectionId);
  if (a.has_multi_auth_enabled || hadActive) return fresh.length > 0;
  return active(a).length > 0;
}

type Phase = 'form' | 'waiting' | 'closed';

/**
 * Connect (or Reconnect) one Refold app in place of Refold's hosted portal: asks for the app's connection fields,
 * has the server get the authorization URL, opens it in a popup and polls until the new connection shows up.
 */
export function ConnectAppModal({ app, connection, onClose, onConnected, reconnect: forceReconnect, authProfileId }: { app: RefoldApp; connection?: ConnectedAccount; onClose: () => void; onConnected?: () => void; reconnect?: boolean; authProfileId?: string | null }) {
  const qc = useQueryClient();
  const toast = useToast();
  const formId = useId();
  const q = useConnectForm(app.slug);
  const form = q.data;
  const reconnect = Boolean(connection) || Boolean(forceReconnect);
  const [values, setValues] = useState<Record<string, string>>({});
  const [profileId, setProfileId] = useState<string | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const [phase, setPhase] = useState<Phase>('form');
  const [busy, setBusy] = useState(false);
  const popup = useRef<Window | null>(null);
  const timer = useRef<ReturnType<typeof setInterval> | null>(null);
  const done = useRef(false);

  useEffect(() => {
    if (!form) return;
    const has = (id?: string | null) => (id && form.profiles.some((p) => p.id === id) ? id : undefined);
    const mine = has(connection?.auth_profile_id) ?? has(authProfileId);
    setProfileId(mine ?? (form.profiles.find((p) => p.isDefault) ?? form.profiles[0])?.id ?? null);
  }, [form, connection, authProfileId]);

  const stop = () => { if (timer.current) clearInterval(timer.current); timer.current = null; };
  const closePopup = () => { try { popup.current?.close(); } catch { /* already gone */ } popup.current = null; };
  useEffect(() => () => { stop(); if (!done.current) closePopup(); }, []);

  const finish = () => {
    done.current = true; stop(); closePopup();
    void qc.invalidateQueries({ queryKey: ['refold'] });
    toast.show(`${app.name} connected`, 'success');
    onConnected?.();
    onClose();
  };
  const cancel = () => { stop(); closePopup(); onClose(); };

  const watch = (before: Set<string>, hadActive: boolean) => {
    const started = Date.now();
    let closedAt: number | null = null;
    setPhase('waiting');
    timer.current = setInterval(async () => {
      let latest: RefoldApp | null = null;
      try { latest = await fetchApp(app.slug); } catch { /* keep trying until the deadline */ }
      if (done.current || !timer.current) return;
      if (latest && succeeded(latest, before, hadActive, connection?.connection_id)) return finish();
      if (popup.current?.closed) closedAt ??= Date.now(); else closedAt = null;
      if (closedAt && Date.now() - closedAt >= CLOSED_GRACE_MS) { stop(); setError('The authorization window was closed before finishing.'); setPhase('closed'); }
      else if (Date.now() - started >= GIVE_UP_MS) { stop(); closePopup(); setError('Timed out waiting for the authorization to finish.'); setPhase('closed'); }
    }, POLL_MS);
  };

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!form || busy) return;
    const trimmed = Object.fromEntries(form.fields.map((f) => [f.name, (values[f.name] ?? '').trim()]));
    const missing = Object.fromEntries(form.fields.filter((f) => f.required && !trimmed[f.name]).map((f) => [f.name, `${f.label} is required`]));
    setErrors(missing); setError(null);
    if (Object.keys(missing).length) return;

    // Open the popup synchronously, inside the click: after an await the browser would block it.
    let win: Window | null = null;
    if (form.flow === 'oauth') {
      win = window.open('', POPUP_NAME, 'popup,width=620,height=760');
      if (!win) { setError(BLOCKED); return; }
      try { win.document.body.innerHTML = '<p style="font:14px system-ui,sans-serif;padding:24px;color:#6b7280">Connecting…</p>'; } catch { /* cross-origin already */ }
      popup.current = win;
    }
    setBusy(true);
    try {
      const [before, res] = await Promise.all([
        form.flow === 'oauth' ? fetchApp(app.slug).catch(() => app) : Promise.resolve(app),
        submitConnect(app.slug, { fields: Object.fromEntries(Object.entries(trimmed).filter(([, v]) => v)), authProfileId: profileId ?? undefined, connectionId: connection?.connection_id }),
      ]);
      if (res.authUrl && win) {
        win.location.href = new URL(res.authUrl, window.location.href).href;
        watch(snapshot(before), active(before).length > 0);
      } else if (res.connected) {
        finish();
      } else {
        closePopup();
        setError('Refold could not complete the connection. Check the details and try again.');
      }
    } catch (err) {
      closePopup();
      const field = (err as { field?: string }).field?.replace(/^fields\./, '');
      if (field && form.fields.some((f) => f.name === field)) setErrors({ [field]: (err as Error).message }); else setError((err as Error).message);
    }
    setBusy(false);
  };

  const title = <span className="rf-modal-title"><AppIcon app={{ ...app, icon: app.icon ?? form?.icon }} />{reconnect ? 'Reconnect' : 'Connect'} {app.name}</span>;
  const waiting = phase === 'waiting';
  return (
    <Modal open onClose={cancel} title={title} width={480}
      actions={waiting ? <Button variant="secondary" onClick={cancel}>Cancel</Button> : <>
        <Button variant="secondary" onClick={cancel}>Cancel</Button>
        {phase === 'closed' ? <Button key="retry" onClick={() => { setError(null); setPhase('form'); }}>Try again</Button>
          : <Button key="go" type="submit" form={formId} variant={reconnect ? 'warning' : 'primary'} leading={reconnect ? <RefreshCw size={14} /> : <Plug size={14} />} loading={busy} disabled={!form}>{reconnect ? 'Reconnect' : 'Connect'}</Button>}
      </>}>
      {waiting ? (
        <div className="rf-waiting" role="status" data-testid="rf-waiting">
          <Loader2 size={28} className="rf-spin" aria-hidden />
          <p>Waiting for authorization in the other window…</p>
          <span>Finish signing in to {app.name}. This closes by itself once the connection is active.</span>
        </div>
      ) : (
        <form id={formId} className="rf-form" onSubmit={submit} noValidate>
          {q.isLoading && <SkeletonBlock h={64} />}
          {q.isError && <Banner tone="danger" icon={<AlertCircle size={16} />}>Could not load the connection form. {(q.error as Error).message}</Banner>}
          {form && <p className="rf-connect-intro">
            {form.flow === 'oauth' ? `You will sign in to ${app.name} in a new window to approve access.` : `Enter the details Rocketlane needs to reach ${app.name}.`}
          </p>}
          {form && form.profiles.length > 1 && (
            <Field label="Auth profile" help="The credentials set Refold uses for this connection.">
              {(f) => <Select id={f.id} aria-label="Auth profile" value={profileId} onChange={setProfileId} options={form.profiles.map((p) => ({ value: p.id, label: p.name, description: p.isDefault ? 'Default' : undefined }))} />}
            </Field>
          )}
          {form?.fields.map((f) => (
            <Field key={f.name} label={f.label} required={f.required} error={errors[f.name]}>
              {(ids) => f.type === 'select'
                ? <Select id={ids.id} aria-label={f.label} value={values[f.name] ?? null} invalid={ids.invalid} placeholder={f.placeholder ?? 'Select…'}
                    onChange={(v) => setValues((x) => ({ ...x, [f.name]: v }))} options={f.options ?? []} />
                : <TextInput id={ids.id} aria-describedby={ids.describedBy} invalid={ids.invalid} type={f.type === 'password' ? 'password' : 'text'} autoComplete={f.type === 'password' ? 'new-password' : 'off'}
                    value={values[f.name] ?? ''} placeholder={f.placeholder} onChange={(e) => setValues((x) => ({ ...x, [f.name]: e.target.value }))} />}
            </Field>
          ))}
          {error && <Banner tone="danger" icon={<AlertCircle size={16} />}>{error}</Banner>}
        </form>
      )}
    </Modal>
  );
}
