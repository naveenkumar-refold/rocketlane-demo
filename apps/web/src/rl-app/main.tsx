import React from 'react';
import ReactDOM from 'react-dom/client';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { setApiTransport, type ApiRequest, type ApiResponse } from '../api';
import { ToastProvider } from '../ui/Toast';
import { BASE, JiraSettingsApp } from './JiraSettingsApp';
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
}

/** Mount the Jira settings screen into `el`. Returns a function that unmounts it and clears the API transport. */
export function mount(el: HTMLElement, opts: MountOptions): () => void {
  setApiTransport(opts.invoke);
  const qc = new QueryClient({ defaultOptions: { queries: { refetchOnWindowFocus: false, retry: false } } });
  const root = ReactDOM.createRoot(el);
  root.render(
    <React.StrictMode>
      <QueryClientProvider client={qc}>
        <ToastProvider notify={opts.notify}>
          <MemoryRouter initialEntries={[BASE]}>
            <JiraSettingsApp />
          </MemoryRouter>
        </ToastProvider>
      </QueryClientProvider>
    </React.StrictMode>,
  );
  return () => { root.unmount(); qc.clear(); setApiTransport(null); };
}
