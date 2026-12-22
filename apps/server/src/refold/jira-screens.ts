import type { FieldLevel, FieldMappingOptions, JiraWorkType } from '@rl/shared';
import type { RefoldEnv } from './env.js';
import { getFieldMappingOptions, getFieldMappingView, type FieldMappingView } from './jira-field-mapping.js';
import { getStructure, listJiraSpaces, listJiraWorkTypes, type JiraSpaceOption, type StructureView } from './jira-structure.js';

/**
 * One request per screen: everything a tab shows when it opens, read at once on the server (the steps share the request's Refold
 * reads, see request-cache.ts). In the Rocketlane app each request is a server action run, which costs far more than the Refold calls
 * themselves, so a screen that needed three requests now needs one.
 *
 * Only the screen's main view fails the request. The other parts come back with `error` set instead, and the screen asks for them
 * on their own (the per-part routes stay).
 */
export interface Part<T> { value: T | null; error: string | null }
const settle = <T>(p: Promise<T>): Promise<Part<T>> => p.then((value) => ({ value, error: null }), (e: unknown) => ({ value: null, error: e instanceof Error ? e.message : String(e) }));

export interface MappingsScreen {
  structure: StructureView;
  spaces: Part<{ data: JiraSpaceOption[] }>;
  /** The saved space's work types; null when no space is saved. */
  workTypes: Part<{ spaceId: string; workTypes: JiraWorkType[] }> | null;
}

/** The Mappings tab: the saved structure, the Jira spaces and the saved space's work types. */
export async function getMappingsScreen(env: RefoldEnv): Promise<MappingsScreen> {
  const spaces = settle(listJiraSpaces(env));          // needs nothing from the structure: starts now
  const structure = await getStructure(env);
  const space = structure.saved.space;
  const [sp, wt] = await Promise.all([spaces, space ? settle(listJiraWorkTypes(env, space)) : null]);
  return { structure, spaces: sp, workTypes: wt };
}

export interface FieldMappingScreen {
  view: FieldMappingView;
  /** Each tab's options (Jira and Rocketlane fields), in the tabs' order. */
  options: Array<{ level: FieldLevel; workTypeId: string; spaceId: string } & Part<FieldMappingOptions>>;
  spaces: Part<{ data: JiraSpaceOption[] }>;
}

/** The Field mapping tab: its view, every tab's options (all run at once) and the Jira spaces (for the space's name). */
export async function getFieldMappingScreen(env: RefoldEnv): Promise<FieldMappingScreen> {
  const spaces = settle(listJiraSpaces(env));
  const view = await getFieldMappingView(env);
  const [sp, options] = await Promise.all([
    spaces,
    Promise.all(view.tabs.map(async (t) => ({
      level: t.level, workTypeId: t.workTypeId, spaceId: view.spaceId,
      ...(await settle(getFieldMappingOptions(env, { level: t.level, space_id: view.spaceId, work_type_id: t.workTypeId }))),
    }))),
  ]);
  return { view, options, spaces: sp };
}
