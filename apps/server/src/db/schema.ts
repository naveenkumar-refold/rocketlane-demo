/**
 * Single SQLite schema shared by the public API, the internal UI API, webhooks and the
 * Advanced Jira integration. Conventions:
 *  - integer ids from one global sequence (see `id_seq`) starting at 200, so ids look like the docs
 *  - timestamps: epoch ms integers; calendar dates: 'YYYY-MM-DD' text
 *  - `extra` JSON column: long-tail API fields we store but never query by
 * After editing: `npx drizzle-kit generate` (from apps/server) and commit the migration.
 */
import { sqliteTable, integer, text, real, primaryKey, index, uniqueIndex } from 'drizzle-orm/sqlite-core';

const id = () => integer('id').primaryKey();
const ts = (name: string) => integer(name);
const audit = {
  createdAt: ts('created_at').notNull(),
  updatedAt: ts('updated_at').notNull(),
  createdBy: integer('created_by'),
  updatedBy: integer('updated_by'),
};
const json = (name: string) => text(name, { mode: 'json' });

// ---------------------------------------------------------------- infrastructure
export const idSeq = sqliteTable('id_seq', { id: integer('id').primaryKey({ autoIncrement: true }) });

export const settings = sqliteTable('settings', {
  key: text('key').primaryKey(),
  value: json('value').notNull(),
});

export const pageTokens = sqliteTable('page_tokens', {
  token: text('token').primaryKey(),
  operationId: text('operation_id').notNull(),
  query: json('query').notNull(),          // full original query (filters, sort, shaping)
  offset: integer('offset').notNull(),
  expiresAt: ts('expires_at').notNull(),
});

export const apiKeys = sqliteTable('api_keys', {
  id: id(),
  name: text('name').notNull(),
  keyHash: text('key_hash').notNull(),
  keyPrefix: text('key_prefix').notNull(), // first chars, for display
  userId: integer('user_id').notNull(),
  createdAt: ts('created_at').notNull(),
  revokedAt: ts('revoked_at'),
}, (t) => [uniqueIndex('api_keys_hash').on(t.keyHash)]);

export const sessions = sqliteTable('sessions', {
  token: text('token').primaryKey(),
  userId: integer('user_id').notNull(),
  createdAt: ts('created_at').notNull(),
});

// ---------------------------------------------------------------- reference data
export const roles = sqliteTable('roles', { id: id(), name: text('name').notNull() });
export const permissions = sqliteTable('permissions', { id: id(), name: text('name').notNull() });
export const holidayCalendars = sqliteTable('holiday_calendars', { id: id(), name: text('name').notNull() });

export const statuses = sqliteTable('statuses', {
  id: id(),
  objectType: text('object_type').notNull(),     // PROJECT | PHASE | TASK
  value: integer('value').notNull(),
  label: text('label').notNull(),
  category: text('category').notNull(),          // TODO | IN_PROGRESS | DONE
  color: text('color'),
  position: integer('position').notNull().default(0),
}, (t) => [uniqueIndex('statuses_obj_value').on(t.objectType, t.value)]);

export const priorities = sqliteTable('priorities', {
  id: id(),
  value: integer('value').notNull().unique(),
  label: text('label').notNull(),
  color: text('color'),
});

export const timeEntryCategories = sqliteTable('time_entry_categories', {
  id: id(),
  name: text('name').notNull(),
  billable: integer('billable', { mode: 'boolean' }).notNull().default(true),
});

// ---------------------------------------------------------------- people & companies
export const companies = sqliteTable('companies', {
  id: id(),
  name: text('name').notNull(),
  url: text('url'),
  description: text('description'),
  visibility: text('visibility'),
  accountOwnerId: integer('account_owner_id'),
  isAccountCompany: integer('is_account_company', { mode: 'boolean' }).notNull().default(false),
  extra: json('extra'),
  ...audit,
});

