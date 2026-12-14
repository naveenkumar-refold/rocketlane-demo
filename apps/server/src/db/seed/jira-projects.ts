import type { DB, SeedRefs } from './helpers.js';
import { seedProject, type ProjectSeed, type TaskSeed } from './project-builder.js';

const done = 'Completed' as const, prog = 'In progress' as const, todo = 'To do' as const, rfe = 'Ready for engineering' as const;
const t = (name: string, status: TaskSeed['status'], who: string[], start: string, due: string, o: Partial<TaskSeed> = {}): TaskSeed =>
  ({ name, status, who, start, due, ...o });

/** Projects for the Advanced Jira use cases (UC1-UC13). */
const ACME_ONBOARDING: ProjectSeed = {
  name: 'Acme Onboarding', customer: 'Acme', owner: 'shrey', status: 'In progress', start: '2026-11-23', due: '2027-01-29', created: [2026, 11, 20],
  members: ['karthik', 'priya', 'sam'], customers: ['jordan', 'maya'],
  fields: [['projectType', 'Implementation'], ['needsEngineering', true], ['region', 'NA'], ['contractValue', 48000], ['goLiveDate', '2027-01-29'], ['execSponsor', 'jordan']],
  phases: [
    { name: 'Kickoff', start: '2026-11-23', due: '2026-12-04', status: 'Completed', tasks: [
      t('Kickoff call', done, ['karthik'], '2026-11-23', '2026-11-24', { type: 'MILESTONE' }),
      t('Share SOW and timeline', done, ['shrey'], '2026-11-24', '2026-11-25'),
      t('Confirm stakeholders', done, ['karthik'], '2026-11-25', '2026-11-27'),
      t('Collect success criteria', done, ['sam'], '2026-11-30', '2026-12-02'),
      t('Kickoff summary', done, ['karthik'], '2026-12-04', '2026-12-04'),
    ] },
    { name: 'Engineering setup', start: '2026-12-07', due: '2026-12-24', status: 'In progress', tasks: [
      t('Configure SSO', prog, ['priya'], '2026-12-10', '2026-12-18', { effort: 360, priority: 'High', fields: [['team', 'Backend'], ['tags', ['Integration']], ['jiraKey', 'SCRUM-12']], subs: [
        t('Collect IdP metadata', prog, ['priya'], '2026-12-10', '2026-12-14'),
      ] }),
      t('Provision sandbox environment', rfe, ['sam'], '2026-12-07', '2026-12-11', { fields: [['team', 'Backend']] }),
      t('Set up API access and keys', rfe, ['priya'], '2026-12-08', '2026-12-14', { fields: [['team', 'Integrations'], ['tags', ['Integration']]] }),
      t('Build webhook receiver', rfe, ['priya'], '2026-12-14', '2026-12-18', { fields: [['team', 'Integrations'], ['tags', ['Custom build', 'Integration']], ['effortHours', 12]] }),
      t('Configure data pipeline', prog, ['sam'], '2026-12-10', '2026-12-21', { fields: [['team', 'Data'], ['tags', ['Data import']]] }),
      t('Security review', todo, ['karthik'], '2026-12-21', '2026-12-23'),
      t('Environment sign-off', todo, ['shrey'], '2026-12-24', '2026-12-24', { type: 'MILESTONE' }),
    ] },
    { name: 'Data migration', start: '2026-12-28', due: '2027-01-15', status: 'To do', tasks: [
      t('Import customer data', todo, ['sam'], '2026-12-28', '2027-01-06', { fields: [['team', 'Data'], ['tags', ['Data import']]] }),
      t('Map legacy fields', todo, ['sam'], '2026-12-28', '2026-12-31'),
      t('Validate migrated records', todo, ['karthik'], '2027-01-07', '2027-01-12'),
      t('Migration dry run', todo, ['sam'], '2027-01-12', '2027-01-13'),
      t('Data migration sign-off', todo, ['shrey'], '2027-01-15', '2027-01-15', { type: 'MILESTONE' }),
      t('Cutover plan', todo, ['karthik'], '2027-01-08', '2027-01-14'),
    ] },
    { name: 'Go-live', start: '2027-01-18', due: '2027-01-29', status: 'To do', tasks: [
      t('User acceptance testing', todo, ['karthik'], '2027-01-18', '2027-01-22'),
      t('Go-live checklist', todo, ['shrey'], '2027-01-25', '2027-01-26', { kind: 'sheet' }),
      t('Go-live', todo, ['shrey'], '2027-01-28', '2027-01-28', { type: 'MILESTONE' }),
      t('Customer training', todo, ['sam'], '2027-01-26', '2027-01-27'),
      t('Hypercare handoff', todo, ['karthik'], '2027-01-29', '2027-01-29'),
    ] },
  ],
};

const GLOBEX: ProjectSeed = {
  name: 'Globex Rollout', customer: 'Globex', owner: 'shrey', status: 'In progress', start: '2026-12-01', due: '2027-02-26', created: [2026, 11, 27],
  members: ['priya', 'richard', 'safwaan'], customers: ['elena'],
  fields: [['projectType', 'Implementation'], ['needsEngineering', false], ['region', 'EMEA'], ['contractValue', 72000], ['csat', 4]],
  phases: [
    { name: 'Discovery', start: '2026-12-01', due: '2026-12-11', status: 'Completed', tasks: [
      t('Discovery workshop', done, ['richard'], '2026-12-01', '2026-12-03'),
      t('Document current process', done, ['richard'], '2026-12-04', '2026-12-09'),
      t('Discovery sign-off', done, ['shrey'], '2026-12-11', '2026-12-11', { type: 'MILESTONE' }),
    ] },
    { name: 'Configuration', start: '2026-12-01', due: '2026-12-19', status: 'In progress', tasks: [
      t('Configure SSO', prog, ['priya'], '2026-12-07', '2026-12-17', { subs: [t('Collect IdP metadata', todo, ['priya'], '2026-12-07', '2026-12-11')] }),
      t('Set up roles and permissions', prog, ['safwaan'], '2026-12-07', '2026-12-14'),
      t('Configure workspace', todo, ['richard'], '2026-12-10', '2026-12-16'),
      t('Import sample data', todo, ['safwaan'], '2026-12-14', '2026-12-18'),
    ] },
    { name: 'Integration build', start: '2026-12-21', due: '2027-01-29', status: 'To do', tasks: [
      t('Build ERP connector', todo, ['priya'], '2026-12-21', '2027-01-15'),
      t('Build reporting export', todo, ['safwaan'], '2027-01-04', '2027-01-22'),
      t('Integration testing', todo, ['richard'], '2027-01-25', '2027-01-29'),
    ] },
    { name: 'Go-live', start: '2027-02-01', due: '2027-02-26', status: 'To do', tasks: [
      t('User training', todo, ['richard'], '2027-02-01', '2027-02-12'),
      t('Go-live', todo, ['shrey'], '2027-02-22', '2027-02-22', { type: 'MILESTONE' }),
      t('Post go-live support', todo, ['priya'], '2027-02-23', '2027-02-26'),
    ] },
  ],
};

export async function seedJiraProjects(db: DB, refs: SeedRefs) {
  await seedProject(db, refs, ACME_ONBOARDING);
  await seedProject(db, refs, GLOBEX);
}
