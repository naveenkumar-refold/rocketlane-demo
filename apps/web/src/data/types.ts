export interface StatusOpt { value: number; label: string; category: 'TODO' | 'IN_PROGRESS' | 'DONE'; color?: string | null }
export interface UserOpt { userId: number; name: string; firstName: string; lastName: string; email: string; type: string; status: string; companyId: number | null; companyName: string | null; role: string | null }
export interface Lookups {
  statuses: { PROJECT: StatusOpt[]; PHASE: StatusOpt[]; TASK: StatusOpt[] };
  priorities: Array<{ value: number; label: string; color?: string | null }>;
  users: UserOpt[];
  companies: Array<{ companyId: number; name: string; url: string | null; isAccountCompany: boolean }>;
  roles: Array<{ id: number; name: string }>;
  placeholders: Array<{ placeholderId: number; name: string; roleId: number | null; templateId: number | null }>;
  timeEntryCategories: Array<{ categoryId: number; name: string; billable: boolean }>;
  templates: Array<{ templateId: number; name: string; folder: string | null; durationDays: number | null }>;
}
export interface Me { userId: number; firstName: string; lastName: string; email: string }
export interface StatusInfo { value: number; label: string; category: 'TODO' | 'IN_PROGRESS' | 'DONE'; color?: string | null }
export interface Assignee { userId: number | null; placeholderId?: number; name: string }
export interface TaskRow {
  taskId: number; name: string; type: 'TASK' | 'MILESTONE'; kind: string | null; coverImage: string | null; private: boolean; atRisk: boolean; progress: number;
  status: StatusInfo; phase: { phaseId: number; name: string; index: number } | null; project: { projectId: number; name: string; customerName: string };
  assignees: Assignee[]; priority: { value: number; label: string } | null; startDate: string | null; dueDate: string | null; createdBy: number | null;
  parentId: number | null; subtaskCount: number; position: number;
}
export interface CustomField {
  fieldId: number; label: string; type: string; section: string; description: string | null;
  options: Array<{ value: number; label: string; color: string | null }>; value: unknown; valueLabel: string | null;
}
export interface TaskDetail {
  taskId: number; name: string; description: string; privateNote: string; type: 'TASK' | 'MILESTONE'; kind: string | null; isPrivate: boolean; atRisk: boolean;
  statusInfo: StatusInfo; phaseId: number | null; parentId: number | null; parentName: string | null; projectId: number; projectName: string;
  phases: Array<{ phaseId: number; name: string }>; assigneeList: Assignee[]; followerList: Assignee[]; subtasks: TaskRow[]; customFields: CustomField[];
  startDate: string | null; dueDate: string | null; startDateActual?: string | null; effortInMinutes?: number | null; progress: number;
  priority?: { value: number; label: string }; createdAt: number; createdByName: string; budgetName: string | null;
  conversation: Array<{ id: number; body: string; createdAt: number; private: boolean; author: { userId: number; name: string } }>;
  dependencyList: Array<{ taskId: number; name: string; statusInfo: StatusInfo | null }>;
}
export interface ProjectDetail {
  projectId: number; name: string; customerName: string; customerId: number | null; customerUrl: string; logo: { text: string; color: string };
  statusInfo: StatusInfo; startDate?: string; dueDate?: string; archived: boolean; visibility: string; currency: string; arr: number | null; fee: number | null;
  customerDomains: string[]; templateNames: string[];
  team: { internal: TeamPerson[]; customers: TeamPerson[] };
  owner?: { userId: number; firstName: string; lastName: string };
}
export interface TeamPerson { userId: number; name: string; email: string; type: string; status: string; role: string; companyName: string | null }
export interface PhaseDetail {
  phaseId: number; name: string; description: string; startDate: string; dueDate: string; projectId: number; projectName: string; private?: boolean;
  statusInfo: StatusInfo; taskCount: number; tasks: TaskRow[]; siblings: Array<{ phaseId: number; name: string }>;
}
