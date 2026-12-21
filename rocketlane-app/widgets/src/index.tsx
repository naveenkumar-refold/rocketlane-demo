// Rocketlane app widget: Jira settings. The screen itself is pre-bundled by apps/web (npm run build:rl-app) into
// ./generated/jira-settings.{js,css} with its own React; this entry only waits for the Rocketlane SDK and mounts it.
import './generated/jira-settings.css';
import { mount, shareReact, type ApiRequest, type ApiResponse, type NotifyType } from './generated/jira-settings.js';

interface InvokeResult { response?: unknown; success?: boolean; error?: unknown; errors?: Array<{ message?: string }> }
interface RliClient {
  data: {
    get: (key: string, data?: unknown) => Promise<{ response?: unknown } | unknown>;
    invoke: (action: string, data?: unknown, options?: { async?: boolean }) => Promise<InvokeResult | unknown>;
    dataIdentifiers?: Record<string, string>;
  };
  interface?: { show: (element: string, options: Record<string, unknown>) => Promise<unknown> };
}
interface RliSdkGlobal { init: (options: { loadUiAssets?: boolean }) => Promise<RliClient> }

const INIT_TIMEOUT_MS = 15_000;
const root = document.getElementById('root') as HTMLElement;
const log = (...a: unknown[]) => console.info('[Jira app]', ...a);
let mounted = false;

// Anything that escapes (a script error, a rejected promise) is shown in the page and logged, so the widget is never just blank.
function showFatal(where: string, e: unknown) {
  console.error('[Jira app]', where, e);
  if (mounted && root.querySelector('[data-testid="rl-app-crash"]')) return;
  if (mounted && root.childElementCount > 0) return;  // the screen is up; the error was logged only
  showState(`The Jira app stopped (${where}): ${messageOf(e)}`, true);
}
// Backstop in case an SDK version loads rl-ui.js anyway: drop its global stylesheets (ids rl-ui-css, rl-ui-host-css) as they appear.
const RL_UI_STYLES = ['rl-ui-css', 'rl-ui-host-css'];
const dropRlUiStyles = () => {
  for (const id of RL_UI_STYLES) {
    const el = document.getElementById(id);
    if (el) { el.remove(); log(`removed Rocketlane UI stylesheet #${id}`); }
  }
};
dropRlUiStyles();
new MutationObserver(dropRlUiStyles).observe(document.head, { childList: true });

window.addEventListener('error', (ev) => showFatal('script error', ev.error ?? ev.message));
window.addEventListener('unhandledrejection', (ev) => showFatal('unhandled promise', ev.reason));

function showState(text: string, error = false) {
  root.innerHTML = '';
  const p = document.createElement('p');
  p.textContent = text;
  p.setAttribute('role', error ? 'alert' : 'status');
  p.style.cssText = `font:14px system-ui,-apple-system,sans-serif;padding:24px 28px;margin:0;color:${error ? '#b42318' : '#6b7280'}`;
  root.appendChild(p);
}

const sdk = () => (window as unknown as { rliSdk?: RliSdkGlobal }).rliSdk;

async function waitForSdk(deadline: number): Promise<RliSdkGlobal> {
  for (;;) {
    const s = sdk();
    if (s) return s;
    if (Date.now() > deadline) throw new Error('The Rocketlane SDK did not load.');
    await new Promise((r) => setTimeout(r, 100));
  }
}

function withTimeout<T>(p: Promise<T>, ms: number, message: string): Promise<T> {
  return new Promise((resolve, reject) => {
    const t = setTimeout(() => reject(new Error(message)), Math.max(ms, 0));
    p.then((v) => { clearTimeout(t); resolve(v); }, (e) => { clearTimeout(t); reject(e); });
  });
}

/** `data.get` answers `{ response }` on most builds; read defensively and never fail the widget over context. */
async function readContext(client: RliClient, key: string): Promise<unknown> {
  try {
    const r = await withTimeout(Promise.resolve(client.data.get(key)), 5000, 'timeout');
    return (r as { response?: unknown } | null)?.response ?? r ?? undefined;
  } catch { return undefined; }
}

const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
const parsed = (v: unknown): unknown => {
  if (typeof v !== 'string') return v;
  try { return JSON.parse(v); } catch { return v; }
};
const statusOf = (v: Record<string, unknown>): number | undefined =>
  typeof v.status === 'number' ? v.status : typeof v.statusCode === 'number' ? v.statusCode : undefined;

/**
 * The reply of jiraApi as the SDK hands it over can carry extra layers, depending on the runtime: the platform's
 * { response, success, errors } or { success, result }, an HTTP-like { status | statusCode, body } around our own { status, body }, or a JSON string.
 * Peel them until our { status, body } is left, and parse a string body.
 */
function unwrapReply(raw: unknown): { status: number; body: unknown } | null {
  let v = parsed(raw);
  for (let i = 0; i < 6 && isObj(v); i++) {
    const status = statusOf(v);
    if (status === undefined) {
      if ('response' in v) { v = parsed(v.response); continue; }
      if ('result' in v) { v = parsed(v.result); continue; }  // Rocketlane's runtime: { success, result }
      return null;
    }
    const body = parsed(v.body);
    // Another envelope inside the body: keep peeling.
    if (isObj(body) && (statusOf(body) !== undefined && 'body' in body || ('success' in body && ('response' in body || 'result' in body)))) { v = body; continue; }
    return { status, body };
  }
  return null;
}
let loggedShape = false;