export const users = sqliteTable('users', {
  id: id(),
  email: text('email').notNull().unique(),
  firstName: text('first_name').notNull(),
  lastName: text('last_name').notNull().default(''),
  type: text('type').notNull(),                 // TEAM_MEMBER | PARTNER | CUSTOMER
  status: text('status').notNull(),             // ACTIVE | INVITED | INACTIVE
  roleId: integer('role_id'),
  permissionId: integer('permission_id'),
  companyId: integer('company_id'),
  capacityMinutes: integer('capacity_minutes'),
  holidayCalendarId: integer('holiday_calendar_id'),
  avatarColor: text('avatar_color'),
  profilePictureUrl: text('profile_picture_url'),
  ...audit,
});

export const companyNotes = sqliteTable('company_notes', {
  id: id(),
  companyId: integer('company_id').notNull(),
  fieldId: integer('field_id').notNull(),
  title: text('title').notNull(),
  text: text('text'),
  tagIds: json('tag_ids'),
  ...audit,
});

// ---------------------------------------------------------------- custom fields
export const fields = sqliteTable('fields', {
  id: id(),
  objectType: text('object_type').notNull(),    // PROJECT | TASK | USER | COMPANY | BUDGET ...
  type: text('type').notNull(),                 // TEXT | MULTI_LINE_TEXT | NUMBER | ... (immutable)
  label: text('label').notNull(),
  description: text('description'),
  enabled: integer('enabled', { mode: 'boolean' }).notNull().default(true),
  private: integer('private', { mode: 'boolean' }).notNull().default(false),
  native: integer('native', { mode: 'boolean' }).notNull().default(false), // UI-only native rows (Effort, Status …)
  ratingScale: text('rating_scale'),
  section: text('section'),
  position: integer('position').notNull().default(0),
  nextOptionValue: integer('next_option_value').notNull().default(1),
  ...audit,
});

export const fieldOptions = sqliteTable('field_options', {
  id: id(),
  fieldId: integer('field_id').notNull(),
  value: integer('value').notNull(),            // optionValue, auto-increment per field
  label: text('label').notNull(),
  color: text('color'),
  position: integer('position').notNull().default(0),
}, (t) => [uniqueIndex('field_options_field_value').on(t.fieldId, t.value)]);

export const fieldValues = sqliteTable('field_values', {
  objectType: text('object_type').notNull(),
  objectId: integer('object_id').notNull(),
  fieldId: integer('field_id').notNull(),
  value: json('value'),
}, (t) => [primaryKey({ columns: [t.objectType, t.objectId, t.fieldId] })]);

// ---------------------------------------------------------------- templates
export const templates = sqliteTable('templates', {
  id: id(),
  name: text('name').notNull(),
  folder: text('folder'),
  description: text('description'),
  durationDays: integer('duration_days'),
  ...audit,
});
export const templatePlaceholders = sqliteTable('template_placeholders', {
  id: id(),
  templateId: integer('template_id'),          // null = account-wide placeholder
  name: text('name').notNull(),
  roleId: integer('role_id'),
});
export const templatePhases = sqliteTable('template_phases', {
  id: id(),
  templateId: integer('template_id').notNull(),
  name: text('name').notNull(),
  description: text('description'),
  startOffsetDays: integer('start_offset_days').notNull().default(0),
  durationDays: integer('duration_days').notNull().default(1),
  private: integer('private', { mode: 'boolean' }).notNull().default(false),
  position: integer('position').notNull().default(0),
});
export const templateTasks = sqliteTable('template_tasks', {
  id: id(),
  templateId: integer('template_id').notNull(),
  templatePhaseId: integer('template_phase_id'),
  parentTemplateTaskId: integer('parent_template_task_id'),
  name: text('name').notNull(),
  description: text('description'),
  type: text('type').notNull().default('TASK'),
  startOffsetDays: integer('start_offset_days').notNull().default(0),
  durationDays: integer('duration_days').notNull().default(1),
  effortMinutes: integer('effort_minutes'),
  placeholderIds: json('placeholder_ids'),
  private: integer('private', { mode: 'boolean' }).notNull().default(false),
  position: integer('position').notNull().default(0),
});

