import { useMemo, useState } from 'react';
import { AlertCircle, Link2, Plus, Search, Settings2, Unplug } from 'lucide-react';
import { Banner } from '../../../ui/Banner';
import { Button } from '../../../ui/Button';
import { EmptyState } from '../../../ui/EmptyState';
import { Modal } from '../../../ui/Modal';
import { SkeletonBlock } from '../../../ui/Skeleton';
import { StatusPill } from '../../../ui/StatusPill';
import { TextInput } from '../../../ui/TextInput';
import { avatarColor } from '../../../ui/colors';
import { cx } from '../../../ui/cx';
import { useToast } from '../../../ui/Toast';
import { useRun } from '../../../data/hooks';
import { fmtDate } from '../webhooks/api';
import { authLabel, disconnectApp, startConnect, useRefoldApps, type ConnectedAccount, type RefoldApp } from './api';

type Filter = 'all' | 'connected' | 'not';
const FILTERS: Array<{ id: Filter; label: string }> = [{ id: 'all', label: 'All' }, { id: 'connected', label: 'Connected' }, { id: 'not', label: 'Not connected' }];

function AppIcon({ app }: { app: RefoldApp }) {
  const [broken, setBroken] = useState(false);
  if (app.icon && !broken) return <img className="rf-icon" src={app.icon} alt="" onError={() => setBroken(true)} />;
  const initials = app.name.split(/\s+/).map((w) => w[0]).join('').slice(0, 2).toUpperCase();
  return <span className="rf-icon rf-icon-tile" style={{ background: avatarColor(app.slug) }} aria-hidden>{initials}</span>;
}

interface Target { app: RefoldApp; connection?: ConnectedAccount }

/** Integration catalog: search + filter chips + app cards. Connect redirects to Refold's hosted page. */
export function Catalog({ onConfigure }: { onConfigure: () => void }) {
  const q = useRefoldApps();
  const run = useRun();
  const toast = useToast();
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState<Filter>('all');
  const [busy, setBusy] = useState<string | null>(null);
  const [target, setTarget] = useState<Target | null>(null);
  const [removing, setRemoving] = useState(false);

  const apps = q.data ?? [];
  const shown = useMemo(() => apps.filter((a) =>
    (filter === 'all' || (filter === 'connected') === a.connected) &&
    (!search.trim() || `${a.name} ${a.slug}`.toLowerCase().includes(search.trim().toLowerCase()))), [apps, filter, search]);
  const counts = { all: apps.length, connected: apps.filter((a) => a.connected).length, not: apps.filter((a) => !a.connected).length };

  const connect = async (app: RefoldApp) => {
    setBusy(app.slug);
    try {
      const { hostedUrl } = await startConnect(app.slug);
      window.location.assign(hostedUrl);   // single-use, 5 minutes: go now, never store it
    } catch (e) { toast.show((e as Error).message, 'error'); setBusy(null); }
  };
  const confirmRemove = async () => {
    if (!target) return;
    setRemoving(true);
    const ok = await run(() => disconnectApp(target.app.slug, target.connection?.connection_id), { success: `${target.app.name} disconnected` });
    setRemoving(false);
    if (ok) setTarget(null);
  };

  return (
    <section className="rf-catalog" aria-label="Integration catalog">
      <div className="rf-catalog-head">
        <h2>Integration catalog</h2>
        <div className="rf-tools">
          <div className="rf-chips" role="group" aria-label="Filter integrations">
            {FILTERS.map((f) => (
              <button key={f.id} type="button" className={cx('rf-chip', filter === f.id && 'is-on')} aria-pressed={filter === f.id} onClick={() => setFilter(f.id)}>
                {f.label}{q.data && <span className="rf-chip-n">{counts[f.id]}</span>}
              </button>
            ))}
          </div>
          <TextInput className="rf-search" leading={<Search size={15} />} value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search integrations" aria-label="Search integrations" />
        </div>
      </div>

      {q.isError && (
        <div className="rf-error" data-testid="rf-error">
          <Banner tone="danger" icon={<AlertCircle size={16} />}>Could not load integrations from Refold. {(q.error as Error).message}</Banner>
          <Button variant="secondary" leading={<Settings2 size={15} />} onClick={onConfigure}>Configure</Button>
          <Button variant="ghost" onClick={() => void q.refetch()} loading={q.isFetching}>Retry</Button>
        </div>
      )}

      {q.isLoading && <div className="rf-grid" aria-busy>{Array.from({ length: 6 }, (_, i) => <SkeletonBlock key={i} h={150} />)}</div>}

      {q.data && shown.length === 0 && (
        <div className="card rf-empty">
          <EmptyState icon={<Link2 />} title={apps.length === 0 ? 'No integrations available' : 'No integrations match'}
            text={apps.length === 0 ? 'Refold returned no applications for this linked account.' : 'Try a different search or filter.'}
            action={apps.length > 0 ? <Button variant="secondary" onClick={() => { setSearch(''); setFilter('all'); }}>Clear filters</Button> : undefined} />
        </div>
      )}

      {shown.length > 0 && (
        <div className="rf-grid">
          {shown.map((a) => (
            <article key={a.slug} className="card rf-app" data-testid={`rf-app-${a.slug}`} data-connected={a.connected}>
              <header className="rf-app-head">
                <AppIcon app={a} />
                <div className="rf-app-name">
                  <h3>{a.name}</h3>
                  <span className="rf-auth">{authLabel(a.auth_type)}</span>
                </div>
                {a.connected && <StatusPill kind="done" dot label="Connected" />}
              </header>
              {a.connected && (
                <ul className="rf-conns">
                  {a.connected_accounts.map((c, i) => (
                    <li key={c.connection_id ?? i}>
                      <div><strong>{c.identifier ?? 'Connected account'}</strong>{c.connectedAt && <span>Connected {fmtDate(Date.parse(c.connectedAt))}</span>}</div>
                      {a.has_multi_auth_enabled && <Button size="sm" variant="ghost" aria-label={`Disconnect ${c.identifier ?? a.name}`} onClick={() => setTarget({ app: a, connection: c })}>Disconnect</Button>}
                    </li>
                  ))}
                </ul>
              )}
              <footer className="rf-app-actions">
                {!a.connected && <Button leading={<Plus size={15} />} loading={busy === a.slug} onClick={() => connect(a)}>Connect</Button>}
                {a.connected && a.has_multi_auth_enabled && <Button variant="secondary" leading={<Plus size={15} />} loading={busy === a.slug} onClick={() => connect(a)}>Add connection</Button>}
                {a.connected && !a.has_multi_auth_enabled && <Button variant="secondary" leading={<Unplug size={15} />} onClick={() => setTarget({ app: a, connection: a.connected_accounts[0] })}>Disconnect</Button>}
              </footer>
            </article>
          ))}
        </div>
      )}

      <Modal open={!!target} onClose={() => !removing && setTarget(null)} title={`Disconnect ${target?.app.name ?? ''}?`}
        actions={<><Button variant="secondary" onClick={() => setTarget(null)} disabled={removing}>Cancel</Button><Button variant="danger" loading={removing} onClick={confirmRemove}>Disconnect</Button></>}>
        <p className="rf-confirm">
          {target?.connection?.identifier ? <><b>{target.connection.identifier}</b> will be removed from {target.app.name}. </> : null}
          Rocketlane will lose access to {target?.app.name} through Refold until you connect it again.
        </p>
      </Modal>
    </section>
  );
}
