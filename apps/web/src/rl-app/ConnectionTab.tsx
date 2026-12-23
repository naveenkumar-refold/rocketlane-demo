import { useEffect, useState, type ReactNode } from 'react';
import { AlertCircle } from 'lucide-react';
import { useQueryClient } from '@tanstack/react-query';
import type { SetupMode } from '@rl/shared';
import { Banner } from '../ui/Banner';
import { Button } from '../ui/Button';
import { useToast } from '../ui/Toast';
import { siteHost } from '../integrations/jira/common';
import { ConnectJiraSection, JiraConnectionCard, SetupChoice, setupSavedMessage } from '../integrations/jira/ConnectionParts';
import type { JiraRefold } from '../integrations/jira/RefoldConnection';
import { CONNECTION_KEY, saveSetup, type RlConnectionView, type RlJiraWebhook } from './api';

/** The app's Connection tab: Log in to Jira (Refold connect), or the connection card plus "How projects connect to Jira" saved with PUT /app/rl/setup. */
export function ConnectionTab({ view, rf, onSaved }: { view: RlConnectionView; rf: JiraRefold; onSaved: (mode: SetupMode) => void }) {
  const notConfigured = !view.refold.configured && (
    <Banner tone="danger" icon={<AlertCircle size={16} />}>
      <span data-testid="rl-app-refold-missing">This installation’s Refold settings are missing or invalid, so Jira can’t be reached. Ask an admin to check the app’s installation settings.{view.refold.error ? <> ({view.refold.error})</> : null}</span>
    </Banner>
  );
  if (view.jira.status === 'not_connected') {
    return (
      <div className="jr-proto">
        {notConfigured}
        {rf.activeRefold && view.refold.configured
          ? <Banner tone="info" icon={<span />}>Jira is connected in Refold. Rocketlane is picking the connection up; this page refreshes by itself.</Banner>
          : <ConnectJiraSection onConnect={() => rf.connect()} disabled={!view.refold.configured}>{rf.modals}</ConnectJiraSection>}
      </div>
    );
  }
  return <ConnectedSection view={view} rf={rf} onSaved={onSaved} banner={notConfigured} />;
}

function ConnectedSection({ view, rf, onSaved, banner }: { view: RlConnectionView; rf: JiraRefold; onSaved: (mode: SetupMode) => void; banner: ReactNode }) {
  const toast = useToast();
  const qc = useQueryClient();
  const [setup, setSetup] = useState<SetupMode | null>(view.setup);
  const [busy, setBusy] = useState(false);
  useEffect(() => { setSetup(view.setup); }, [view.setup]);
  const account = rf.accounts.find((c) => c.connection_id && c.connection_id === view.jira.connectionId) ?? rf.accounts[0];
  const healthy = view.jira.status === 'connected';
  const reconnect = () => rf.connect(account, true);
  const disconnect = () => rf.disconnect(account);

  const save = async () => {
    if (!setup) return;
    setBusy(true);
    try {
      const next = await saveSetup(setup);
      if (next) qc.setQueryData(CONNECTION_KEY, next);
      await qc.invalidateQueries({ queryKey: CONNECTION_KEY });
      toast.show(setupSavedMessage(setup), 'success');
      onSaved(setup);
    } catch (e) { toast.show((e as Error).message, 'error'); }
    setBusy(false);
  };

  return (
    <div className="jr-proto" data-testid="jira-connected">
      {banner}
      {!healthy && <div className="jr-banner"><Banner tone="warning" icon={<span />}>Jira is disconnected, so syncing is paused for every project. <button type="button" className="jr-link" onClick={reconnect}>Reconnect</button> to resume.</Banner></div>}
      <JiraConnectionCard
        healthy={healthy}
        statusLabel={healthy ? 'Connected' : 'Disconnected'}
        account={view.jira.account ?? account?.identifier ?? <span className="jr-muted">Unknown</span>}
        site={view.jira.site ? siteHost(view.jira.site) : <span className="jr-muted">Unknown</span>}
        onReconnect={reconnect}
        onDisconnect={disconnect}
      />
      {view.webhook && <WebhookLine hook={view.webhook} />}
      <div className="jr-divider" role="separator" />
      <SetupChoice value={setup} onChange={setSetup} />
      {setup === 'per_project' && (
        <Banner tone="info" icon={<span />}>
          <span data-testid="rl-app-per-project-note">Each project sets up its own Jira space and mapping: open the project and use its <b>Jira</b> tab, then <b>Link to Jira</b>. Projects use this Jira connection.</span>
        </Banner>
      )}
      <div className="jr-divider" role="separator" />
      <div className="jr-proto-actions">
        <Button variant="primary" disabled={!setup || setup === view.setup} loading={busy} onClick={() => void save()} data-testid="jira-setup-save">Save changes</Button>
      </div>
      {rf.modals}
    </div>
  );
}

/** The Jira admin webhook that tells Refold about changes in Jira (made from the installation's "Jira webhook URL"). */
function WebhookLine({ hook }: { hook: RlJiraWebhook }) {
  const host = (u: string | null) => { try { return u ? new URL(u).host : ''; } catch { return ''; } };
  if (hook.status === 'not_connected') return null;
  if (hook.status === 'off') return <p className="jr-muted" data-testid="rl-jira-webhook">Jira webhook: not set up. Add a <b>Jira webhook URL</b> in the app's settings to have Jira send its changes.</p>;
  if (hook.status === 'needs_admin') return <p className="jr-muted" data-testid="rl-jira-webhook">Jira webhook: add a <b>Jira admin email</b> and <b>Jira admin API token</b> in the app's settings, so the app can create it in Jira.</p>;
  if (hook.status === 'failed') {
    return <Banner tone="warning" icon={<span />}><span data-testid="rl-jira-webhook">The Jira webhook could not be set up: {hook.error}. It is tried again when this page loads (at most hourly).</span></Banner>;
  }
  return (
    <p className="jr-muted" data-testid="rl-jira-webhook">
      Jira webhook active{hook.id != null ? ` (#${hook.id})` : ''}: every change {hook.jql ? <>in <code>{hook.jql}</code> </> : 'in every space '}is sent to {host(hook.url)}.
      {hook.skipped?.length ? <> Your Jira site doesn't offer {hook.skipped.join(', ')}, so those are left out.</> : null}
    </p>
  );
}
