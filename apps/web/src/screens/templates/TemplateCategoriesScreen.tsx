import { Link } from 'react-router-dom';
import { AppWindow, ClipboardList, FileText, Folder, LayoutDashboard, Megaphone, Table2 } from 'lucide-react';
import { PageHeader } from '../../ui/PageHeader';

const CATEGORIES = [
  { key: 'project', title: 'Project templates', icon: <Folder size={16} />, color: ['#60a5fa', '#2563eb'], to: '/templates/project', text: 'Define project plans with phases, tasks, timelines, spaces, and resource allocations' },
  { key: 'portal', title: 'Customer portal templates', icon: <AppWindow size={16} />, color: ['#a78bfa', '#7c3aed'], text: 'Design the customer workspace with pages, navigation, and shared project content' },
  { key: 'doc', title: 'Document templates', icon: <FileText size={16} />, color: ['#fb7185', '#dc2626'], text: 'Standardize project documents, playbooks, and customer-facing content' },
  { key: 'update', title: 'Project update templates', icon: <Megaphone size={16} />, color: ['#f472b6', '#db2777'], text: 'Structure recurring customer project updates with milestones, risks, and progress' },
  { key: 'form', title: 'Form templates', icon: <ClipboardList size={16} />, color: ['#2dd4bf', '#0d9488'], text: 'Collect customer inputs and sync responses to project fields, tasks, and automations' },
  { key: 'sheet', title: 'Sheet templates', icon: <Table2 size={16} />, color: ['#fb923c', '#ea580c'], text: 'Track project-specific data in structured tables that teams and customers can collaborate on' },
];

/** Screen 14: template categories. Only Project templates is wired. */
export function TemplateCategoriesScreen() {
  return (
    <div className="stack">
      <PageHeader icon={<LayoutDashboard size={18} />} title="Templates" subtitle="Browse and manage all your templates. Select a category to view, organize into folders, and create new templates." bordered />
      <div className="cat-wrap">
        <h4>Categories</h4>
        <div className="cat-grid">
          {CATEGORIES.map((c) => {
            const inner = (<><span className="cat-ico" style={{ background: `linear-gradient(135deg, ${c.color[0]}, ${c.color[1]})` }}>{c.icon}</span><b>{c.title}</b><p>{c.text}</p></>);
            return c.to ? <Link key={c.key} to={c.to} className="cat-card">{inner}</Link> : <div key={c.key} className="cat-card">{inner}</div>;
          })}
        </div>
      </div>
    </div>
  );
}
