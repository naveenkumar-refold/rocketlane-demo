import type { ProjectConfig, ProjectConfigField, ProjectConfigWorkflow, ProjectWorkflowDef } from './types.js';

/** Pure helpers shared by the live client, the mock and the project view. No I/O. */
const str = (v: unknown, d = '') => (typeof v === 'string' ? v : v == null ? d : String(v));

export const normName = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '');

/** Options arrive as strings or {value,label} / {name,value} objects. */
export function normaliseOptions(raw: unknown): Array<{ value: string; label: string }> {
  if (!Array.isArray(raw)) return [];
  return raw.map((o) => {
    if (o && typeof o === 'object') {
      const r = o as Record<string, unknown>;
      const value = str(r.value ?? r.id ?? r.name ?? r.label);
      return { value, label: str(r.label ?? r.name ?? value) };
    }
    return { value: str(o), label: str(o) };
  });
}

/** A field of a config response, or of the project's `project_config_settings.config_fields` (`_id`, `type`, `possible_options`). */
export function normaliseField(raw: unknown): ProjectConfigField {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const f: ProjectConfigField = {
    id: str(r.id ?? r._id), name: str(r.name), field_type: str(r.field_type ?? r.type, 'text'), required: Boolean(r.required), help_text: str(r.help_text),
    options: normaliseOptions(r.options ?? r.possible_options), parent: str(r.parent), multiple: Boolean(r.multiple ?? r.allow_multiple_select), hidden: Boolean(r.hidden),
    data_source: str(r.data_source), associated_page: str(r.associated_page),
  };
  if ('value' in r) f.value = r.value;
  return f;
}

export function normaliseWorkflow(raw: unknown): ProjectConfigWorkflow {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  return {
    id: str(r.id ?? r._id), name: str(r.name), enabled: Boolean(r.enabled), description: str(r.description),
    associated_app_slugs: Array.isArray(r.associated_app_slugs) ? r.associated_app_slugs.map((s) => str(s)) : [],
    fields: Array.isArray(r.fields) ? r.fields.map(normaliseField) : [],
  };
}

export function normaliseProjectConfig(raw: unknown, fallbackProjectId = '', fallbackConfigId = ''): ProjectConfig {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  return {
    project_id: str(r.project_id, fallbackProjectId), config_id: str(r.config_id, fallbackConfigId),
    connections: r.connections && typeof r.connections === 'object' && !Array.isArray(r.connections) ? (r.connections as Record<string, string | null>) : {},
    fields: Array.isArray(r.fields) ? r.fields.map(normaliseField) : [],
    workflows: Array.isArray(r.workflows) ? r.workflows.map(normaliseWorkflow) : [],
    pages: Array.isArray(r.pages) ? r.pages : [], field_errors: Array.isArray(r.field_errors) ? r.field_errors : [],
  };
}

export function normaliseWorkflowDef(raw: unknown): ProjectWorkflowDef {
  const w = normaliseWorkflow(raw);
  return { id: w.id, name: w.name, description: w.description, enabled: w.enabled, associatedApps: w.associated_app_slugs, fields: w.fields };
}

/** Text-like fields hold JSON as a string. */
export const isTextType = (t: string) => ['text', 'textarea', 'string'].includes(t.toLowerCase());

/** The value to send for a field of the given type: objects become JSON strings for text-like fields. */
export function encodeValue(type: string, v: unknown): unknown {
  if (v !== null && typeof v === 'object' && isTextType(type)) return JSON.stringify(v);
  return v;
}
/** The value as the app understands it: JSON strings of text-like fields are parsed back when they hold an object/array. */
export function decodeValue(type: string, v: unknown): unknown {
  if (typeof v === 'string' && isTextType(type) && /^\s*[[{]/.test(v)) { try { return JSON.parse(v); } catch { /* plain text */ } }
  return v;
}
