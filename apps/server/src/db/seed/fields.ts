import { schema, nextId, ts, type DB, type SeedRefs } from './helpers.js';

interface F {
  key: string; objectType: 'PROJECT' | 'TASK' | 'USER' | 'COMPANY'; type: string; label: string;
  options?: Array<[string, string]>; ratingScale?: string; native?: boolean; description?: string;
}

const FIELDS: F[] = [
  // Project fields
  { key: 'projectType', objectType: 'PROJECT', type: 'SINGLE_CHOICE', label: 'Project type', options: [['Implementation', 'BLUE'], ['Migration', 'PURPLE'], ['Support', 'GREEN']] },
  { key: 'needsEngineering', objectType: 'PROJECT', type: 'YES_OR_NO', label: 'Needs engineering' },
  { key: 'region', objectType: 'PROJECT', type: 'SINGLE_CHOICE', label: 'Region', options: [['NA', 'TEAL'], ['EMEA', 'YELLOW'], ['APAC', 'MAGENTA']] },
  { key: 'contractValue', objectType: 'PROJECT', type: 'NUMBER', label: 'Contract value' },
  { key: 'goLiveDate', objectType: 'PROJECT', type: 'DATE', label: 'Go-live date' },
  { key: 'kickoffNotes', objectType: 'PROJECT', type: 'MULTI_LINE_TEXT', label: 'Kickoff notes' },
  { key: 'csat', objectType: 'PROJECT', type: 'RATING', label: 'CSAT', ratingScale: 'FIVE' },
  { key: 'execSponsor', objectType: 'PROJECT', type: 'SINGLE_USER', label: 'Executive sponsor' },
  // Task fields
  { key: 'team', objectType: 'TASK', type: 'SINGLE_CHOICE', label: 'Team', options: [['Backend', 'BLUE'], ['Integrations', 'PURPLE'], ['Data', 'TEAL']] },
  { key: 'tags', objectType: 'TASK', type: 'MULTIPLE_CHOICE', label: 'Tags', options: [['Integration', 'CYAN'], ['Custom build', 'MAGENTA'], ['Data import', 'YELLOW']] },
  { key: 'effortHours', objectType: 'TASK', type: 'NUMBER', label: 'Effort (hours)' },
  { key: 'visibleToCustomer', objectType: 'TASK', type: 'YES_OR_NO', label: 'Visible to customer' },
  { key: 'jiraKey', objectType: 'TASK', type: 'TEXT', label: 'Jira key' },
  { key: 'reviewers', objectType: 'TASK', type: 'MULTIPLE_USER', label: 'Reviewers' },
  // User and company fields
  { key: 'location', objectType: 'USER', type: 'TEXT', label: 'Location' },
  { key: 'industry', objectType: 'COMPANY', type: 'TEXT', label: 'Industry' },
  { key: 'accountNotes', objectType: 'COMPANY', type: 'NOTE', label: 'Account Notes', options: [['sales', 'BLUE'], ['support', 'GREEN']] },
  // UI-only native task fields (listed on Settings -> Task fields; never returned by /api/1.0/fields)
  { key: 'native:Effort', objectType: 'TASK', type: 'NUMBER', label: 'Effort', native: true },
  { key: 'native:Progress', objectType: 'TASK', type: 'NUMBER', label: 'Progress', native: true },
  { key: 'native:Priority', objectType: 'TASK', type: 'SINGLE_CHOICE', label: 'Priority', native: true },
  { key: 'native:Status', objectType: 'TASK', type: 'SINGLE_CHOICE', label: 'Status', native: true },
  // Jira: the project's own Jira work item id, set from the project's Jira tab (link an existing work item). Last, so other ids stay put.
  { key: 'jiraWorkItemId', objectType: 'PROJECT', type: 'TEXT', label: 'Jira Work Item ID' },
];

export async function seedFields(db: DB, refs: SeedRefs) {
  const at = ts(2026, 1, 6);
  const pos: Record<string, number> = {};
  for (const f of FIELDS) {
    const id = await nextId(db);
    refs.fields[f.key] = id;
    pos[f.objectType] = (pos[f.objectType] ?? 0) + 1;
    await db.insert(schema.fields).values({
      id, objectType: f.objectType, type: f.type, label: f.label, description: f.description ?? null, enabled: true, private: false,
      native: !!f.native, ratingScale: f.ratingScale ?? null, section: f.native ? 'Native' : 'Custom fields', position: pos[f.objectType],
      nextOptionValue: (f.options?.length ?? 0) + 1, createdAt: at, updatedAt: at, createdBy: refs.users.shrey, updatedBy: refs.users.shrey,
    });
    refs.options[f.key] = {};
    for (let i = 0; i < (f.options?.length ?? 0); i++) {
      const [label, color] = f.options![i];
      await db.insert(schema.fieldOptions).values({ id: await nextId(db), fieldId: id, value: i + 1, label, color, position: i + 1 });
      refs.options[f.key][label] = i + 1;
    }
  }
}

export async function seedUserCompanyFieldValues(db: DB, refs: SeedRefs) {
  const loc: Record<string, string> = { shrey: 'San Francisco', karthik: 'Austin', rachel: 'New York', richard: 'London', paul: 'Toronto', arnav: 'Bengaluru', amit: 'Pune', priya: 'Chennai', sam: 'Dublin', safwaan: 'Dubai' };
  for (const [k, v] of Object.entries(loc)) await db.insert(schema.fieldValues).values({ objectType: 'USER', objectId: refs.users[k], fieldId: refs.fields.location, value: v });
  const ind: Record<string, string> = { Acme: 'Manufacturing', Modert: 'Retail', Globex: 'Logistics', PartnerCo: 'Consulting' };
  for (const [k, v] of Object.entries(ind)) await db.insert(schema.fieldValues).values({ objectType: 'COMPANY', objectId: refs.companies[k], fieldId: refs.fields.industry, value: v });
  // Company notes on the NOTE field (tags are the field's options).
  const notes: Array<[string, string, string, number[]]> = [
    ['Acme', 'Q1 planning discussion', 'Initial contact: discussed Q1 roadmap and pricing.', [1]],
    ['Acme', 'Support escalation path', 'Primary contact for escalations is Jordan Lee.', [2]],
    ['Modert', 'Procurement notes', 'Annual contract; PO required before kickoff.', [1, 2]],
  ];
  let n = 0;
  for (const [c, title, text, tagIds] of notes) {
    const at = ts(2026, 6, 1 + n++);
    await db.insert(schema.companyNotes).values({ id: await nextId(db), companyId: refs.companies[c], fieldId: refs.fields.accountNotes, title, text, tagIds, createdAt: at, updatedAt: at, createdBy: refs.users.shrey, updatedBy: refs.users.shrey });
  }
}