// ---------------------------------------------------------------- projects
export const projects = sqliteTable('projects', {
  id: id(),
  name: text('name').notNull(),
  customerCompanyId: integer('customer_company_id'),
  ownerId: integer('owner_id').notNull(),
  statusValue: integer('status_value').notNull(),
  startDate: text('start_date'),
  dueDate: text('due_date'),
  startDateActual: text('start_date_actual'),
  dueDateActual: text('due_date_actual'),
  visibility: text('visibility').notNull().default('EVERYONE'),
  archived: integer('archived', { mode: 'boolean' }).notNull().default(false),
  currency: text('currency').default('USD'),
  annualizedRecurringRevenue: integer('arr'),
  projectFee: integer('project_fee'),
  budgetedHours: real('budgeted_hours'),
  autoAllocation: integer('auto_allocation', { mode: 'boolean' }).notNull().default(false),
  externalReferenceId: text('external_reference_id'),
  templateIds: json('template_ids'),            // `sources`
  customerDomains: json('customer_domains'),
  logoColor: text('logo_color'),
  extra: json('extra'),                         // financials constants, partnerCompanies, …
  ...audit,
});

export const projectMembers = sqliteTable('project_members', {
  projectId: integer('project_id').notNull(),
  userId: integer('user_id').notNull(),
  role: text('role').notNull(),                 // MEMBER | CUSTOMER | CHAMPION
}, (t) => [primaryKey({ columns: [t.projectId, t.userId, t.role] })]);

export const projectPlaceholders = sqliteTable('project_placeholders', {
  id: id(),
  projectId: integer('project_id').notNull(),
  placeholderId: integer('placeholder_id').notNull(),
  userId: integer('user_id'),
});

export const phases = sqliteTable('phases', {
  id: id(),
  projectId: integer('project_id').notNull(),
  name: text('name').notNull(),
  description: text('description'),
  startDate: text('start_date').notNull(),
  dueDate: text('due_date').notNull(),
  startDateActual: text('start_date_actual'),
  dueDateActual: text('due_date_actual'),
  statusValue: integer('status_value').notNull(),
  private: integer('private', { mode: 'boolean' }).notNull().default(false),
  position: integer('position').notNull().default(0),
  ...audit,
}, (t) => [index('phases_project').on(t.projectId)]);

export const tasks = sqliteTable('tasks', {
  id: id(),
  projectId: integer('project_id').notNull(),
  phaseId: integer('phase_id'),
  parentTaskId: integer('parent_task_id'),
  name: text('name').notNull(),
  descriptionHtml: text('description_html'),
  privateNoteHtml: text('private_note_html'),
  type: text('type').notNull().default('TASK'), // TASK | MILESTONE
  statusValue: integer('status_value').notNull(),
  priorityValue: integer('priority_value'),
  startDate: text('start_date'),
  dueDate: text('due_date'),
  startDateActual: text('start_date_actual'),
  dueDateActual: text('due_date_actual'),
  effortMinutes: integer('effort_minutes'),
  progress: integer('progress').notNull().default(0),
  atRisk: integer('at_risk', { mode: 'boolean' }).notNull().default(false),
  archived: integer('archived', { mode: 'boolean' }).notNull().default(false),
  private: integer('private', { mode: 'boolean' }).notNull().default(false),
  billable: integer('billable', { mode: 'boolean' }).notNull().default(true),
  csatEnabled: integer('csat_enabled', { mode: 'boolean' }).notNull().default(false),
  timeEntryCategoryId: integer('time_entry_category_id'),
  externalReferenceId: text('external_reference_id'),
  kind: text('kind'),                           // UI-only: 'form' | 'sheet' | 'document' icon variants
  coverImage: text('cover_image'),              // UI-only card cover
  position: integer('position').notNull().default(0),
  extra: json('extra'),                         // revenue recognition details etc.
  ...audit,
}, (t) => [index('tasks_project').on(t.projectId), index('tasks_phase').on(t.phaseId), index('tasks_parent').on(t.parentTaskId)]);

