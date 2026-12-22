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
  /** The Refold project that holds the Jira config fields and workflows. '' = look it up by `projectName`. */
  projectId: string;
  projectName: string;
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
/** A Refold Project (GET /api/v2/public/projects[/{id}]); only the parts used here. */
export interface RefoldProject {
  _id: string;
  project_name: string;
  project_slug?: string;
  environment?: string;
  access_type?: string;
  is_published?: boolean;
  allowed_applications?: string[];
  app_auth_profiles?: Record<string, string>;
  project_config_settings?: { config_fields?: Array<Record<string, unknown>> };
  pages?: unknown[];
  updatedAt?: string;
}
/** A field of a project config (declared in the project, with its saved value). */
export interface ProjectConfigField {
  id: string; name: string; field_type: string; required: boolean; help_text: string;
  options: Array<{ value: string; label: string }>; parent: string; multiple: boolean; hidden: boolean; data_source: string; associated_page: string;
  value?: unknown;
}
export interface ProjectConfigWorkflow { id: string; name: string; enabled: boolean; description: string; associated_app_slugs: string[]; fields: ProjectConfigField[] }
export interface ProjectConfig {
  project_id: string; config_id: string; connections: Record<string, string | null>;
  fields: ProjectConfigField[]; workflows: ProjectConfigWorkflow[]; pages: unknown[]; field_errors: unknown[];
}
/** GET /api/v2/public/projects/{id}/workflows (lenient). */
export interface ProjectWorkflowDef { id: string; name: string; description: string; enabled: boolean; associatedApps: string[]; /** Workflow-level config fields, when the listing carries them. */ fields: ProjectConfigField[] }
/** PUT /api/v2/public/config replaces fields and workflows: always the full set. */
export interface PutProjectConfigRequest {
  projectId: string; configId: string; fields: Record<string, unknown>;
  workflows: Array<{ id: string; enabled: boolean; fields: Record<string, unknown> }>;
  connections?: Record<string, string | null>;
}
export interface ConfigOpts { connectionId?: string }
/** POST /api/v2/public/workflow/{id}/execute. `returnValue` is set only when Refold ran it synchronously. */
export interface WorkflowRun { executionId: string; returnValue?: unknown; errored?: boolean; error?: unknown }
/** GET /api/v2/public/execution/{id}, the parts used here. The workflow's output is the last (response) node's `latest_output`. */
export interface ExecutionDoc { status: string; nodes: Array<{ node_type?: string; node_name?: string; node_status?: string; current_status?: string; latest_output?: unknown }> }
export interface ExecutionItem { _id?: string; status?: string; workflow_name?: string; config_id?: string; slug?: string; created_at?: string; [k: string]: unknown }

/** The operations this app uses; served by the live HTTP client or by the in-process mock. */
/** `configId`: the config the run uses (`config_id` header). `syncMs`: ask Refold to answer with the result (`sync_execution`), waiting up to this long. */
export interface ExecuteOptions { configId?: string; syncMs?: number }

export interface RefoldBackend {
  /** `udf`: user-defined fields stored on the linked account (e.g. the Rocketlane account id). */
  upsertLinkedAccount(accountId: string, name: string, opts?: { udf?: Record<string, string> }): Promise<LinkedAccount>;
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

  // ---- projects (the Jira block's config fields, workflows and per-config values)
  listProjects(accountId: string, q?: { search?: string }): Promise<RefoldProject[]>;
  getProject(accountId: string, projectId: string): Promise<RefoldProject>;
  listProjectWorkflows(accountId: string, projectId: string): Promise<ProjectWorkflowDef[]>;
  listProjectConfigIds(accountId: string, projectId: string): Promise<string[]>;
  /** Throws RefoldError REFOLD_NOT_FOUND when the config doesn't exist yet. Without configId: the default config (the linked account id). */
  getProjectConfig(accountId: string, projectId: string, configId?: string): Promise<ProjectConfig>;
  /** Get-or-create. */
  getOrCreateProjectConfig(accountId: string, projectId: string, opts?: { configId?: string; connections?: Record<string, string | null> }): Promise<ProjectConfig>;
  putProjectConfig(accountId: string, req: PutProjectConfigRequest): Promise<ProjectConfig>;
  setProjectWorkflowEnabled(accountId: string, projectId: string, configId: string, workflowId: string, enabled: boolean): Promise<void>;
  listExecutions(accountId: string, q?: { slug?: string; limit?: number }): Promise<ExecutionItem[]>;

  // ---- project workflows run on demand (Jira spaces, work types, structure validation)
  /** `configId`: the config the run uses (`config_id` header); without it, Refold's default config of the linked account. */
  executeWorkflow(accountId: string, projectId: string, workflowId: string, payload: Record<string, unknown>, opts?: ExecuteOptions): Promise<WorkflowRun>;
  getExecution(accountId: string, executionId: string): Promise<ExecutionDoc>;
}
