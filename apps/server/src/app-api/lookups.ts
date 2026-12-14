import type { FastifyInstance } from 'fastify';
import { schema } from '../db/client.js';
import { loadLookups } from '../domain/lookups.js';
import { fullName } from './util.js';

export async function lookupRoutes(app: FastifyInstance) {
  app.get('/app/lookups', async () => {
    const lk = await loadLookups(app.db);
    const statuses: Record<string, any[]> = { PROJECT: [], PHASE: [], TASK: [] };
    for (const s of [...lk.statuses.values()].sort((a, b) => a.position - b.position)) {
      statuses[s.objectType]?.push({ value: s.value, label: s.label, category: s.category, color: s.color });
    }
    const templates = await app.db.select().from(schema.templates);
    return {
      statuses,
      priorities: [...lk.priorities.values()].sort((a, b) => a.value - b.value).map((p) => ({ value: p.value, label: p.label, color: p.color })),
      users: [...lk.users.values()].sort((a, b) => a.id - b.id).map((u) => ({
        userId: u.id, name: fullName(u), firstName: u.firstName, lastName: u.lastName, email: u.email, type: u.type, status: u.status,
        companyId: u.companyId, companyName: u.companyId != null ? lk.companies.get(u.companyId)?.name ?? null : null,
        role: u.roleId != null ? lk.roles.get(u.roleId)?.name ?? null : null,
      })),
      companies: [...lk.companies.values()].sort((a, b) => a.name.localeCompare(b.name)).map((c) => ({ companyId: c.id, name: c.name, url: c.url, isAccountCompany: c.isAccountCompany })),
      roles: [...lk.roles.values()],
      placeholders: [...lk.placeholders.values()].map((p) => ({ placeholderId: p.id, name: p.name, roleId: p.roleId, templateId: p.templateId })),
      timeEntryCategories: [...lk.categories.values()].map((c) => ({ categoryId: c.id, name: c.name, billable: c.billable })),
      templates: templates.map((t) => ({ templateId: t.id, name: t.name, folder: t.folder, durationDays: t.durationDays })),
    };
  });
}