/** Assignees and followers: either a user or a placeholder. */
export const taskPeople = sqliteTable('task_people', {
  id: id(),
  taskId: integer('task_id').notNull(),
  relation: text('relation').notNull(),         // ASSIGNEE | FOLLOWER
  userId: integer('user_id'),
  placeholderId: integer('placeholder_id'),
}, (t) => [index('task_people_task').on(t.taskId)]);

export const taskDependencies = sqliteTable('task_dependencies', {
  taskId: integer('task_id').notNull(),
  dependsOnTaskId: integer('depends_on_task_id').notNull(),
}, (t) => [primaryKey({ columns: [t.taskId, t.dependsOnTaskId] })]);

export const conversations = sqliteTable('conversations', {
  id: id(),
  taskId: integer('task_id').notNull(),
  userId: integer('user_id').notNull(),
  body: text('body').notNull(),
  private: integer('private', { mode: 'boolean' }).notNull().default(false),
  createdAt: ts('created_at').notNull(),
});

// ---------------------------------------------------------------- time & resourcing
export const timeEntries = sqliteTable('time_entries', {
  id: id(),
  userId: integer('user_id').notNull(),
  date: text('date').notNull(),
  minutes: integer('minutes').notNull(),
  activityName: text('activity_name'),
  projectId: integer('project_id'),
  phaseId: integer('phase_id'),
  taskId: integer('task_id'),
  categoryId: integer('category_id'),
  budgetId: integer('budget_id'),
  billable: integer('billable', { mode: 'boolean' }).notNull().default(true),
  notes: text('notes'),
  status: text('status'),
  deleted: integer('deleted', { mode: 'boolean' }).notNull().default(false),
  extra: json('extra'),                         // approval fields, rates, sourceType
  ...audit,
});

export const timeOffs = sqliteTable('time_offs', {
  id: id(),
  userId: integer('user_id').notNull(),
  startDate: text('start_date').notNull(),
  endDate: text('end_date').notNull(),
  type: text('type').notNull(),                 // FULL_DAY | HALF_DAY | CUSTOM
  durationMinutes: integer('duration_minutes').notNull(),
  note: text('note'),
  notifyUserIds: json('notify_user_ids'),
  createdAt: ts('created_at').notNull(),
  createdBy: integer('created_by'),
});

export const resourceAllocations = sqliteTable('resource_allocations', {
  id: id(),
  projectId: integer('project_id').notNull(),
  userId: integer('user_id'),
  placeholderId: integer('placeholder_id'),
  roleId: integer('role_id'),
  startDate: text('start_date').notNull(),
  endDate: text('end_date').notNull(),
  minutesPerDay: integer('minutes_per_day').notNull(),
  allocationType: text('allocation_type'),
  extra: json('extra'),
  ...audit,
});

// ---------------------------------------------------------------- spaces
export const spaces = sqliteTable('spaces', {
  id: id(),
  projectId: integer('project_id').notNull(),
  name: text('name').notNull(),
  private: integer('private', { mode: 'boolean' }).notNull().default(false),
  ...audit,
});
export const spaceDocuments = sqliteTable('space_documents', {
  id: id(),
  spaceId: integer('space_id').notNull(),
  name: text('name').notNull(),
  type: text('type').notNull(),                 // ROCKETLANE_DOCUMENT | EMBEDDED_DOCUMENT …
  url: text('url'),
  extra: json('extra'),
  private: integer('private', { mode: 'boolean' }).notNull().default(false),
  ...audit,
});

