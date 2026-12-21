import { mount } from './main';

/**
 * Harness for `npm run dev:rl-app`: mounts the app screen with a transport that posts to the server's
 * POST /app/rl-app/invoke (the same server-action code the Rocketlane app runs), so it can be checked without Rocketlane.
 */
// ?project=<id>&projectName=<name> shows the project tab instead of the Jira settings page.
const q = new URLSearchParams(window.location.search);
const projectId = q.get('project');
mount(document.getElementById('root')!, {
  ...(projectId ? { project: { id: projectId, name: q.get('projectName') ?? undefined } } : {}),
  invoke: async (payload) => {
    const res = await fetch('/app/rl-app/invoke', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ action: 'jiraApi', payload }) });
    if (!res.ok) throw new Error(`Invoke failed: HTTP ${res.status}`);
    return res.json();
  },
});
