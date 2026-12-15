import { Settings2 } from 'lucide-react';
import { Link } from 'react-router-dom';
import { Button } from '../../../ui/Button';
import { Skeleton } from '../../../ui/Skeleton';
import { StatusPill } from '../../../ui/StatusPill';
import { useToast } from '../../../ui/Toast';
import { useQueryClient } from '@tanstack/react-query';
import { ConfigureDrawer } from './ConfigureDrawer';
import { useRefoldSettings, type RefoldSettings } from './api';
import { useRefoldProject } from '../../../integrations/jira/refoldProject';

/** Connection summary for Refold, with a Configure drawer. The drawer is controlled so the catalog's error banner can open it too. */
export function RefoldPanel({ open, onOpen, onClose }: { open: boolean; onOpen: () => void; onClose: () => void }) {
  const q = useRefoldSettings();
  const qc = useQueryClient();
  const toast = useToast();
  const s = q.data;
  const pv = useRefoldProject().data;
  const nFields = pv?.fields.filter((f) => !f.hidden).length ?? 0;
  const saved = async (next: RefoldSettings) => {
    onClose();
    await qc.invalidateQueries({ queryKey: ['refold'] });
    toast.show(`Refold settings saved (${next.mode === 'live' ? 'live' : 'mock'} mode)`, 'success');
  };
  return (
    <section className="card rf-panel" data-testid="refold-panel">
      <div className="rf-panel-head">
        <div>
          <div className="rf-panel-title">Refold connection {s && <StatusPill kind={s.mode === 'live' ? 'done' : 'neutral'} dot label={s.mode === 'live' ? 'Live' : 'Mock'} />}</div>
          <p>Integrations below are powered by Refold for this workspace.</p>
        </div>
        <Button variant="secondary" leading={<Settings2 size={15} />} onClick={onOpen} disabled={!s}>Configure</Button>
      </div>
      {!s ? <Skeleton h={18} w="60%" /> : (
        <dl className="rf-facts">
          <div><dt>Base URL</dt><dd>{s.baseUrl}</dd></div>
          <div><dt>Linked account</dt><dd>{s.linkedAccountName} <span className="rf-mono">{s.linkedAccountId}</span></dd></div>
          <div><dt>API key</dt><dd className="rf-mono">{s.apiKeySet ? `•••• ${s.apiKeyLast4}` : 'Not set'}</dd></div>
          <div><dt>Environment</dt><dd>{s.environment === 'production' ? 'Production' : 'Test'}</dd></div>
        </dl>
      )}
      {pv?.found && pv.project && (
        <p className="rf-project-line" data-testid="rf-project-summary">
          <Link to="/settings/integrations/jira/project">Project: {pv.project.name} · {pv.apps.length} {pv.apps.length === 1 ? 'app' : 'apps'} · {nFields} config {nFields === 1 ? 'field' : 'fields'} · {pv.workflows.length} {pv.workflows.length === 1 ? 'workflow' : 'workflows'}</Link>
        </p>
      )}
      {s && <ConfigureDrawer open={open} settings={s} onClose={onClose} onSaved={saved} />}
    </section>
  );
}