// ---------------------------------------------------------------- financials
export const budgets = sqliteTable('budgets', {
  id: id(),
  projectId: integer('project_id').notNull(),
  name: text('name').notNull(),
  billingType: text('billing_type').notNull(),
  revenueRecognitionType: text('revenue_recognition_type'),
  customRevRecConfigId: integer('custom_rev_rec_config_id'),
  currency: text('currency'),
  startDate: text('start_date'),
  endDate: text('end_date'),
  amount: real('amount'),
  hours: real('hours'),
  isDefault: integer('is_default', { mode: 'boolean' }).notNull().default(false),
  extra: json('extra'),                         // contracts, metrics, rev-rec plans, status
  ...audit,
});
export const customRevRecConfigs = sqliteTable('custom_rev_rec_configs', {
  id: id(),
  name: text('name').notNull(),
  billingType: text('billing_type').notNull(),
});
export const invoices = sqliteTable('invoices', {
  id: id(),
  companyId: integer('company_id').notNull(),
  invoiceNumber: text('invoice_number').notNull(),
  dateOfIssue: text('date_of_issue'),
  dueDate: text('due_date'),
  currency: text('currency'),
  status: text('status'),
  extra: json('extra'),                         // amounts, projects, budgets, attachments, notes
  ...audit,
});
export const invoiceLines = sqliteTable('invoice_lines', {
  id: id(),
  invoiceId: integer('invoice_id').notNull(),
  data: json('data').notNull(),
});
export const invoicePayments = sqliteTable('invoice_payments', {
  id: id(),
  invoiceId: integer('invoice_id').notNull(),
  data: json('data').notNull(),
});

// ---------------------------------------------------------------- events & webhooks
export const domainEvents = sqliteTable('domain_events', {
  eventId: text('event_id').primaryKey(),
  eventType: text('event_type').notNull(),
  resourceType: text('resource_type').notNull(),
  resourceId: integer('resource_id').notNull(),
  projectId: integer('project_id'),
  before: json('before'),
  after: json('after'),
  changedFields: json('changed_fields'),
  actor: json('actor').notNull(),
  occurredAt: ts('occurred_at').notNull(),
}, (t) => [index('domain_events_time').on(t.occurredAt)]);

export const webhooks = sqliteTable('webhooks', {
  id: id(),
  name: text('name').notNull(),
  url: text('url').notNull(),
  description: text('description'),
  basicAuthUser: text('basic_auth_user'),
  basicAuthPass: text('basic_auth_pass'),
  enabled: integer('enabled', { mode: 'boolean' }).notNull().default(true),
  ...audit,
});

export const automations = sqliteTable('automations', {
  id: id(),
  name: text('name').notNull(),
  trigger: text('trigger').notNull(),           // EventType
  filter: json('filter'),                       // ConditionGroup | null
  webhookId: integer('webhook_id').notNull(),
  enabled: integer('enabled', { mode: 'boolean' }).notNull().default(true),
  ...audit,
});

export const webhookDeliveries = sqliteTable('webhook_deliveries', {
  id: id(),
  eventId: text('event_id').notNull(),
  webhookId: integer('webhook_id').notNull(),
  automationId: integer('automation_id'),
  url: text('url').notNull(),
  requestHeaders: json('request_headers').notNull(),
  requestBody: json('request_body').notNull(),
  responseStatus: integer('response_status'),
  responseBody: text('response_body'),
  latencyMs: integer('latency_ms'),
  ok: integer('ok', { mode: 'boolean' }).notNull().default(false),
  error: text('error'),
  attempt: integer('attempt').notNull().default(1),
  retryOf: integer('retry_of'),
  sentAt: ts('sent_at').notNull(),
}, (t) => [index('deliveries_time').on(t.sentAt)]);

