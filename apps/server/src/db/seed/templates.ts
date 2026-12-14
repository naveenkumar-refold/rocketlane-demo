import { schema, nextId, ts, type DB, type SeedRefs } from './helpers.js';

interface TT { name: string; type?: 'TASK' | 'MILESTONE' | 'FORM' | 'SHEET'; offset: number; days?: number; ph?: string[]; sub?: TT[]; desc?: string; effort?: number; private?: boolean }
interface TP { name: string; offset: number; days: number; tasks: TT[] }

const SIMPLE_ONBOARDING: TP[] = [
  { name: 'Kickoff & Readiness', offset: 0, days: 7, tasks: [
    { name: 'Sales & Presales Hand-off', offset: 0, ph: ['Project Manager'] },
    { name: 'Prepare for kick-off', offset: 1, days: 2, ph: ['Project Manager'] },
    { name: 'Kick-off meeting', offset: 3, ph: ['Project Manager', 'Implementation Consultant'] },
    { name: 'Requirements and Scope Finalisation', type: 'MILESTONE', offset: 5, ph: ['Project Manager'] },
    { name: 'Kick-off', type: 'FORM', offset: 3 },
    { name: 'User Data Sheet', type: 'SHEET', offset: 4, days: 3, sub: [{ name: 'Data', offset: 4, days: 3 }] },
  ] },
  { name: 'Solutioning & Planning', offset: 7, days: 7, tasks: [
    { name: 'Circulate Draft Solution and Plan', offset: 7, days: 2, ph: ['Implementation Consultant'] },
    { name: 'Solutioning Workshop', offset: 9, ph: ['Implementation Consultant', 'Project Manager'] },
    { name: 'Finalise Solution', offset: 10, days: 3, ph: ['Implementation Consultant'] },
    { name: 'Implementation Plan', type: 'MILESTONE', offset: 13, ph: ['Project Manager'] },
  ] },
  { name: 'Implementation', offset: 14, days: 14, tasks: [
    { name: 'Set up the account', offset: 14, days: 4, ph: ['Implementation Consultant'] },
    { name: 'Configure workflows', offset: 18, days: 5, ph: ['Implementation Consultant'] },
    { name: 'Import customer data', offset: 20, days: 4, ph: ['Implementation Consultant'] },
    { name: 'User acceptance testing', offset: 24, days: 4, ph: ['Project Manager'] },
  ] },
  { name: 'Go-live', offset: 28, days: 7, tasks: [
    { name: 'Go-live checklist', type: 'SHEET', offset: 28, days: 2 },
    { name: 'Go-live', type: 'MILESTONE', offset: 31, ph: ['Project Manager'] },
    { name: 'Hypercare handover', offset: 32, days: 3, ph: ['Implementation Consultant'] },
  ] },
];

// Mirrors the "[Sample] Acme 2 week onboarding" project (offsets from 2026-09-19).
const SAMPLE_SIMPLE: TP[] = [
  { name: 'Pre-Kickoff', offset: 0, days: 3, tasks: [
    { name: 'Sales to onboarding handoff', offset: 0, private: true }, { name: 'Schedule kick-off meeting', offset: 2, private: true }, { name: 'Sales hand-off', type: 'FORM', offset: 2, private: true } ] },
  { name: 'Kickoff', offset: 3, days: 2, tasks: [
    { name: 'Kickoff call', type: 'MILESTONE', offset: 3, days: 2 }, { name: 'Document business goals', offset: 3, days: 2 },
    { name: 'Kick-off', type: 'FORM', offset: 3 }, { name: 'User Data Sheet', type: 'SHEET', offset: 3 } ] },
  { name: 'Setup and Launch', offset: 5, days: 12, tasks: [
    { name: 'Share set up documents', offset: 5, days: 2 }, { name: 'Account setup', offset: 6, days: 8 }, { name: 'Test and review account setup', offset: 9, days: 4 },
    { name: 'Go-live', type: 'MILESTONE', offset: 16 }, { name: 'Go live', type: 'FORM', offset: 16 } ] },
  { name: 'Post Launch', offset: 25, days: 34, tasks: [
    { name: 'UAT Sheet', type: 'SHEET', offset: 25 }, { name: '1 week usage feedback and review', type: 'MILESTONE', offset: 25 },
    { name: '1 month usage feedback and review', offset: 58 }, { name: 'RAID Sheet [DATA]', type: 'SHEET', offset: 58 } ] },
];

async function insertTemplate(db: DB, refs: SeedRefs, name: string, folder: string, phases: TP[], description: string) {
  const id = await nextId(db), at = ts(2026, 1, 8);
  const duration = Math.max(...phases.map((p) => p.offset + p.days));
  await db.insert(schema.templates).values({ id, name, folder, description, durationDays: duration, createdAt: at, updatedAt: at, createdBy: refs.users.shrey, updatedBy: refs.users.shrey });
  refs.templates[name] = id;
  let pp = 0, tp = 0;
  for (const p of phases) {
    const phaseId = await nextId(db);
    await db.insert(schema.templatePhases).values({ id: phaseId, templateId: id, name: p.name, startOffsetDays: p.offset, durationDays: p.days, private: false, position: ++pp });
    const add = async (t: TT, parent: number | null) => {
      const tid = await nextId(db);
      await db.insert(schema.templateTasks).values({
        id: tid, templateId: id, templatePhaseId: phaseId, parentTemplateTaskId: parent, name: t.name, description: t.desc ?? null,
        type: t.type ?? 'TASK', startOffsetDays: t.offset, durationDays: t.days ?? 1, effortMinutes: t.effort ?? null,
        placeholderIds: (t.ph ?? []).map((n) => refs.placeholders[n]), private: !!t.private, position: ++tp,
      });
      for (const s of t.sub ?? []) await add(s, tid);
    };
    for (const t of p.tasks) await add(t, null);
  }
}

export async function seedTemplates(db: DB, refs: SeedRefs) {
  await insertTemplate(db, refs, 'Simple Onboarding', 'Uncategorized', SIMPLE_ONBOARDING, 'A simple four-phase onboarding plan.');
  await insertTemplate(db, refs, '[SAMPLE] Simple Template', 'Samples', SAMPLE_SIMPLE, 'Sample template used by the Acme 2 week onboarding project.');
}
