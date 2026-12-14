import type { DB, SeedRefs } from './helpers.js';
import { seedProject, type PhaseSeed, type ProjectSeed, type TaskSeed } from './project-builder.js';

const done = 'Completed' as const, prog = 'In progress' as const, todo = 'To do' as const;
const t = (name: string, status: TaskSeed['status'], who: string[], start: string | undefined, due: string | undefined, o: Partial<TaskSeed> = {}): TaskSeed =>
  ({ name, status, who, start, due, ...o });

const ACME_SAMPLE: ProjectSeed = {
  name: '[Sample] Acme 2 week onboarding', customer: 'Acme', owner: 'shrey', status: 'In progress', start: '09-19', due: '11-16', created: [2026, 9, 15],
  arr: 10000, fee: 5000, fixedFee: 5000, domains: ['rocketlane.com', 'gmail.com'], logoColor: '#7C3AED',
  sources: [{ template: '[SAMPLE] Simple Template', startDate: '2026-09-19' }],
  members: ['karthik', 'rachel', 'richard', 'paul'], customers: ['jordan', 'maya'],
  placeholders: [['Project Manager', 'shrey'], ['Implementation Consultant', null]],
  phases: [
    { name: 'Pre-Kickoff', start: '09-19', due: '09-21', status: 'In progress', tasks: [
      t('Sales to onboarding handoff', done, ['karthik', 'rachel'], '09-19', '09-19', { private: true }),
      t('Schedule kick-off meeting', done, ['rachel'], '09-21', '09-21', { private: true }),
      t('Sales hand-off', todo, [], undefined, '09-21', { kind: 'form', private: true }),
    ] },
    { name: 'Kickoff', start: '09-22', due: '09-23', status: 'In progress', tasks: [
      t('Kickoff call', done, ['rachel'], '09-22', '09-23', { type: 'MILESTONE' }),
      t('Document business goals', done, ['rachel', 'richard'], '09-22', '09-23'),
      t('Kick-off', todo, [], '09-22', '09-22', { kind: 'form' }),
      t('User Data Sheet', todo, [], '09-22', '09-22', { kind: 'sheet' }),
    ] },
    { name: 'Setup and Launch', start: '09-24', due: '10-05', status: 'In progress', tasks: [
      t('Share set up documents', done, ['karthik', 'rachel'], '09-24', '09-25'),
      t('Account setup', prog, ['paul', 'richard'], '09-25', '10-02', {
        desc: '<p>Hope you have all the resources needed to start setting up your account.</p><p>Please setup the needed workflows in your account. If you need any assistance you can reach out to us in the messages here.</p>',
        talk: [
          { who: 'richard', at: [2026, 9, 24, 17, 0], body: 'Rachel We\'d like to add customer data to the account. Can you delete all the sample data added?' },
          { who: 'rachel', at: [2026, 9, 24, 17, 5], body: 'Richard We have deleted the sample data. You can now add your customer records to your account.' },
        ],
      }),
      t('Test and review account setup', prog, ['karthik', 'rachel', 'paul'], '09-28', '10-01'),
      t('Go-live', todo, ['karthik', 'rachel', 'paul'], '10-05', '10-05', { type: 'MILESTONE' }),
      t('Go live', todo, [], '10-05', '10-05', { kind: 'form' }),
    ] },
    { name: 'Post Launch', start: '10-14', due: '11-16', status: 'To do', tasks: [
      t('UAT Sheet', todo, [], '10-14', '10-14', { kind: 'sheet' }),
      t('1 week usage feedback and review', todo, ['rachel'], '10-14', '10-14', { type: 'MILESTONE' }),
      t('1 month usage feedback and review', todo, ['rachel'], '11-16', '11-16'),
      t('RAID Sheet [DATA]', todo, [], '11-16', '11-16', { kind: 'sheet' }),
    ] },
  ],
};

const CHECKLIST = '<p><strong>Document</strong></p><ul data-type="taskList"><li data-checked="true">Business Goals</li><li data-checked="true">Top 3 priorities</li><li data-checked="true">Target timelines</li><li data-checked="true">ROI expected</li></ul>';

