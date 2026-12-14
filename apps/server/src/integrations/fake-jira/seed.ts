import { schema, type DB } from '../../db/client.js';

/**
 * Seeds the fake Jira (fj_* tables) from the prototype's SITES / HIER / EXISTING data.
 * Deterministic: fixed timestamps, so tests and screenshots are stable.
 */
const T0 = Date.UTC(2026, 9, 1, 9, 0, 0);
const day = (n: number) => T0 + n * 86_400_000;

type Kind = 'company-managed' | 'team-managed';
interface SpaceDef { key: string; site: string; name: string; kind: Kind; tier: string; types: Array<[string, number]> }

const CM_TYPES: Array<[string, number]> = [['Epic', 1], ['Story', 0], ['Task', 0], ['Bug', 0], ['Sub-task', -1]];
const TM_TYPES: Array<[string, number]> = [['Task', 0], ['Request', 0], ['Subtask', -1]];

const SPACES: SpaceDef[] = [
  { key: 'SCRUM', site: 'safwaan-rl-jira', name: 'Hello RocketLane Jira Space', kind: 'company-managed', tier: 'Premium',
    types: [['Initiative', 2], ['Epic', 1], ['Customer Implementation', 1], ['Story', 0], ['Task', 0], ['Bug', 0], ['Sub-task', -1]] },
  { key: 'COM2', site: 'safwaan-rl-jira', name: 'COM SPACE 2', kind: 'company-managed', tier: 'Standard', types: CM_TYPES },
  { key: 'ACME', site: 'safwaan-rl-jira', name: 'Acme Onboarding', kind: 'company-managed', tier: 'Standard', types: CM_TYPES },
  { key: 'GLX', site: 'safwaan-rl-jira', name: 'Globex Rollout', kind: 'company-managed', tier: 'Standard', types: CM_TYPES },
  { key: 'INI', site: 'safwaan-rl-jira', name: 'Initech Implementation', kind: 'company-managed', tier: 'Premium', types: CM_TYPES },
  { key: 'HOO', site: 'safwaan-rl-jira', name: 'Hooli Migration', kind: 'company-managed', tier: 'Standard', types: CM_TYPES },
  { key: 'UMB', site: 'safwaan-rl-jira', name: 'Umbrella Migration', kind: 'company-managed', tier: 'Standard', types: CM_TYPES },
  { key: 'SP2MON', site: 'safwaan-rl-dept-2', name: 'Space 2 - Monday', kind: 'team-managed', tier: 'Free', types: TM_TYPES },
  { key: 'OPS', site: 'safwaan-rl-dept-2', name: 'Support Desk', kind: 'team-managed', tier: 'Free', types: TM_TYPES },
];

export const TEAM_FIELD_ID = 'customfield_10030';
export const STORY_POINTS_FIELD_ID = 'customfield_10016';

const USERS: Array<[string, string, string]> = [
  ['acc-shrey', 'shrey.jariwala@refold.example', 'Shrey Jariwala'],
  ['acc-karthik', 'karthik.ramaiah@refold.example', 'Karthik Ramaiah'],
  ['acc-rachel', 'rachel@refold.example', 'Rachel'],
  ['acc-richard', 'richard.knox@refold.example', 'Richard Knox'],
  ['acc-paul', 'paul@refold.example', 'Paul'],
  ['acc-priya', 'priya.raman@refold.example', 'Priya Raman'],
  ['acc-sam', 'sam.kumar@refold.example', 'Sam Kumar'],
  ['acc-safwaan', 'safwaan@refold.example', 'Safwaan C'],
  ['acc-bot', 'eng-bot@refold.example', 'Engineering bot'],
  ['acc-dev', 'dev.patel@refold.example', 'Dev Patel'],
];

