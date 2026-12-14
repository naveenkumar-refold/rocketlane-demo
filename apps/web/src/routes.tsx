import { Navigate, Route, Routes } from 'react-router-dom';
import { HomeScreen } from './screens/home/HomeScreen';
import { ProjectsListScreen } from './screens/projects/ProjectsListScreen';
import { NewProjectScreen } from './screens/projects/NewProjectScreen';
import { OverviewScreen } from './screens/projects/OverviewScreen';
import { PlanScreen } from './screens/projects/PlanScreen';
import { ListScreen } from './screens/projects/ListScreen';
import { BoardScreen } from './screens/projects/BoardScreen';
import { FinancialsScreen } from './screens/projects/FinancialsScreen';
import { SpacesScreen } from './screens/projects/SpacesScreen';
import { ChatScreen } from './screens/projects/ChatScreen';
import { UpdatesScreen } from './screens/projects/UpdatesScreen';
import { FormsScreen } from './screens/projects/FormsScreen';
import { FilesScreen } from './screens/projects/FilesScreen';
import { SheetsScreen } from './screens/projects/SheetsScreen';
import { GeneralScreen } from './screens/projectSettings/GeneralScreen';
import { VisibilityScreen } from './screens/projectSettings/VisibilityScreen';
import { TeamScreen } from './screens/projectSettings/TeamScreen';
import { SlackScreen } from './screens/projectSettings/SlackScreen';
import { JiraScreen } from './screens/projectSettings/JiraScreen';
import { TemplateCategoriesScreen } from './screens/templates/TemplateCategoriesScreen';
import { ProjectTemplatesScreen } from './screens/templates/ProjectTemplatesScreen';
import { TemplateEditorScreen } from './screens/templates/TemplateEditorScreen';
import { AllTasksScreen } from './screens/tasks/AllTasksScreen';
import { IntegrationsScreen } from './screens/settings/IntegrationsScreen';
import { JiraExistingScreen } from './screens/settings/JiraExistingScreen';
import { AdvancedJiraScreen } from './screens/settings/AdvancedJiraScreen';
import { ApiScreen } from './screens/settings/ApiScreen';
import { ProjectFieldsScreen } from './screens/settings/ProjectFieldsScreen';
import { TaskFieldsScreen } from './screens/settings/TaskFieldsScreen';
import { WebhooksScreen } from './screens/settings/WebhooksScreen';
import { AutomationsScreen } from './screens/settings/AutomationsScreen';
import { GenericSettingsScreen } from './screens/settings/GenericSettingsScreen';
import { AtlassianConsentScreen } from './screens/oauth/AtlassianConsentScreen';
import { DevScreen } from './screens/dev/DevScreen';
import { DashboardsScreen } from './screens/misc/DashboardsScreen';
import { CustomersScreen } from './screens/misc/CustomersScreen';
import { PeopleScreen } from './screens/misc/PeopleScreen';
import { NotFoundScreen } from './screens/misc/NotFoundScreen';import { AppShell } from './layouts/AppShell';
import { DetailLayout } from './layouts/DetailLayout';
import { ProjectLayout } from './layouts/ProjectLayout';
import { ProjectSettingsLayout } from './layouts/ProjectSettingsLayout';
import { SettingsLayout } from './layouts/SettingsLayout';
import { GalleryScreen } from './screens/gallery/GalleryScreen';

/** Every route from PLAN.md section 6. Screens are placeholders until later stages replace them. */
export function AppRoutes() {
  return (
    <Routes>
      <Route path="/oauth/atlassian/consent" element={<AtlassianConsentScreen />} />
      <Route element={<AppShell />}>
        <Route index element={<HomeScreen />} />
        <Route path="dashboards" element={<DashboardsScreen />} />
        <Route path="customers" element={<CustomersScreen />} />
        <Route path="people" element={<PeopleScreen />} />

        <Route path="projects" element={<ProjectsListScreen />} />
        <Route path="projects/new" element={<NewProjectScreen />} />
        <Route path="projects/:projectId" element={<ProjectLayout />}>
          <Route index element={<Navigate to="overview" replace />} />
          <Route path="overview" element={<OverviewScreen />} />
          <Route path="plan" element={<PlanScreen />} />
          <Route path="list" element={<ListScreen />} />
          <Route path="board" element={<BoardScreen />} />
          <Route path="financials" element={<FinancialsScreen />} />
          <Route path="spaces" element={<SpacesScreen />} />
          <Route path="chat" element={<ChatScreen />} />
          <Route path="updates" element={<UpdatesScreen />} />
          <Route path="forms" element={<FormsScreen />} />
          <Route path="files" element={<FilesScreen />} />
          <Route path="sheets" element={<SheetsScreen />} />
        </Route>
        <Route path="projects/:projectId/settings" element={<ProjectSettingsLayout />}>
          <Route index element={<Navigate to="general" replace />} />
          <Route path="general" element={<GeneralScreen />} />
          <Route path="visibility" element={<VisibilityScreen />} />
          <Route path="team" element={<TeamScreen />} />
          <Route path="slack" element={<SlackScreen />} />
          <Route path="jira" element={<JiraScreen />} />
        </Route>

        <Route path="templates" element={<TemplateCategoriesScreen />} />
        <Route path="templates/project" element={<ProjectTemplatesScreen />} />
        <Route path="templates/project/:templateId" element={<TemplateEditorScreen />} />

        <Route path="tasks" element={<AllTasksScreen />} />

        <Route element={<DetailLayout />}>
          <Route path="settings/integrations/jira" element={<JiraExistingScreen />} />
          <Route path="settings/integrations/advanced-jira/:tab?" element={<AdvancedJiraScreen />} />
        </Route>
        <Route path="settings" element={<SettingsLayout />}>
          <Route index element={<Navigate to="integrations" replace />} />
          <Route path="integrations" element={<IntegrationsScreen />} />
          <Route path="api" element={<ApiScreen />} />
          <Route path="fields/project" element={<ProjectFieldsScreen />} />
          <Route path="fields/task" element={<TaskFieldsScreen />} />
          <Route path="webhooks" element={<WebhooksScreen />} />
          <Route path="automations" element={<AutomationsScreen />} />
          <Route path="*" element={<GenericSettingsScreen />} />
        </Route>

        <Route path="__dev" element={<DevScreen />} />
        <Route path="__gallery" element={<GalleryScreen />} />
        <Route path="*" element={<NotFoundScreen />} />
      </Route>
    </Routes>
  );
}
