import { useState } from 'react';
import { ArrowRight, Check, RefreshCw, Unplug } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import type { Connection, SetupMode } from '@rl/shared';
import { Banner } from '../../ui/Banner';
import { Button } from '../../ui/Button';
import { Modal } from '../../ui/Modal';
import { JiraMark } from '../../ui/BrandIcons';
import { useToast } from '../../ui/Toast';
import { Ago, fmtTime, JrSection } from './common';
import { SetupDiagram } from './parts';
import { jira, useJiraRefresh } from './rpc';

export const CONSENT_PATH = '/oauth/atlassian/consent';

export function ConnectionTab({ conn, goTab }: { conn: Connection | null; goTab: (tab: string) => void }) {
  const nav = useNavigate();
  const toast = useToast();
  const refresh = useJiraRefresh();
  const [confirmOff, setConfirmOff] = useState(false);
  const [setup, setSetup] = useState<SetupMode | null>(conn?.setup ?? null);
  const [busy, setBusy] = useState(false);

  if (!conn) {
    return (
      <div className="card jr-hero">
        <span className="jr-hero-logo"><JiraMark size={40} /></span>
        <div>
          <h2>Connect to Jira</h2>
          <p>One Jira connection is used by every project in this workspace. You’ll choose the Jira site on the next screen.</p>
          <ul className="jr-points">
            <li><Check size={14} />Create and update Jira work items from Rocketlane tasks</li>
            <li><Check size={14} />Bring Jira changes back into Rocketlane</li>
            <li><Check size={14} />See every sync, and retry failures, in Logs</li>
          </ul>
          <Button size="lg" trailing={<ArrowRight size={15} />} onClick={() => nav(CONSENT_PATH)}>Log in to Jira</Button>
        </div>
      </div>
    );
  }

    const reconnect = () => nav(`${CONSENT_PATH}?reconnect=1`);
  const commit = async () => {
    if (!setup) return;
    setBusy(true);
    try {
      await jira('setSetup', setup);
      await refresh();
      if (setup === 'single') goTab('mapping');
      else toast.show('Saved. Project owners can now set up Jira on their project’s Jira page.', 'success');
    } catch (e) { toast.show((e as Error).message, 'error'); }
    setBusy(false);
  };
  const disconnect = async () => {
    try { await jira('disconnect'); await refresh(); toast.show('Jira disconnected. Mappings and project links are kept; syncing is paused.', 'info'); } catch (e) { toast.show((e as Error).message, 'error'); }
    setConfirmOff(false);
  };
  const choice = (v: SetupMode, title: string, desc: string, badge?: string) => (
    <label key={v} className={`jr-choice${setup === v ? ' is-on' : ''}`}>
      <input type="radio" name="jr-setup" checked={setup === v} onChange={() => setSetup(v)} />
      <span className="jr-choice-h"><span className="jr-choice-t">{title}</span>{badge && <span className="jr-badge">{badge}</span>}<span className={`jr-radio${setup === v ? ' is-on' : ''}`} /></span>
      <SetupDiagram kind={v} />
      <span className="jr-choice-s">{desc}</span>
    </label>
  );

  return (
    <>
      {conn.status === 'token_error' && (
        <div className="jr-banner"><Banner tone="danger" icon={<span />}>Jira access has expired or was revoked, so syncing is paused for every project. <button type="button" className="jr-link" onClick={reconnect}>Reconnect</button> to resume. Nothing is lost: mappings and links are kept.</Banner></div>
      )}
      {conn.status === 'disconnected' && (
        <div className="jr-banner"><Banner tone="warning" icon={<span />}>Jira is disconnected, so syncing is paused for every project. <button type="button" className="jr-link" onClick={reconnect}>Reconnect</button> to resume.</Banner></div>
      )}
      <section className="card" style={{ maxWidth: 940 }} data-testid="jira-connection-card">
        <div className="jr-card-h"><h2>Connection</h2><span className="jr-grow" />
          <Button size="sm" variant="secondary" leading={<RefreshCw size={13} />} onClick={reconnect}>Reconnect</Button>
          <Button size="sm" variant="secondary" className="jr-danger-btn" leading={<Unplug size={13} />} disabled={conn.status === 'disconnected'} onClick={() => setConfirmOff(true)}>Disconnect</Button>
        </div>
        <div className="jr-card-b">
          <dl className="jr-kv">
            <dt>Connected by</dt><dd>{conn.accountEmail}</dd>
            <dt>Connected since</dt><dd>{fmtTime(conn.connectedAt)}</dd>
            <dt>Permissions</dt><dd>{conn.permissionsOk ? <><Check size={14} className="jr-ok" />Can create and edit work items in linked spaces</> : <span className="jr-muted">Unavailable until you reconnect</span>}</dd>
            <dt>Last successful sync</dt><dd>{conn.lastSuccessAt ? <Ago ms={conn.lastSuccessAt} /> : 'Not yet'}</dd>
          </dl>
        </div>
      </section>
      <JrSection title="How projects connect to Jira" lead="Choose one. You can change it later; projects already linked keep their link." id="jr-setup">
        <div className="jr-choices" style={{ marginTop: 12 }}>
          {choice('single', 'One space for all projects', 'Every project links to the same Jira space, using one mapping you set up here. Each project usually becomes an Epic.', 'Recommended')}
          {choice('per_project', 'Each project connects to its own space', 'Project owners choose a space and map phases, tasks and subtasks on their project’s Jira page.')}
        </div>
      </JrSection>
      {setup === 'per_project' && <div className="jr-info">Project owners set up Jira on each project’s Jira page: the space, the mapping, field mapping and sync rules. Sync activity for every project shows in Logs.</div>}
      <div className="jr-actions">
        <Button disabled={!setup} loading={busy} onClick={commit}>{setup === 'single' ? 'Continue to Mapping' : 'Save changes'}</Button>
      </div>
      <Modal open={confirmOff} onClose={() => setConfirmOff(false)} title="Disconnect Jira?"
        actions={<><Button variant="secondary" onClick={() => setConfirmOff(false)}>Cancel</Button><Button variant="danger" onClick={disconnect}>Disconnect</Button></>}>
        <p style={{ margin: 0 }}>Syncing stops for every linked project. Mappings and links are kept, and nothing is deleted in Jira. Reconnect any time to resume.</p>
      </Modal>
    </>
  );
}
