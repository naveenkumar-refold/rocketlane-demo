import { useEffect, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { useMe } from '../../data/hooks';
import { Select } from '../../ui/Select';
import { jira, useJira, useJiraRefresh } from '../../integrations/jira/rpc';
import '../../integrations/jira/jira.css';

const BACK = '/settings/integrations/advanced-jira';

/** /oauth/atlassian/consent: a mock of Atlassian's authorization page. Accept connects (site picker, then a confirm step when switching sites). */
export function AtlassianConsentScreen() {
  const nav = useNavigate();
  const [params] = useSearchParams();
  const refresh = useJiraRefresh();
  const me = useMe();
  const sites = useJira('listSites', []);
  const conn = useJira('getConnection', []);
  const [site, setSite] = useState<string | null>(null);
  const [confirm, setConfirm] = useState<{ from: string; to: string } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const reconnecting = params.get('reconnect') === '1' && Boolean(conn.data);

  useEffect(() => {
    if (site || !sites.data?.length) return;
    const cur = sites.data.find((s) => s.url === conn.data?.site);
    setSite((cur ?? sites.data[0]!).id);
  }, [sites.data, conn.data, site]);

  const initials = me.data ? `${me.data.firstName[0] ?? ''}${me.data.lastName?.[0] ?? ''}`.toUpperCase() : 'SC';
  const siteUrl = (id: string | null) => sites.data?.find((s) => s.id === id)?.url ?? '';

  const done = async () => { await refresh(); nav(BACK); };
  const accept = async (confirmed = false) => {
    if (!site) return;
    setBusy(true); setError(null);
    try {
      if (reconnecting && siteUrl(site) === conn.data!.site) await jira('reconnect');
      else await jira('completeConnect', site, confirmed ? { confirm: true } : undefined);
      await done();
    } catch (e) {
      const msg = (e as Error).message;
      if (/confirmation/i.test(msg) && conn.data) setConfirm({ from: conn.data.site, to: siteUrl(site) });
      else setError(msg);
    }
    setBusy(false);
  };

  return (
    <div className="atl-page">
      <div className="atl-top"><span className="atl-word">ATLASSIAN</span><span className="atl-av">{initials}</span></div>
      <div className="atl-pair"><span className="atl-b atl-rl">RL</span><span className="atl-sw">⇄</span><span className="atl-b atl-at">A</span></div>
      {confirm ? (
        <>
          <h2>Switch to a different Jira site?</h2>
          <div className="atl-body">
            <p className="atl-help">Rocketlane is connected to <b>{confirm.from}</b>. Connecting <b>{confirm.to}</b> instead means existing project links and mappings no longer resolve, because their work items live on the old site.</p>
            <div className="atl-btns"><button className="atl-btn atl-ghost" onClick={() => setConfirm(null)}>Back</button><button className="atl-btn atl-primary" disabled={busy} onClick={() => accept(true)}>Switch site</button></div>
          </div>
        </>
      ) : (
        <>
          <h2>Rocketlane is requesting access to your Atlassian account.</h2>
          <div className="atl-body">
            <div className="atl-l">Install app on <span className="atl-req">*</span></div>
            <div className="atl-site"><Select value={site} onChange={setSite} aria-label="Install app on" options={(sites.data ?? []).map((s) => ({ value: s.id, label: s.url }))} /></div>
            <div className="atl-help"><b>Important:</b> By granting access, you allow this app to act on your behalf across all Atlassian sites where you have access and this app is installed.</div>
            <div className="atl-scopes">
              <div><b>In Jira, it would like to:</b></div>
              <div className="atl-g">Manage</div><div className="atl-s">jira-configuration, jira-project, jira-webhook</div>
              <div className="atl-g">View</div><div className="atl-s">jira-user, jira-work</div>
              <div className="atl-g">Update</div><div className="atl-s">jira-work</div>
            </div>
            <div className="atl-foot">By accepting this app, you agree to Rocketlane’s privacy policy and terms of use.</div>
            {error && <div className="atl-err">{error}</div>}
            <div className="atl-btns"><button className="atl-btn atl-ghost" onClick={() => nav(BACK)}>Cancel</button><button className="atl-btn atl-primary" disabled={busy || !site} onClick={() => accept()}>Accept</button></div>
          </div>
        </>
      )}
    </div>
  );
}
