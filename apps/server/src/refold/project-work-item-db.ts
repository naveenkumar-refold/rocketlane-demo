import { and, eq } from 'drizzle-orm';
import { schema, type DB } from '../db/client.js';
import { badRequest } from '../lib/errors.js';
import { fieldMissing, JIRA_WORK_ITEM_FIELD, norm, type ProjectFieldStore } from './project-work-item.js';

/** Kept apart from project-work-item.ts so the Rocketlane app's server bundle has no database code. */
/** The local app's own database (the dev harness and this mock's project screen). */
export function dbProjectFieldStore(db: DB): ProjectFieldStore {
  const field = async () => {
    const rows = await db.select().from(schema.fields).where(eq(schema.fields.objectType, 'PROJECT'));
    const f = rows.find((x) => !x.native && norm(x.label) === norm(JIRA_WORK_ITEM_FIELD));
    if (!f) throw fieldMissing();
    return f.id;
  };
  const project = (id: string) => { const n = Number(id); if (!Number.isInteger(n)) throw badRequest('rl_project must be a project id', 'rl_project'); return n; };
  return {
    async read(projectId) {
      const fid = await field();
      const [row] = await db.select().from(schema.fieldValues).where(and(eq(schema.fieldValues.objectType, 'PROJECT'), eq(schema.fieldValues.objectId, project(projectId)), eq(schema.fieldValues.fieldId, fid)));
      return row?.value == null || String(row.value) === '' ? null : String(row.value);
    },
    async write(projectId, value) {
      const fid = await field();
      const oid = project(projectId);
      await db.delete(schema.fieldValues).where(and(eq(schema.fieldValues.objectType, 'PROJECT'), eq(schema.fieldValues.objectId, oid), eq(schema.fieldValues.fieldId, fid)));
      if (value !== null) await db.insert(schema.fieldValues).values({ objectType: 'PROJECT', objectId: oid, fieldId: fid, value });
    },
  };
}

