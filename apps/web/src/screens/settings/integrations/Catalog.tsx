import { useMemo, useState } from 'react';
import { AlertCircle, Link2, Plug, Plus, RefreshCw, Search, Settings2, Unplug } from 'lucide-react';
import { Link } from 'react-router-dom';
import { Banner } from '../../../ui/Banner';
import { Button } from '../../../ui/Button';
import { EmptyState } from '../../../ui/EmptyState';
import { Modal } from '../../../ui/Modal';
import { SkeletonBlock } from '../../../ui/Skeleton';
import { StatusPill } from '../../../ui/StatusPill';
import { TextInput } from '../../../ui/TextInput';
import { cx } from '../../../ui/cx';
import { useRun } from '../../../data/hooks';
import { relTime } from '../webhooks/api';
import { AppIcon } from './AppIcon';
import { ConnectAppModal } from './ConnectAppModal';
import { authLabel, disconnectApp, useRefoldApps, type ConnectedAccount, type RefoldApp } from './api';

export const JIRA_PAGE = '/settings/integrations/jira';

type Filter = 'all' | 'connected' | 'not';
const FILTERS: Array<{ id: Filter; label: string }> = [{ id: 'all', label: 'All' }, { id: 'connected', label: 'Connected' }, { id: 'not', label: 'Not connected' }];

const needsReconnect = (a: RefoldApp) => a.connected_accounts.length > 0 && a.connected_accounts.every((c) => c.status != null && c.status !== 'active');

interface Target { app: RefoldApp; connection?: ConnectedAccount }

/** Integration catalog: search + filter chips + app cards. Connect, Reconnect and Add connection open the in-app connect modal. */
export function Catalog({ onConfigure }: { onConfigure: () => void }) {
  const q = useRefoldApps();
  const run = useRun();
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState<Filter>('all');
  const [connecting, setConnecting] = useState<Target | null>(null);
  const [target, setTarget] = useState<Target | null>(null);
  const [removing, setRemoving] = useState(false);

  const apps = q.data ?? [];
  const shown = useMemo(() => apps.filter((a) =>
    (filter === 'all' || (filter === 'connected') === a.connected) &&
    (!search.trim() || `${a.name} ${a.slug}`.toLowerCase().includes(search.trim().toLowerCase()))), [apps, filter, search]);
  const counts = { all: apps.length, connected: apps.filter((a) => a.connected).length, not: apps.filter((a) => !a.connected).length };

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
            <article key={a.slug} className={cx('card rf-app', a.slug === 'jira' && 'is-link')} data-testid={`rf-app-${a.slug}`} data-connected={a.connected}>
              <header className="rf-app-head">
                <AppIcon app={a} />
                <div className="rf-app-name">
                  <h3>{a.slug === 'jira' ? <Link to={JIRA_PAGE} className="rf-app-cover" aria-label="Open Jira: Advanced sync" data-testid="rf-jira-open">{a.name}</Link> : a.name}</h3>
                  <span className="rf-app-tags"><span className="rf-auth">{authLabel(a.auth_type)}</span>{a.slug === 'jira' && <span className="rf-tag">Advanced sync</span>}</span>
                </div>
                {a.connected && (needsReconnect(a) ? <StatusPill kind="blocked" dot label="Needs reconnect" /> : <StatusPill kind="done" dot label="Connected" />)}
              </header>
              {a.connected && (
                <ul className="rf-conns">
                  {a.connected_accounts.map((c, i) => {
                    const ok = c.status == null || c.status === 'active';
                    const who = c.identifier ?? 'Connected account';
                    return (
                      <li key={c.connection_id ?? i} data-status={c.status ?? 'active'}>
                        <div className="rf-conn-info">
                          <strong>{who}{!ok && <StatusPill kind="blocked" dot label="Needs reconnect" />}</strong>
                          <span>{[c.auth_profile_name, c.connectedAt && `Connected ${relTime(Date.parse(c.connectedAt))}`].filter(Boolean).join(' · ')}</span>
                        </div>
                        <div className="rf-conn-actions">
                          <Button size="sm" variant="warning" leading={<RefreshCw size={13} />} aria-label={`Reconnect ${who}`} onClick={() => setConnecting({ app: a, connection: c })}>Reconnect</Button>
                          <Button size="sm" variant="danger-outline" leading={<Unplug size={13} />} aria-label={`Disconnect ${who}`} onClick={() => setTarget({ app: a, connection: c })}>Disconnect</Button>
                        </div>
                      </li>
                    );
                  })}
                </ul>
              )}
              {(!a.connected || a.has_multi_auth_enabled) && (
                <footer className="rf-app-actions">
                  <Button variant={a.connected ? 'success' : 'primary'} leading={a.connected ? <Plus size={15} /> : <Plug size={15} />} onClick={() => setConnecting({ app: a })}>{a.connected ? 'Add connection' : 'Connect'}</Button>
                </footer>
              )}
            </article>
          ))}
        </div>
      )}

      {connecting && <ConnectAppModal app={connecting.app} connection={connecting.connection} onClose={() => setConnecting(null)} />}

      <Modal open={!!target} onClose={() => !removing && setTarget(null)} title={`Disconnect ${target?.app.name ?? ''}?`}
        actions={<><Button variant="secondary" onClick={() => setTarget(null)} disabled={removing}>Cancel</Button><Button variant="danger" leading={<Unplug size={14} />} loading={removing} onClick={confirmRemove}>Disconnect</Button></>}>
        <p className="rf-confirm">
          {target?.connection?.identifier ? <><b>{target.connection.identifier}</b> will be removed from {target.app.name}. </> : null}
          Rocketlane will lose access to {target?.app.name} through Refold until you connect it again.
        </p>
      </Modal>
    </section>
  );
}
