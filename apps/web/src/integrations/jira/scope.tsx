import { createContext, useContext } from 'react';

/**
 * Whose Jira mapping the Mappings and Field mapping tabs edit. Default: the workspace's ("One space for all projects"), at the Jira
 * settings page. The Rocketlane app's project tab sets `projectName` (one project's own space and mapping) and its own Mappings path.
 */
export interface JiraScope { projectName?: string; mappingsPath: string }
const JiraScopeContext = createContext<JiraScope>({ mappingsPath: '/settings/integrations/jira/mappings' });
export const JiraScopeProvider = JiraScopeContext.Provider;
export const useJiraScope = () => useContext(JiraScopeContext);
