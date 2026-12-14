/** Shapes from reference/refold-public-api.yaml (only the fields this app uses). */
export interface ConnectedAccount {
  connection_id?: string;
  auth_profile_id?: string;
  auth_profile_name?: string;
  identifier?: string;
  auth_type?: string;
  connectedAt?: string;
  status?: string;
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

/** The operations this app uses; served by the live HTTP client or by the in-process mock. */
export interface RefoldBackend {
  upsertLinkedAccount(accountId: string, name: string): Promise<LinkedAccount>;
  getLinkedAccount(accountId: string): Promise<LinkedAccount>;
  listApplications(accountId: string): Promise<ApplicationItem[]>;
  /** Session token + connect-url in one step. The returned URL is single-use and expires in 5 minutes: never store it. */
  createConnectUrl(accountId: string, properties: Record<string, unknown>): Promise<{ hosted_url: string }>;
  deleteIntegration(accountId: string, slug: string, opts?: DeleteOptions): Promise<LinkedAccount>;
}
