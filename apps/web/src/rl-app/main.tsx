import React, { Component, type ErrorInfo, type ReactNode } from 'react';
import * as ReactDOMLegacy from 'react-dom';
import ReactDOM from 'react-dom/client';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { setApiTransport, type ApiRequest, type ApiResponse } from '../api';
import { ToastProvider } from '../ui/Toast';
import { BASE, JiraSettingsApp } from './JiraSettingsApp';
import { PROJECT_BASE, ProjectJiraApp } from './ProjectJiraApp';
import '../tokens.css';
import '../screens/core.css';
import '../integrations/jira/jira.css';
import './rl-app.css';

export type { ApiRequest, ApiResponse };
export type NotifyType = 'success' | 'error' | 'warning' | 'info';
export interface MountOptions {
  /** Sends one /app request (method, path, body) to the server and resolves with `{ status, body }` like HTTP. */
  invoke: (req: ApiRequest) => Promise<ApiResponse>;
  /** Host notifications (Rocketlane's toast). Without it, toasts render inside the page. */
  notify?: (type: NotifyType, message: string) => void;
  user?: unknown;
  account?: unknown;
  /** Set in the project tab: that project's own Jira link and mapping. Absent: the workspace Jira settings page (left nav). */
  project?: { id: string; name?: string };
}

/** Project-scoped requests carry the Rocketlane project (rl_project); the connection and Refold application calls stay workspace-wide. */
const PROJECT_SCOPED = /^\/app\/(refold\/jira\/|rl\/project(\/|\?|$))/;
export function withProject(invoke: MountOptions['invoke'], projectId: string): MountOptions['invoke'] {
  return (req) => {
    if (!PROJECT_SCOPED.test(req.path)) return invoke(req);
    const sep = req.path.includes('?') ? '&' : '?';
    return invoke({ ...req, path: `${req.path}${sep}rl_project=${encodeURIComponent(projectId)}` });
  };
}

/**
 * Rocketlane's SDK loads its UI library (rl-ui.js) during init(), and that library uses window.React / window.ReactDOM. Without
 * them the SDK fetches a second React from unpkg. Like Rocketlane's app template, share this bundle's React before init().
 */
export function shareReact(): void {
  const w = window as unknown as { React?: unknown; ReactDOM?: unknown };
  if (!w.React) w.React = React;
  if (!w.ReactDOM) w.ReactDOM = { ...ReactDOMLegacy, createRoot: ReactDOM.createRoot, hydrateRoot: ReactDOM.hydrateRoot };
}

/** Without a boundary React 18 removes the whole tree on a render error, leaving a blank page; show the error instead. */
class CrashBoundary extends Component<{ children: ReactNode }, { error: Error | null }> {
  state = { error: null as Error | null };
  static getDerivedStateFromError(error: Error) { return { error }; }
  componentDidCatch(error: Error, info: ErrorInfo) { console.error('[Jira app] The screen crashed:', error, info.componentStack); }
  render() {
    const { error } = this.state;
    if (!error) return this.props.children;
    return (
      <div role="alert" data-testid="rl-app-crash" style={{ font: '14px system-ui, sans-serif', padding: '24px 28px', color: '#b42318' }}>
        <p style={{ margin: '0 0 8px', fontWeight: 600 }}>The Jira app hit an error and stopped.</p>
        <pre style={{ whiteSpace: 'pre-wrap', margin: 0, color: '#374151' }}>{String(error.stack || error.message || error)}</pre>
      </div>
    );
  }
}

/** Mount the Jira settings screen into `el`. Returns a function that unmounts it and clears the API transport. */
export function mount(el: HTMLElement, opts: MountOptions): () => void {
  const project = opts.project;
  setApiTransport(project ? withProject(opts.invoke, project.id) : opts.invoke);
  const qc = new QueryClient({ defaultOptions: { queries: { refetchOnWindowFocus: false, retry: false } } });
  const root = ReactDOM.createRoot(el);
  root.render(
    <React.StrictMode>
      <CrashBoundary>
      <QueryClientProvider client={qc}>
        <ToastProvider notify={opts.notify}>
          <MemoryRouter initialEntries={[project ? PROJECT_BASE : BASE]}>
            {project ? <ProjectJiraApp projectName={project.name || `Project ${project.id}`} /> : <JiraSettingsApp />}
          </MemoryRouter>
        </ToastProvider>
      </QueryClientProvider>
      </CrashBoundary>
    </React.StrictMode>,
  );
  return () => { root.unmount(); qc.clear(); setApiTransport(null); };
}
