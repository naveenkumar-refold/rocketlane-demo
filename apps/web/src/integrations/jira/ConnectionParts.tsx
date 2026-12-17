import type { ReactNode } from 'react';
import { ArrowRight } from 'lucide-react';
import type { SetupMode } from '@rl/shared';
import { Skeleton } from '../../ui/Skeleton';
import './jira.css';

/** Pieces of the Jira page's Connection tab (prototype slides 1 and 3), shared by Settings → Integrations → Jira and the Rocketlane app. */

/** Not connected (prototype slide 1): one connection for the workspace; "Log in to Jira" opens Refold's connect. */
export function ConnectJiraSection({ onConnect, disabled, children }: { onConnect: () => void; disabled?: boolean; children?: ReactNode }) {
  return (
    <div className="jr-proto" data-testid="jira-connect-panel">
      <div className="jr-sec">
        <h2>Connect to Jira</h2>
        <p className="jr-lead">One Jira connection is used by every project in this workspace. You’ll choose the Jira site on the next screen.</p>
        <button type="button" className="jr-btn-black" onClick={onConnect} disabled={disabled}>Log in to Jira <ArrowRight size={15} /></button>
      </div>
      <div className="jr-divider" role="separator" />
      <div className="jr-skel-stack" aria-hidden><Skeleton h={40} r={8} /><Skeleton h={40} r={8} /><div className="jr-skel-row"><Skeleton h={40} r={8} /><Skeleton h={40} r={8} /></div></div>
      {children}
    </div>
  );
}

/** "Connection": Status / Jira account / Jira site (and Permissions when known), then Reconnect · Disconnect. */
export function JiraConnectionCard({ healthy, statusLabel, account, site, permissions, onReconnect, onDisconnect }: {
  healthy: boolean; statusLabel: string; account: ReactNode; site: ReactNode; permissions?: ReactNode; onReconnect: () => void; onDisconnect: () => void;
}) {
  return (
    <div className="jr-sec">
      <h2>Connection</h2>
      <div className="jr-kv-card" data-testid="jira-connection-card">
        <dl className="jr-kv">
          <dt>Status</dt><dd><span className={`jr-dot ${healthy ? 'is-ok' : 'is-bad'}`} />{statusLabel}</dd>
          <dt>Jira account</dt><dd>{account}</dd>
          <dt>Jira site</dt><dd>{site}</dd>
          {permissions !== undefined && <><dt>Permissions</dt><dd>{permissions}</dd></>}
        </dl>
      </div>
      <div className="jr-conn-links">
        <button type="button" className="jr-link" onClick={onReconnect}>Reconnect</button>
        <span className="jr-muted">·</span>
        <button type="button" className="jr-link is-danger" onClick={onDisconnect}>Disconnect</button>
      </div>
    </div>
  );
}

/** "How projects connect to Jira": one space for all projects, or each project picks its own. */
export function SetupChoice({ value, onChange }: { value: SetupMode | null; onChange: (v: SetupMode) => void }) {
  const opt = (v: SetupMode, title: string, desc: string) => (
    <label className="jr-radio-row" key={v}>
      <input type="radio" name="jr-setup" checked={value === v} onChange={() => onChange(v)} />
      <span><span className="jr-radio-t">{title}</span><span className="jr-radio-s">{desc}</span></span>
    </label>
  );
  return (
    <div className="jr-sec" id="jr-setup">
      <h2>How projects connect to Jira</h2>
      <p className="jr-lead">Choose one. You can change it later; projects already linked keep their link.</p>
      <div className="jr-radios">
        {opt('single', 'One space for all projects', 'Every project links to the same Jira space, using one mapping you set up here. Each project usually becomes an Epic.')}
        {opt('per_project', 'Each project connects to its own space', 'Project owners choose a space and map phases, tasks and subtasks on their project’s Jira page.')}
      </div>
    </div>
  );
}

export const setupSavedMessage = (mode: SetupMode) => (mode === 'per_project'
  ? 'Saved. Project owners can now set up Jira on their project’s Jira page.'
  : 'Saved. Set up the mapping for every project.');
