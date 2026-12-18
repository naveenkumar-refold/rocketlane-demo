import { mount } from './main';

/**
 * Harness for `npm run dev:rl-app`: mounts the app screen with a transport that posts to the server's
 * POST /app/rl-app/invoke (the same server-action code the Rocketlane app runs), so it can be checked without Rocketlane.
 */
mount(document.getElementById('root')!, {
  invoke: async (payload) => {
    const res = await fetch('/app/rl-app/invoke', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ action: 'jiraApi', payload }) });
    if (!res.ok) throw new Error(`Invoke failed: HTTP ${res.status}`);
    return res.json();
  },
});
