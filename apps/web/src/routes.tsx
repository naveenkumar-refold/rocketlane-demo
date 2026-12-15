import { Navigate, Route, Routes } from 'react-router-dom';
import { HomeScreen } from './screens/home/HomeScreen';
import { ProjectsListScreen } from './screens/projects/ProjectsListScreen';
import { NewProjectScreen } from './screens/projects/NewProjectScreen';
import { OverviewScreen } from './screens/projects/OverviewScreen';
import { PlanScreen } from './screens/projects/PlanScreen';
import { ListScreen } from './screens/projects/ListScreen';
import { BoardScreen } from './screens/projects/BoardScreen';
import { GeneralScreen } from './screens/projectSettings/GeneralScreen';
import { TeamScreen } from './screens/projectSettings/TeamScreen';
import { JiraScreen } from './screens/projectSettings/JiraScreen';
import { TemplatesScreen } from './screens/templates/TemplatesScreen';
import { TemplateEditorScreen } from './screens/templates/TemplateEditorScreen';
import { AllTasksScreen } from './screens/tasks/AllTasksScreen';
import { IntegrationsScreen } from './screens/settings/IntegrationsScreen';
import { LegacyJiraRedirect } from './screens/settings/LegacyJiraRedirect';
import { AdvancedJiraScreen } from './screens/settings/AdvancedJiraScreen';
import { ApiScreen } from './screens/settings/ApiScreen';
import { ProjectFieldsScreen } from './screens/settings/ProjectFieldsScreen';
import { TaskFieldsScreen } from './screens/settings/TaskFieldsScreen';
import { WebhooksScreen } from './screens/settings/WebhooksScreen';
import { AutomationsScreen } from './screens/settings/AutomationsScreen';
import { AtlassianConsentScreen } from './screens/oauth/AtlassianConsentScreen';
import { DevScreen } from './screens/dev/DevScreen';
import { NotFoundScreen } from './screens/misc/NotFoundScreen';
import { AppShell } from './layouts/AppShell';
import { DetailLayout } from './layouts/DetailLayout';
import { ProjectLayout } from './layouts/ProjectLayout';
import { ProjectSettingsLayout } from './layouts/ProjectSettingsLayout';
import { SettingsLayout } from './layouts/SettingsLayout';

export function AppRoutes() {
  return (
    <Routes>
      <Route path="/oauth/atlassian/consent" element={<AtlassianConsentScreen />} />
      <Route element={<AppShell />}>
        <Route index element={<HomeScreen />} />

        <Route path="projects" element={<ProjectsListScreen />} />
        <Route path="projects/new" element={<NewProjectScreen />} />
        <Route path="projects/:projectId" element={<ProjectLayout />}>
          <Route index element={<Navigate to="overview" replace />} />
          <Route path="overview" element={<OverviewScreen />} />
          <Route path="plan" element={<PlanScreen />} />
          <Route path="list" element={<ListScreen />} />
          <Route path="board" element={<BoardScreen />} />
        </Route>
        <Route path="projects/:projectId/settings" element={<ProjectSettingsLayout />}>
          <Route index element={<Navigate to="general" replace />} />
          <Route path="general" element={<GeneralScreen />} />
          <Route path="team" element={<TeamScreen />} />
          <Route path="jira" element={<JiraScreen />} />
        </Route>

        <Route path="templates" element={<TemplatesScreen />} />
        <Route path="templates/project" element={<Navigate to="/templates" replace />} />
        <Route path="templates/:templateId" element={<TemplateEditorScreen />} />

        <Route path="tasks" element={<AllTasksScreen />} />

        <Route element={<DetailLayout />}>
          <Route path="settings/integrations/jira/:tab?" element={<AdvancedJiraScreen />} />
          <Route path="settings/integrations/advanced-jira/:tab?" element={<LegacyJiraRedirect />} />
        </Route>
        <Route path="settings" element={<SettingsLayout />}>
          <Route index element={<Navigate to="integrations" replace />} />
          <Route path="integrations" element={<IntegrationsScreen />} />
          <Route path="api" element={<ApiScreen />} />
          <Route path="fields/project" element={<ProjectFieldsScreen />} />
          <Route path="fields/task" element={<TaskFieldsScreen />} />
          <Route path="webhooks" element={<WebhooksScreen />} />
          <Route path="automations" element={<AutomationsScreen />} />
        </Route>

        <Route path="__dev" element={<DevScreen />} />
        <Route path="*" element={<NotFoundScreen />} />
      </Route>
    </Routes>
  );
}
