import { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { Plug, RefreshCw, Unplug } from 'lucide-react';
import { Button } from '../../ui/Button';
import { Modal } from '../../ui/Modal';
import { JiraMark } from '../../ui/BrandIcons';
import { StatusPill } from '../../ui/StatusPill';
import { useToast } from '../../ui/Toast';
import { useRun } from '../../data/hooks';
import { ConnectAppModal } from '../../screens/settings/integrations/ConnectAppModal';
import { disconnectApp, useRefoldApps, type ConnectedAccount, type RefoldApp } from '../../screens/settings/integrations/api';
import { relTime } from '../../screens/settings/webhooks/api';
import { jira } from './rpc';

const FALLBACK_APP: RefoldApp = { slug: 'jira', name: 'Jira', connected: false, connected_accounts: [] };
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

export interface JiraRefoldOptions {
  /** Whether Rocketlane already sees the Jira connection; polled for ~5 s after a Refold connect. Default: the sync engine's getConnection. */
  isConnected?: () => Promise<boolean>;
  /** Query keys to refresh once a connect or disconnect settles. Default: every 'jira' query. */
  refreshKeys?: unknown[][];
}

const defaultIsConnected = async () => (await jira('getConnection'))?.status === 'connected';

/**
 * The Jira connection as Refold sees it, plus the Connect / Reconnect / Disconnect flows (ConnectAppModal, confirm dialog).
 * Only `/app/refold/applications*` is called, apart from `opts.isConnected` and the local `disconnect(…, false)` path.
 */
export function useJiraRefold(opts: JiraRefoldOptions = {}) {
  const isConnected = opts.isConnected ?? defaultIsConnected;
  const refreshKeys = opts.refreshKeys ?? [['jira']];
  const qc = useQueryClient();
  const refreshAll = () => Promise.all(refreshKeys.map((queryKey) => qc.invalidateQueries({ queryKey })));
  const toast = useToast();
  const run = useRun();
  const apps = useRefoldApps();
  const app = apps.data?.find((a) => a.slug === 'jira') ?? FALLBACK_APP;
  const accounts = app.connected_accounts;
  const [connecting, setConnecting] = useState<{ connection?: ConnectedAccount; reconnect?: boolean } | null>(null);
  const [leaving, setLeaving] = useState<{ connection?: ConnectedAccount; refold: boolean } | null>(null);
  const [busy, setBusy] = useState(false);

  /** After a Refold connect, the server derives the Jira connection: refresh and poll `isConnected` for up to ~5 s. */
  const afterConnect = async () => {
    await qc.invalidateQueries({ queryKey: ['refold'] });
    for (let i = 0; i < 5; i++) {
      try { if (await isConnected()) break; } catch { /* keep polling */ }
      await wait(1000);
    }
    await refreshAll();
  };

  const confirmDisconnect = async () => {
    if (!leaving) return;
    setBusy(true);
    if (leaving.refold) {
      const ok = await run(() => disconnectApp('jira', leaving.connection?.connection_id), { success: 'Jira disconnected. Sync is paused and project links no longer resolve.' });
      if (ok) await refreshAll();
    } else {
      try { await jira('disconnect'); await qc.invalidateQueries({ queryKey: ['jira'] }); toast.show('Jira disconnected. Mappings and project links are kept; syncing is paused.', 'info'); } catch (e) { toast.show((e as Error).message, 'error'); }
    }
    setBusy(false);
    setLeaving(null);
  };

  const modals = (
    <>
      {connecting && <ConnectAppModal app={app} connection={connecting.connection} reconnect={connecting.reconnect} onConnected={() => void afterConnect()} onClose={() => setConnecting(null)} />}
      <Modal open={!!leaving} onClose={() => !busy && setLeaving(null)} title="Disconnect Jira?"
        actions={<><Button variant="secondary" onClick={() => setLeaving(null)} disabled={busy}>Cancel</Button><Button variant="danger" leading={<Unplug size={14} />} loading={busy} onClick={() => void confirmDisconnect()}>Disconnect</Button></>}>
        <p style={{ margin: 0 }}>
          {leaving?.connection?.identifier ? <><b>{leaving.connection.identifier}</b> will be removed from Jira. </> : null}
          Syncing stops for every linked project, and project links stop resolving until you connect Jira again. Mappings are kept, and nothing is deleted in Jira.
        </p>
      </Modal>
    </>
  );
  return {
    app, accounts, loading: apps.isLoading, hasRefold: accounts.length > 0,
    activeRefold: accounts.some((c) => c.status == null || c.status === 'active'),
    connect: (connection?: ConnectedAccount, reconnect = false) => setConnecting({ connection, reconnect }),
    disconnect: (connection?: ConnectedAccount, refold = true) => setLeaving({ connection, refold }),
    modals,
  };
}
export type JiraRefold = ReturnType<typeof useJiraRefold>;

/** Shown when Jira has no connection: the primary action opens the Refold connect modal (Site Name, then the OAuth popup). */
export function ConnectJiraPanel({ rf }: { rf: JiraRefold }) {
  return (
    <div className="card jr-hero" data-testid="jira-connect-panel">
      <span className="jr-hero-logo"><JiraMark size={40} /></span>
      <div>
        <h2>Connect Jira</h2>
        <p>Rocketlane connects to Jira through Refold. Enter your Jira site name, then approve access in the window that opens. One connection is used by every project in this workspace.</p>
        <Button size="lg" leading={<Plug size={16} />} onClick={() => rf.connect()}>Connect Jira</Button>
      </div>
      {rf.modals}
    </div>
  );
}

const ok = (c: ConnectedAccount) => c.status == null || c.status === 'active';

/** The Refold connection(s) behind this Jira page: identifier, auth profile, connected time and status, with Reconnect and Disconnect. */
export function RefoldConnections({ rf }: { rf: JiraRefold }) {
  return (
    <ul className="jr-rf-conns" data-testid="jira-refold-connections">
      {rf.accounts.map((c, i) => {
        const who = c.identifier ?? 'Jira account';
        return (
          <li key={c.connection_id ?? i} data-status={c.status ?? 'active'}>
            <div className="jr-rf-info">
              <strong>{who}{ok(c) ? <StatusPill kind="done" dot label="Active" /> : <StatusPill kind="blocked" dot label="Needs reconnect" />}</strong>
              <span>{[c.auth_profile_name && `Auth profile: ${c.auth_profile_name}`, c.connectedAt && `Connected ${relTime(Date.parse(c.connectedAt))}`].filter(Boolean).join(' · ')}</span>
            </div>
            <div className="jr-rf-actions">
              <Button size="sm" variant="warning" leading={<RefreshCw size={13} />} aria-label={`Reconnect ${who}`} onClick={() => rf.connect(c)}>Reconnect</Button>
              <Button size="sm" variant="danger-outline" leading={<Unplug size={13} />} aria-label={`Disconnect ${who}`} onClick={() => rf.disconnect(c)}>Disconnect</Button>
            </div>
          </li>
        );
      })}
    </ul>
  );
}
