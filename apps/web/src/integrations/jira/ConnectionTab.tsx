import { useState } from 'react';
import { ArrowRight } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import type { Connection, SetupMode } from '@rl/shared';
import { Banner } from '../../ui/Banner';
import { Button } from '../../ui/Button';
import { Modal } from '../../ui/Modal';
import { Radio } from '../../ui/Radio';
import { useToast } from '../../ui/Toast';
import { Dot, fmtTime, JrSection, siteHost } from './common';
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
      <>
        <JrSection title="Connect to Jira" lead="One Jira connection is used by every project in this workspace. You’ll choose the Jira site on the next screen.">
          <Button size="lg" trailing={<ArrowRight size={15} />} onClick={() => nav(CONSENT_PATH)}>Log in to Jira</Button>
        </JrSection>
        <div className="jr-skel" /><div className="jr-skel" /><div className="jr-skel jr-half" /><div className="jr-skel jr-half" />
      </>
    );
  }

  const bad = conn.status !== 'connected';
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
  const opt = (v: SetupMode, title: string, desc: string) => (
    <Radio name="jr-setup" key={v} checked={setup === v} onChange={() => setSetup(v)} label={<span><span className="jr-rt">{title}</span><span className="jr-rs">{desc}</span></span>} />
  );

  return (
    <>
      {conn.status === 'token_error' && (
        <div className="jr-banner"><Banner tone="danger" icon={<span />}>Jira access has expired or was revoked, so syncing is paused for every project. <button type="button" className="jr-link" onClick={reconnect}>Reconnect</button> to resume. Nothing is lost: mappings and links are kept.</Banner></div>
      )}
      {conn.status === 'disconnected' && (
        <div className="jr-banner"><Banner tone="warning" icon={<span />}>Jira is disconnected, so syncing is paused for every project. <button type="button" className="jr-link" onClick={reconnect}>Reconnect</button> to resume.</Banner></div>
      )}
      <JrSection title="Connection">
        <div className="jr-card">
          <dl className="jr-kv">
            <dt>Status</dt><dd><Dot tone={bad ? (conn.status === 'token_error' ? 'bad' : 'off') : 'ok'} />{conn.status === 'connected' ? 'Connected' : conn.status === 'token_error' ? 'Token error' : 'Disconnected'}</dd>
            <dt>Jira account</dt><dd>{conn.accountEmail}</dd>
            <dt>Jira site</dt><dd>{siteHost(conn.site)}</dd>
            <dt>Permissions</dt><dd>{conn.permissionsOk ? <><span className="jr-ok">✓</span> Can create and edit work items in linked spaces</> : <span className="jr-muted">Unavailable until you reconnect</span>}</dd>
            <dt>Last successful sync</dt><dd>{fmtTime(conn.lastSuccessAt)}</dd>
          </dl>
        </div>
        <div className="jr-help">
          <button type="button" className="jr-link" onClick={reconnect}>Reconnect</button> &nbsp;·&nbsp;{' '}
          <button type="button" className="jr-link jr-danger" onClick={() => setConfirmOff(true)} disabled={conn.status === 'disconnected'}>Disconnect</button>
        </div>
      </JrSection>
      <JrSection title="How projects connect to Jira" lead="Choose one. You can change it later; projects already linked keep their link." id="jr-setup">
        {opt('single', 'One space for all projects', 'Every project links to the same Jira space, using one mapping you set up here. Each project usually becomes an Epic.')}
        {opt('per_project', 'Each project connects to its own space', 'Project owners choose a space and map phases, tasks and subtasks on their project’s Jira page.')}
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
