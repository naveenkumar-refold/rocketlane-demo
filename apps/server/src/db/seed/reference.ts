import { schema, nextId, type DB, type SeedRefs } from './helpers.js';

/** Roles, permissions, holiday calendars, statuses, priorities, time-entry categories, placeholders. */
export async function seedReference(db: DB, refs: SeedRefs) {
  for (const name of ['Project Manager', 'Implementation Consultant', 'Customer Success', 'Engineer', 'Account Executive', 'Customer']) {
    const id = await nextId(db);
    await db.insert(schema.roles).values({ id, name });
    refs.roles[name] = id;
  }
  for (const name of ['Account Admin', 'Team Member (Full Access)', 'Collaborator', 'Customer']) {
    refs.roles['perm:' + name] = await nextId(db);
    await db.insert(schema.permissions).values({ id: refs.roles['perm:' + name], name });
  }
  for (const name of ['US Holiday Calendar', 'India Holiday Calendar']) {
    refs.roles['cal:' + name] = await nextId(db);
    await db.insert(schema.holidayCalendars).values({ id: refs.roles['cal:' + name], name });
  }

  const statuses: Array<[string, number, string, string, string]> = [
    ['TASK', 1, 'To do', 'TODO', '#9AA0A6'], ['TASK', 2, 'In progress', 'IN_PROGRESS', '#0F62FE'], ['TASK', 3, 'Completed', 'DONE', '#24A148'],
    ['TASK', 4, 'Blocked', 'IN_PROGRESS', '#DA1E28'], ['TASK', 5, 'Ready for engineering', 'IN_PROGRESS', '#8A3FFC'],
    ['PHASE', 1, 'To do', 'TODO', '#9AA0A6'], ['PHASE', 2, 'In progress', 'IN_PROGRESS', '#0F62FE'], ['PHASE', 3, 'Completed', 'DONE', '#24A148'],
    ['PROJECT', 1, 'Proposed', 'TODO', '#9AA0A6'], ['PROJECT', 2, 'In progress', 'IN_PROGRESS', '#0F62FE'],
    ['PROJECT', 3, 'On hold', 'IN_PROGRESS', '#F1C21B'], ['PROJECT', 4, 'Completed', 'DONE', '#24A148'],
  ];
  let pos = 0;
  for (const [objectType, value, label, category, color] of statuses) {
    await db.insert(schema.statuses).values({ id: await nextId(db), objectType, value, label, category, color, position: pos++ });
  }

  for (const [value, label, color] of [[1, 'High', '#DA1E28'], [2, 'Medium', '#F1C21B'], [3, 'Low', '#24A148'], [4, 'Critical', '#A2191F']] as const) {
    await db.insert(schema.priorities).values({ id: await nextId(db), value, label, color });
  }
  for (const name of ['Meeting', 'Development', 'Training']) {
    const id = await nextId(db);
    await db.insert(schema.timeEntryCategories).values({ id, name, billable: true });
    refs.roles['cat:' + name] = id;
  }
  // Account-wide placeholders (template roles).
  for (const [name, role] of [['Project Manager', 'Project Manager'], ['Implementation Consultant', 'Implementation Consultant'], ['Customer Success', 'Customer Success'], ['Engineer', 'Engineer']]) {
    const id = await nextId(db);
    await db.insert(schema.templatePlaceholders).values({ id, templateId: null, name, roleId: refs.roles[role] });
    refs.placeholders[name] = id;
  }
}
