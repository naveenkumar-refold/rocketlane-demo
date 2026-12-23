import type { JiraWebhookView } from '../refold/jira-webhook.js';
/**
 * The parts of the Rocketlane app runtime (`@rocketlane/rli`) the Jira app uses. Read defensively: the platform's shapes are not
 * guaranteed beyond what is listed here.
 */
export interface RliKvEntry { key?: string; value?: unknown }
export interface RliKv {
  getAppValue(key: string): Promise<RliKvEntry | null | undefined>;
  setAppValue(o: { key: string; value: unknown; ttlInSeconds?: number; setIf?: 'exist' | 'not_exist' | string }): Promise<unknown>;
  deleteAppValue(key: string): Promise<unknown>;
}
export interface RliCore {
  /** installation.iparams merged with installation.secureParams; a secure value may be `{ key, value }`. */
  installationParams?: Record<string, unknown>;
  logger?: { log: (...args: unknown[]) => void };
  kv?: RliKv;
  [k: string]: unknown;
}
/** `{ payload, context }`; payload is what the widget passed to `client.data.invoke(name, payload)`. */
export interface RliArgs { payload?: unknown; context?: any; [k: string]: unknown }

/** jiraApi's payload: one request to the settings API, as the web app's routes take it. `path` may carry a query string. */
export interface JiraApiRequest { method: string; path: string; body?: unknown }
/** jiraApi's answer: the HTTP status and JSON body the Fastify route would have sent. */
export interface JiraApiResponse { status: number; body: unknown }

export type SetupMode = 'single' | 'per_project';
export interface ConnectionView {
  linkedAccountId: string;
  refold: { configured: boolean; error: string | null };
  jira: { status: 'connected' | 'disconnected' | 'not_connected'; site: string | null; account: string | null; connectionId: string | null };
  setup: SetupMode | null;
  /** The linked account's Jira webhook (refold/jira-webhook.ts). */
  webhook: JiraWebhookView;
}