// ---------------------------------------------------------------- Advanced Jira (integration-owned)
export const jiraConnections = sqliteTable('jira_connections', {
  id: id(),
  provider: text('provider').notNull(),         // fake | external
  site: text('site').notNull(),
  accountEmail: text('account_email').notNull(),
  status: text('status').notNull(),             // connected | disconnected | token_error
  setup: text('setup'),                         // single | per_project
  lastSuccessAt: ts('last_success_at'),
  connectedAt: ts('connected_at').notNull(),
});

export const jiraMappings = sqliteTable('jira_mappings', {
  id: id(),
  connectionId: integer('connection_id').notNull(),
  scope: text('scope').notNull(),               // workspace | project
  projectId: integer('project_id'),
  spaceKey: text('space_key'),
  structure: json('structure').notNull(),
  direction: text('direction').notNull(),
  fieldMaps: json('field_maps').notNull(),
  valueMaps: json('value_maps').notNull(),
  rules: json('rules').notNull(),
  updatedAt: ts('updated_at').notNull(),
});

export const jiraProjectLinks = sqliteTable('jira_project_links', {
  projectId: integer('project_id').primaryKey(),
  mappingId: integer('mapping_id').notNull(),
  spaceKey: text('space_key').notNull(),
  epicKey: text('epic_key'),
  epicMode: text('epic_mode'),
  existingTasks: text('existing_tasks').notNull(),
  status: text('status').notNull(),             // linked | paused
  linkedAt: ts('linked_at').notNull(),
  lastSyncedAt: ts('last_synced_at'),
});

export const jiraItemLinks = sqliteTable('jira_item_links', {
  id: id(),
  rlType: text('rl_type').notNull(),            // PROJECT | PHASE | TASK | SUBTASK
  rlId: integer('rl_id').notNull(),
  projectId: integer('project_id').notNull(),
  jiraKey: text('jira_key').notNull(),
  jiraType: text('jira_type').notNull(),
  spaceKey: text('space_key').notNull(),
  source: text('source').notNull(),             // rule | manual | inbound | project_link
  linkedAt: ts('linked_at').notNull(),
  lastSyncedAt: ts('last_synced_at'),
}, (t) => [uniqueIndex('jira_item_links_rl').on(t.rlType, t.rlId), index('jira_item_links_key').on(t.jiraKey)]);

export const jiraSyncLogs = sqliteTable('jira_sync_logs', {
  id: id(),
  at: ts('at').notNull(),
  projectId: integer('project_id'),
  event: text('event').notNull(),
  result: text('result').notNull(),             // ok | failed | skipped
  guidance: text('guidance'),
  payload: json('payload'),                     // what to re-run on Retry
  retryable: integer('retryable', { mode: 'boolean' }).notNull().default(false),
  retriedAt: ts('retried_at'),
  retryOf: integer('retry_of'),
}, (t) => [index('jira_sync_logs_at').on(t.at)]);

export const jiraSyncJobs = sqliteTable('jira_sync_jobs', {
  id: id(),
  kind: text('kind').notNull(),
  payload: json('payload').notNull(),
  state: text('state').notNull(),               // queued | running | done | failed
  attempts: integer('attempts').notNull().default(0),
  runAfter: ts('run_after').notNull(),
  createdAt: ts('created_at').notNull(),
});

