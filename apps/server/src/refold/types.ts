/** Shapes from reference/refold-public-api.yaml (only the fields this app uses). */
export interface ConnectedAccount {
  connection_id?: string;
  auth_profile_id?: string;
  auth_profile_name?: string;
  identifier?: string;
  auth_type?: string;
  connectedAt?: string;
  status?: string;
  /** Mock only: the Jira `site_name` captured at connect (the live API does not expose it; the live site comes from the get_instance_info action). */
  site_name?: string;
}

export interface ApplicationItem {
  slug: string;
  name: string;
  icon?: string;
  auth_type?: string;
  connected: boolean;
  has_multi_auth_enabled?: boolean;
  connected_accounts: ConnectedAccount[];
}

export interface LinkedAccount {
  _id?: string;
  account_id: string;
  name?: string;
  environment?: 'test' | 'production';
  integrations?: unknown[];
  createdAt?: string;
  updatedAt?: string;
  new_account?: boolean;
}

export type RefoldMode = 'mock' | 'live';
export type RefoldEnvironment = 'test' | 'production';

/** Stored in settings key `refold`. */
export interface RefoldSettings {
  mode: RefoldMode;
  baseUrl: string;
  apiKey: string;
  environment: RefoldEnvironment;
  linkedAccountId: string;
  linkedAccountName: string;
}

/** What the browser sees: never the key itself. */
export interface RefoldSettingsView extends Omit<RefoldSettings, 'apiKey'> {
  apiKeySet: boolean;
  apiKeyLast4: string | null;
  /** Fields currently overridden by REFOLD_* environment variables. */
  envOverrides: Array<'baseUrl' | 'apiKey' | 'linkedAccountId'>;
}

export interface DeleteOptions { connectionId?: string; authType?: string }

export type ConnectFieldType = 'text' | 'password' | 'select';
export interface ConnectField {
  name: string;
  label: string;
  type: ConnectFieldType;
  required: boolean;
  placeholder?: string;
  options?: Array<{ value: string; label: string }>;
}
/** An Auth Profile the end user may pick. Never carries credentials. */
export interface ConnectProfile { id: string; name: string; isDefault: boolean }

/** What to ask the end user for one application (Refold's own Connect form, rebuilt from its auth schema). */
export interface ConnectForm {
  slug: string;
  name: string;
  icon?: string;
  authType: string;
  grantType?: string;
  /** `oauth`: open the authorization URL in a popup. `credentials`: the values are saved directly. */
  flow: 'oauth' | 'credentials';
  fields: ConnectField[];
  profiles: ConnectProfile[];
}

/** Already validated against the form by the route. */
export interface ConnectInput { fields: Record<string, string>; authProfileId?: string; connectionId?: string }
export type ConnectResult = { authUrl: string } | { connected: boolean };

/** One entry of the actions catalog: GET /api/v2/integration-schema/{slug}/actions. */
export interface ActionDef { name?: string; action_id: string; operationId?: string; description?: string }
/** The outer HTTP status of an execute is always 200; the connected application's result is in the body. */
export interface ActionResult { nodeStatus: 'Success' | 'Errored' | string; httpStatus?: number; data: any; pagination?: Record<string, unknown>; raw: Record<string, unknown> }
export interface ActionParamDef { name: string; type?: string; required?: boolean; $in?: string }
export interface ConfigField { id: string; name?: string; value?: unknown; [k: string]: unknown }
/** GetApplicationConfigDTO (the parts used here). */
export interface RefoldConfig {
  slug?: string; config_id: string; connection_id?: string;
  fields: ConfigField[];
  workflows: Array<{ id: string; name?: string; enabled: boolean; fields: ConfigField[] }>;
}
export interface PutConfigRequest {
  slug: string; configId: string; fields: Record<string, unknown>;
  workflows: Array<{ id: string; enabled: boolean; fields: Record<string, unknown> }>;
}
export interface ConfigOpts { connectionId?: string }
export interface ExecutionItem { _id?: string; status?: string; workflow_name?: string; config_id?: string; slug?: string; created_at?: string; [k: string]: unknown }

/** The operations this app uses; served by the live HTTP client or by the in-process mock. */
export interface RefoldBackend {
  upsertLinkedAccount(accountId: string, name: string): Promise<LinkedAccount>;
  getLinkedAccount(accountId: string): Promise<LinkedAccount>;
  listApplications(accountId: string): Promise<ApplicationItem[]>;
  getApplication(accountId: string, slug: string): Promise<ApplicationItem>;
  getConnectForm(accountId: string, slug: string, authType?: string): Promise<ConnectForm>;
  /** OAuth: asks Refold for the authorization URL (single use: never store or log it). Credentials: saves and reports `connected`. */
  connect(accountId: string, form: ConnectForm, input: ConnectInput): Promise<ConnectResult>;
  deleteIntegration(accountId: string, slug: string, opts?: DeleteOptions): Promise<LinkedAccount>;

  // ---- actions (Jira data and writes in live mode)
  listActions(accountId: string, slug: string): Promise<ActionDef[]>;
  getActionSchema(accountId: string, slug: string, actionId: string): Promise<ActionParamDef[]>;
  /** Never throws for a failed call to the connected app: check `nodeStatus` / `httpStatus`. Throws RefoldError for Refold's own failures. */
  executeAction(accountId: string, slug: string, actionId: string, body: Record<string, unknown>, opts?: ConfigOpts): Promise<ActionResult>;

  // ---- user-config (mappings mirrored to Refold)
  getOrCreateConfig(accountId: string, slug: string, configId: string, opts?: ConfigOpts): Promise<RefoldConfig>;
  putConfig(accountId: string, req: PutConfigRequest, opts?: ConfigOpts): Promise<RefoldConfig>;
  getConfig(accountId: string, slug: string, configId: string, opts?: ConfigOpts): Promise<RefoldConfig>;
  listExecutions(accountId: string, q?: { slug?: string; limit?: number }): Promise<ExecutionItem[]>;
}