interface ItemDef {
  key: string; type: string; summary: string; status?: string; assignee?: string; priority?: string;
  labels?: string[]; due?: string; start?: string; parent?: string; fields?: Record<string, unknown>; description?: string;
}
const ITEMS: ItemDef[] = [
  { key: 'SCRUM-5', type: 'Initiative', summary: 'FY27 customer launches', status: 'In Progress', priority: 'Medium', due: '2027-03-31' },
  { key: 'SCRUM-12', type: 'Epic', summary: 'Acme onboarding', status: 'In Progress', priority: 'High', parent: 'SCRUM-5', due: '2027-02-15', start: '2026-10-05' },
  { key: 'SCRUM-40', type: 'Customer Implementation', summary: 'Globex rollout', status: 'To Do', priority: 'Medium', parent: 'SCRUM-5' },
  { key: 'SCRUM-49', type: 'Story', summary: 'SSO setup checklist', status: 'To Do', priority: 'Medium', parent: 'SCRUM-12', assignee: 'acc-priya', description: 'Checklist of identity-provider steps for SSO.' },
  { key: 'SCRUM-51', type: 'Story', summary: 'Kickoff call', status: 'Done', priority: 'Medium', parent: 'SCRUM-12', assignee: 'acc-sam', due: '2026-10-09' },
  { key: 'SCRUM-52', type: 'Story', summary: 'Share SOW and timeline', status: 'Done', priority: 'Low', parent: 'SCRUM-12', assignee: 'acc-sam', due: '2026-10-12' },
  { key: 'SCRUM-55', type: 'Story', summary: 'Configure SSO for Acme', status: 'In Progress', priority: 'High', parent: 'SCRUM-12', assignee: 'acc-priya', due: '2026-12-18', start: '2026-12-01', fields: { [STORY_POINTS_FIELD_ID]: 5 } },
  { key: 'SCRUM-56', type: 'Sub-task', summary: 'Verify SAML metadata', status: 'To Do', priority: 'Medium', parent: 'SCRUM-55', assignee: 'acc-priya' },
  { key: 'SCRUM-57', type: 'Story', summary: 'Import customer data', status: 'To Do', priority: 'Medium', parent: 'SCRUM-40', due: '2027-01-20' },
  { key: 'SCRUM-61', type: 'Bug', summary: 'SSO login fails on mobile', status: 'To Do', priority: 'High', labels: ['customer-visible'], parent: 'SCRUM-12', assignee: 'acc-dev' },
  { key: 'COM2-8', type: 'Epic', summary: 'Acme onboarding', status: 'In Progress', priority: 'High' },
  { key: 'COM2-9', type: 'Story', summary: 'Provision sandbox environment', status: 'In Progress', priority: 'High', parent: 'COM2-8', labels: ['customer-visible'], assignee: 'acc-dev', due: '2026-12-20', fields: { [TEAM_FIELD_ID]: 'Platform' } },
  { key: 'COM2-10', type: 'Story', summary: 'Data import script', status: 'To Do', priority: 'Medium', parent: 'COM2-8', fields: { [TEAM_FIELD_ID]: 'Data' } },
  { key: 'COM2-14', type: 'Epic', summary: 'Q4 implementations', status: 'In Progress', priority: 'Medium' },
  { key: 'COM2-15', type: 'Story', summary: 'Quarterly capacity planning', status: 'In Review', priority: 'Low', parent: 'COM2-14', assignee: 'acc-karthik', fields: { [TEAM_FIELD_ID]: 'Backend' } },
  { key: 'COM2-21', type: 'Epic', summary: 'Globex rollout', status: 'To Do', priority: 'Medium' },
  { key: 'COM2-22', type: 'Bug', summary: 'Globex SSO redirect loop', status: 'Blocked', priority: 'Highest', parent: 'COM2-21', labels: ['customer-visible'], assignee: 'acc-dev' },
  { key: 'COM2-23', type: 'Story', summary: 'Globex data mapping', status: 'To Do', priority: 'Medium', parent: 'COM2-21', fields: { [TEAM_FIELD_ID]: 'Data' } },
  { key: 'SP2MON-1', type: 'Task', summary: 'Set up Monday board', status: 'In Progress', priority: 'Medium', assignee: 'acc-rachel', due: '2026-12-22' },
  { key: 'SP2MON-2', type: 'Request', summary: 'Customer asks for CSV export', status: 'To Do', priority: 'High', labels: ['customer-facing'] },
  { key: 'SP2MON-3', type: 'Subtask', summary: 'Draft export template', status: 'To Do', priority: 'Low', parent: 'SP2MON-1' },
  { key: 'OPS-1', type: 'Request', summary: 'Reset customer admin password', status: 'Done', priority: 'Low', assignee: 'acc-paul' },
];