const messageOf = (e: unknown): string => {
  if (!e) return 'The jiraApi server action failed.';
  if (typeof e === 'string') return e;
  const m = (e as { message?: unknown }).message;
  return typeof m === 'string' && m ? m : JSON.stringify(e);
};

/** The widget this page is (index.js identifiers): the SDK puts it in the URL as widgetId. */
const PROJECT_WIDGET = 'jira-project';
const widgetId = () => new URLSearchParams(window.location.search).get('widgetId') ?? '';

/** Rocketlane's project object (shape not documented): its id and name, whichever keys carry them. */
function projectOf(raw: unknown): { id: string; name?: string } | null {
  let v = parsed(raw);
  for (let i = 0; i < 3 && isObj(v) && !('projectId' in v) && !('id' in v); i++) v = parsed(v.project ?? v.data ?? v.response);
  if (!isObj(v)) return null;
  const id = v.projectId ?? v.id;
  const name = v.projectName ?? v.name;
  if ((typeof id !== 'string' && typeof id !== 'number') || String(id).trim() === '') return null;
  return { id: String(id), ...(typeof name === 'string' && name.trim() ? { name: name.trim() } : {}) };
}

async function start() {
  showState('Loading…');
  log('starting; page', window.location.origin, window.location.pathname);
  shareReact();  // before init(): Rocketlane's rl-ui.js uses window.React / window.ReactDOM (as in Rocketlane's app template)
  const deadline = Date.now() + INIT_TIMEOUT_MS;
  let client: RliClient;
  try {
    const s = await waitForSdk(deadline);
    log('SDK found; calling init()');
    // loadUiAssets: false — this app does not use Rocketlane's UI kit (rl-ui.js). Loading it injects a global stylesheet whose
    // reset overrides ours (transparent buttons, resized images). Notifications go to the host page and do not need it.
    client = await withTimeout(s.init({ loadUiAssets: false }), deadline - Date.now(), 'The Rocketlane SDK did not initialise in time.');
    log('SDK initialised');
  } catch (e) {
    console.error('[Jira app] SDK start failed', e);
    showState(`Could not start the Jira app: ${messageOf(e)} Reload the page to try again.`, true);
    return;
  }
  const userKey = client.data.dataIdentifiers?.GET_USER_DATA ?? 'user';
  const [user, account] = await Promise.all([readContext(client, userKey), readContext(client, 'account')]);

  let project: { id: string; name?: string } | undefined;
  if (widgetId() === PROJECT_WIDGET) {
    const ids = client.data.dataIdentifiers ?? {};
    const raw = await readContext(client, ids.GET_PROJECT_DATA ?? ids.GET_PROJECT ?? 'project');
    const p = projectOf(raw);
    if (!p) {
      log('project context as received:', JSON.stringify(raw)?.slice(0, 400));
      showState('The Jira tab could not tell which project it is in. Reload the project page to try again.', true);
      return;
    }
    project = p;
  }

  log('context read; mounting', { widget: widgetId() || '(none)', user: user !== undefined, account: account !== undefined, project: project?.id ?? null });
  root.innerHTML = '';
  mounted = true;
  mount(root, {
    user,
    account,
    ...(project ? { project } : {}),
    invoke: async (req: ApiRequest): Promise<ApiResponse> => {
      // async: the Mappings / Field mapping calls run Refold workflows that can take up to ~45 s; the SDK polls for the result.
      let resp: InvokeResult | null;
      try {
        resp = (await client.data.invoke('jiraApi', req, { async: true })) as InvokeResult | null;
      } catch (e) {
        console.error('[Jira app] jiraApi', req.method, req.path, 'failed', e);
        throw new Error(messageOf(e));
      }
      const platformError = () => messageOf(resp?.errors?.[0]?.message ?? resp?.error);
      if (resp && resp.success === false) throw new Error(platformError());
      if (!loggedShape) {
        loggedShape = true;
        log('first jiraApi reply, as received:', JSON.stringify(resp)?.slice(0, 600));
      }
      const out = unwrapReply(resp) as ApiResponse | null;
      if (!out) {
        console.error('[Jira app] jiraApi', req.method, req.path, 'unexpected reply', resp);
        throw new Error(resp?.errors?.length || resp?.error ? platformError() : 'The jiraApi server action returned an unexpected response.');
      }
      return out;
    },
    notify: (type: NotifyType, message: string) => {
      if (!client.interface) throw new Error('No notifications');
      void client.interface.show('notification', { type, message }).catch(() => undefined);
    },
  });
  log('mounted');
  // If nothing is on screen shortly after mounting, say so instead of leaving a blank widget.
  setTimeout(() => {
    if (root.childElementCount === 0 || !root.textContent?.trim()) {
      showFatal('render', new Error('The screen did not render. Open the browser console (frame: this widget) for "[Jira app]" messages.'));
    }
  }, 4000);
}

void start().catch((e) => showFatal('start', e));
