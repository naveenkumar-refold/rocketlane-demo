import { useEffect, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { ArrowLeftRight } from 'lucide-react';
import { JiraMark, RocketlaneMark } from '../../ui/BrandIcons';
import { Button } from '../../ui/Button';
import { Select } from '../../ui/Select';
import { jira, useJira, useJiraRefresh } from '../../integrations/jira/rpc';
import '../../integrations/jira/jira.css';

const BACK = '/settings/integrations/advanced-jira';

/** /oauth/atlassian/consent: a mock of Atlassian's authorization page. Accept connects (site picker, then a confirm step when switching sites). */
export function AtlassianConsentScreen() {
  const nav = useNavigate();
  const [params] = useSearchParams();
  const refresh = useJiraRefresh();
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
      <div className="atl-card">
        <div className="atl-pair"><span className="atl-b atl-rl"><RocketlaneMark size={28} /></span><span className="atl-sw"><ArrowLeftRight size={16} /></span><span className="atl-b atl-at"><JiraMark size={28} /></span></div>
        {confirm ? (
          <>
            <h2>Switch to a different Jira site?</h2>
            <p className="atl-help" style={{ marginTop: 0 }}>Rocketlane is connected to <b>{confirm.from}</b>. Connecting <b>{confirm.to}</b> instead means existing project links and mappings no longer resolve, because their work items live on the old site.</p>
            <div className="atl-btns"><Button variant="secondary" onClick={() => setConfirm(null)}>Back</Button><Button disabled={busy} loading={busy} onClick={() => accept(true)}>Switch site</Button></div>
          </>
        ) : (
          <>
            <h2>Rocketlane is requesting access to your Atlassian account.</h2>
            <div className="atl-l">Install app on <span className="atl-req">*</span></div>
            <Select value={site} onChange={setSite} aria-label="Install app on" options={(sites.data ?? []).map((s) => ({ value: s.id, label: s.url }))} />
            <div className="atl-help"><b>Important:</b> By granting access, you allow this app to act on your behalf across all Atlassian sites where you have access and this app is installed.</div>
            <div className="atl-scopes">
              <div className="atl-scopes-h">In Jira, it would like to:</div>
              <div className="atl-scope"><b>Manage</b><span>jira-configuration, jira-project, jira-webhook</span></div>
              <div className="atl-scope"><b>View</b><span>jira-user, jira-work</span></div>
              <div className="atl-scope"><b>Update</b><span>jira-work</span></div>
            </div>
            {error && <div className="atl-err">{error}</div>}
            <div className="atl-btns"><Button variant="secondary" onClick={() => nav(BACK)}>Cancel</Button><Button disabled={busy || !site} loading={busy} onClick={() => accept()}>Accept</Button></div>
            <div className="atl-foot">By accepting this app, you agree to Rocketlane’s privacy policy and terms of use.</div>
          </>
        )}
      </div>
    </div>
  );
}