const PRIORITIES = ['Highest', 'High', 'Medium', 'Low', 'Lowest'];

const BASE_FIELDS: Array<[string, string, string, boolean, boolean]> = [
  // id, name, type, requiredOnCreate, readOnly
  ['summary', 'Summary', 'string', true, false],
  ['description', 'Description', 'text', false, false],
  ['status', 'Status', 'status', false, false],
  ['assignee', 'Assignee', 'user', false, false],
  ['duedate', 'Due date', 'date', false, false],
  ['startdate', 'Start date', 'date', false, false],
  ['priority', 'Priority', 'priority', false, false],
  ['labels', 'Labels', 'labels', false, false],
  [STORY_POINTS_FIELD_ID, 'Story point estimate', 'number', false, false],
  ['key', 'Key', 'readonly', false, true],
  ['created', 'Created', 'readonly', false, true],
  ['resolved', 'Resolved', 'readonly', false, true],
];

export async function seedFakeJira(db: DB): Promise<void> {
  await db.insert(schema.fjSites).values([
    { id: 'safwaan-rl-jira', url: 'safwaan-rl-jira.atlassian.net' },
    { id: 'safwaan-rl-dept-2', url: 'safwaan-rl-dept-2.atlassian.net' },
  ]);
  await db.insert(schema.fjUsers).values(USERS.map(([accountId, email, displayName]) => ({ accountId, email, displayName })));

  for (const s of SPACES) {
    const highest = Math.max(0, ...ITEMS.filter((i) => i.key.startsWith(`${s.key}-`)).map((i) => Number(i.key.split('-')[1])));
    await db.insert(schema.fjSpaces).values({ key: s.key, siteId: s.site, name: s.name, kind: s.kind, tier: s.tier, nextNumber: highest + 1 });
    await db.insert(schema.fjWorkTypes).values(s.types.map(([name, level]) => ({ spaceKey: s.key, name, level, removed: false })));
    await db.insert(schema.fjFields).values(BASE_FIELDS.map(([fieldId, name, type, requiredOnCreate, readOnly]) => ({
      spaceKey: s.key, workType: '*', fieldId, name, type, requiredOnCreate, readOnly, options: null,
    })));
    const statuses: Array<[string, string]> = s.kind === 'company-managed'
      ? [['To Do', 'To Do'], ['In Progress', 'In Progress'], ['In Review', 'In Progress'], ['Blocked', 'In Progress'], ['Done', 'Done']]
      : [['To Do', 'To Do'], ['In Progress', 'In Progress'], ['Done', 'Done']];
    await db.insert(schema.fjStatuses).values(statuses.map(([name, category], position) => ({ spaceKey: s.key, name, category, position })));
    const transitions = [];
    for (const [from] of statuses) for (const [to] of statuses) {
      if (from === to) continue;
      if (from === 'Done' && (to === 'To Do' || to === 'Blocked')) continue;   // "no workflow path" case
      transitions.push({ spaceKey: s.key, fromStatus: from, toStatus: to });
    }
    await db.insert(schema.fjTransitions).values(transitions);
  }

  // COM2 Story: "Team" is required on create (drives the "required field unmapped" use case).
  await db.insert(schema.fjFields).values({
    spaceKey: 'COM2', workType: 'Story', fieldId: TEAM_FIELD_ID, name: 'Team', type: 'option',
    requiredOnCreate: true, readOnly: false, options: ['Backend', 'Platform', 'Data'],
  });

  let n = 0;
  for (const it of ITEMS) {
    const created = day(n++);
    const status = it.status ?? 'To Do';
    await db.insert(schema.fjWorkItems).values({
      key: it.key, spaceKey: it.key.split('-')[0]!, type: it.type, summary: it.summary,
      description: it.description ?? null, status, assigneeAccountId: it.assignee ?? null,
      priority: it.priority ?? 'Medium', labels: it.labels ?? [], dueDate: it.due ?? null, startDate: it.start ?? null,
      parentKey: it.parent ?? null, fields: it.fields ?? {}, created, updated: created + 3_600_000,
      resolved: status === 'Done' ? created + 86_400_000 : null,
    });
  }
}

export const JIRA_PRIORITIES = PRIORITIES;
