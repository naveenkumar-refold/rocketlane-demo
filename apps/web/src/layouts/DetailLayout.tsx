import { Outlet } from 'react-router-dom';

/** Full-width page inside the panel with no sidebar (Jira / Salesforce integration detail pages, screens 21 and 22). */
export function DetailLayout() {
  return <div className="stack"><Outlet /></div>;
}
