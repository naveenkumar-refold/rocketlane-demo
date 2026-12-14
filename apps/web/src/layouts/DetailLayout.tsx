import { Outlet } from 'react-router-dom';

/** Full-width page on the canvas with no sidebar (the Advanced Jira integration pages). */
export function DetailLayout() {
  return <div className="stack"><Outlet /></div>;
}
