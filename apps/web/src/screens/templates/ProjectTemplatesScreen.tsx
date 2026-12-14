import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ChevronDown, ChevronRight, FolderPlus, ListChecks, MoreVertical, Plus, Search, KanbanSquare } from 'lucide-react';
import { Avatar } from '../../ui/Avatar';
import { Button } from '../../ui/Button';
import { Checkbox } from '../../ui/Checkbox';
import { Field } from '../../ui/Field';
import { IconButton } from '../../ui/IconButton';
import { Menu } from '../../ui/Menu';
import { Modal } from '../../ui/Modal';
import { PageHeader } from '../../ui/PageHeader';
import { SimpleSidebar } from '../../ui/SimpleSidebar';
import { TextInput } from '../../ui/TextInput';
import { formatShortDate } from '../../ui/DateInput';
import { del, patch, post, useGet, useRun } from '../../data/hooks';

interface TRow { templateId: number; name: string; folder: string | null; updatedAt: number; updatedByName: string; createdByName: string; phaseCount: number; taskCount: number }

/** Screen 15: project templates grouped by folder. */
export function ProjectTemplatesScreen() {
  const q = useGet<{ data: TRow[] }>(['templates'], '/app/templates');
  const run = useRun();
  const nav = useNavigate();
  const [modal, setModal] = useState<'template' | 'folder' | 'rename' | null>(null);
  const [name, setName] = useState('');
  const [folder, setFolder] = useState<string | null>(null);
  const [extraFolders, setExtraFolders] = useState<string[]>([]);
  const [search, setSearch] = useState(false);
  const [text, setText] = useState('');
  const [closed, setClosed] = useState<Set<string>>(new Set());
  const [renaming, setRenaming] = useState<TRow | null>(null);
  const rows = (q.data?.data ?? []).map((r) => (r.folder === 'Uncategorized' ? { ...r, folder: null } : r)).filter((r) => !text || r.name.toLowerCase().includes(text.toLowerCase()));
  const folders: string[] = [...new Set([...rows.map((r) => r.folder).filter(Boolean) as string[], ...extraFolders])];
  const groups = ['Uncategorized', ...folders].map((f) => ({ f, list: rows.filter((r) => (r.folder ?? 'Uncategorized') === f) })).filter((g) => g.f === 'Uncategorized' || !text || g.list.length);
  const close = () => { setModal(null); setName(''); setRenaming(null); };
  const submit = async () => {
    if (modal === 'folder') { setExtraFolders((l) => [...l, name.trim()]); close(); return; }
    if (modal === 'rename' && renaming) { if (await run(() => patch(`/app/templates/${renaming.templateId}`, { name }), { success: 'Template renamed' })) close(); return; }
    const r = await run(() => post<{ templateId: number }>('/app/templates', { name, folder: folder }));
    if (r) { close(); nav(`/templates/project/${r.templateId}`); }
  };
  return (
    <div className="stack">
      <div className="split full-split">
        <SimpleSidebar title="Project templates" backLink={{ label: 'Templates', to: '/templates' }} activeKey={folder ?? 'all'} sections={[
          { key: 'a', items: [{ key: 'all', label: 'All templates', icon: <ListChecks size={16} />, onClick: () => setFolder(null) }] },
          { key: 'f', heading: 'Folders', items: folders.map((f) => ({ key: f, label: f, icon: <FolderPlus size={16} />, onClick: () => setFolder(f) })) },
        ]} />
        <div className="list-main">
          <PageHeader icon={<ListChecks size={18} />} title="All templates" bordered />
          <div className="list-tools">
            <span className="seg-icons"><IconButton icon={<KanbanSquare size={16} />} label="Grouped" active /><IconButton icon={<ListChecks size={16} />} label="Flat" /></span>
            <span className="toolbar-right">
              {search ? <TextInput value={text} onChange={(e) => setText(e.target.value)} placeholder="Search templates" autoFocus onBlur={() => !text && setSearch(false)} aria-label="Search templates" /> : <IconButton icon={<Search size={16} />} label="Search" onClick={() => setSearch(true)} />}
              <Button variant="secondary" leading={<FolderPlus size={15} />} onClick={() => setModal('folder')}>New folder</Button>
              <Button leading={<Plus size={15} />} onClick={() => setModal('template')}>New template</Button>
            </span>
          </div>
          <table className="tpl-table">
            <thead><tr><th style={{ width: 40 }}><Checkbox checked={false} onChange={() => undefined} aria-label="Select all" /></th><th>Template name</th><th>Last updated by</th><th>Last updated on</th><th>Created by</th><th /></tr></thead>
            <tbody>
              {groups.map(({ f, list }) => {
                const open = !closed.has(f);
                return [
                  <tr key={`g-${f}`} className="tpl-group"><td /><td colSpan={5}><button type="button" onClick={() => setClosed((s) => { const n = new Set(s); if (n.has(f)) n.delete(f); else n.add(f); return n; })}>{open ? <ChevronDown size={14} /> : <ChevronRight size={14} />}<span className="tpl-folder" />{f}</button></td></tr>,
                  ...(open ? list.map((r) => (
                    <tr key={r.templateId} className="tpl-row" onClick={() => nav(`/templates/project/${r.templateId}`)}>
                      <td onClick={(e) => e.stopPropagation()}><Checkbox checked={false} onChange={() => undefined} aria-label={`Select ${r.name}`} /></td>
                      <td><span className="tpl-name"><KanbanSquare size={16} color="#2f9e5b" /><Link to={`/templates/project/${r.templateId}`} onClick={(e) => e.stopPropagation()}>{r.name}</Link></span></td>
                      <td><span className="cell-flex"><Avatar name={r.updatedByName} size={22} />{r.updatedByName}</span></td>
                      <td>{formatShortDate(new Date(r.updatedAt).toISOString())}</td>
                      <td><span className="cell-flex"><Avatar name={r.createdByName} size={22} />{r.createdByName}</span></td>
                      <td className="tm-actions" onClick={(e) => e.stopPropagation()}><Menu items={[
                        { label: 'Open', onSelect: () => nav(`/templates/project/${r.templateId}`) },
                        { label: 'Rename', onSelect: () => { setRenaming(r); setName(r.name); setModal('rename'); } },
                        { label: 'Delete', danger: true, onSelect: () => run(() => del(`/app/templates/${r.templateId}`), { success: 'Template deleted' }) },
                      ]} trigger={(p) => <IconButton icon={<MoreVertical size={16} />} label={`Actions for ${r.name}`} {...p} />} /></td>
                    </tr>
                  )) : []),
                ];
              })}
            </tbody>
          </table>
        </div>
      </div>
      <Modal open={modal !== null} onClose={close} title={modal === 'folder' ? 'New folder' : modal === 'rename' ? 'Rename template' : 'New template'} actions={<><Button variant="secondary" onClick={close}>Cancel</Button><Button disabled={!name.trim()} onClick={submit}>{modal === 'rename' ? 'Save' : 'Create'}</Button></>}>
        <Field label={modal === 'folder' ? 'Folder name' : 'Template name'} required>{(f) => <TextInput id={f.id} value={name} onChange={(e) => setName(e.target.value)} autoFocus onKeyDown={(e) => { if (e.key === 'Enter' && name.trim()) submit(); }} />}</Field>
      </Modal>
    </div>
  );
}
