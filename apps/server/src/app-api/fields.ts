import type { FastifyInstance } from 'fastify';
import { eq } from 'drizzle-orm';
import { schema, nextId } from '../db/client.js';
import { badRequest, notFound } from '../lib/errors.js';
import { loadLookups } from '../domain/lookups.js';
import { createField, updateField, deleteField, type FieldType } from '../domain/fields.js';
import { nonEmpty } from '../domain/common.js';
import { uiContext } from './session.js';
import { body, pid } from './util.js';

const sectionKey = (objectType: string) => `field_sections:${objectType}`;

const PROJECT_NATIVES: Array<[string, string]> = [['Status', 'SINGLE_CHOICE'], ['Start Date', 'DATE'], ['Due Date', 'DATE'], ['ARR', 'NUMBER'], ['Project Fee', 'NUMBER']];

/** The Settings > Project fields page lists UI-only native rows; create them once if the seed didn't. */
async function ensureProjectNatives(app: FastifyInstance, userId: number) {
  const have = await app.db.select().from(schema.fields).where(eq(schema.fields.objectType, 'PROJECT'));
  if (have.some((f) => f.native)) return;
  const now = Date.now();
  let pos = 0;
  for (const [label, type] of PROJECT_NATIVES) {
    await app.db.insert(schema.fields).values({
      id: await nextId(app.db), objectType: 'PROJECT', type, label, native: true, enabled: true, section: 'Native', position: -100 + pos++,
      createdAt: now, updatedAt: now, createdBy: userId, updatedBy: userId,
    });
  }
}

async function listFields(app: FastifyInstance, objectType: string) {
  const lk = await loadLookups(app.db);
  const rows = [...lk.fields.values()].filter((f) => f.objectType === objectType).sort((a, b) => a.position - b.position || a.id - b.id);
  const stored = (await app.db.query.settings.findFirst({ where: eq(schema.settings.key, sectionKey(objectType)) }))?.value as string[] | undefined;
  const sections = [...new Set([...(rows.some((r) => r.native) ? ['Native'] : []), ...(stored ?? []), ...rows.map((r) => r.section ?? 'Custom fields')])];
  if (!sections.includes('Custom fields')) sections.push('Custom fields');
  return {
    sections,
    data: rows.map((f) => ({
      fieldId: f.id, label: f.label, description: f.description, type: f.type, native: f.native, enabled: f.enabled, section: f.section ?? (f.native ? 'Native' : 'Custom fields'),
      options: (lk.options.get(f.id) ?? []).map((o) => ({ value: o.value, label: o.label, color: o.color })),
    })),
  };
}

export async function fieldRoutes(app: FastifyInstance) {
  app.get('/app/fields', async (req) => {
    const t = ((req.query as any).objectType ?? 'TASK') as string;
    if (!['PROJECT', 'TASK'].includes(t)) throw badRequest('objectType must be PROJECT or TASK', 'objectType');
    if (t === 'PROJECT') await ensureProjectNatives(app, req.user!.userId);
    return listFields(app, t);
  });

  app.post('/app/fields', async (req) => {
    const b = body(req);
    const f = await createField(uiContext(app, req), {
      fieldLabel: b.label, fieldDescription: b.description ?? null, fieldType: b.type as FieldType, objectType: b.objectType,
      fieldOptions: (b.options ?? []).map((o: any) => ({ optionLabel: o.label, optionColor: o.color ?? 'BLUE' })), section: b.section ?? 'Custom fields', private: !!b.private,
    });
    return { fieldId: f.fieldId };
  });

  app.patch('/app/fields/:id', async (req) => {
    const id = pid(req), b = body(req);
    const row = await app.db.query.fields.findFirst({ where: eq(schema.fields.id, id) });
    if (!row) throw notFound();
    if (row.native) {
      // Native rows are UI-only: just the Enabled toggle.
      if ('enabled' in b) await app.db.update(schema.fields).set({ enabled: !!b.enabled }).where(eq(schema.fields.id, id));
      return { fieldId: id };
    }
    const patch: any = {};
    if ('label' in b) patch.fieldLabel = b.label;
    if ('description' in b) patch.fieldDescription = b.description;
    if ('enabled' in b) patch.enabled = b.enabled;
    if ('section' in b) patch.section = b.section;
    await updateField(uiContext(app, req), id, patch);
    return { fieldId: id };
  });

  app.delete('/app/fields/:id', async (req, reply) => { await deleteField(uiContext(app, req), pid(req)); reply.code(204).send(); });

  app.post('/app/fields/sections', async (req) => {
    const b = body(req);
    const name = nonEmpty(b.name, 'name').trim();
    const key = sectionKey(b.objectType);
    const cur = ((await app.db.query.settings.findFirst({ where: eq(schema.settings.key, key) }))?.value as string[] | undefined) ?? [];
    if (!cur.includes(name)) {
      const next = [...cur, name];
      await app.db.insert(schema.settings).values({ key, value: next }).onConflictDoUpdate({ target: schema.settings.key, set: { value: next } });
    }
    return listFields(app, b.objectType);
  });
}
