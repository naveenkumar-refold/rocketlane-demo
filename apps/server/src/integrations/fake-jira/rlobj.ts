import type { RlObjectType } from '@rl/shared';
import { getPhase } from '../../domain/phases.js';
import { getProject } from '../../domain/projects.js';
import { getTask } from '../../domain/tasks.js';
import { getEnv } from './env.js';

/** API-shaped Rocketlane project / phase / task, or null when it no longer exists. */
export async function loadObj(rlType: RlObjectType, id: number): Promise<any | null> {
  const env = getEnv();
  try {
    if (rlType === 'PROJECT') return await getProject(env.db, id);
    if (rlType === 'PHASE') return await getPhase(env.db, id);
    return await getTask(env.db, id);
  } catch { return null; }
}
export const objName = (rlType: RlObjectType, o: any): string =>
  (rlType === 'PROJECT' ? o?.projectName : rlType === 'PHASE' ? o?.phaseName : o?.taskName) ?? '';