function modertPhases(): PhaseSeed[] {
  const K = ['karthik'], R = ['rachel'], RK = ['rachel', 'richard'];
  return [
    { name: 'Pre kick-off', start: '09-14', due: '09-18', status: 'Completed', tasks: [
      t('Sales & Presales Hand-off', done, K, '09-14', '09-14'),
      t('Create Project Charter', done, R, '09-16', '09-18', { private: true, desc: CHECKLIST, subs: [
        t('Define business goals', done, R, '09-16', '09-16'), t('Identify top 3 priorities', done, R, '09-16', '09-17'),
        t('Agree target timelines', done, R, '09-17', '09-17'), t('Estimate ROI expected', done, R, '09-18', '09-18'),
      ] }),
      t('Create Kick-off Deck', done, R, '09-15', '09-17', { priority: 'High' }),
      t('Internal hand-off meeting', done, K, '09-15', '09-15'),
      t('Identify customer stakeholders', done, RK, '09-15', '09-16'),
      t('Schedule kick-off meeting', done, R, '09-17', '09-17', { private: true }),
      t('Project charter approved', done, ['shrey'], '09-18', '09-18', { type: 'MILESTONE', deps: ['Create Project Charter'] }),
    ] },
    { name: 'Kick-off Preparation', start: '09-18', due: '09-23', status: 'Completed', tasks: [
      t('Share agenda with customer', done, R, '09-18', '09-18'),
      t('Kick-off meeting', done, ['shrey', 'rachel', 'karthik'], '09-21', '09-21', { deps: ['Create Kick-off Deck'] }),
      t('Kick-off complete', done, ['shrey'], '09-21', '09-21', { type: 'MILESTONE', deps: ['Kick-off meeting'] }),
      t('Document requirements', done, RK, '09-21', '09-23', { subs: [
        t('Gather requirements', done, RK, '09-21', '09-22'), t('Review requirements with customer', done, R, '09-23', '09-23'),
      ] }),
      t('Finalise scope', done, K, '09-22', '09-23'),
      t('Environment access checklist', done, ['richard'], '09-22', '09-22', { kind: 'form' }),
      t('Sign-off on scope', done, ['shrey'], '09-23', '09-23', { type: 'MILESTONE' }),
    ] },
    { name: 'Implementation & Setup', start: '09-24', due: '10-07', status: 'In progress', tasks: [
      t('Configure workspace', prog, ['richard'], '09-24', '10-01', { priority: 'High', subs: [
        t('Configure SSO', done, ['richard'], '09-24', '09-25'), t('Set up roles and permissions', prog, ['richard'], '09-28', '09-30'),
        t('Apply branding', todo, ['paul'], '10-01', '10-01'),
      ] }),
      t('Data migration plan', prog, K, '09-24', '09-28'),
      t('Import customer data', todo, ['richard'], '09-29', '10-02', { deps: ['Data migration plan'] }),
      t('Build integrations', prog, ['paul'], '09-25', '10-05', { subs: [
        t('CRM sync', prog, ['paul'], '09-25', '10-01'), t('Billing export', todo, ['paul'], '10-01', '10-05'),
      ] }),
      t('Configure automations', todo, ['richard'], '10-01', '10-05'),
      t('Setup complete', todo, ['shrey'], '10-07', '10-07', { type: 'MILESTONE' }),
      t('UAT preparation', todo, R, '10-05', '10-07'),
      t('Data validation', todo, [], '10-05', '10-06', { kind: 'sheet' }),
      t('Review environment settings', todo, K, '10-06', '10-06'),
      t('Security review', todo, ['paul'], '10-06', '10-07'),
      t('Setup review call', todo, ['shrey', 'rachel'], '10-07', '10-07'),
    ] },
    { name: 'Training & Enablement', start: '10-08', due: '10-12', status: 'To do', tasks: [
      t('Create training materials', todo, R, '10-08', '10-09'), t('Record training videos', todo, R, '10-08', '10-09'),
      t('Admin training session', todo, K, '10-10', '10-10'), t('End-user training', todo, RK, '10-11', '10-11'),
      t('Office hours', todo, R, '10-12', '10-12'), t('Training feedback form', todo, [], '10-12', '10-12', { kind: 'form' }),
      t('Training quiz', todo, [], '10-12', '10-12', { kind: 'form' }),
      t('Training sign-off', todo, ['shrey'], '10-12', '10-12', { type: 'MILESTONE' }),
    ] },
    { name: 'Go-live', start: '10-13', due: '10-15', status: 'To do', tasks: [
      t('Go-live checklist', todo, [], '10-13', '10-13', { kind: 'sheet' }),
      t('Cutover', todo, ['richard', 'paul'], '10-14', '10-14', { deps: ['Setup complete'] }),
      t('Go-live', todo, ['shrey'], '10-14', '10-14', { type: 'MILESTONE', deps: ['Cutover'] }),
      t('Announce go-live', todo, R, '10-14', '10-14'), t('Monitor launch', todo, ['richard'], '10-14', '10-15'),
      t('Post go-live review', todo, K, '10-15', '10-15'),
    ] },
    { name: 'Hypercare', start: '10-16', due: '10-19', status: 'To do', tasks: [
      t('Daily check-ins', todo, R, '10-16', '10-19'), t('Issue triage', todo, ['richard'], '10-16', '10-19'),
      t('1 week usage review', todo, R, '10-19', '10-19', { type: 'MILESTONE' }), t('Collect feedback', todo, R, '10-17', '10-18'),
      t('Hand-off to support', todo, K, '10-19', '10-19'), t('Project closure', todo, ['shrey'], '10-19', '10-19', { type: 'MILESTONE' }),
    ] },
  ];
}

const MODERT: ProjectSeed = {
  name: '[Sample] Modert 5 week onboarding', customer: 'Modert', owner: 'shrey', status: 'In progress', start: '09-14', due: '10-19', created: [2026, 9, 10],
  members: ['karthik', 'rachel', 'richard', 'paul'], customers: ['omar'], phases: modertPhases(),
};

export async function seedSampleProjects(db: DB, refs: SeedRefs) {
  await seedProject(db, refs, ACME_SAMPLE);
  await seedProject(db, refs, MODERT);
  // Proposed, empty.
  await seedProject(db, refs, { name: 'Sally Supervisor Opportunity', customer: 'Sally Supervisor', owner: 'shrey', status: 'Proposed', due: '2027-01-27', created: [2026, 11, 2] });
  await seedProject(db, refs, { name: 'Test Project For Acme 2', customer: 'Acme', owner: 'shrey', status: 'Proposed', due: '2026-12-24', created: [2026, 11, 9] });
  await seedProject(db, refs, { name: 'Test Opportunity', customer: 'Acme', owner: 'shrey', status: 'Proposed', created: [2026, 11, 16] });
}