// ---------------------------------------------------------------- fake Jira (FakeJiraProvider only)
export const fjSites = sqliteTable('fj_sites', {
  id: text('id').primaryKey(),                  // "safwaan-rl-jira"
  url: text('url').notNull(),
});
export const fjSpaces = sqliteTable('fj_spaces', {
  key: text('key').primaryKey(),
  siteId: text('site_id').notNull(),
  name: text('name').notNull(),
  kind: text('kind').notNull(),                 // company-managed | team-managed
  tier: text('tier').notNull(),
  nextNumber: integer('next_number').notNull().default(1),
});
export const fjWorkTypes = sqliteTable('fj_work_types', {
  spaceKey: text('space_key').notNull(),
  name: text('name').notNull(),
  level: integer('level').notNull(),
  removed: integer('removed', { mode: 'boolean' }).notNull().default(false),
}, (t) => [primaryKey({ columns: [t.spaceKey, t.name] })]);
export const fjFields = sqliteTable('fj_fields', {
  spaceKey: text('space_key').notNull(),
  workType: text('work_type').notNull(),        // '*' = all work types
  fieldId: text('field_id').notNull(),
  name: text('name').notNull(),
  type: text('type').notNull(),
  requiredOnCreate: integer('required_on_create', { mode: 'boolean' }).notNull().default(false),
  readOnly: integer('read_only', { mode: 'boolean' }).notNull().default(false),
  options: json('options'),
}, (t) => [primaryKey({ columns: [t.spaceKey, t.workType, t.fieldId] })]);
export const fjStatuses = sqliteTable('fj_statuses', {
  spaceKey: text('space_key').notNull(),
  name: text('name').notNull(),
  category: text('category').notNull(),
  position: integer('position').notNull().default(0),
}, (t) => [primaryKey({ columns: [t.spaceKey, t.name] })]);
export const fjTransitions = sqliteTable('fj_transitions', {
  spaceKey: text('space_key').notNull(),
  fromStatus: text('from_status').notNull(),
  toStatus: text('to_status').notNull(),
}, (t) => [primaryKey({ columns: [t.spaceKey, t.fromStatus, t.toStatus] })]);
export const fjUsers = sqliteTable('fj_users', {
  accountId: text('account_id').primaryKey(),
  email: text('email').notNull(),
  displayName: text('display_name').notNull(),
});
export const fjWorkItems = sqliteTable('fj_work_items', {
  key: text('key').primaryKey(),
  spaceKey: text('space_key').notNull(),
  type: text('type').notNull(),
  summary: text('summary').notNull(),
  description: text('description'),
  status: text('status').notNull(),
  assigneeAccountId: text('assignee_account_id'),
  priority: text('priority'),
  labels: json('labels'),
  dueDate: text('due_date'),
  startDate: text('start_date'),
  parentKey: text('parent_key'),
  fields: json('fields'),                       // custom fields by id (team, story points …)
  created: ts('created').notNull(),
  updated: ts('updated').notNull(),
  resolved: ts('resolved'),
}, (t) => [index('fj_items_space').on(t.spaceKey)]);
export const fjChangelog = sqliteTable('fj_changelog', {
  id: id(),
  key: text('key').notNull(),
  at: ts('at').notNull(),
  changes: json('changes').notNull(),           // { field: { from, to } }
  source: text('source').notNull(),             // 'jira' (dev panel / human) | 'integration'
  processed: integer('processed', { mode: 'boolean' }).notNull().default(false),
});

// ---------------------------------------------------------------- Jira mirror (RefoldJiraBackend only)
// Local copy of the Jira work items and users the integration has written or seen through Refold actions. It lets the existing inbound
// diff engine run (changelog rows are shared with fj_changelog, source 'jira' | 'integration'). Separate from fj_* so the fake data is never touched.
export const rjWorkItems = sqliteTable('rj_work_items', {
  key: text('key').primaryKey(),
  spaceKey: text('space_key').notNull(),
  type: text('type').notNull(),
  summary: text('summary').notNull(),
  description: text('description'),
  status: text('status').notNull(),
  assigneeAccountId: text('assignee_account_id'),
  priority: text('priority'),
  labels: json('labels'),
  dueDate: text('due_date'),
  startDate: text('start_date'),
  parentKey: text('parent_key'),
  fields: json('fields'),
  created: ts('created').notNull(),
  updated: ts('updated').notNull(),
  resolved: ts('resolved'),
}, (t) => [index('rj_items_space').on(t.spaceKey)]);
export const rjUsers = sqliteTable('rj_users', {
  accountId: text('account_id').primaryKey(),
  email: text('email').notNull(),
  displayName: text('display_name').notNull(),
});
